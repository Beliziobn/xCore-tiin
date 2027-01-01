import React, { Suspense, useState, useEffect, useMemo, useRef } from 'react';
import {
  CheckCircle2,
  Edit3,
  FileDown,
  Search,
  X,
} from 'lucide-react';
import { Hero } from '../../Hero';
import { PaginationControls } from '../../PaginationControls';
import { lazyWithChunkRetry } from '../../../utils/runtimeRecovery';
import { loadDirectorTurmaGradeLaunchModal } from '../../../utils/routePrefetch';
import { ModalLoadingSkeleton } from '../../common/ViewSkeletons';
import emblemAngolaImg from '../../../assets/images/Emblem_of_Angola.svg.webp';
import type { UserAccount } from '../../../types';

const DirectorTurmaGradeLaunchModal = lazyWithChunkRetry(loadDirectorTurmaGradeLaunchModal);
import {
  canDirectorOrSubdirectorLaunchGrades,
  ConsolidatedTurmaPauta,
  consolidateTurmaPauta,
  exportConsolidatedPautaToPDF,
  formatGradeForClass,
  formatNumericScoreClean,
  getStoredMiniPautas,
  isArt35NegativeMention,
  isNationalExamClass,
  isPassingGradeForClass,
  numericToQualitativeLabel,
  numericToQualitativeSigla,
  TeacherMiniPautaRecord,
} from '../../../utils/miniPautaStorage';
import { SCHOOL_TURMA_LETTERS } from '../../../data/classesConfig';
import { areSameCanonicalSchool, isPlaceholderSchoolName, resolveCanonicalSchool } from '../../../utils/schoolMatcher';
import { normalizeClasseName, normalizeTurmaName } from '../../../utils/turmaStudentsService';
import { safeArray, safeTrim } from '../../../utils/gradeDataSanitizer';
import { resolveSchoolLeadership } from '../../../utils/authApprovalStorage';
import {
  buildPautaFinalId,
  fetchPautasFinaisFromSupabase,
  savePautaFinalToSupabase,
} from '../../../services/pedagogicalSupabaseService';
import {
  getRegimePedagogicoShortLabel,
  isFifthOrSixthClass,
  MONODOCENCIA_ASSISTIDA_DISCIPLINAS,
  PRIMARIO_5_6_REGULAR_DISCIPLINAS,
  type RegimePedagogico,
} from '../../../data/educationStructure';
import {
  getCachedRealTurmas,
  resolveTurmaRegimePedagogico,
} from '../../../services/schoolStructureService';
import { getSchoolCargoProfile, hasSchoolCargoCapability } from '../../../utils/roleCargoService';
import { subscribeSigreBroadcast } from '../../../utils/realtimeBroadcast';
import { CargoReadOnlyBanner } from '../../common/CargoReadOnlyBanner';
import {
  ModalShell,
  ActionProgressButton,
  ConfirmDestructiveAction,
  StatusPill,
} from '../../ui/SigrePrimitives';
import { SmoothCollapse } from '../../ui/SmoothCollapse';
import { SigreIcon } from '../../ui/SigreIcon';
import {
  showGlobalSaveSpinner,
  hideGlobalSaveSpinner,
  showGlobalSaveToast,
  showGlobalFeedback,
  useSaveFeedback,
} from '../../ui/SaveFeedbackProvider';
import {
  consumePendingMiniPautaDeepLink,
  formatWorkflowDateTime,
  getMiniPautaWorkflow,
  getWorkflowStatusMeta,
  recordPautaFinalAuditHistory,
  syncMiniPautaWorkflowsFromSupabase,
  transitionMiniPautaWorkflow,
  type MiniPautaWorkflowStatus,
} from '../../../services/miniPautaWorkflowService';
import {
  InstitutionalSealModal,
  generateSigreAuthenticityCode,
  type InstitutionalSealMetric,
} from '../../common/InstitutionalSealCard';
import {
  startActionProgress,
  updateActionProgress,
  finishActionProgress,
  failActionProgress,
} from '../../../utils/actionProgress';
import { MobileFilterChips } from '../../mobile-native/MobileFilterChips';

const PAUTA_CLASS_OPTIONS: ReadonlyArray<{ id: string; label: string }> = [
  { id: 'Iniciação', label: 'Iniciação' },
  { id: '1ª Classe', label: '1ª Classe' },
  { id: '2ª Classe', label: '2ª Classe' },
  { id: '3ª Classe', label: '3ª Classe' },
  { id: '4ª Classe', label: '4ª Classe' },
  { id: '5ª Classe::REGIME_REGULAR', label: '5ª Classe (Regime Geral)' },
  { id: '5ª Classe::MONODOCENCIA_ASSISTIDA', label: '5ª Classe (Monodoc. Assistida)' },
  { id: '6ª Classe::REGIME_REGULAR', label: '6ª Classe (Regime Geral)' },
  { id: '6ª Classe::MONODOCENCIA_ASSISTIDA', label: '6ª Classe (Monodoc. Assistida)' },
  { id: '7ª Classe', label: '7ª Classe' },
  { id: '8ª Classe', label: '8ª Classe' },
  { id: '9ª Classe', label: '9ª Classe' },
  { id: '10ª Classe', label: '10ª Classe' },
  { id: '11ª Classe', label: '11ª Classe' },
  { id: '12ª Classe', label: '12ª Classe' },
  { id: 'Módulo 1', label: 'Módulo 1' },
  { id: 'Módulo 2', label: 'Módulo 2' },
  { id: 'Módulo 3', label: 'Módulo 3' },
  { id: 'PRAEER Etapa 1', label: 'PRAEER Etapa 1' },
  { id: 'PRAEER Etapa 2', label: 'PRAEER Etapa 2' },
  { id: 'PRAEER Etapa 3', label: 'PRAEER Etapa 3' },
];

const parsePautaClassKey = (
  raw: string
): { classe: string; regime: RegimePedagogico | null } => {
  const [rawClasse, rawRegime] = String(raw || '').split('::');
  if (rawRegime === 'MONODOCENCIA_ASSISTIDA' || rawRegime === 'REGIME_REGULAR') {
    return { classe: rawClasse, regime: rawRegime };
  }
  return { classe: rawClasse, regime: null };
};

interface DirectorPautasPageProps {
  onOpenGetStarted: () => void;
  isLoggedIn?: boolean;
  schoolName?: string;
  directorName?: string;
  initialClasse?: string;
  initialTurma?: string;
  initialRegimePedagogico?: RegimePedagogico;
  currentUser?: UserAccount | null;
}

export const DirectorPautasPage: React.FC<DirectorPautasPageProps> = React.memo(({
  onOpenGetStarted,
  isLoggedIn,
  schoolName = '',
  directorName = '',
  initialClasse = '4ª Classe',
  initialTurma = 'Turma A',
  initialRegimePedagogico,
  currentUser = null,
}) => {
  const [allMiniPautas, setAllMiniPautas] = useState<TeacherMiniPautaRecord[]>(() =>
    getStoredMiniPautas()
  );
  const [studentsSyncTick, setStudentsSyncTick] = useState(0);
  const [selectedClasse, setSelectedClasse] = useState<string>(() => normalizeClasseName(initialClasse));
  const [selectedTurma, setSelectedTurma] = useState<string>(() => normalizeTurmaName(initialTurma));
  const [manualRegime56, setManualRegime56] = useState<RegimePedagogico | null>(() =>
    isFifthOrSixthClass(normalizeClasseName(initialClasse)) && initialRegimePedagogico
      ? initialRegimePedagogico
      : null
  );
  const [isGradeLaunchOpen, setIsGradeLaunchOpen] = useState(false);

  useEffect(() => {
    const nextC = normalizeClasseName(initialClasse);
    const nextT = normalizeTurmaName(initialTurma);
    setSelectedClasse(nextC);
    setSelectedTurma(nextT);
    setManualRegime56(
      isFifthOrSixthClass(nextC) && initialRegimePedagogico ? initialRegimePedagogico : null
    );
  }, [initialClasse, initialTurma, initialRegimePedagogico]);

  // Independent Period Selector: 'I' | 'II' | 'III' | 'FINAL'
  const [selectedPeriodo, setSelectedPeriodo] = useState<'I' | 'II' | 'III' | 'FINAL'>('I');

  // Independent Discipline Filter: 'TODAS' or a specific discipline name (e.g., 'Matemática')
  const [selectedDisciplinaFilter, setSelectedDisciplinaFilter] = useState<'TODAS' | string>(
    'TODAS'
  );

  const [filterRegime] = useState<'all' | 'monodocente' | 'monodocencia_coadjuvada' | 'pluridocente'>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const { showToast: showQuickNotification } = useSaveFeedback();
  const [homologatedTurmas, setHomologatedTurmas] = useState<Record<string, boolean>>({});
  const [isHomologating, setIsHomologating] = useState(false);
  const [isHomologationReviewOpen, setIsHomologationReviewOpen] = useState(false);
  const [isReopenPautaModalOpen, setIsReopenPautaModalOpen] = useState(false);
  const [homologationSealData, setHomologationSealData] = useState<{
    title: string;
    subtitle: string;
    metrics: InstitutionalSealMetric[];
    authenticityCode: string;
    timestampIso: string;
  } | null>(null);
  const canLaunchGrades = canDirectorOrSubdirectorLaunchGrades(currentUser);
  const canManagePautasWorkflow = hasSchoolCargoCapability(currentUser, 'canApprovePautas');
  const pautaCargoLabel = currentUser
    ? currentUser.cargoTitle || getSchoolCargoProfile(currentUser).shortLabel
    : undefined;

  // Mini-Pautas Workflow Review State (Director & Subdirector)
  const [workflowFilter, setWorkflowFilter] = useState<'all' | MiniPautaWorkflowStatus>('all');
  const [workflowTick, setWorkflowTick] = useState(0);
  const [expandedHistoryId, setExpandedHistoryId] = useState<string | null>(null);
  const [actionModal, setActionModal] = useState<{
    mode: 'devolver' | 'reabrir';
    record: TeacherMiniPautaRecord;
    trimestre: 'I' | 'II' | 'III';
  } | null>(null);
  const [actionReason, setActionReason] = useState('');
  const [actionFlaggedStudents, setActionFlaggedStudents] = useState<string[]>([]);
  const [actionError, setActionError] = useState<string | null>(null);
  const [isTransitioningId, setIsTransitioningId] = useState<string | null>(null);

  const lastHomologationsFetchRef = useRef<number>(0);
  const reloadDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const loadHomologationsFromSupabase = async (targetSchoolName?: string, force = false) => {
    const now = Date.now();
    if (!force && lastHomologationsFetchRef.current > 0 && now - lastHomologationsFetchRef.current < 8000) {
      return;
    }
    lastHomologationsFetchRef.current = now;
    try {
      const rows = await fetchPautasFinaisFromSupabase();
      const refSchoolName = (targetSchoolName || schoolName || currentUser?.schoolName || '').trim();
      const refSchoolId = (currentUser?.schoolId || '').trim();
      const map: Record<string, boolean> = {};
      rows.forEach((row) => {
        const statusLow = String(row.status || '').toLowerCase();
        if (statusLow !== 'homologada' && statusLow !== 'homologado' && statusLow !== 'aprovado') {
          return;
        }
        const matchesSchool =
          !refSchoolName && !refSchoolId
            ? true
            : Boolean(
                (refSchoolId && row.schoolId && row.schoolId === refSchoolId) ||
                  (refSchoolName &&
                    row.schoolName &&
                    areSameCanonicalSchool({ name: row.schoolName }, { name: refSchoolName }))
              );
        if (matchesSchool) {
          const normRowC = normalizeClasseName(row.classe);
          const normRowT = normalizeTurmaName(row.turma);
          const rowReg56: RegimePedagogico | undefined = isFifthOrSixthClass(normRowC)
            ? row.regimePedagogico === 'MONODOCENCIA_ASSISTIDA' ||
              row.regime_pedagogico === 'MONODOCENCIA_ASSISTIDA' ||
              row.nivelEnsino === 'primario_monodocencia_assistida' ||
              String(row.id || '').toLowerCase().includes('monodocencia-assistida')
              ? 'MONODOCENCIA_ASSISTIDA'
              : 'REGIME_REGULAR'
            : undefined;
          const hKey = rowReg56 ? `${normRowC}::${normRowT}::${rowReg56}` : `${normRowC}::${normRowT}`;
          map[hKey] = true;
        }
      });
      setHomologatedTurmas(map);
    } catch (err) {
      console.error('[DirectorPautasPage] Erro ao carregar pautas homologadas do Supabase:', err);
    }
  };

  const reloadMiniPautas = (forceHomologations = false) => {
    setAllMiniPautas(getStoredMiniPautas());
    setStudentsSyncTick((v) => v + 1);
    void loadHomologationsFromSupabase(undefined, forceHomologations);
  };

  const scheduleReloadMiniPautas = () => {
    if (reloadDebounceRef.current) clearTimeout(reloadDebounceRef.current);
    reloadDebounceRef.current = setTimeout(() => {
      reloadDebounceRef.current = null;
      reloadMiniPautas(false);
    }, 180);
  };

  useEffect(() => {
    reloadMiniPautas(true);
    const handler = () => scheduleReloadMiniPautas();
    const unsubBroadcast = subscribeSigreBroadcast((ev) => {
      const msgType = ev?.data?.type;
      if (
        msgType === 'MINI_PAUTAS_UPDATED' ||
        msgType === 'TEACHER_ASSIGNMENTS_UPDATED' ||
        msgType === 'CARGO_UPDATED' ||
        msgType === 'SCHOOLS_UPDATED'
      ) {
        scheduleReloadMiniPautas();
      }
    });
    const applyDeepLinkIfAny = () => {
      const target = consumePendingMiniPautaDeepLink();
      if (!target) return;
      const nextC = target.classe ? normalizeClasseName(target.classe) : '';
      if (nextC) setSelectedClasse(nextC);
      if (target.turma) setSelectedTurma(normalizeTurmaName(target.turma));
      if (target.disciplina) setSelectedDisciplinaFilter(target.disciplina);
      if (target.trimestre) setSelectedPeriodo(target.trimestre);
      if (nextC && isFifthOrSixthClass(nextC)) {
        const rawTargetReg = (target as any).regimePedagogico || (target as any).regime_pedagogico;
        if (rawTargetReg === 'MONODOCENCIA_ASSISTIDA' || rawTargetReg === 'monodocencia_coadjuvada') {
          setManualRegime56('MONODOCENCIA_ASSISTIDA');
        } else if (rawTargetReg === 'REGIME_REGULAR') {
          setManualRegime56('REGIME_REGULAR');
        } else if (
          target.disciplina &&
          MONODOCENCIA_ASSISTIDA_DISCIPLINAS.includes(target.disciplina as any) &&
          !PRIMARIO_5_6_REGULAR_DISCIPLINAS.includes(target.disciplina as any)
        ) {
          setManualRegime56('MONODOCENCIA_ASSISTIDA');
        } else if (
          target.disciplina &&
          PRIMARIO_5_6_REGULAR_DISCIPLINAS.includes(target.disciplina as any) &&
          !MONODOCENCIA_ASSISTIDA_DISCIPLINAS.includes(target.disciplina as any)
        ) {
          setManualRegime56('REGIME_REGULAR');
        }
      }
      setWorkflowTick((v) => v + 1);
    };

    applyDeepLinkIfAny();
    void syncMiniPautaWorkflowsFromSupabase().then(() => setWorkflowTick((v) => v + 1));

    const handleWorkflowSync = () => setWorkflowTick((v) => v + 1);
    window.addEventListener('sigre-minipautas-updated', handler);
    window.addEventListener('sigre-minipauta-workflow-updated', handleWorkflowSync);
    window.addEventListener('sigre-open-minipauta-target', applyDeepLinkIfAny);
    window.addEventListener('ucore-students-updated', handler);
    window.addEventListener('ucore-teachers-updated', handler);
    window.addEventListener('ucore-schools-updated', handler);
    window.addEventListener('sigre-user-cargo-updated', handler);
    window.addEventListener('ucore-auth-changed', handler);
    window.addEventListener('sigre-data-synced', handler);
    window.addEventListener('storage', handler);
    return () => {
      if (reloadDebounceRef.current) {
        clearTimeout(reloadDebounceRef.current);
        reloadDebounceRef.current = null;
      }
      window.removeEventListener('sigre-minipautas-updated', handler);
      window.removeEventListener('sigre-minipauta-workflow-updated', handleWorkflowSync);
      window.removeEventListener('sigre-open-minipauta-target', applyDeepLinkIfAny);
      window.removeEventListener('ucore-students-updated', handler);
      window.removeEventListener('ucore-teachers-updated', handler);
      window.removeEventListener('ucore-schools-updated', handler);
      window.removeEventListener('sigre-user-cargo-updated', handler);
      window.removeEventListener('ucore-auth-changed', handler);
      window.removeEventListener('sigre-data-synced', handler);
      window.removeEventListener('storage', handler);
      unsubBroadcast();
    };
  }, []);

  const effectiveSchoolName = useMemo(() => {
    const cleanProp = (schoolName || '').trim();
    try {
      const rawSchools = localStorage.getItem('ucore_admin_schools');
      const parsedSchools = rawSchools ? JSON.parse(rawSchools) : [];
      if (Array.isArray(parsedSchools) && parsedSchools.length > 0) {
        if (cleanProp && !isPlaceholderSchoolName(cleanProp)) {
          const matched = resolveCanonicalSchool(parsedSchools, { schoolName: cleanProp });
          if (matched?.name) return matched.name;
          return cleanProp;
        }
        return parsedSchools[0]?.name || cleanProp;
      }
    } catch {}
    return !isPlaceholderSchoolName(cleanProp) ? cleanProp : '';
  }, [schoolName, studentsSyncTick]);

  const inferRecordRegime56 = (mp: TeacherMiniPautaRecord): RegimePedagogico | undefined => {
    if (!isFifthOrSixthClass(mp?.classe)) return undefined;
    const rawReg = (mp as any)?.regimePedagogico || (mp as any)?.regime_pedagogico;
    if (rawReg === 'MONODOCENCIA_ASSISTIDA' || rawReg === 'monodocencia_coadjuvada') {
      return 'MONODOCENCIA_ASSISTIDA';
    }
    if (rawReg === 'REGIME_REGULAR') return 'REGIME_REGULAR';
    if (mp?.regimeClasse === 'monodocencia_coadjuvada') return 'MONODOCENCIA_ASSISTIDA';
    const disc = safeTrim(mp?.disciplina);
    if (
      disc &&
      MONODOCENCIA_ASSISTIDA_DISCIPLINAS.includes(disc as any) &&
      !PRIMARIO_5_6_REGULAR_DISCIPLINAS.includes(disc as any)
    ) {
      return 'MONODOCENCIA_ASSISTIDA';
    }
    if (
      disc &&
      PRIMARIO_5_6_REGULAR_DISCIPLINAS.includes(disc as any) &&
      !MONODOCENCIA_ASSISTIDA_DISCIPLINAS.includes(disc as any)
    ) {
      return 'REGIME_REGULAR';
    }
    return undefined;
  };

  const hasCoexistingRegimesForSelection = useMemo(() => {
    if (!isFifthOrSixthClass(selectedClasse)) return false;
    const targetSchool = (effectiveSchoolName || schoolName || '').trim();
    const normC = normalizeClasseName(selectedClasse);
    const normT = normalizeTurmaName(selectedTurma);
    const realTurmas = getCachedRealTurmas(currentUser?.schoolId, targetSchool || undefined).filter(
      (t) =>
        normalizeClasseName(t.classe) === normC &&
        normalizeTurmaName(t.designacao) === normT
    );
    const distinctRegimes = new Set(
      realTurmas
        .map((t) =>
          t.regimePedagogico === 'MONODOCENCIA_ASSISTIDA' ||
          t.nivelEnsino === 'primario_monodocencia_assistida'
            ? 'MONODOCENCIA_ASSISTIDA'
            : 'REGIME_REGULAR'
        )
    );
    return distinctRegimes.size > 1;
  }, [selectedClasse, selectedTurma, effectiveSchoolName, schoolName, currentUser?.schoolId, studentsSyncTick]);

  const activeRegimePedagogico = useMemo<RegimePedagogico | undefined>(() => {
    if (!isFifthOrSixthClass(selectedClasse)) return undefined;
    if (manualRegime56) return manualRegime56;
    return resolveTurmaRegimePedagogico({
      schoolId: currentUser?.schoolId,
      schoolName: effectiveSchoolName,
      classe: selectedClasse,
      turma: selectedTurma,
      fallback: 'REGIME_REGULAR',
    });
  }, [selectedClasse, selectedTurma, manualRegime56, effectiveSchoolName, currentUser?.schoolId, studentsSyncTick]);

  // Consolidate the selected (classe, turma) across all registered students and teachers who submitted mini-pautas
  const consolidated: ConsolidatedTurmaPauta = useMemo(() => {
    return consolidateTurmaPauta(
      selectedClasse,
      selectedTurma,
      effectiveSchoolName,
      undefined,
      currentUser?.schoolId,
      activeRegimePedagogico
    );
  }, [selectedClasse, selectedTurma, effectiveSchoolName, currentUser?.schoolId, activeRegimePedagogico, allMiniPautas, studentsSyncTick]);

  const schoolLeadership = useMemo(() => {
    return resolveSchoolLeadership(null, consolidated.schoolName || effectiveSchoolName);
  }, [consolidated.schoolName, effectiveSchoolName, studentsSyncTick]);

  const resolvedDirectorName = schoolLeadership.directorName;
  const resolvedSubDirectorName = schoolLeadership.subdirectorPedagogicoName;

  const currentScale = consolidated.gradingScale;
  const isQualScale = currentScale.type === 'qualitativo';

  // If the selected discipline filter is not 'TODAS' and doesn't exist in the newly selected class, fallback to 'TODAS'
  useEffect(() => {
    if (
      selectedDisciplinaFilter !== 'TODAS' &&
      consolidated.disciplinas.length > 0 &&
      !consolidated.disciplinas.includes(selectedDisciplinaFilter)
    ) {
      setSelectedDisciplinaFilter('TODAS');
    }
  }, [consolidated.disciplinas, selectedDisciplinaFilter]);

  const isSingleDisciplineSelected = selectedDisciplinaFilter !== 'TODAS';

  // Group all submitted mini-pautas by Turma, Regime (5ª/6ª) & Teacher
  const submittedTurmaCards = useMemo(() => {
    const groups = new Map<
      string,
      {
        key: string;
        classe: string;
        turma: string;
        sala: string;
        turno: 'Manhã' | 'Tarde' | 'Noite';
        regimeClasse: 'monodocente' | 'monodocencia_coadjuvada' | 'pluridocente';
        regime56?: RegimePedagogico;
        teachers: string[];
        disciplinas: string[];
        studentCount: number;
        updatedAt: string;
      }
    >();

    const targetSchool = (effectiveSchoolName || schoolName || '').trim();
    const hasRealSchool = Boolean(targetSchool && !isPlaceholderSchoolName(targetSchool));

    allMiniPautas.forEach((mp) => {
      if (!hasRealSchool) return;
      const mpSchool = (mp.schoolName || '').trim();
      if (!mpSchool || isPlaceholderSchoolName(mpSchool)) return;
      if (!areSameCanonicalSchool({ name: mpSchool }, { name: targetSchool })) return;
      const normC = normalizeClasseName(mp.classe);
      const normT = normalizeTurmaName(mp.turma);
      const explicitMpRegime = inferRecordRegime56(mp);
      const cardRegime56 = isFifthOrSixthClass(normC)
        ? resolveTurmaRegimePedagogico({
            schoolId: currentUser?.schoolId,
            schoolName: targetSchool,
            classe: normC,
            turma: normT,
            preferredRegime: explicitMpRegime,
            fallback: explicitMpRegime || 'REGIME_REGULAR',
          })
        : undefined;
      const key = cardRegime56 ? `${normC}::${normT}::${cardRegime56}` : `${normC}::${normT}`;
      const resolvedCardRegimeClasse: 'monodocente' | 'monodocencia_coadjuvada' | 'pluridocente' =
        cardRegime56 === 'MONODOCENCIA_ASSISTIDA'
          ? 'monodocencia_coadjuvada'
          : cardRegime56 === 'REGIME_REGULAR'
            ? 'pluridocente'
            : mp.regimeClasse;
      const existing = groups.get(key);
      if (existing) {
        if (!existing.teachers.includes(mp.teacherName)) {
          existing.teachers.push(mp.teacherName);
        }
        if (!existing.disciplinas.includes(mp.disciplina)) {
          existing.disciplinas.push(mp.disciplina);
        }
        if (cardRegime56) {
          existing.regimeClasse = resolvedCardRegimeClasse;
          existing.regime56 = cardRegime56;
        } else if (existing.teachers.length > 1) {
          existing.regimeClasse = 'pluridocente';
        }
      } else {
        groups.set(key, {
          key,
          classe: normC,
          turma: normT,
          sala: mp.sala,
          turno: mp.turno,
          regimeClasse: resolvedCardRegimeClasse,
          regime56: cardRegime56,
          teachers: [mp.teacherName],
          disciplinas: [mp.disciplina],
          studentCount: safeArray(mp?.rows).length,
          updatedAt: mp.updatedAt,
        });
      }
    });

    return Array.from(groups.values()).filter((g) => {
      if (filterRegime !== 'all' && g.regimeClasse !== filterRegime) return false;
      return true;
    });
  }, [allMiniPautas, filterRegime, effectiveSchoolName, schoolName, currentUser?.schoolId]);

  const safeConsolidatedStudents = useMemo(
    () => safeArray(consolidated?.students),
    [consolidated?.students]
  );
  const safeConsolidatedDisciplinas = useMemo(
    () => safeArray<string>(consolidated?.disciplinas),
    [consolidated?.disciplinas]
  );
  const safeContributingTeachers = useMemo(
    () => safeArray(consolidated?.contributingTeachers),
    [consolidated?.contributingTeachers]
  );

  const filteredStudents = useMemo(() => {
    const q = safeTrim(searchQuery).toLowerCase();
    if (!q) return safeConsolidatedStudents;
    return safeConsolidatedStudents.filter(
      (s) =>
        safeTrim(s?.nomeCompleto).toLowerCase().includes(q) ||
        safeTrim(s?.codigo).toLowerCase().includes(q)
    );
  }, [safeConsolidatedStudents, searchQuery]);

  const PAUTA_PAGE_SIZE = 40;
  const [pautaPage, setPautaPage] = useState(1);

  useEffect(() => {
    setPautaPage(1);
  }, [searchQuery, selectedClasse, selectedTurma, selectedPeriodo, selectedDisciplinaFilter]);

  const paginatedStudents = useMemo(() => {
    const totalPages = Math.max(1, Math.ceil(filteredStudents.length / PAUTA_PAGE_SIZE));
    const safePage = Math.min(pautaPage, totalPages);
    const start = (safePage - 1) * PAUTA_PAGE_SIZE;
    return filteredStudents.slice(start, start + PAUTA_PAGE_SIZE);
  }, [filteredStudents, pautaPage]);

  // Summary metrics dynamically computed for the active Period (I, II, III, FINAL) AND active Discipline Filter ('TODAS' or single discipline)
  const turmaMetrics = useMemo(() => {
    const total = safeConsolidatedStudents.length;
    let evalCount = 0;
    let aprovados = 0;
    let reprovados = 0;
    let somaGeral = 0;

    safeConsolidatedStudents.forEach((stu) => {
      if (!stu) return;
      const byDisc = stu.byDiscipline || {};
      if (isSingleDisciplineSelected) {
        const d = byDisc[selectedDisciplinaFilter];
        if (!d) return;
        evalCount++;
        let score = Number(d.mfd ?? 0);
        if (selectedPeriodo === 'I') score = Number(d.t1?.mt ?? 0);
        else if (selectedPeriodo === 'II') score = Number(d.t2?.mt ?? 0);
        else if (selectedPeriodo === 'III') score = Number(d.t3?.mt ?? 0);

        somaGeral += score;
        if (isPassingGradeForClass(score, selectedClasse)) aprovados++;
        else reprovados++;
      } else {
        if (Object.keys(byDisc).length === 0) return;
        evalCount++;
        let score = Number(stu.mediaFinalGeral ?? 0);
        if (selectedPeriodo === 'I') score = Number(stu.mediaTrimestral?.t1?.mt ?? 0);
        else if (selectedPeriodo === 'II') score = Number(stu.mediaTrimestral?.t2?.mt ?? 0);
        else if (selectedPeriodo === 'III') score = Number(stu.mediaTrimestral?.t3?.mt ?? 0);

        somaGeral += score;
        if (isPassingGradeForClass(score, selectedClasse)) aprovados++;
        else reprovados++;
      }
    });

    const avgNumeric = evalCount > 0 ? somaGeral / evalCount : 0;
    const mediaTurma =
      evalCount === 0
        ? '—'
        : isQualScale
        ? numericToQualitativeLabel(avgNumeric)
        : formatNumericScoreClean(avgNumeric);
    const taxaAprovacao = evalCount > 0 ? Math.round((aprovados / evalCount) * 100) : 0;

    return {
      total,
      aprovados,
      reprovados,
      mediaTurma,
      taxaAprovacao,
      totalDisciplinas: isSingleDisciplineSelected ? 1 : safeConsolidatedDisciplinas.length,
      totalProfessores: isSingleDisciplineSelected
        ? consolidated?.teachersByDiscipline?.[selectedDisciplinaFilter]
          ? 1
          : 0
        : safeContributingTeachers.length,
    };
  }, [
    consolidated,
    safeConsolidatedStudents,
    safeConsolidatedDisciplinas,
    safeContributingTeachers,
    selectedPeriodo,
    selectedDisciplinaFilter,
    isSingleDisciplineSelected,
    selectedClasse,
    isQualScale,
  ]);

  const handleGeneratePdf = async (targetPeriodo: 'I' | 'II' | 'III' | 'FINAL') => {
    setSelectedPeriodo(targetPeriodo);
    const turmaDisplay = `${consolidated?.classe || selectedClasse} ${consolidated?.turma || selectedTurma}`.trim();
    const totalAlunos = safeConsolidatedStudents.length;
    const taskId = startActionProgress({
      label: `Pauta Oficial A4 — ${turmaDisplay}`,
      detail: `A auditar notas, faltas e critérios de transição da ${turmaDisplay}...`,
      category: 'pdf',
      initialProgress: 25,
      autoAdvance: false,
    });

    try {
      await new Promise((resolve) => setTimeout(resolve, 120));
      updateActionProgress(
        taskId,
        60,
        `A calcular médias finais e situações pedagógicas de ${totalAlunos} alunos...`
      );
      await new Promise((resolve) => setTimeout(resolve, 120));
      updateActionProgress(
        taskId,
        90,
        'A diagramar folha oficial A4 com insígnia e assinatura da Direcção...'
      );

      await exportConsolidatedPautaToPDF({
        consolidated,
        periodo: targetPeriodo,
        disciplinaFilter: selectedDisciplinaFilter,
        directorName: resolvedDirectorName,
        subDirectorName: resolvedSubDirectorName,
      });

      finishActionProgress(taskId, 'Pauta Oficial A4 concluída e pronta.');

      const discLabel = isSingleDisciplineSelected
        ? `Disciplina: ${selectedDisciplinaFilter}`
        : 'Todas as Disciplinas';
      const perLabel =
        targetPeriodo === 'FINAL'
          ? 'Pauta Final Anual'
          : isSingleDisciplineSelected
          ? `Mini-Pauta do ${targetPeriodo}º Trimestre`
          : `Pauta Final do ${targetPeriodo}º Trimestre`;

      showQuickNotification(
        `${perLabel} (${discLabel}, ${turmaDisplay}) gerada em PDF!`
      );
    } catch (err: any) {
      failActionProgress(taskId, 'Não foi possível concluir a folha oficial A4.');
      showGlobalSaveToast('error', err?.message || 'Erro ao gerar PDF da pauta.');
    }
  };

  const currentHomologationKey = activeRegimePedagogico
    ? `${selectedClasse}::${selectedTurma}::${activeRegimePedagogico}`
    : `${selectedClasse}::${selectedTurma}`;

  const isCurrentTurmaHomologated = Boolean(homologatedTurmas[currentHomologationKey]);

  const homologationDisciplineAudit = useMemo(() => {
    const required = safeConsolidatedDisciplinas;
    const ready: string[] = [];
    const missing: string[] = [];

    required.forEach((disc) => {
      const hasAnyScore = safeConsolidatedStudents.some((stu) => {
        const entry = stu?.byDiscipline?.[disc];
        if (!entry) return false;
        if (selectedPeriodo === 'I') return Number(entry.t1?.mt ?? 0) > 0 || Boolean(entry.t1?.qualitativa);
        if (selectedPeriodo === 'II') return Number(entry.t2?.mt ?? 0) > 0 || Boolean(entry.t2?.qualitativa);
        if (selectedPeriodo === 'III') return Number(entry.t3?.mt ?? 0) > 0 || Boolean(entry.t3?.qualitativa);
        return (
          Number(entry.mfd ?? 0) > 0 ||
          Number(entry.t1?.mt ?? 0) > 0 ||
          Number(entry.t2?.mt ?? 0) > 0 ||
          Number(entry.t3?.mt ?? 0) > 0
        );
      });
      if (hasAnyScore) ready.push(disc);
      else missing.push(disc);
    });

    return {
      required,
      ready,
      missing,
      allReady: required.length > 0 && missing.length === 0,
    };
  }, [safeConsolidatedDisciplinas, safeConsolidatedStudents, selectedPeriodo]);

  const executeConfirmHomologation = async () => {
    setIsHomologating(true);
    try {
      const timestampIso = new Date().toISOString();
      const targetSchool =
        effectiveSchoolName || schoolName || currentUser?.schoolName || 'Unidade Escolar';
      const pautaFinalId = buildPautaFinalId(
        targetSchool,
        selectedClasse,
        selectedTurma,
        consolidated.anoLectivo || '2026/2027',
        activeRegimePedagogico
      );
      const directorSigner =
        `${currentUser?.firstName || ''} ${currentUser?.lastName || ''}`.trim() ||
        resolvedDirectorName ||
        currentUser?.email ||
        'Director Escolar';

      const res = await savePautaFinalToSupabase({
        id: pautaFinalId,
        schoolId: currentUser?.schoolId,
        schoolName: targetSchool,
        classe: selectedClasse,
        turma: selectedTurma,
        periodo: consolidated.turno || undefined,
        anoLectivo: consolidated.anoLectivo || '2026/2027',
        regimePedagogico: activeRegimePedagogico || undefined,
        regime_pedagogico: activeRegimePedagogico || undefined,
        nivelEnsino:
          activeRegimePedagogico === 'MONODOCENCIA_ASSISTIDA'
            ? 'primario_monodocencia_assistida'
            : activeRegimePedagogico === 'REGIME_REGULAR'
              ? 'primario_regular'
              : undefined,
        status: 'homologada',
        homologadaPor: directorSigner,
        homologadaEm: timestampIso,
        stats: turmaMetrics,
      });
      if (!res.ok) {
        console.warn('[DirectorPautasPage] Falha ao gravar homologação:', res.error);
        showQuickNotification(
          'Não foi possível confirmar a homologação no servidor central agora — os seus dados locais permanecem seguros.'
        );
        return;
      }

      if (res.offline || res.queued) {
        setIsHomologationReviewOpen(false);
        setWorkflowTick((v) => v + 1);
        showGlobalFeedback({
          variant: 'offline',
          title: 'Homologação guardada na fila offline',
          description:
            'Sem ligação agora — o selo oficial definitivo e o código verificável serão emitidos automaticamente assim que a ligação voltar.',
        });
        return;
      }

      const authenticityCode = generateSigreAuthenticityCode({
        classe: selectedClasse,
        turma: selectedTurma,
        periodo: selectedPeriodo,
        schoolName: targetSchool,
        timestampIso,
      });

      await recordPautaFinalAuditHistory({
        pautaFinalId,
        schoolId: currentUser?.schoolId,
        schoolName: targetSchool,
        classe: selectedClasse,
        turma: selectedTurma,
        anoLectivo: consolidated.anoLectivo || '2026/2027',
        periodo: selectedPeriodo,
        action: 'homologar',
        user: currentUser,
        authenticityCode,
      });

      const key = currentHomologationKey;
      setHomologatedTurmas((prev) => ({ ...prev, [key]: true }));
      setWorkflowTick((v) => v + 1);
      setIsHomologationReviewOpen(false);

      const regLabelSuffix = activeRegimePedagogico
        ? ` (${getRegimePedagogicoShortLabel(activeRegimePedagogico)})`
        : '';

      setHomologationSealData({
        title: `Pauta Final da ${selectedClasse} ${selectedTurma}${regLabelSuffix} Homologada Oficialmente`,
        subtitle: `Documento selado e protegido pela Direcção Escolar (${homologationDisciplineAudit.ready.length}/${homologationDisciplineAudit.required.length} disciplinas conferidas).`,
        authenticityCode,
        timestampIso,
        metrics: [
          { label: 'Total de Alunos', value: turmaMetrics.total, tone: 'neutral' },
          { label: 'Média Geral', value: turmaMetrics.mediaTurma, tone: 'neutral' },
          { label: 'Aprovados', value: turmaMetrics.aprovados, tone: 'success' },
          {
            label: 'Reprovados',
            value: turmaMetrics.reprovados,
            tone: turmaMetrics.reprovados > 0 ? 'danger' : 'neutral',
          },
        ],
      });
    } finally {
      setIsHomologating(false);
    }
  };

  const executeReopenHomologatedPauta = async (reason?: string) => {
    const cleanReason = String(reason || '').trim();
    if (cleanReason.length < 6) {
      showGlobalSaveToast(
        'warning',
        'Informe um motivo claro para reabrir uma pauta oficialmente homologada.'
      );
      return;
    }
    setIsHomologating(true);
    try {
      const targetSchool =
        effectiveSchoolName || schoolName || currentUser?.schoolName || 'Unidade Escolar';
      const pautaFinalId = buildPautaFinalId(
        targetSchool,
        selectedClasse,
        selectedTurma,
        consolidated.anoLectivo || '2026/2027',
        activeRegimePedagogico
      );
      const res = await savePautaFinalToSupabase({
        id: pautaFinalId,
        schoolId: currentUser?.schoolId,
        schoolName: targetSchool,
        classe: selectedClasse,
        turma: selectedTurma,
        periodo: consolidated.turno || undefined,
        anoLectivo: consolidated.anoLectivo || '2026/2027',
        regimePedagogico: activeRegimePedagogico || undefined,
        regime_pedagogico: activeRegimePedagogico || undefined,
        nivelEnsino:
          activeRegimePedagogico === 'MONODOCENCIA_ASSISTIDA'
            ? 'primario_monodocencia_assistida'
            : activeRegimePedagogico === 'REGIME_REGULAR'
              ? 'primario_regular'
              : undefined,
        status: 'pendente',
        homologadaPor: undefined,
        homologadaEm: undefined,
        stats: turmaMetrics,
      });
      if (!res.ok) {
        console.warn('[DirectorPautasPage] Falha ao reabrir pauta homologada:', res.error);
        showQuickNotification(
          'Não foi possível reabrir a pauta no servidor central agora — tente novamente em instantes.'
        );
        return;
      }

      await recordPautaFinalAuditHistory({
        pautaFinalId,
        schoolId: currentUser?.schoolId,
        schoolName: targetSchool,
        classe: selectedClasse,
        turma: selectedTurma,
        anoLectivo: consolidated.anoLectivo || '2026/2027',
        periodo: selectedPeriodo,
        action: 'reabrir',
        user: currentUser,
        motivo: cleanReason,
      });

      const key = currentHomologationKey;
      setHomologatedTurmas((prev) => ({ ...prev, [key]: false }));
      setWorkflowTick((v) => v + 1);
      setPautaFinalHistoryOpen(true);
      const regLabelSuffix = activeRegimePedagogico
        ? ` (${getRegimePedagogicoShortLabel(activeRegimePedagogico)})`
        : '';
      showQuickNotification(
        `Pauta de ${selectedClasse}, ${selectedTurma}${regLabelSuffix} reaberta para correcção. Motivo registado no histórico oficial.`
      );
    } finally {
      setIsHomologating(false);
    }
  };

  const [pautaFinalHistoryOpen, setPautaFinalHistoryOpen] = useState(false);

  const currentPautaFinalAuditHistory = useMemo(() => {
    const targetSchool =
      effectiveSchoolName || schoolName || currentUser?.schoolName || 'Unidade Escolar';
    const pautaFinalId = buildPautaFinalId(
      targetSchool,
      selectedClasse,
      selectedTurma,
      consolidated.anoLectivo || '2026/2027',
      activeRegimePedagogico
    );
    const trim: 'I' | 'II' | 'III' = selectedPeriodo === 'FINAL' ? 'III' : selectedPeriodo;
    const wf = getMiniPautaWorkflow(`pauta_final::${pautaFinalId}`, trim);
    return safeArray(wf?.historico);
  }, [
    effectiveSchoolName,
    schoolName,
    currentUser?.schoolName,
    selectedClasse,
    selectedTurma,
    consolidated.anoLectivo,
    activeRegimePedagogico,
    selectedPeriodo,
    workflowTick,
  ]);

  const activeResponsibleTeacher = isSingleDisciplineSelected
    ? consolidated?.teachersByDiscipline?.[selectedDisciplinaFilter] ||
      consolidated?.responsibleTeacherName ||
      safeContributingTeachers[0]?.teacherName ||
      'Sem docente atribuído'
    : safeContributingTeachers.length > 0
    ? safeContributingTeachers.map((t) => t?.teacherName || '').filter(Boolean).join(', ')
    : consolidated?.responsibleTeacherName || 'Sem docente atribuído';

  return (
    <div id="director-pautas-page" className="w-full min-h-screen bg-[var(--sigre-bg)] print:bg-white">
      <Hero
        onOpenGetStarted={onOpenGetStarted}
        isLoggedIn={isLoggedIn}
        customTitle="Pautas & Mini-Pautas"
      />

      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-5">

        {/* SECTION 1: REVISÃO, DEVOLUÇÃO E APROVAÇÃO DE MINI-PAUTAS (DIRECTOR & SUBDIRECTOR) */}
        {(() => {
          const targetSchool = (effectiveSchoolName || schoolName || '').trim();
          const hasRealSchool = Boolean(targetSchool && !isPlaceholderSchoolName(targetSchool));
          const activeTrimForReview: 'I' | 'II' | 'III' =
            selectedPeriodo === 'FINAL' ? 'III' : selectedPeriodo;

          const schoolMiniPautas = allMiniPautas.filter((mp) => {
            if (!hasRealSchool) return false;
            const mpSchool = (mp.schoolName || '').trim();
            if (!mpSchool || isPlaceholderSchoolName(mpSchool)) return false;
            return areSameCanonicalSchool({ name: mpSchool }, { name: targetSchool });
          });

          const reviewItems = safeArray(schoolMiniPautas).map((mp) => {
            const trimsSubmetidos = safeArray<'I' | 'II' | 'III'>(mp?.trimestresSubmetidos);
            const trim: 'I' | 'II' | 'III' = trimsSubmetidos.includes(activeTrimForReview)
              ? activeTrimForReview
              : trimsSubmetidos.length > 0
              ? trimsSubmetidos[trimsSubmetidos.length - 1]
              : 'I';
            const wf = getMiniPautaWorkflow(mp.id, trim);
            const estado: MiniPautaWorkflowStatus =
              wf?.estado || (mp.status === 'submetida' ? 'submetida' : 'rascunho');
            return {
              record: mp,
              trimestre: trim,
              workflow: wf,
              estado,
              versao: wf?.versao || 1,
            };
          });

          const countsByStatus = {
            all: reviewItems.length,
            submetida: reviewItems.filter((i) => i.estado === 'submetida').length,
            reenviada: reviewItems.filter((i) => i.estado === 'reenviada').length,
            devolvida: reviewItems.filter((i) => i.estado === 'devolvida').length,
            aprovada: reviewItems.filter((i) => i.estado === 'aprovada').length,
          };

          const filteredReviewItems = reviewItems.filter((i) =>
            workflowFilter === 'all' ? true : i.estado === workflowFilter
          );

          const selectedTurmaItems = reviewItems.filter((i) => {
            if (
              normalizeClasseName(i.record.classe) !== selectedClasse ||
              normalizeTurmaName(i.record.turma) !== selectedTurma
            ) {
              return false;
            }
            if (isFifthOrSixthClass(selectedClasse) && activeRegimePedagogico) {
              const recRegime = inferRecordRegime56(i.record);
              if (recRegime && recRegime !== activeRegimePedagogico) return false;
            }
            return true;
          });
          const selectedTurmaApproved = selectedTurmaItems.filter(
            (i) => i.estado === 'aprovada'
          ).length;

          const handleApproveItem = async (
            record: TeacherMiniPautaRecord,
            trim: 'I' | 'II' | 'III'
          ) => {
            const key = `${record.id}::${trim}`;
            setIsTransitioningId(key);
            showGlobalSaveSpinner('A aprovar mini-pauta...');
            try {
              const res = await transitionMiniPautaWorkflow({
                record,
                trimestre: trim,
                action: 'aprovar',
                user: currentUser,
                schoolId: currentUser?.schoolId,
              });
              if (!res.ok) {
                showGlobalSaveToast('error', res.error || 'Erro ao aprovar mini-pauta.');
                return;
              }
              setWorkflowTick((v) => v + 1);
              showGlobalSaveToast(
                'success',
                `Mini-pauta de ${record.disciplina} (${record.classe} ${record.turma}) aprovada.`
              );
            } finally {
              setIsTransitioningId(null);
              hideGlobalSaveSpinner();
            }
          };

          return (
            <section
              key={workflowTick}
              className="bg-white rounded-[20px] md:rounded-[28px] border border-[var(--sigre-border)] md:border-0 md:shadow-[var(--shadow-soft-card)] md:ring-1 md:ring-[var(--sigre-ink)]/[0.04] p-4 sm:p-6 space-y-4 print:hidden"
            >
              <div className="flex flex-col md:flex-row md:flex-wrap md:items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2.5">
                  <h2 className="text-[15px] sm:text-base font-bold text-[var(--sigre-ink)] md:text-[var(--sigre-ink)]">
                    Mini-Pautas em Revisão (<span className="tabular-nums">{reviewItems.length}</span>)
                  </h2>
                  {selectedTurmaItems.length > 0 && (
                    <StatusPill variant={selectedTurmaApproved === selectedTurmaItems.length ? 'neutral' : 'coral'}>
                      {selectedClasse} {selectedTurma}: {selectedTurmaApproved}/{selectedTurmaItems.length} mini-pautas aprovadas
                    </StatusPill>
                  )}
                </div>

                {/* Filtros por Estado Mobile (< 768px) */}
                <div className="md:hidden">
                  <MobileFilterChips
                    chips={[
                      { id: 'all', label: 'Todas', count: countsByStatus.all },
                      { id: 'submetida', label: 'Submetidas', count: countsByStatus.submetida },
                      { id: 'reenviada', label: 'Reenviadas', count: countsByStatus.reenviada },
                      { id: 'devolvida', label: 'Devolvidas', count: countsByStatus.devolvida },
                      { id: 'aprovada', label: 'Aprovadas', count: countsByStatus.aprovada },
                    ]}
                    activeId={workflowFilter}
                    onChange={(id) => setWorkflowFilter(id as 'all' | MiniPautaWorkflowStatus)}
                  />
                </div>

                {/* Filtros por Estado Desktop */}
                <div className="hidden md:flex flex-wrap items-center gap-1 bg-[var(--sigre-bg)] p-1 rounded-full">
                  {(
                    [
                      { key: 'all', label: 'Todas', count: countsByStatus.all },
                      { key: 'submetida', label: 'Submetidas', count: countsByStatus.submetida },
                      { key: 'reenviada', label: 'Reenviadas', count: countsByStatus.reenviada },
                      { key: 'devolvida', label: 'Devolvidas', count: countsByStatus.devolvida },
                      { key: 'aprovada', label: 'Aprovadas', count: countsByStatus.aprovada },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.key}
                      type="button"
                      onClick={() => setWorkflowFilter(tab.key)}
                      className={`px-3 py-1 rounded-full text-[11px] font-semibold transition-all cursor-pointer tabular-nums ${
                        workflowFilter === tab.key
                          ? 'bg-white text-[var(--sigre-ink)] shadow-xs'
                          : 'text-[var(--sigre-muted)] hover:text-[var(--sigre-ink)]'
                      }`}
                    >
                      {tab.label} ({tab.count})
                    </button>
                  ))}
                </div>
              </div>

              {/* Atalhos rápidos por Turma */}
              {submittedTurmaCards.length > 0 && (
                <>
                  <div className="md:hidden">
                    <MobileFilterChips
                      chips={submittedTurmaCards.map((card) => ({
                        id: card.key,
                        label: card.regime56
                          ? `${card.classe}, ${card.turma} (${card.regime56 === 'MONODOCENCIA_ASSISTIDA' ? 'Assistida' : 'Regular'})`
                          : `${card.classe}, ${card.turma}`,
                        count: card.studentCount,
                      }))}
                      activeId={
                        isFifthOrSixthClass(selectedClasse) && activeRegimePedagogico
                          ? `${selectedClasse}::${selectedTurma}::${activeRegimePedagogico}`
                          : `${selectedClasse}::${selectedTurma}`
                      }
                      onChange={(key) => {
                        const matched = submittedTurmaCards.find((c) => c.key === key);
                        if (matched) {
                          setSelectedClasse(matched.classe);
                          setSelectedTurma(matched.turma);
                          setManualRegime56(matched.regime56 || null);
                        }
                      }}
                    />
                  </div>
                  <div className="hidden md:flex flex-wrap items-center gap-2">
                    {submittedTurmaCards.map((card) => {
                      const isSelected =
                        card.classe === selectedClasse &&
                        card.turma === selectedTurma &&
                        (!card.regime56 || card.regime56 === activeRegimePedagogico);
                      return (
                        <button
                          key={card.key}
                          type="button"
                          onClick={() => {
                            setSelectedClasse(card.classe);
                            setSelectedTurma(card.turma);
                            setManualRegime56(card.regime56 || null);
                          }}
                          className={`px-3.5 py-2 rounded-[18px] text-left transition-all cursor-pointer flex items-center gap-2.5 ${
                            isSelected
                              ? 'bg-[var(--sigre-accent)] text-white shadow-[0_6px_16px_-4px_rgba(224, 90, 79,0.28)]'
                              : 'bg-[var(--sigre-bg)] hover:bg-[var(--sigre-border)] text-[var(--sigre-ink)]'
                          }`}
                        >
                          <div>
                            <div className="text-xs font-semibold leading-tight">
                              {card.classe}, {card.turma}
                              {card.regime56 && (
                                <span className={`ml-1.5 text-[10px] font-bold ${isSelected ? 'text-white/90' : 'text-[var(--sigre-muted)]'}`}>
                                 , {card.regime56 === 'MONODOCENCIA_ASSISTIDA' ? 'Assistida' : 'Regular'}
                                </span>
                              )}
                            </div>
                            <div
                              className={`text-[11px] leading-tight mt-0.5 ${
                                isSelected ? 'text-white/90' : 'text-[var(--sigre-muted)]'
                              }`}
                            >
                              {card.teachers.length}{' '}
                              {card.teachers.length === 1 ? 'Prof.' : 'Profs.'}, {card.studentCount} alunos
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </>
              )}

              {/* Lista de Mini-Pautas com Aprovar / Devolver / Reabrir */}
              {filteredReviewItems.length === 0 ? (
                <div className="rounded-[16px] md:rounded-[20px] bg-[var(--sigre-bg)] md:bg-[var(--sigre-bg)] px-4 py-3 text-[13px] md:text-xs text-[var(--sigre-muted)] md:text-[var(--sigre-muted)]">
                  Sem mini-pautas neste filtro.
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {safeArray(filteredReviewItems).map((item) => {
                    const { record: mp, trimestre: trim, workflow: wf, estado, versao } = item;
                    const meta = getWorkflowStatusMeta(estado);
                    const itemKey = `${mp.id}::${trim}`;
                    const histOpen = expandedHistoryId === itemKey;
                    const canApproveOrReturn =
                      canManagePautasWorkflow &&
                      (estado === 'submetida' || estado === 'reenviada');
                    const canReopen = canManagePautasWorkflow && estado === 'aprovada';

                    return (
                      <div
                        key={itemKey}
                        className="rounded-[16px] md:rounded-[20px] bg-[var(--sigre-bg)] p-4 space-y-2.5"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-[15px] md:text-xs sm:text-sm font-bold text-[var(--sigre-ink)] md:text-[var(--sigre-ink)] truncate">
                                {mp.disciplina}
                              </span>
                              <StatusPill variant={meta.tone === 'danger' || meta.tone === 'warning' ? 'coral' : 'neutral'}>
                                {estado === 'reenviada' ? `${meta.label} v${versao}` : meta.label}
                              </StatusPill>
                            </div>
                            <p className="text-[12px] md:text-[11px] text-[var(--sigre-muted)] md:text-[var(--sigre-muted)] mt-0.5">
                              {normalizeClasseName(mp.classe)}, {normalizeTurmaName(mp.turma)}
                              {(() => {
                                const mpReg56 = inferRecordRegime56(mp);
                                return mpReg56 ? `, ${getRegimePedagogicoShortLabel(mpReg56)}` : '';
                              })()}{' '}
                              — {trim}º Trimestre, Prof. {mp.teacherName}
                            </p>
                          </div>

                          <button
                            type="button"
                            onClick={() => {
                              const nextC = normalizeClasseName(mp.classe);
                              setSelectedClasse(nextC);
                              setSelectedTurma(normalizeTurmaName(mp.turma));
                              setManualRegime56(inferRecordRegime56(mp) || null);
                              setSelectedDisciplinaFilter(mp.disciplina);
                              setSelectedPeriodo(trim);
                            }}
                            className="min-h-[36px] md:min-h-0 md:h-7 px-3.5 md:px-3 rounded-full bg-white hover:bg-[var(--sigre-bg)] text-[var(--sigre-ink)] md:text-[var(--sigre-ink)] border border-[var(--sigre-border)] md:border-0 md:ring-1 md:ring-[var(--sigre-border)] text-[12.5px] md:text-[11px] font-semibold cursor-pointer shrink-0"
                          >
                            Ver
                          </button>
                        </div>

                        {wf?.ultimaRespostaProfessor && estado === 'reenviada' && (
                          <div className="rounded-[12px] bg-[var(--sigre-bg)] md:bg-white px-3 py-2 text-[12px] md:text-[11px] text-[var(--sigre-ink)] md:text-[var(--sigre-ink-secondary)] md:ring-1 md:ring-[var(--sigre-border)]">
                            <strong className="text-[var(--sigre-ink)] md:text-[var(--sigre-ink)]">Correcção do docente:</strong>{' '}
                            {wf.ultimaRespostaProfessor}
                          </div>
                        )}

                        {wf?.ultimoMotivoDevolucao && estado === 'devolvida' && (
                          <div className="rounded-[12px] bg-[var(--sigre-accent-soft)] md:bg-[var(--sigre-accent)]/[0.07] px-3 py-2 text-[12px] md:text-[11px] text-[var(--sigre-ink)] md:text-[var(--sigre-ink)]">
                            <strong className="text-[var(--sigre-accent-hover)] md:text-[var(--sigre-accent)]">Motivo da devolução:</strong>{' '}
                            {wf.ultimoMotivoDevolucao}
                          </div>
                        )}

                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                          <div className="flex flex-wrap items-center gap-2 md:gap-1.5">
                            {canApproveOrReturn && (
                              <>
                                <ActionProgressButton
                                  type="button"
                                  isLoading={isTransitioningId === itemKey}
                                  label="Aprovar"
                                  loadingLabel="A aprovar..."
                                  icon="check"
                                  onClick={() => void handleApproveItem(mp, trim)}
                                  className="max-md:!h-10 max-md:!px-4 max-md:!text-[13px] max-md:bg-[var(--sigre-accent)] md:!h-8 md:!px-3.5 md:!text-[11px]"
                                />
                                <button
                                  type="button"
                                  onClick={() => {
                                    setActionModal({ mode: 'devolver', record: mp, trimestre: trim });
                                    setActionReason('');
                                    setActionFlaggedStudents([]);
                                    setActionError(null);
                                  }}
                                  className="min-h-[40px] md:min-h-0 md:h-8 px-4 md:px-3.5 rounded-full bg-white hover:bg-[var(--sigre-bg)] text-[var(--sigre-accent)] md:text-[var(--sigre-accent)] border border-[var(--sigre-accent)]/40 md:border-0 md:ring-1 md:ring-[var(--sigre-accent)]/30 text-[13px] md:text-[11px] font-semibold cursor-pointer"
                                >
                                  Devolver para correcção
                                </button>
                              </>
                            )}
                            {canReopen && (
                              <button
                                type="button"
                                onClick={() => {
                                  setActionModal({ mode: 'reabrir', record: mp, trimestre: trim });
                                  setActionReason('');
                                  setActionFlaggedStudents([]);
                                  setActionError(null);
                                }}
                                className="min-h-[40px] md:min-h-0 md:h-8 px-4 md:px-3.5 rounded-full bg-white hover:bg-[var(--sigre-bg)] text-[var(--sigre-ink)] md:text-[var(--sigre-ink-secondary)] border border-[var(--sigre-border)] md:border-0 md:ring-1 md:ring-[var(--sigre-border)] text-[13px] md:text-[11px] font-semibold cursor-pointer"
                              >
                                Reabrir
                              </button>
                            )}
                          </div>

                          {Array.isArray(wf?.historico) && wf.historico.length > 0 && (
                            <button
                              type="button"
                              onClick={() => setExpandedHistoryId(histOpen ? null : itemKey)}
                              className="min-h-[36px] md:min-h-0 text-[12px] md:text-[11px] font-semibold text-[var(--sigre-muted)] md:text-[var(--sigre-muted)] hover:text-[var(--sigre-ink)] md:hover:text-[var(--sigre-ink)] inline-flex items-center gap-1 cursor-pointer"
                            >
                              <SigreIcon name="history" size={14} />
                              <span>Histórico ({wf.historico.length})</span>
                            </button>
                          )}
                        </div>

                        {Array.isArray(wf?.historico) && wf.historico.length > 0 && (
                          <SmoothCollapse isOpen={histOpen}>
                            <div className="pt-2 border-t border-[var(--sigre-border)] md:border-[var(--sigre-border)] space-y-1.5">
                              {safeArray(wf.historico).slice(0, 6).map((h, idx) => (
                                <div key={idx} className="text-[12px] md:text-[11px] text-[var(--sigre-ink)] md:text-[var(--sigre-ink-secondary)] bg-[var(--sigre-bg)] md:bg-white rounded-[10px] px-2.5 py-1.5">
                                  <span className="font-bold text-[var(--sigre-ink)] md:text-[var(--sigre-ink)] capitalize">{h?.accao || ''}</span>{' '}
                                  por {h?.autorNome || 'Utilizador'} ({h?.autorCargo || 'SIGRE'}) em {formatWorkflowDateTime(h?.timestamp)}
                                  {h?.motivo ? ` — ${h.motivo}` : ''}
                                </div>
                              ))}
                            </div>
                          </SmoothCollapse>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          );
        })()}

        {!canManagePautasWorkflow && (
          <div className="print:hidden">
            <CargoReadOnlyBanner
              cargoLabel={pautaCargoLabel}
              sectionLabel="as mini-pautas e pautas finais (pode consultar e imprimir)"
            />
          </div>
        )}

        {/* SECTION 2: CONSULTA E EMISSÃO DE PAUTA */}
        <section className="bg-white rounded-[20px] md:rounded-[28px] border border-[var(--sigre-border)] md:border-0 md:shadow-[var(--shadow-soft-card)] md:ring-1 md:ring-[var(--sigre-ink)]/[0.04] p-4 sm:p-6 space-y-5 print:border-0 print:shadow-none print:ring-0 print:p-0">
          {/* Mobile Context Bar & Slideable Chips (< 768px) */}
          <div className="md:hidden print:hidden space-y-3 pb-4 border-b border-[var(--sigre-border)]">
            <div>
              <span className="block text-[11px] font-semibold uppercase tracking-wide text-[var(--sigre-muted)] mb-1.5">
                Classe
              </span>
              <MobileFilterChips
                chips={[...PAUTA_CLASS_OPTIONS]}
                activeId={
                  isFifthOrSixthClass(selectedClasse)
                    ? `${selectedClasse}::${activeRegimePedagogico || 'REGIME_REGULAR'}`
                    : selectedClasse
                }
                onChange={(rawKey) => {
                  const { classe, regime } = parsePautaClassKey(rawKey);
                  setSelectedClasse(classe);
                  setManualRegime56(regime);
                }}
              />
            </div>

            <div>
              <span className="block text-[11px] font-semibold uppercase tracking-wide text-[var(--sigre-muted)] mb-1.5">
                Turma
              </span>
              <MobileFilterChips
                chips={SCHOOL_TURMA_LETTERS.map((letter) => ({
                  id: `Turma ${letter}`,
                  label: `Turma ${letter}`,
                }))}
                activeId={selectedTurma}
                onChange={(turma) => {
                  setSelectedTurma(turma);
                  setManualRegime56(null);
                }}
              />
            </div>

            {isFifthOrSixthClass(selectedClasse) && (
              <div>
                <span className="block text-[11px] font-semibold uppercase tracking-wide text-[var(--sigre-muted)] mb-1.5">
                  Regime ({selectedClasse})
                </span>
                <MobileFilterChips
                  chips={[
                    { id: 'REGIME_REGULAR', label: 'Regime Regular (9 disc.)' },
                    { id: 'MONODOCENCIA_ASSISTIDA', label: 'Monodocência Assistida (7 disc.)' },
                  ]}
                  activeId={activeRegimePedagogico || 'REGIME_REGULAR'}
                  onChange={(id) => setManualRegime56(id as RegimePedagogico)}
                />
              </div>
            )}

            <div>
              <span className="block text-[11px] font-semibold uppercase tracking-wide text-[var(--sigre-muted)] mb-1.5">
                Disciplina
              </span>
              <MobileFilterChips
                chips={[
                  { id: 'TODAS', label: `Todas (${safeConsolidatedDisciplinas.length})` },
                  ...safeConsolidatedDisciplinas.map((disc) => ({ id: disc, label: disc })),
                ]}
                activeId={selectedDisciplinaFilter}
                onChange={setSelectedDisciplinaFilter}
              />
            </div>

            <div>
              <span className="block text-[11px] font-semibold uppercase tracking-wide text-[var(--sigre-muted)] mb-1.5">
                Período
              </span>
              <MobileFilterChips
                chips={[
                  { id: 'I', label: 'Iº Trimestre' },
                  { id: 'II', label: 'IIº Trimestre' },
                  { id: 'III', label: 'IIIº Trimestre' },
                  { id: 'FINAL', label: 'Pauta Final' },
                ]}
                activeId={selectedPeriodo}
                onChange={(id) => setSelectedPeriodo(id as 'I' | 'II' | 'III' | 'FINAL')}
              />
            </div>

            <div className="relative">
              <Search className="w-4 h-4 text-[var(--sigre-muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Pesquisar aluno por nome ou código..."
                className="w-full h-11 pl-10 pr-9 rounded-[12px] border border-[var(--sigre-border)] bg-[var(--sigre-surface)] text-[16px] text-[var(--sigre-ink)] placeholder:text-[var(--sigre-muted)] outline-none focus:border-2 focus:border-[var(--sigre-accent)]"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Limpar pesquisa"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--sigre-muted)] p-1 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            <div className="flex flex-col gap-2 pt-1">
              {canLaunchGrades && (
                <button
                  type="button"
                  onClick={() => setIsGradeLaunchOpen(true)}
                  className="w-full min-h-[48px] inline-flex items-center justify-center gap-2 bg-[var(--sigre-accent)] text-white text-[14.5px] font-semibold px-4 rounded-full cursor-pointer"
                >
                  <Edit3 className="w-4 h-4 shrink-0" />
                  <span>Lançar Notas</span>
                </button>
              )}
              <div className="grid grid-cols-1 gap-2">
                {canLaunchGrades && !isCurrentTurmaHomologated && (
                  <button
                    type="button"
                    disabled={isHomologating}
                    onClick={() => setIsHomologationReviewOpen(true)}
                    className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 text-[14px] font-semibold px-4 rounded-full cursor-pointer disabled:opacity-60 bg-[var(--sigre-surface)] text-[var(--sigre-ink)] border border-[var(--sigre-border)] hover:bg-[var(--sigre-bg)]"
                  >
                    <SigreIcon name="verified" size={18} className="text-[var(--sigre-accent)]" />
                    <span>{isHomologating ? 'A homologar...' : 'Homologar Pauta'}</span>
                  </button>
                )}
                {canLaunchGrades && isCurrentTurmaHomologated && (
                  <div className="flex flex-col gap-2">
                    <div className="w-full min-h-[40px] inline-flex items-center justify-center gap-2 px-4 rounded-full bg-[#1E2024] text-[#FFFFFF] text-[13px] font-semibold">
                      <SigreIcon name="verified" size={16} filled />
                      <span>Pauta Homologada</span>
                    </div>
                    <button
                      type="button"
                      disabled={isHomologating}
                      onClick={() => setIsReopenPautaModalOpen(true)}
                      className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 text-[13.5px] font-semibold px-4 rounded-full cursor-pointer disabled:opacity-60 bg-[var(--sigre-surface)] text-[var(--sigre-danger)] border border-[var(--sigre-danger)]/30 hover:bg-[var(--sigre-danger-soft)]"
                    >
                      <SigreIcon name="lock_open" size={16} />
                      <span>Reabrir Pauta</span>
                    </button>
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => handleGeneratePdf(selectedPeriodo)}
                  className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 bg-[var(--sigre-surface)] border border-[var(--sigre-border)] text-[var(--sigre-ink)] text-[14px] font-semibold px-4 rounded-full cursor-pointer"
                >
                  <FileDown className="w-4 h-4 text-[var(--sigre-accent)] shrink-0" />
                  <span>
                    Baixar{' '}
                    {selectedPeriodo === 'FINAL'
                      ? 'Pauta Final'
                      : isSingleDisciplineSelected
                      ? `Mini-Pauta (${selectedPeriodo}º Trim.)`
                      : `Pauta (${selectedPeriodo}º Trim.)`}{' '}
                    PDF
                  </span>
                </button>
              </div>
            </div>
          </div>

          {/* Barra Única de Filtros e Acção (Desktop >= 768px) */}
          <div className="hidden md:flex print:hidden flex-col lg:flex-row lg:items-end justify-between gap-4 pb-4 border-b border-[var(--sigre-border)]">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 flex-1">
              {/* Classe */}
              <div>
                <label htmlFor="director-pauta-select-classe" className="block text-[11.5px] font-semibold text-[var(--sigre-muted)] mb-1.5">
                  Classe
                </label>
                <select
                  id="director-pauta-select-classe"
                  value={
                    isFifthOrSixthClass(selectedClasse)
                      ? `${selectedClasse}::${activeRegimePedagogico || 'REGIME_REGULAR'}`
                      : selectedClasse
                  }
                  onChange={(e) => {
                    const { classe, regime } = parsePautaClassKey(e.target.value);
                    setSelectedClasse(classe);
                    setManualRegime56(regime);
                  }}
                  className="w-full bg-[var(--sigre-bg)] border-0 rounded-[14px] px-3 py-2.5 text-xs font-semibold text-[var(--sigre-ink)] focus:bg-white focus:ring-2 focus:ring-[var(--sigre-accent)]/25 outline-none cursor-pointer transition-colors"
                >
                  <optgroup label="Qualitativa — Anexo I (4 Níveis)">
                    <option value="Iniciação">Iniciação</option>
                    <option value="1ª Classe">1ª Classe</option>
                    <option value="2ª Classe">2ª Classe</option>
                    <option value="3ª Classe">3ª Classe</option>
                    <option value="4ª Classe">4ª Classe</option>
                  </optgroup>
                  <optgroup label="Ensino Primário — 5.ª e 6.ª Classes (Regime Geral, 9 disc.)">
                    <option value="5ª Classe::REGIME_REGULAR">5ª Classe — Regime Geral (9 disc.)</option>
                    <option value="6ª Classe::REGIME_REGULAR">6ª Classe — Regime Geral (9 disc.)</option>
                  </optgroup>
                  <optgroup label="Ensino Primário — 5.ª e 6.ª Classes (Monodocência Assistida, 7 disc.)">
                    <option value="5ª Classe::MONODOCENCIA_ASSISTIDA">5ª Classe — Monodocência Assistida (7 disc.)</option>
                    <option value="6ª Classe::MONODOCENCIA_ASSISTIDA">6ª Classe — Monodocência Assistida (7 disc.)</option>
                  </optgroup>
                  <optgroup label="PRAEER — Escala 0–10 Valores (Positiva ≥ 5)">
                    <option value="PRAEER Etapa 1">PRAEER Etapa 1</option>
                    <option value="PRAEER Etapa 2">PRAEER Etapa 2</option>
                    <option value="PRAEER Etapa 3">PRAEER Etapa 3</option>
                  </optgroup>
                  <optgroup label="Escala 0–20 Valores + Qualitativa (Anexo II)">
                    <option value="7ª Classe">7ª Classe</option>
                    <option value="8ª Classe">8ª Classe</option>
                    <option value="9ª Classe">9ª Classe</option>
                    <option value="10ª Classe">10ª Classe</option>
                    <option value="11ª Classe">11ª Classe</option>
                    <option value="12ª Classe">12ª Classe</option>
                    <option value="Módulo 1">Módulo 1</option>
                    <option value="Módulo 2">Módulo 2</option>
                    <option value="Módulo 3">Módulo 3</option>
                  </optgroup>
                </select>
              </div>

              {/* Turma */}
              <div>
                <span id="director-pauta-label-turma" className="block text-[11.5px] font-semibold text-[var(--sigre-muted)] mb-1.5">
                  Turma
                </span>
                <div
                  role="group"
                  aria-labelledby="director-pauta-label-turma"
                  className="flex items-center gap-1 bg-[var(--sigre-bg)] p-1 rounded-full"
                >
                  {SCHOOL_TURMA_LETTERS.map((letter) => {
                    const tName = `Turma ${letter}`;
                    const active = selectedTurma === tName;
                    return (
                      <button
                        key={letter}
                        type="button"
                        aria-pressed={active}
                        onClick={() => {
                          setSelectedTurma(tName);
                          setManualRegime56(null);
                        }}
                        className={`flex-1 py-1.5 rounded-full text-xs font-semibold transition-all cursor-pointer ${
                          active
                            ? 'bg-white text-[var(--sigre-ink)] shadow-[0_2px_8px_rgba(35,37,41,0.06)]'
                            : 'text-[var(--sigre-muted)] hover:text-[var(--sigre-ink)]'
                        }`}
                      >
                        {letter}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Disciplina */}
              <div>
                <label htmlFor="director-pauta-select-disciplina" className="block text-[11.5px] font-semibold text-[var(--sigre-muted)] mb-1.5">
                  Disciplina
                </label>
                <select
                  id="director-pauta-select-disciplina"
                  value={selectedDisciplinaFilter}
                  onChange={(e) => setSelectedDisciplinaFilter(e.target.value)}
                  className="w-full bg-[var(--sigre-bg)] border-0 rounded-[14px] px-3 py-2.5 text-xs font-semibold text-[var(--sigre-ink)] focus:bg-white focus:ring-2 focus:ring-[var(--sigre-accent)]/25 outline-none cursor-pointer transition-colors"
                >
                  <option value="TODAS">
                    Todas as Disciplinas ({safeConsolidatedDisciplinas.length})
                  </option>
                  {safeConsolidatedDisciplinas.map((disc) => (
                    <option key={disc} value={disc}>
                      {disc}
                    </option>
                  ))}
                </select>
              </div>

              {/* Período */}
              <div>
                <label htmlFor="director-pauta-select-periodo" className="block text-[11.5px] font-semibold text-[var(--sigre-muted)] mb-1.5">
                  Período
                </label>
                <select
                  id="director-pauta-select-periodo"
                  value={selectedPeriodo}
                  onChange={(e) =>
                    setSelectedPeriodo(e.target.value as 'I' | 'II' | 'III' | 'FINAL')
                  }
                  className="w-full bg-[var(--sigre-bg)] border-0 rounded-[14px] px-3 py-2.5 text-xs font-semibold text-[var(--sigre-ink)] focus:bg-white focus:ring-2 focus:ring-[var(--sigre-accent)]/25 outline-none cursor-pointer transition-colors"
                >
                  <option value="I">Iº Trimestre</option>
                  <option value="II">IIº Trimestre</option>
                  <option value="III">IIIº Trimestre</option>
                  <option value="FINAL">Pauta Final</option>
                </select>
              </div>

              {/* Pesquisar Aluno */}
              <div>
                <label htmlFor="director-pauta-search-aluno" className="block text-[11.5px] font-semibold text-[var(--sigre-muted)] mb-1.5">
                  Pesquisar Aluno
                </label>
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-[var(--sigre-muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="director-pauta-search-aluno"
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Nome ou código..."
                    className="w-full pl-9 pr-7 py-2.5 bg-[var(--sigre-bg)] rounded-[14px] border-0 text-xs text-[var(--sigre-ink)] placeholder:text-[var(--sigre-muted)] outline-none focus:bg-white focus:ring-2 focus:ring-[var(--sigre-accent)]/25 transition-colors"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      aria-label="Limpar pesquisa de aluno"
                      title="Limpar pesquisa"
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--sigre-muted)] hover:text-[var(--sigre-ink)] p-0.5 rounded-full cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Acções da Turma: Lançar Notas + Exportar PDF */}
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 w-full lg:w-auto shrink-0">
              {canLaunchGrades && (
                <button
                  id="btn-lancar-notas-pauta-ativa"
                  type="button"
                  onClick={() => setIsGradeLaunchOpen(true)}
                  className="w-full sm:w-auto min-h-[42px] inline-flex items-center justify-center gap-2 bg-[var(--sigre-accent)] hover:brightness-95 text-white text-xs font-semibold px-4 py-2.5 rounded-full transition-all cursor-pointer whitespace-nowrap"
                >
                  <Edit3 className="w-4 h-4 shrink-0" />
                  <span>Lançar Notas</span>
                </button>
              )}
              {canLaunchGrades && !isCurrentTurmaHomologated && (
                <button
                  id="btn-homologar-pauta-final"
                  type="button"
                  disabled={isHomologating}
                  onClick={() => setIsHomologationReviewOpen(true)}
                  className="w-full sm:w-auto min-h-[42px] inline-flex items-center justify-center gap-2 text-xs font-semibold px-4 py-2.5 rounded-full transition-colors cursor-pointer whitespace-nowrap disabled:opacity-60 bg-[var(--sigre-bg)] hover:bg-[var(--sigre-border)] text-[var(--sigre-ink)]"
                >
                  <SigreIcon name="verified" size={16} className="text-[var(--sigre-accent)]" />
                  <span>{isHomologating ? 'A homologar...' : 'Homologar Pauta'}</span>
                </button>
              )}
              {canLaunchGrades && isCurrentTurmaHomologated && (
                <div className="inline-flex items-center gap-2">
                  <StatusPill tone="success" icon="verified">
                    Pauta Homologada
                  </StatusPill>
                  <button
                    id="btn-reabrir-pauta-final"
                    type="button"
                    disabled={isHomologating}
                    onClick={() => setIsReopenPautaModalOpen(true)}
                    className="w-full sm:w-auto min-h-[42px] inline-flex items-center justify-center gap-1.5 text-xs font-semibold px-3.5 py-2.5 rounded-full transition-colors cursor-pointer whitespace-nowrap disabled:opacity-60 bg-[var(--sigre-surface)] border border-[var(--sigre-danger)]/30 text-[var(--sigre-danger)] hover:bg-[var(--sigre-danger-soft)]"
                  >
                    <SigreIcon name="lock_open" size={15} />
                    <span>Reabrir Pauta</span>
                  </button>
                </div>
              )}
              <button
                id="btn-gerar-pauta-final-director"
                type="button"
                onClick={() => handleGeneratePdf(selectedPeriodo)}
                className="w-full sm:w-auto min-h-[42px] inline-flex items-center justify-center gap-2 bg-[var(--sigre-accent)] hover:brightness-95 text-white text-xs font-semibold px-4 py-2.5 rounded-full transition-all cursor-pointer whitespace-nowrap"
              >
                <FileDown className="w-4 h-4 text-white shrink-0" />
                <span>
                  Baixar{' '}
                  {selectedPeriodo === 'FINAL'
                    ? 'Pauta Final'
                    : isSingleDisciplineSelected
                    ? `Mini-Pauta (${selectedPeriodo}º Trim.)`
                    : `Pauta (${selectedPeriodo}º Trim.)`}{' '}
                  PDF
                </span>
              </button>
            </div>
          </div>

          {/* Histórico Oficial da Pauta Final (Homologações e Motivos de Reabertura) */}
          {currentPautaFinalAuditHistory.length > 0 && (
            <section
              id="director-pauta-final-audit-history"
              aria-label="Histórico Oficial da Pauta Final"
              className="print:hidden rounded-[18px] bg-[var(--sigre-bg)] border border-[var(--sigre-border)] px-4 py-3 space-y-2"
            >
              <button
                type="button"
                onClick={() => setPautaFinalHistoryOpen((prev) => !prev)}
                aria-expanded={pautaFinalHistoryOpen}
                className="w-full flex items-center justify-between gap-2 text-left cursor-pointer"
              >
                <span className="inline-flex items-center gap-2 text-xs font-bold text-[var(--sigre-ink)]">
                  <SigreIcon name="history" size={16} className="text-[var(--sigre-accent)]" />
                  <span>
                    Histórico Oficial da Pauta Final ({currentPautaFinalAuditHistory.length})
                  </span>
                </span>
                <SigreIcon
                  name={pautaFinalHistoryOpen ? 'expand_less' : 'expand_more'}
                  size={18}
                  className="text-[var(--sigre-muted)]"
                />
              </button>
              <SmoothCollapse isOpen={pautaFinalHistoryOpen}>
                <div className="pt-2 border-t border-[var(--sigre-border)] space-y-2">
                  {currentPautaFinalAuditHistory.slice(0, 8).map((entry: any, idx: number) => (
                    <div
                      key={`${entry?.timestamp || idx}-${idx}`}
                      className="rounded-[12px] bg-[var(--sigre-surface)] border border-[var(--sigre-border)] px-3 py-2 text-xs space-y-0.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-1.5">
                        <span className="font-bold text-[var(--sigre-ink)] capitalize">
                          {entry?.accao === 'reaberta'
                            ? 'Pauta Reaberta'
                            : entry?.accao === 'aprovada'
                              ? 'Pauta Homologada'
                              : entry?.accao || 'Registo Oficial'}
                        </span>
                        <span className="text-[11px] font-medium text-[var(--sigre-muted)] tabular-nums">
                          {formatWorkflowDateTime(entry?.timestamp)}
                        </span>
                      </div>
                      <p className="text-[11.5px] text-[var(--sigre-ink-secondary)]">
                        {entry?.autorNome || 'Direcção Escolar'} ({entry?.autorCargo || 'SIGRE'})
                      </p>
                      {entry?.motivo && (
                        <p className="text-[11.5px] font-medium text-[var(--sigre-ink)] pt-0.5">
                          <span className="font-bold text-[var(--sigre-accent)]">Motivo:</span>{' '}
                          {entry.motivo}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              </SmoothCollapse>
            </section>
          )}

          {/* Indicadores numéricos compactos da turma + selector/badge de regime pedagógico para 5ª/6ª */}
          <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-[var(--sigre-muted)] tabular-nums">
            <div className="flex flex-wrap items-center gap-2">
              {isFifthOrSixthClass(selectedClasse) && activeRegimePedagogico && (
                <>
                  <StatusPill variant={activeRegimePedagogico === 'MONODOCENCIA_ASSISTIDA' ? 'coral' : 'neutral'}>
                    {selectedClasse}, {getRegimePedagogicoShortLabel(activeRegimePedagogico)} ({safeConsolidatedDisciplinas.length} disc.)
                  </StatusPill>
                  <div className="hidden md:inline-flex items-center gap-1 bg-[var(--sigre-bg)] p-0.5 rounded-full print:hidden">
                    <button
                      type="button"
                      onClick={() => setManualRegime56('REGIME_REGULAR')}
                      className={`px-2.5 py-1 rounded-full text-[11px] font-semibold transition-all cursor-pointer ${
                        activeRegimePedagogico === 'REGIME_REGULAR'
                          ? 'bg-white text-[var(--sigre-ink)] shadow-xs'
                          : 'text-[var(--sigre-muted)] hover:text-[var(--sigre-ink)]'
                      }`}
                    >
                      Regular (9)
                    </button>
                    <button
                      type="button"
                      onClick={() => setManualRegime56('MONODOCENCIA_ASSISTIDA')}
                      className={`px-2.5 py-1 rounded-full text-[11px] font-semibold transition-all cursor-pointer ${
                        activeRegimePedagogico === 'MONODOCENCIA_ASSISTIDA'
                          ? 'bg-[var(--sigre-accent)] text-white shadow-xs'
                          : 'text-[var(--sigre-muted)] hover:text-[var(--sigre-ink)]'
                      }`}
                    >
                      Monodocência Assistida (7){hasCoexistingRegimesForSelection ? ', Turma separada' : ''}
                    </button>
                  </div>
                </>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-3 ml-auto">
              <span>
                Alunos: <strong className="text-[var(--sigre-ink)]">{turmaMetrics.total}</strong>
              </span> <span>
                Positivas: <strong className="text-[var(--sigre-ink)]">{turmaMetrics.aprovados}</strong> ({turmaMetrics.taxaAprovacao}%)
              </span> <span>
                Negativas: <strong className="text-[var(--sigre-ink-secondary)]">{turmaMetrics.reprovados}</strong>
              </span> <span>
                Média: <strong className="text-[var(--sigre-ink)]">{turmaMetrics.mediaTurma}</strong>
              </span>
            </div>
          </div>

          {/* DOCUMENTO OFICIAL DO MINISTÉRIO DA EDUCAÇÃO (DESKTOP E IMPRESSÃO A4 INTACTOS) */}
          <div className="hidden md:block print:block border border-neutral-900 rounded-lg overflow-hidden bg-white">
            {/* Cabeçalho Oficial MED Angola */}
            <div className="p-4 sm:p-6 bg-white border-b border-neutral-900 space-y-3">
              <div className="text-center font-serif space-y-0.5">
                <div className="flex justify-center mb-2">
                  <img
                    src={emblemAngolaImg}
                    alt="Insígnia da República de Angola"
                    className="w-16 sm:w-20 h-auto max-h-20 object-contain mx-auto"
                  />
                </div>
                <div className="text-xs sm:text-sm font-bold uppercase tracking-widest text-black">
                  REPÚBLICA DE ANGOLA
                </div>
                <div className="text-[11px] font-normal uppercase text-neutral-800">
                  GOVERNO PROVINCIAL DE MALANJE
                </div>
                <div className="text-[11px] font-normal uppercase text-neutral-800">
                  ADMINISTRAÇÃO MUNICIPAL DE QUÊSSUA
                </div>
                <div className="text-[11px] font-normal uppercase text-neutral-800">
                  DIRECÇÃO MUNICIPAL DA EDUCAÇÃO
                </div>
                <div className="text-xs sm:text-sm font-bold uppercase text-black pt-0.5">
                  {(consolidated.schoolName || effectiveSchoolName || 'UNIDADE ESCOLAR').toUpperCase()}
                </div>
                <div className="pt-2">
                  <span className="inline-block border-y border-black px-6 py-1 text-xs sm:text-sm font-bold uppercase tracking-wider text-black">
                    {isSingleDisciplineSelected
                      ? selectedPeriodo === 'FINAL'
                        ? `PAUTA FINAL — ${selectedDisciplinaFilter.toUpperCase()}`
                        : `MINI-PAUTA DO ${selectedPeriodo}º TRIMESTRE`
                      : selectedPeriodo === 'FINAL'
                      ? 'PAUTA FINAL GERAL'
                      : `PAUTA TRIMESTRAL — ${selectedPeriodo}º TRIMESTRE`}
                  </span>
                </div>
              </div>

              {/* Quadro Estruturado de Identificação Oficial (Sem Escala e sem Professor) */}
              <div className="border border-neutral-900 text-[11px] font-serif text-black">
                <div className="grid grid-cols-2 sm:grid-cols-6 divide-y sm:divide-y-0 sm:divide-x divide-neutral-900">
                  <div className="px-2.5 py-1.5">
                    <span className="font-bold uppercase">Classe: </span>
                    <span>
                      {consolidated.classe}
                      {isFifthOrSixthClass(consolidated.classe) &&
                      consolidated.regimePedagogico === 'MONODOCENCIA_ASSISTIDA'
                        ? ' (Monodocência Assistida)'
                        : ''}
                    </span>
                  </div>
                  <div className="px-2.5 py-1.5">
                    <span className="font-bold uppercase">Turma: </span>
                    <span>{consolidated.turma.replace(/^Turma\s+/i, '')}</span>
                  </div>
                  <div className="px-2.5 py-1.5">
                    <span className="font-bold uppercase">Sala: </span>
                    <span>{consolidated.sala}</span>
                  </div>
                  <div className="px-2.5 py-1.5">
                    <span className="font-bold uppercase">Turno: </span>
                    <span>{consolidated.turno || 'Manhã'}</span>
                  </div>
                  <div className="px-2.5 py-1.5">
                    <span className="font-bold uppercase">Ano Lectivo: </span>
                    <span className="font-bold">{consolidated.anoLectivo}</span>
                  </div>
                  <div className="px-2.5 py-1.5">
                    <span className="font-bold uppercase">Disciplina: </span>
                    <span>
                      {isSingleDisciplineSelected ? selectedDisciplinaFilter : 'Todas as Disciplinas'}
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {/* Tabela Oficial Dinâmica (Escala Monocromática) */}
            <div className="overflow-x-auto">
              {isSingleDisciplineSelected && selectedPeriodo !== 'FINAL' ? (
                /* ============================================================================
                   CASO 1: UMA ÚNICA DISCIPLINA + UM ÚNICO TRIMESTRE (Iº, IIº ou IIIº)
                   ============================================================================ */
                <table className="w-full border-collapse text-xs tabular-nums">
                  <thead>
                    <tr className="bg-neutral-100 text-neutral-900 font-bold text-[11px] uppercase border-b border-neutral-300">
                      <th rowSpan={2} className="border border-neutral-300 px-3 py-2 text-center w-12">
                        N.º                       </th>
                      <th rowSpan={2} className="border border-neutral-300 px-3 py-2 text-center w-20">
                        Código
                      </th>
                      <th rowSpan={2} className="border border-neutral-300 px-4 py-2 text-left min-w-[220px]">
                        Nome Completo do Aluno
                      </th>
                      <th rowSpan={2} className="border border-neutral-300 px-2.5 py-2 text-center w-14">
                        Gén.
                      </th>
                      <th
                        colSpan={3}
                        className="border border-neutral-300 px-3 py-2 text-center bg-neutral-200/70 text-neutral-950"
                      >
                        {selectedDisciplinaFilter}
                      </th>
                      <th rowSpan={2} className="border border-neutral-300 px-4 py-2 text-center w-36 bg-neutral-100">
                        Observação
                      </th>
                    </tr>
                    <tr className="bg-neutral-50 text-neutral-800 font-bold text-[11px] uppercase border-b border-neutral-300">
                      <th className="border border-neutral-300 px-3 py-1.5 text-center">
                        MAC
                      </th>
                      <th className="border border-neutral-300 px-3 py-1.5 text-center">
                        {isNationalExamClass(selectedClasse) && selectedPeriodo === 'III' ? 'EN' : 'NPT'}
                      </th>
                      <th className="border border-neutral-300 px-3 py-1.5 text-center bg-neutral-200 text-neutral-950">
                        {isNationalExamClass(selectedClasse) && selectedPeriodo === 'III'
                          ? 'MFED'
                          : `MT${selectedPeriodo === 'I' ? '1' : selectedPeriodo === 'II' ? '2' : '3'}`}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredStudents.length === 0 ? (
                      Array.from({ length: 10 }, (_, idx) => (
                        <tr
                          key={`blank-single-trim-${idx}`}
                          className={idx % 2 === 1 ? 'bg-neutral-50/70' : 'bg-white'}
                        >
                          <td className="border border-neutral-300 px-3 py-2 text-center font-semibold text-neutral-400">
                            {idx + 1}
                          </td>
                          <td className="border border-neutral-300 px-3 py-2 text-center text-neutral-300">
                            —
                          </td>
                          <td className="border border-neutral-300 px-4 py-2 text-neutral-300 italic">
                            —
                          </td>
                          <td className="border border-neutral-300 px-2.5 py-2 text-center text-neutral-300">
                            —
                          </td>
                          <td className="border border-neutral-300 px-3 py-2 text-center text-neutral-300">
                            —
                          </td>
                          <td className="border border-neutral-300 px-3 py-2 text-center text-neutral-300">
                            —
                          </td>
                          <td className="border border-neutral-300 px-3 py-2 text-center bg-neutral-100/70 text-neutral-300">
                            —
                          </td>
                          <td className="border border-neutral-300 px-4 py-2 text-center text-neutral-300">
                            —
                          </td>
                        </tr>
                      ))
                    ) : (
                      paginatedStudents.map((stu, idx) => {
                        const d = stu.byDiscipline[selectedDisciplinaFilter];
                        if (!d) {
                          return (
                            <tr
                              key={stu.studentId}
                              className={idx % 2 === 1 ? 'bg-neutral-50/70' : 'bg-white'}
                            >
                              <td className="border border-neutral-300 px-3 py-2 text-center font-bold text-neutral-700">
                                {stu.numero}
                              </td>
                              <td className="border border-neutral-300 px-3 py-2 text-center font-semibold text-neutral-500">
                                {stu.codigo}
                              </td>
                              <td className="border border-neutral-300 px-4 py-2 font-bold text-neutral-900">
                                {stu.nomeCompleto}
                              </td>
                              <td className="border border-neutral-300 px-2.5 py-2 text-center font-bold text-neutral-600">
                                {stu.genero}
                              </td>
                              <td className="border border-neutral-300 px-3 py-2 text-center text-neutral-400">
                                —
                              </td>
                              <td className="border border-neutral-300 px-3 py-2 text-center text-neutral-400">
                                —
                              </td>
                              <td className="border border-neutral-300 px-3 py-2 text-center bg-neutral-100/70 text-neutral-400">
                                —
                              </td>
                              <td className="border border-neutral-300 px-4 py-2 text-center text-neutral-400">
                                —
                              </td>
                            </tr>
                          );
                        }

                        const trimData =
                          selectedPeriodo === 'I'
                            ? d.t1
                            : selectedPeriodo === 'II'
                            ? d.t2
                            : d.t3;
                        const isExamT3 = isNationalExamClass(selectedClasse) && selectedPeriodo === 'III';
                        const trimNt = isExamT3
                          ? (d.exameNacional ?? 0)
                          : (trimData.npt ?? trimData.nt ?? 0);
                        const primaryResult = isExamT3 ? (d.mfed ?? d.mfd ?? trimData.mt) : trimData.mt;

                        const scoreClass = (val: number) =>
                          val > 0 && !isPassingGradeForClass(val, selectedClasse)
                            ? 'text-red-700 font-bold'
                            : 'text-neutral-800 font-semibold';
                        const fmt = (val: number) =>
                          val <= 0 ? '—' : formatGradeForClass(val, selectedClasse, 'full');
                        const passTrim = primaryResult <= 0 || isPassingGradeForClass(primaryResult, selectedClasse);
                        const obsText = primaryResult <= 0 ? 'Em Avaliação' : passTrim ? 'Transita' : 'Não Transita';
                        const obsRed = isArt35NegativeMention(obsText);

                        return (
                          <tr
                            key={stu.studentId}
                            className={idx % 2 === 1 ? 'bg-neutral-50/70' : 'bg-white'}
                          >
                            <td className="border border-neutral-300 px-3 py-2 text-center font-bold text-neutral-700">
                              {stu.numero}
                            </td>
                            <td className="border border-neutral-300 px-3 py-2 text-center font-semibold text-neutral-500">
                              {stu.codigo}
                            </td>
                            <td className="border border-neutral-300 px-4 py-2 font-bold text-neutral-900">
                              {stu.nomeCompleto}
                            </td>
                            <td className="border border-neutral-300 px-2.5 py-2 text-center font-bold text-neutral-600">
                              {stu.genero}
                            </td>
                            <td className={`border border-neutral-300 px-3 py-2 text-center ${scoreClass(trimData.mac)}`}>
                              {fmt(trimData.mac)}
                            </td>
                            <td className={`border border-neutral-300 px-3 py-2 text-center ${scoreClass(trimNt)}`}>
                              {fmt(trimNt)}
                            </td>
                            <td className={`border border-neutral-300 px-3 py-2 text-center bg-neutral-100 font-bold ${scoreClass(primaryResult)}`}>
                              {fmt(primaryResult)}
                            </td>
                            <td className="border border-neutral-300 px-4 py-2 text-center">
                              <span
                                className={`inline-block px-2.5 py-0.5 rounded text-[11px] border ${
                                  obsRed
                                    ? 'bg-red-50/60 text-red-700 font-bold border-red-200'
                                    : 'bg-neutral-100 text-neutral-900 font-semibold border-neutral-300'
                                }`}
                              >
                                {obsText}
                              </span>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              ) : isSingleDisciplineSelected && selectedPeriodo === 'FINAL' ? (
                /* ============================================================================
                   CASO 2: UMA ÚNICA DISCIPLINA + PAUTA FINAL
                   ============================================================================ */
                <table className="w-full border-collapse text-xs tabular-nums">
                  <thead>
                    <tr className="bg-neutral-100 text-neutral-900 font-bold text-[11px] uppercase border-b border-neutral-300">
                      <th rowSpan={2} className="border border-neutral-300 px-2.5 py-2 text-center w-10">
                        N.º                       </th>
                      <th rowSpan={2} className="border border-neutral-300 px-3 py-2 text-left min-w-[200px]">
                        Nome Completo
                      </th>
                      <th rowSpan={2} className="border border-neutral-300 px-2 py-2 text-center w-12">
                        Gén.
                      </th>
                      <th colSpan={3} className="border border-neutral-300 px-2 py-1.5 text-center bg-neutral-200/60">
                        Iº Trimestre
                      </th>
                      <th colSpan={3} className="border border-neutral-300 px-2 py-1.5 text-center bg-neutral-200/60">
                        IIº Trimestre
                      </th>
                      <th colSpan={3} className="border border-neutral-300 px-2 py-1.5 text-center bg-neutral-200/60">
                        IIIº Trimestre
                      </th>
                      <th rowSpan={2} className="border border-neutral-300 px-2.5 py-2 text-center bg-neutral-200">
                        {isNationalExamClass(selectedClasse) ? 'MFED' : 'MFD'}
                      </th>
                      <th rowSpan={2} className="border border-neutral-300 px-3 py-2 text-center bg-neutral-100">
                        Observação
                      </th>
                    </tr>
                    <tr className="bg-neutral-50 text-neutral-800 font-bold text-[11px] uppercase border-b border-neutral-300">
                      <th className="border border-neutral-300 px-2 py-1 text-center">MAC</th>
                      <th className="border border-neutral-300 px-2 py-1 text-center">NPT</th>
                      <th className="border border-neutral-300 px-2 py-1 text-center bg-neutral-200/80">MT1</th>
                      <th className="border border-neutral-300 px-2 py-1 text-center">MAC</th>
                      <th className="border border-neutral-300 px-2 py-1 text-center">NPT</th>
                      <th className="border border-neutral-300 px-2 py-1 text-center bg-neutral-200/80">MT2</th>
                      <th className="border border-neutral-300 px-2 py-1 text-center">MAC</th>
                      <th className="border border-neutral-300 px-2 py-1 text-center">
                        {isNationalExamClass(selectedClasse) ? 'EN' : 'NPT'}
                      </th>
                      <th className="border border-neutral-300 px-2 py-1 text-center bg-neutral-200/80">MT3</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredStudents.length === 0 ? (
                      Array.from({ length: 10 }, (_, idx) => (
                        <tr
                          key={`blank-single-final-${idx}`}
                          className={idx % 2 === 1 ? 'bg-neutral-50/70' : 'bg-white'}
                        >
                          <td className="border border-neutral-300 px-2 py-1.5 text-center font-semibold text-neutral-400">
                            {idx + 1}
                          </td>
                          <td className="border border-neutral-300 px-3 py-1.5 text-neutral-300 italic">
                            —
                          </td>
                          <td className="border border-neutral-300 px-2 py-1.5 text-center text-neutral-300">
                            —
                          </td>
                          {Array.from({ length: 9 }, (__, cIdx) => (
                            <td
                              key={cIdx}
                              className="border border-neutral-300 px-2 py-1.5 text-center text-neutral-300"
                            >
                              —
                            </td>
                          ))}
                          <td className="border border-neutral-300 px-2.5 py-1.5 text-center bg-neutral-100/70 text-neutral-300">
                            —
                          </td>
                          <td className="border border-neutral-300 px-3 py-1.5 text-center text-neutral-300">
                            —
                          </td>
                        </tr>
                      ))
                    ) : (
                      paginatedStudents.map((stu, idx) => {
                        const d = stu.byDiscipline[selectedDisciplinaFilter];
                        if (!d) {
                          return (
                            <tr
                              key={stu.studentId}
                              className={idx % 2 === 1 ? 'bg-neutral-50/70' : 'bg-white'}
                            >
                              <td className="border border-neutral-300 px-2 py-1.5 text-center font-bold text-neutral-700">
                                {stu.numero}
                              </td>
                              <td className="border border-neutral-300 px-3 py-1.5 font-bold text-neutral-900">
                                {stu.nomeCompleto}
                              </td>
                              <td className="border border-neutral-300 px-2 py-1.5 text-center font-bold text-neutral-600">
                                {stu.genero}
                              </td>
                              {Array.from({ length: 9 }, (__, cIdx) => (
                                <td
                                  key={cIdx}
                                  className="border border-neutral-300 px-2 py-1.5 text-center text-neutral-400"
                                >
                                  —
                                </td>
                              ))}
                              <td className="border border-neutral-300 px-2.5 py-1.5 text-center bg-neutral-100/70 text-neutral-400">
                                —
                              </td>
                              <td className="border border-neutral-300 px-3 py-1.5 text-center text-neutral-400">
                                —
                              </td>
                            </tr>
                          );
                        }
                        const isExamFinal = isNationalExamClass(selectedClasse);
                        const scoreClass = (val: number) =>
                          val > 0 && !isPassingGradeForClass(val, selectedClasse)
                            ? 'text-red-700 font-bold'
                            : 'text-neutral-800 font-semibold';
                        const fmt = (val: number) =>
                          val <= 0 ? '—' : formatGradeForClass(val, selectedClasse, 'full');
                        const passDisc = d.mfd <= 0 || isPassingGradeForClass(d.mfd, selectedClasse);
                        const discObs = d.mfd <= 0 ? 'Em Avaliação' : passDisc ? 'Transita' : 'Não Transita';
                        const discObsRed = isArt35NegativeMention(discObs);
                        const t1Nt = d.t1.npt ?? d.t1.nt ?? 0;
                        const t2Nt = d.t2.npt ?? d.t2.nt ?? 0;
                        const t3Nt = isExamFinal ? (d.exameNacional ?? 0) : (d.t3.npt ?? d.t3.nt ?? 0);

                        return (
                          <tr
                            key={stu.studentId}
                            className={idx % 2 === 1 ? 'bg-neutral-50/70' : 'bg-white'}
                          >
                            <td className="border border-neutral-300 px-2 py-1.5 text-center font-bold text-neutral-700">
                              {stu.numero}
                            </td>
                            <td className="border border-neutral-300 px-3 py-1.5 font-bold text-neutral-900">
                              {stu.nomeCompleto}
                            </td>
                            <td className="border border-neutral-300 px-2 py-1.5 text-center font-bold text-neutral-600">
                              {stu.genero}
                            </td>
                            <td className={`border border-neutral-300 px-2 py-1.5 text-center ${scoreClass(d.t1.mac)}`}>
                              {fmt(d.t1.mac)}
                            </td>
                            <td className={`border border-neutral-300 px-2 py-1.5 text-center ${scoreClass(t1Nt)}`}>
                              {fmt(t1Nt)}
                            </td>
                            <td className={`border border-neutral-300 px-2 py-1.5 text-center bg-neutral-100 font-bold ${scoreClass(d.t1.mt)}`}>
                              {fmt(d.t1.mt)}
                            </td>

                            <td className={`border border-neutral-300 px-2 py-1.5 text-center ${scoreClass(d.t2.mac)}`}>
                              {fmt(d.t2.mac)}
                            </td>
                            <td className={`border border-neutral-300 px-2 py-1.5 text-center ${scoreClass(t2Nt)}`}>
                              {fmt(t2Nt)}
                            </td>
                            <td className={`border border-neutral-300 px-2 py-1.5 text-center bg-neutral-100 font-bold ${scoreClass(d.t2.mt)}`}>
                              {fmt(d.t2.mt)}
                            </td>

                            <td className={`border border-neutral-300 px-2 py-1.5 text-center ${scoreClass(d.t3.mac)}`}>
                              {fmt(d.t3.mac)}
                            </td>
                            <td className={`border border-neutral-300 px-2 py-1.5 text-center ${scoreClass(t3Nt)}`}>
                              {fmt(t3Nt)}
                            </td>
                            <td className={`border border-neutral-300 px-2 py-1.5 text-center bg-neutral-100 font-bold ${scoreClass(d.t3.mt)}`}>
                              {fmt(d.t3.mt)}
                            </td>

                            <td className={`border border-neutral-300 px-2.5 py-1.5 text-center bg-neutral-200/70 font-bold ${scoreClass(d.mfd)}`}>
                              {fmt(d.mfd)}
                            </td>
                            <td className="border border-neutral-300 px-3 py-1.5 text-center">
                              <span
                                className={`inline-block px-2 py-0.5 rounded text-[11px] border ${
                                  discObsRed
                                    ? 'bg-red-50/60 text-red-700 font-bold border-red-200'
                                    : 'bg-neutral-100 text-neutral-900 font-semibold border-neutral-300'
                                }`}
                              >
                                {discObs}
                              </span>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              ) : (
                /* ============================================================================
                   CASO 3 & 4: TODAS AS DISCIPLINAS (ESCALA MONOCROMÁTICA)
                   ============================================================================ */
                <table className="w-full border-collapse text-[11px] tabular-nums">
                  <thead>
                    <tr className="bg-neutral-100 text-neutral-900 font-bold uppercase">
                      <th rowSpan={2} className="border border-neutral-300 px-2 py-2 text-center w-9">
                        N.º                       </th>
                      <th rowSpan={2} className="border border-neutral-300 px-2 py-2 text-center w-14">
                        Código
                      </th>
                      <th rowSpan={2} className="border border-neutral-300 px-3 py-2 text-left min-w-[185px]">
                        Nome Completo do Aluno
                      </th>
                      <th rowSpan={2} className="border border-neutral-300 px-1.5 py-2 text-center w-10">
                        Gén.
                      </th>
                      {safeConsolidatedDisciplinas.map((disc) => (
                        <th
                          key={disc}
                          colSpan={selectedPeriodo === 'FINAL' ? 4 : 3}
                          className="border border-neutral-300 px-2 py-1.5 text-center bg-neutral-200/70 text-neutral-950"
                        >
                          {disc}
                        </th>
                      ))}
                      <th
                        rowSpan={2}
                        className="border border-neutral-300 px-2 py-2 text-center bg-neutral-200"
                      >
                        {selectedPeriodo === 'FINAL'
                          ? isQualScale
                            ? 'Avaliação Final'
                            : 'Média Final'
                          : isQualScale
                          ? `Aval. ${selectedPeriodo}º Trim.`
                          : `Média ${selectedPeriodo}º Trim.`}
                      </th>
                      <th
                        rowSpan={2}
                        className="border border-neutral-300 px-2.5 py-2 text-center bg-neutral-100 min-w-[95px]"
                      >
                        Observação
                      </th>
                    </tr>
                    <tr className="bg-neutral-50 text-neutral-700 font-bold text-[11px] uppercase">
                      {safeConsolidatedDisciplinas.map((disc) => {
                        const isExam = isNationalExamClass(selectedClasse);
                        const cols =
                          selectedPeriodo === 'FINAL'
                            ? ['MT1', 'MT2', 'MT3', isExam ? 'MFED' : 'MFD']
                            : isExam && selectedPeriodo === 'III'
                            ? ['MAC3', 'MT3', 'EN']
                            : [
                                'MAC',
                                'NPT',
                                `MT${selectedPeriodo === 'I' ? '1' : selectedPeriodo === 'II' ? '2' : '3'}`,
                              ];
                        return cols.map((c, i) => (
                          <th
                            key={`${disc}-${c}`}
                            className={`border border-neutral-300 px-1.5 py-1 text-center ${
                              i === cols.length - 1 ? 'bg-neutral-200/80 text-neutral-950' : ''
                            }`}
                          >
                            {c}
                          </th>
                        ));
                      })}
                    </tr>
                  </thead>
                  <tbody>
                    {filteredStudents.length === 0 ? (
                      Array.from({ length: 10 }, (_, idx) => (
                        <tr
                          key={`blank-all-disc-${idx}`}
                          className={idx % 2 === 1 ? 'bg-neutral-50/70' : 'bg-white'}
                        >
                          <td className="border border-neutral-300 px-2 py-1.5 text-center font-semibold text-neutral-400">
                            {idx + 1}
                          </td>
                          <td className="border border-neutral-300 px-2 py-1.5 text-center text-neutral-300">
                            —
                          </td>
                          <td className="border border-neutral-300 px-3 py-1.5 text-neutral-300 italic">
                            —
                          </td>
                          <td className="border border-neutral-300 px-1.5 py-1.5 text-center text-neutral-300">
                            —
                          </td>
                          {safeConsolidatedDisciplinas.map((disc) => {
                            const placeholders = selectedPeriodo === 'FINAL' ? [0, 1, 2, 3] : [0, 1, 2];
                            return placeholders.map((vIdx) => (
                              <td
                                key={`blank-${idx}-${disc}-${vIdx}`}
                                className={`border border-neutral-300 px-1.5 py-1.5 text-center text-neutral-300 ${
                                  vIdx === placeholders.length - 1 ? 'bg-neutral-100/70' : ''
                                }`}
                              >
                                —
                              </td>
                            ));
                          })}
                          <td className="border border-neutral-300 px-2 py-1.5 text-center bg-neutral-100/70 text-neutral-300">
                            —
                          </td>
                          <td className="border border-neutral-300 px-2.5 py-1.5 text-center text-neutral-300">
                            —
                          </td>
                        </tr>
                      ))
                    ) : (
                      paginatedStudents.map((stu, idx) => {
                        const overallVal =
                          selectedPeriodo === 'FINAL'
                            ? Number(stu?.mediaFinalGeral ?? 0)
                            : selectedPeriodo === 'I'
                            ? Number(stu?.mediaTrimestral?.t1?.mt ?? 0)
                            : selectedPeriodo === 'II'
                            ? Number(stu?.mediaTrimestral?.t2?.mt ?? 0)
                            : Number(stu?.mediaTrimestral?.t3?.mt ?? 0);

                        const transita = isPassingGradeForClass(overallVal, selectedClasse);

                        return (
                          <tr
                            key={stu.studentId}
                            className={idx % 2 === 1 ? 'bg-neutral-50/70' : 'bg-white'}
                          >
                            <td className="border border-neutral-300 px-2 py-1.5 text-center font-bold text-neutral-700">
                              {stu.numero}
                            </td>
                            <td className="border border-neutral-300 px-2 py-1.5 text-center font-semibold text-neutral-500">
                              {stu.codigo}
                            </td>
                            <td className="border border-neutral-300 px-3 py-1.5 font-bold text-neutral-900 whitespace-nowrap">
                              {stu.nomeCompleto}
                            </td>
                            <td className="border border-neutral-300 px-1.5 py-1.5 text-center font-bold text-neutral-600">
                              {stu.genero}
                            </td>

                            {safeConsolidatedDisciplinas.map((disc) => {
                              const d = stu?.byDiscipline?.[disc];
                              const placeholders = selectedPeriodo === 'FINAL' ? [0, 1, 2, 3] : [0, 1, 2];
                              if (!d) {
                                return placeholders.map((vIdx) => (
                                  <td
                                    key={`${stu.studentId}-${disc}-${vIdx}`}
                                    className={`border border-neutral-300 px-1.5 py-1.5 text-center text-neutral-400 ${
                                      vIdx === placeholders.length - 1 ? 'bg-neutral-100/70' : ''
                                    }`}
                                  >
                                    —
                                  </td>
                                ));
                              }

                              const tObj =
                                selectedPeriodo === 'I'
                                  ? d.t1
                                  : selectedPeriodo === 'II'
                                  ? d.t2
                                  : d.t3;

                              const vals =
                                selectedPeriodo === 'FINAL'
                                  ? [Number(d.t1?.mt ?? 0), Number(d.t2?.mt ?? 0), Number(d.t3?.mt ?? 0), Number(d.mfd ?? 0)]
                                  : isNationalExamClass(selectedClasse) && selectedPeriodo === 'III'
                                  ? [Number(tObj?.mac ?? 0), Number(tObj?.mt ?? 0), Number(d.exameNacional ?? 0)]
                                  : [Number(tObj?.mac ?? 0), Number(tObj?.npt ?? tObj?.nt ?? 0), Number(tObj?.mt ?? 0)];

                              return vals.map((v, vIdx) => {
                                const isNeg = v > 0 && !isPassingGradeForClass(v, selectedClasse);
                                const isLastCol = vIdx === vals.length - 1;
                                const explicitQual =
                                  isQualScale && selectedPeriodo !== 'FINAL' ? tObj.qualitativa : '';
                                const resolvedQual =
                                  isQualScale && v > 0
                                    ? explicitQual || numericToQualitativeLabel(v)
                                    : '';
                                return (
                                  <td
                                    key={`${stu.studentId}-${disc}-${vIdx}`}
                                    title={
                                      isQualScale && v > 0
                                        ? `${formatNumericScoreClean(v)}, ${resolvedQual}`
                                        : `${formatNumericScoreClean(v)}`
                                    }
                                    className={`border border-neutral-300 px-1.5 py-1.5 text-center ${
                                      isLastCol ? 'bg-neutral-100 font-bold' : ''
                                    } ${
                                      isNeg
                                        ? 'text-red-700 font-bold'
                                        : 'text-neutral-800 font-medium'
                                    }`}
                                  >
                                    {v <= 0
                                      ? '—'
                                      : isQualScale && isLastCol
                                      ? `${formatNumericScoreClean(v)} (${resolvedQual})`
                                      : formatNumericScoreClean(v)}
                                  </td>
                                );
                              });
                            })}

                            <td
                              className={`border border-neutral-300 px-2 py-1.5 text-center font-bold bg-neutral-200/60 whitespace-nowrap ${
                                overallVal > 0 && !isPassingGradeForClass(overallVal, selectedClasse)
                                  ? 'text-red-700'
                                  : 'text-neutral-950'
                              }`}
                            >
                              {overallVal <= 0
                                ? '—'
                                : isQualScale
                                ? `${formatNumericScoreClean(overallVal)}, ${numericToQualitativeLabel(overallVal)}`
                                : formatNumericScoreClean(overallVal)}
                            </td>
                            <td className="border border-neutral-300 px-2.5 py-1.5 text-center">
                              {(() => {
                                const finalObsLabel =
                                  selectedPeriodo === 'FINAL'
                                    ? stu.observacaoFinal
                                    : overallVal <= 0
                                    ? 'Em Avaliação'
                                    : transita
                                    ? 'Transita'
                                    : 'Não Transita';
                                const isObsRed = isArt35NegativeMention(finalObsLabel);
                                return (
                                  <span
                                    className={`inline-block px-2 py-0.5 rounded text-[11px] border ${
                                      isObsRed
                                        ? 'bg-red-50/60 text-red-700 font-bold border-red-200'
                                        : 'bg-neutral-100 text-neutral-900 font-semibold border-neutral-300'
                                    }`}
                                  >
                                    {finalObsLabel}
                                  </span>
                                );
                              })()}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              )}
            </div>

            {filteredStudents.length > PAUTA_PAGE_SIZE && (
              <div className="px-4 pb-4 bg-white">
                <PaginationControls
                  currentPage={pautaPage}
                  totalItems={filteredStudents.length}
                  pageSize={PAUTA_PAGE_SIZE}
                  onPageChange={setPautaPage}
                  itemLabel="alunos na pauta"
                />
              </div>
            )}

            {/* Rodapé Oficial de Assinaturas (Ministério da Educação — Dados Reais do Sistema) */}
            <div className="p-5 bg-white border-t border-neutral-900 grid grid-cols-1 sm:grid-cols-2 gap-6 text-center font-serif text-xs text-black">
              {isSingleDisciplineSelected && selectedPeriodo !== 'FINAL' ? (
                <>
                  <div>
                    <div className="font-bold uppercase text-black">
                      O(A) PROFESSOR(A)
                    </div>
                    <div
                      style={{
                        width: '215px',
                        maxWidth: '100%',
                        borderBottom: '1.5px solid #000000',
                        margin: '36px auto 6px auto',
                        height: '2px',
                      }}
                    />
                    <div className="text-[11px] font-bold text-black">
                      {activeResponsibleTeacher}
                    </div>
                  </div>
                  <div>
                    <div className="font-bold uppercase text-black">
                      O(A) SUBDIRECTOR(A) PEDAGÓGICO(A)
                    </div>
                    <div
                      style={{
                        width: '215px',
                        maxWidth: '100%',
                        borderBottom: '1.5px solid #000000',
                        margin: '36px auto 6px auto',
                        height: '2px',
                      }}
                    />
                    <div className="text-[11px] font-bold text-black">
                      {resolvedSubDirectorName}
                    </div>
                  </div>
                </>
              ) : (
                <>
                  <div>
                    <div className="font-bold uppercase text-black">
                      O(A) SUBDIRECTOR(A) PEDAGÓGICO(A)
                    </div>
                    <div
                      style={{
                        width: '215px',
                        maxWidth: '100%',
                        borderBottom: '1.5px solid #000000',
                        margin: '36px auto 6px auto',
                        height: '2px',
                      }}
                    />
                    <div className="text-[11px] font-bold text-black">
                      {resolvedSubDirectorName}
                    </div>
                  </div>
                  <div>
                    <div className="font-bold uppercase text-black">
                      O(A) DIRECTOR(A) DA ESCOLA
                    </div>
                    <div
                      style={{
                        width: '215px',
                        maxWidth: '100%',
                        borderBottom: '1.5px solid #000000',
                        margin: '36px auto 6px auto',
                        height: '2px',
                      }}
                    />
                    <div className="text-[11px] font-bold text-black">
                      {resolvedDirectorName}
                      {isCurrentTurmaHomologated ? ' (Homologado)' : ''}
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>

          {/* VISTA NATIVA MOBILE (< 768px) — CARTÕES DE PAUTA/MINI-PAUTA SOBRE FUNDO BRANCO */}
          <div className="md:hidden print:hidden space-y-3">
            <div className="rounded-[16px] border border-[var(--sigre-border)] bg-[var(--sigre-bg)] p-3.5 space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12px] font-bold uppercase tracking-wide text-[var(--sigre-ink)]">
                  {isSingleDisciplineSelected
                    ? selectedPeriodo === 'FINAL'
                      ? `Pauta Final — ${selectedDisciplinaFilter}`
                      : `Mini-Pauta (${selectedPeriodo}º Trim.) — ${selectedDisciplinaFilter}`
                    : selectedPeriodo === 'FINAL'
                    ? 'Pauta Final Geral'
                    : `Pauta Trimestral (${selectedPeriodo}º Trim.)`}
                </span>
                <span className="text-[11px] font-semibold text-[var(--sigre-muted)] tabular-nums">
                  {consolidated.anoLectivo}
                </span>
              </div>
              <p className="text-[12px] text-[var(--sigre-muted)]">
                {consolidated.classe}, {consolidated.turma}, {consolidated.sala || 'Sala por confirmar'}, Prof.: {activeResponsibleTeacher}
              </p>
            </div>

            {safeArray(paginatedStudents).length === 0 ? (
              <div className="rounded-[16px] border border-[var(--sigre-border)] bg-[var(--sigre-surface)] p-6 text-center space-y-1.5">
                <p className="text-[15px] font-semibold text-[var(--sigre-ink)]">
                  Nenhum aluno encontrado na pauta
                </p>
                <p className="text-[13px] text-[var(--sigre-muted)]">
                  {searchQuery
                    ? `Nenhum resultado para "${searchQuery}" em ${selectedClasse}, ${selectedTurma}.`
                    : `Ainda não existem alunos matriculados ou notas lançadas em ${selectedClasse}, ${selectedTurma}.`}
                </p>
              </div>
            ) : (
              safeArray(paginatedStudents).map((stu) => {
                const isExamT3 = isNationalExamClass(selectedClasse) && selectedPeriodo === 'III';
                const singleDiscData = isSingleDisciplineSelected
                  ? stu?.byDiscipline?.[selectedDisciplinaFilter]
                  : undefined;

                const singlePrimary = singleDiscData
                  ? selectedPeriodo === 'FINAL'
                    ? Number(singleDiscData.mfd ?? 0)
                    : isExamT3
                    ? Number(singleDiscData.mfed ?? singleDiscData.mfd ?? singleDiscData.t3?.mt ?? 0)
                    : Number(
                        (selectedPeriodo === 'I'
                          ? singleDiscData.t1?.mt
                          : selectedPeriodo === 'II'
                          ? singleDiscData.t2?.mt
                          : singleDiscData.t3?.mt) ?? 0
                      )
                  : 0;

                const overallVal =
                  selectedPeriodo === 'FINAL'
                    ? Number(stu?.mediaFinalGeral ?? 0)
                    : selectedPeriodo === 'I'
                    ? Number(stu?.mediaTrimestral?.t1?.mt ?? 0)
                    : selectedPeriodo === 'II'
                    ? Number(stu?.mediaTrimestral?.t2?.mt ?? 0)
                    : Number(stu?.mediaTrimestral?.t3?.mt ?? 0);

                const primaryMetric = isSingleDisciplineSelected ? singlePrimary : overallVal;
                const obsLabel = isSingleDisciplineSelected
                  ? primaryMetric <= 0
                    ? 'Em Avaliação'
                    : isPassingGradeForClass(primaryMetric, selectedClasse)
                    ? 'Transita'
                    : 'Não Transita'
                  : selectedPeriodo === 'FINAL'
                  ? stu?.observacaoFinal || 'Em Avaliação'
                  : overallVal <= 0
                  ? 'Em Avaliação'
                  : isPassingGradeForClass(overallVal, selectedClasse)
                  ? 'Transita'
                  : 'Não Transita';
                const isNeg = isArt35NegativeMention(obsLabel);

                return (
                  <div
                    key={stu.studentId}
                    className="rounded-[16px] border border-[var(--sigre-border)] bg-[var(--sigre-surface)] p-4 space-y-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <span className="text-[12px] font-mono font-bold text-[var(--sigre-muted)] mr-1.5">
                          #{stu.numero}
                        </span>
                        <span className="text-[15px] font-semibold text-[var(--sigre-ink)] break-words leading-snug">
                          {stu.nomeCompleto}
                        </span>
                        <p className="text-[12px] text-[var(--sigre-muted)] mt-0.5 tabular-nums">
                          {stu.codigo || '—'}, Gén. {stu.genero || '—'}
                        </p>
                      </div>
                      <div className="flex flex-col items-end gap-1 shrink-0">
                        <span
                          className={`text-[12.5px] font-bold px-2.5 py-1 rounded-full tabular-nums ${
                            primaryMetric <= 0
                              ? 'bg-[var(--sigre-bg)] text-[var(--sigre-muted)]'
                              : isNeg
                              ? 'bg-[var(--sigre-accent-soft)] text-[var(--sigre-accent-hover)]'
                              : 'bg-[var(--sigre-bg)] text-[var(--sigre-ink)]'
                          }`}
                        >
                          {primaryMetric <= 0
                            ? '—'
                            : isQualScale
                            ? `${formatNumericScoreClean(primaryMetric)}, ${numericToQualitativeSigla(primaryMetric)}`
                            : formatGradeForClass(primaryMetric, selectedClasse, 'full')}
                        </span>
                        <span
                          className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${
                            isNeg
                              ? 'bg-[var(--sigre-accent-soft)] text-[var(--sigre-accent-hover)]'
                              : 'bg-[var(--sigre-bg)] text-[var(--sigre-muted)]'
                          }`}
                        >
                          {obsLabel}
                        </span>
                      </div>
                    </div>

                    {isSingleDisciplineSelected ? (
                      selectedPeriodo !== 'FINAL' ? (
                        (() => {
                          const tObj =
                            selectedPeriodo === 'I'
                              ? singleDiscData?.t1
                              : selectedPeriodo === 'II'
                              ? singleDiscData?.t2
                              : singleDiscData?.t3;
                          const macVal = Number(tObj?.mac ?? 0);
                          const ntVal = isExamT3
                            ? Number(singleDiscData?.exameNacional ?? 0)
                            : Number(tObj?.npt ?? tObj?.nt ?? 0);
                          const mtVal = Number(tObj?.mt ?? 0);
                          return (
                            <div className="grid grid-cols-3 gap-2 text-center">
                              <div className="rounded-[12px] bg-[var(--sigre-bg)] border border-[var(--sigre-border)] py-2 px-1">
                                <span className="block text-[11px] font-semibold uppercase text-[var(--sigre-muted)]">MAC</span>
                                <span className="text-[14px] font-bold text-[var(--sigre-ink)] tabular-nums">
                                  {macVal <= 0 ? '—' : formatNumericScoreClean(macVal)}
                                </span>
                              </div>
                              <div className="rounded-[12px] bg-[var(--sigre-bg)] border border-[var(--sigre-border)] py-2 px-1">
                                <span className="block text-[11px] font-semibold uppercase text-[var(--sigre-muted)]">
                                  {isExamT3 ? 'EN' : 'NPT'}
                                </span>
                                <span className="text-[14px] font-bold text-[var(--sigre-ink)] tabular-nums">
                                  {ntVal <= 0 ? '—' : formatNumericScoreClean(ntVal)}
                                </span>
                              </div>
                              <div className="rounded-[12px] bg-[var(--sigre-bg)] border border-[var(--sigre-border)] py-2 px-1">
                                <span className="block text-[11px] font-semibold uppercase text-[var(--sigre-muted)]">
                                  {isExamT3 ? 'MFED' : `MT${selectedPeriodo === 'I' ? '1' : selectedPeriodo === 'II' ? '2' : '3'}`}
                                </span>
                                <span
                                  className={`text-[14px] font-bold tabular-nums ${
                                    primaryMetric > 0 && !isPassingGradeForClass(primaryMetric, selectedClasse)
                                      ? 'text-[var(--sigre-accent-hover)]'
                                      : 'text-[var(--sigre-ink)]'
                                  }`}
                                >
                                  {(isExamT3 ? primaryMetric : mtVal) <= 0
                                    ? '—'
                                    : formatNumericScoreClean(isExamT3 ? primaryMetric : mtVal)}
                                </span>
                              </div>
                            </div>
                          );
                        })()
                      ) : (
                        <div className="grid grid-cols-4 gap-2 text-center">
                          {[
                            { label: 'MT1', val: Number(singleDiscData?.t1?.mt ?? 0) },
                            { label: 'MT2', val: Number(singleDiscData?.t2?.mt ?? 0) },
                            { label: 'MT3', val: Number(singleDiscData?.t3?.mt ?? 0) },
                            { label: isNationalExamClass(selectedClasse) ? 'MFED' : 'MFD', val: Number(singleDiscData?.mfd ?? 0) },
                          ].map((cell) => (
                            <div
                              key={cell.label}
                              className="rounded-[12px] bg-[var(--sigre-bg)] py-2 px-1"
                            >
                              <span className="block text-[11px] font-semibold uppercase text-[var(--sigre-muted)]">
                                {cell.label}
                              </span>
                              <span
                                className={`text-[13px] font-bold tabular-nums ${
                                  cell.val > 0 && !isPassingGradeForClass(cell.val, selectedClasse)
                                    ? 'text-[var(--sigre-accent-hover)]'
                                    : 'text-[var(--sigre-ink)]'
                                }`}
                              >
                                {cell.val <= 0 ? '—' : formatNumericScoreClean(cell.val)}
                              </span>
                            </div>
                          ))}
                        </div>
                      )
                    ) : (
                      <div className="grid grid-cols-2 gap-2">
                        {safeConsolidatedDisciplinas.map((disc) => {
                          const d = stu?.byDiscipline?.[disc];
                          const val = !d
                            ? 0
                            : selectedPeriodo === 'FINAL'
                            ? Number(d.mfd ?? 0)
                            : selectedPeriodo === 'I'
                            ? Number(d.t1?.mt ?? 0)
                            : selectedPeriodo === 'II'
                            ? Number(d.t2?.mt ?? 0)
                            : Number(d.t3?.mt ?? 0);
                          const negVal = val > 0 && !isPassingGradeForClass(val, selectedClasse);
                          return (
                            <div
                              key={disc}
                              className={`flex items-center justify-between gap-2 rounded-[10px] px-2.5 py-2 border ${
                                negVal
                                  ? 'bg-[var(--sigre-accent-soft)]/60 border-[var(--sigre-accent)]/30'
                                  : 'bg-[var(--sigre-bg)] border-[var(--sigre-border)]'
                              }`}
                            >
                              <span className="text-[11.5px] font-medium text-[var(--sigre-ink)] truncate">
                                {disc}
                              </span>
                              <span
                                className={`text-[12.5px] font-bold tabular-nums shrink-0 ${
                                  negVal ? 'text-[var(--sigre-accent-hover)]' : 'text-[var(--sigre-ink)]'
                                }`}
                              >
                                {val <= 0 ? '—' : formatNumericScoreClean(val)}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {canLaunchGrades && (
                      <div className="pt-1 flex justify-end">
                        <button
                          type="button"
                          onClick={() => setIsGradeLaunchOpen(true)}
                          className="min-h-[40px] px-3.5 rounded-full border border-[var(--sigre-border)] bg-[var(--sigre-surface)] text-[12.5px] font-semibold text-[var(--sigre-ink)] inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Edit3 className="w-3.5 h-3.5 text-[var(--sigre-accent)]" />
                          <span>Lançar / Editar Notas</span>
                        </button>
                      </div>
                    )}
                  </div>
                );
              })
            )}

            {filteredStudents.length > PAUTA_PAGE_SIZE && (
              <div className="pt-2">
                <PaginationControls
                  currentPage={pautaPage}
                  totalItems={filteredStudents.length}
                  pageSize={PAUTA_PAGE_SIZE}
                  onPageChange={setPautaPage}
                  itemLabel="alunos na pauta"
                />
              </div>
            )}
          </div>

          {/* VISTA NATIVA MOBILE (< 768px) — CARTÕES DE PAUTA/MINI-PAUTA SOBRE FUNDO BRANCO */}
          <div className="md:hidden print:hidden space-y-3">
            <div className="rounded-[16px] border border-[var(--sigre-border)] bg-[var(--sigre-bg)] p-3.5 space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12px] font-bold uppercase tracking-wide text-[var(--sigre-ink)]">
                  {isSingleDisciplineSelected
                    ? selectedPeriodo === 'FINAL'
                      ? `Pauta Final — ${selectedDisciplinaFilter}`
                      : `Mini-Pauta (${selectedPeriodo}º Trim.) — ${selectedDisciplinaFilter}`
                    : selectedPeriodo === 'FINAL'
                    ? 'Pauta Final Geral'
                    : `Pauta Trimestral (${selectedPeriodo}º Trim.)`}
                </span>
                <span className="text-[11px] font-semibold text-[var(--sigre-muted)] tabular-nums">
                  {consolidated.anoLectivo}
                </span>
              </div>
              <p className="text-[12px] text-[var(--sigre-muted)]">
                {consolidated.classe}, {consolidated.turma}, {consolidated.sala || 'Sala por confirmar'}, Prof.: {activeResponsibleTeacher}
              </p>
            </div>

            {safeArray(paginatedStudents).length === 0 ? (
              <div className="rounded-[16px] border border-[var(--sigre-border)] bg-[var(--sigre-surface)] p-6 text-center space-y-1.5">
                <p className="text-[15px] font-semibold text-[var(--sigre-ink)]">
                  Nenhum aluno encontrado na pauta
                </p>
                <p className="text-[13px] text-[var(--sigre-muted)]">
                  {searchQuery
                    ? `Nenhum resultado para "${searchQuery}" em ${selectedClasse}, ${selectedTurma}.`
                    : `Ainda não existem alunos matriculados ou notas lançadas em ${selectedClasse}, ${selectedTurma}.`}
                </p>
              </div>
            ) : (
              safeArray(paginatedStudents).map((stu) => {
                const isExamT3 = isNationalExamClass(selectedClasse) && selectedPeriodo === 'III';
                const singleDiscData = isSingleDisciplineSelected
                  ? stu?.byDiscipline?.[selectedDisciplinaFilter]
                  : undefined;

                const singlePrimary = singleDiscData
                  ? selectedPeriodo === 'FINAL'
                    ? Number(singleDiscData.mfd ?? 0)
                    : isExamT3
                    ? Number(singleDiscData.mfed ?? singleDiscData.mfd ?? singleDiscData.t3?.mt ?? 0)
                    : Number(
                        (selectedPeriodo === 'I'
                          ? singleDiscData.t1?.mt
                          : selectedPeriodo === 'II'
                          ? singleDiscData.t2?.mt
                          : singleDiscData.t3?.mt) ?? 0
                      )
                  : 0;

                const overallVal =
                  selectedPeriodo === 'FINAL'
                    ? Number(stu?.mediaFinalGeral ?? 0)
                    : selectedPeriodo === 'I'
                    ? Number(stu?.mediaTrimestral?.t1?.mt ?? 0)
                    : selectedPeriodo === 'II'
                    ? Number(stu?.mediaTrimestral?.t2?.mt ?? 0)
                    : Number(stu?.mediaTrimestral?.t3?.mt ?? 0);

                const primaryMetric = isSingleDisciplineSelected ? singlePrimary : overallVal;
                const obsLabel = isSingleDisciplineSelected
                  ? primaryMetric <= 0
                    ? 'Em Avaliação'
                    : isPassingGradeForClass(primaryMetric, selectedClasse)
                    ? 'Transita'
                    : 'Não Transita'
                  : selectedPeriodo === 'FINAL'
                  ? stu?.observacaoFinal || 'Em Avaliação'
                  : overallVal <= 0
                  ? 'Em Avaliação'
                  : isPassingGradeForClass(overallVal, selectedClasse)
                  ? 'Transita'
                  : 'Não Transita';
                const isNeg = isArt35NegativeMention(obsLabel);

                return (
                  <div
                    key={stu.studentId}
                    className="rounded-[16px] border border-[var(--sigre-border)] bg-[var(--sigre-surface)] p-4 space-y-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <span className="text-[12px] font-mono font-bold text-[var(--sigre-muted)] mr-1.5">
                          #{stu.numero}
                        </span>
                        <span className="text-[15px] font-semibold text-[var(--sigre-ink)] break-words leading-snug">
                          {stu.nomeCompleto}
                        </span>
                        <p className="text-[12px] text-[var(--sigre-muted)] mt-0.5 tabular-nums">
                          {stu.codigo || '—'}, Gén. {stu.genero || '—'}
                        </p>
                      </div>
                      <div className="flex flex-col items-end gap-1 shrink-0">
                        <span
                          className={`text-[12.5px] font-bold px-2.5 py-1 rounded-full tabular-nums ${
                            primaryMetric <= 0
                              ? 'bg-[var(--sigre-bg)] text-[var(--sigre-muted)]'
                              : isNeg
                              ? 'bg-[var(--sigre-accent-soft)] text-[var(--sigre-accent-hover)]'
                              : 'bg-[var(--sigre-bg)] text-[var(--sigre-ink)]'
                          }`}
                        >
                          {primaryMetric <= 0
                            ? '—'
                            : isQualScale
                            ? `${formatNumericScoreClean(primaryMetric)}, ${numericToQualitativeSigla(primaryMetric)}`
                            : formatGradeForClass(primaryMetric, selectedClasse, 'full')}
                        </span>
                        <span
                          className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${
                            isNeg
                              ? 'bg-[var(--sigre-accent-soft)] text-[var(--sigre-accent-hover)]'
                              : 'bg-[var(--sigre-bg)] text-[var(--sigre-muted)]'
                          }`}
                        >
                          {obsLabel}
                        </span>
                      </div>
                    </div>

                    {isSingleDisciplineSelected ? (
                      selectedPeriodo !== 'FINAL' ? (
                        (() => {
                          const tObj =
                            selectedPeriodo === 'I'
                              ? singleDiscData?.t1
                              : selectedPeriodo === 'II'
                              ? singleDiscData?.t2
                              : singleDiscData?.t3;
                          const macVal = Number(tObj?.mac ?? 0);
                          const ntVal = isExamT3
                            ? Number(singleDiscData?.exameNacional ?? 0)
                            : Number(tObj?.npt ?? tObj?.nt ?? 0);
                          const mtVal = Number(tObj?.mt ?? 0);
                          return (
                            <div className="grid grid-cols-3 gap-2 text-center">
                              <div className="rounded-[12px] bg-[var(--sigre-bg)] border border-[var(--sigre-border)] py-2 px-1">
                                <span className="block text-[11px] font-semibold uppercase text-[var(--sigre-muted)]">MAC</span>
                                <span className="text-[14px] font-bold text-[var(--sigre-ink)] tabular-nums">
                                  {macVal <= 0 ? '—' : formatNumericScoreClean(macVal)}
                                </span>
                              </div>
                              <div className="rounded-[12px] bg-[var(--sigre-bg)] border border-[var(--sigre-border)] py-2 px-1">
                                <span className="block text-[11px] font-semibold uppercase text-[var(--sigre-muted)]">
                                  {isExamT3 ? 'EN' : 'NPT'}
                                </span>
                                <span className="text-[14px] font-bold text-[var(--sigre-ink)] tabular-nums">
                                  {ntVal <= 0 ? '—' : formatNumericScoreClean(ntVal)}
                                </span>
                              </div>
                              <div className="rounded-[12px] bg-[var(--sigre-bg)] border border-[var(--sigre-border)] py-2 px-1">
                                <span className="block text-[11px] font-semibold uppercase text-[var(--sigre-muted)]">
                                  {isExamT3 ? 'MFED' : `MT${selectedPeriodo === 'I' ? '1' : selectedPeriodo === 'II' ? '2' : '3'}`}
                                </span>
                                <span
                                  className={`text-[14px] font-bold tabular-nums ${
                                    primaryMetric > 0 && !isPassingGradeForClass(primaryMetric, selectedClasse)
                                      ? 'text-[var(--sigre-accent-hover)]'
                                      : 'text-[var(--sigre-ink)]'
                                  }`}
                                >
                                  {(isExamT3 ? primaryMetric : mtVal) <= 0
                                    ? '—'
                                    : formatNumericScoreClean(isExamT3 ? primaryMetric : mtVal)}
                                </span>
                              </div>
                            </div>
                          );
                        })()
                      ) : (
                        <div className="grid grid-cols-4 gap-2 text-center">
                          {[
                            { label: 'MT1', val: Number(singleDiscData?.t1?.mt ?? 0) },
                            { label: 'MT2', val: Number(singleDiscData?.t2?.mt ?? 0) },
                            { label: 'MT3', val: Number(singleDiscData?.t3?.mt ?? 0) },
                            { label: isNationalExamClass(selectedClasse) ? 'MFED' : 'MFD', val: Number(singleDiscData?.mfd ?? 0) },
                          ].map((cell) => (
                            <div
                              key={cell.label}
                              className="rounded-[12px] bg-[var(--sigre-bg)] py-2 px-1"
                            >
                              <span className="block text-[11px] font-semibold uppercase text-[var(--sigre-muted)]">
                                {cell.label}
                              </span>
                              <span
                                className={`text-[13px] font-bold tabular-nums ${
                                  cell.val > 0 && !isPassingGradeForClass(cell.val, selectedClasse)
                                    ? 'text-[var(--sigre-accent-hover)]'
                                    : 'text-[var(--sigre-ink)]'
                                }`}
                              >
                                {cell.val <= 0 ? '—' : formatNumericScoreClean(cell.val)}
                              </span>
                            </div>
                          ))}
                        </div>
                      )
                    ) : (
                      <div className="grid grid-cols-2 gap-2">
                        {safeConsolidatedDisciplinas.map((disc) => {
                          const d = stu?.byDiscipline?.[disc];
                          const val = !d
                            ? 0
                            : selectedPeriodo === 'FINAL'
                            ? Number(d.mfd ?? 0)
                            : selectedPeriodo === 'I'
                            ? Number(d.t1?.mt ?? 0)
                            : selectedPeriodo === 'II'
                            ? Number(d.t2?.mt ?? 0)
                            : Number(d.t3?.mt ?? 0);
                          const negVal = val > 0 && !isPassingGradeForClass(val, selectedClasse);
                          return (
                            <div
                              key={disc}
                              className={`flex items-center justify-between gap-2 rounded-[10px] px-2.5 py-2 border ${
                                negVal
                                  ? 'bg-[var(--sigre-accent-soft)]/60 border-[var(--sigre-accent)]/30'
                                  : 'bg-[var(--sigre-bg)] border-[var(--sigre-border)]'
                              }`}
                            >
                              <span className="text-[11.5px] font-medium text-[var(--sigre-ink)] truncate">
                                {disc}
                              </span>
                              <span
                                className={`text-[12.5px] font-bold tabular-nums shrink-0 ${
                                  negVal ? 'text-[var(--sigre-accent-hover)]' : 'text-[var(--sigre-ink)]'
                                }`}
                              >
                                {val <= 0 ? '—' : formatNumericScoreClean(val)}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {canLaunchGrades && (
                      <div className="pt-1 flex justify-end">
                        <button
                          type="button"
                          onClick={() => setIsGradeLaunchOpen(true)}
                          className="min-h-[40px] px-3.5 rounded-full border border-[var(--sigre-border)] bg-[var(--sigre-surface)] text-[12.5px] font-semibold text-[var(--sigre-ink)] inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Edit3 className="w-3.5 h-3.5 text-[var(--sigre-accent)]" />
                          <span>Lançar / Editar Notas</span>
                        </button>
                      </div>
                    )}
                  </div>
                );
              })
            )}

            {filteredStudents.length > PAUTA_PAGE_SIZE && (
              <div className="pt-2">
                <PaginationControls
                  currentPage={pautaPage}
                  totalItems={filteredStudents.length}
                  pageSize={PAUTA_PAGE_SIZE}
                  onPageChange={setPautaPage}
                  itemLabel="alunos na pauta"
                />
              </div>
            )}
          </div>
        </section>
      </div>

      <Suspense fallback={<ModalLoadingSkeleton label="A abrir lançamento de notas..." />}>
        {/* Modal de Lançamento de Notas da Turma Selecionada (Directores & Subdirectores) */}
        {isGradeLaunchOpen && canLaunchGrades && (
          <DirectorTurmaGradeLaunchModal
            isOpen={isGradeLaunchOpen}
            onClose={() => setIsGradeLaunchOpen(false)}
            classe={selectedClasse}
            turma={selectedTurma}
            sala={consolidated.sala || 'Sala 01'}
            turno={consolidated.turno || 'Manhã'}
            schoolName={effectiveSchoolName || schoolName || 'Unidade Escolar Municipal de Quêssua'}
            currentUser={currentUser}
            responsibleTeacherName={activeResponsibleTeacher}
            regimePedagogico={activeRegimePedagogico}
            onSaved={(msg) => {
              reloadMiniPautas();
              showQuickNotification(msg);
            }}
          />
        )}
      </Suspense>

      {/* Modal de Devolução / Reabertura de Mini-Pauta (Director & Subdirector) */}
      <ModalShell
        isOpen={Boolean(actionModal)}
        onClose={() => setActionModal(null)}
        size="sm"
        icon={actionModal?.mode === 'reabrir' ? 'lock_open' : 'undo'}
        title={
          actionModal?.mode === 'reabrir'
            ? 'Reabrir Mini-Pauta Aprovada'
            : 'Devolver para Correcção'
        }
        subtitle={
          actionModal
            ? `${actionModal.record.disciplina} — ${normalizeClasseName(actionModal.record.classe)} ${normalizeTurmaName(actionModal.record.turma)} (${actionModal.trimestre}º Trim.)`
            : undefined
        }
        footer={
          <div className="w-full flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2">
            <button
              type="button"
              onClick={() => setActionModal(null)}
              className="h-12 md:h-10 px-4 rounded-full bg-[var(--sigre-surface)] md:bg-[var(--sigre-bg)] border border-[var(--sigre-border)] md:border-0 hover:bg-[var(--sigre-bg)] md:hover:bg-[var(--sigre-border)] text-[14px] md:text-xs font-semibold text-[var(--sigre-ink)] md:text-[var(--sigre-ink-secondary)] cursor-pointer"
            >
              Cancelar
            </button>
            <ActionProgressButton
              type="button"
              isLoading={Boolean(isTransitioningId)}
              label={actionModal?.mode === 'reabrir' ? 'Reabrir' : 'Devolver ao docente'}
              loadingLabel="A enviar..."
              icon="send"
              className="max-md:w-full max-md:h-12 max-md:text-[14.5px] max-md:bg-[var(--sigre-accent)]"
              onClick={async () => {
                if (!actionModal) return;
                if (actionReason.trim().length < 4) {
                  setActionError('Indique o motivo obrigatório para esta acção.');
                  return;
                }
                setActionError(null);
                const key = `${actionModal.record.id}::${actionModal.trimestre}`;
                setIsTransitioningId(key);
                showGlobalSaveSpinner(
                  actionModal.mode === 'reabrir'
                    ? 'A reabrir mini-pauta...'
                    : 'A devolver mini-pauta...'
                );
                try {
                  const res = await transitionMiniPautaWorkflow({
                    record: actionModal.record,
                    trimestre: actionModal.trimestre,
                    action: actionModal.mode,
                    user: currentUser,
                    motivo: actionReason.trim(),
                    alunosComErro: actionFlaggedStudents,
                    schoolId: currentUser?.schoolId,
                  });
                  if (!res.ok) {
                    setActionError(res.error || 'Erro ao executar acção.');
                    return;
                  }
                  setWorkflowTick((v) => v + 1);
                  showGlobalSaveToast(
                    'success',
                    actionModal.mode === 'reabrir'
                      ? 'Mini-pauta reaberta e devolvida ao docente.'
                      : 'Mini-pauta devolvida para correcção e docente notificado.'
                  );
                  setActionModal(null);
                } finally {
                  setIsTransitioningId(null);
                  hideGlobalSaveSpinner();
                }
              }}
            />
          </div>
        }
      >
        {actionModal && (
          <div className="space-y-4">
            <div>
              <label
                htmlFor="mp-action-reason"
                className="block text-[13px] md:text-xs font-semibold text-[var(--sigre-ink)] md:text-[var(--sigre-ink-secondary)] mb-1.5"
              >
                Motivo obrigatório <span className="text-[var(--sigre-accent)] md:text-[var(--sigre-accent)]">*</span>
              </label>
              <textarea
                id="mp-action-reason"
                rows={3}
                value={actionReason}
                onChange={(e) => {
                  setActionReason(e.target.value);
                  setActionError(null);
                }}
                placeholder="Explique com clareza o que precisa ser corrigido pelo docente..."
                className="w-full p-3 min-h-[84px] rounded-[12px] md:rounded-[14px] bg-[var(--sigre-surface)] md:bg-[var(--sigre-bg)] border border-[var(--sigre-border)] md:border-0 text-[16px] md:text-xs text-[var(--sigre-ink)] md:text-[var(--sigre-ink)] focus:bg-white focus:outline-none focus:border-2 focus:border-[var(--sigre-accent)] md:focus:border-0 md:focus:ring-2 md:focus:ring-[var(--sigre-accent)]/30"
              />
              {actionError && (
                <p className="text-[12px] md:text-[11px] font-semibold text-[var(--sigre-accent-hover)] md:text-[var(--sigre-accent)] mt-1">{actionError}</p>
              )}
            </div>

            {actionModal.mode === 'devolver' && safeArray(actionModal.record?.rows).length > 0 && (
              <div className="space-y-2">
                <span className="block text-[13px] md:text-xs font-semibold text-[var(--sigre-ink)] md:text-[var(--sigre-ink-secondary)]">
                  Alunos com notas por rever (opcional)
                </span>
                <div className="max-h-40 overflow-y-auto space-y-1 rounded-[14px] bg-[var(--sigre-surface)] md:bg-[var(--sigre-bg)] p-2.5 border border-[var(--sigre-border)] md:border-0 md:ring-1 md:ring-[var(--sigre-border)]">
                  {safeArray(actionModal.record?.rows).map((row) => {
                    const rowName = safeTrim(row?.nomeCompleto, 'Aluno');
                    const checked = actionFlaggedStudents.includes(rowName);
                    return (
                      <label
                        key={row?.studentId || rowName}
                        className="flex items-center gap-2.5 min-h-[40px] md:min-h-0 text-[14px] md:text-xs text-[var(--sigre-ink)] md:text-[var(--sigre-ink)] py-1 px-1.5 rounded-[8px] hover:bg-[var(--sigre-bg)] md:hover:bg-white cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setActionFlaggedStudents((prev) =>
                              prev.includes(rowName)
                                ? prev.filter((n) => n !== rowName)
                                : [...prev, rowName]
                            )
                          }
                          className="w-4 h-4 accent-[var(--sigre-accent)]"
                        />
                        <span className="truncate">{rowName}</span>
                      </label>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}
      </ModalShell>
      {/* Modal de Revisão de Homologação da Pauta Final (Fase 3) */}
      <ModalShell
        id="director-pauta-homologation-review-modal"
        isOpen={isHomologationReviewOpen}
        onClose={() => !isHomologating && setIsHomologationReviewOpen(false)}
        title="Revisão de Homologação Oficial"
        subtitle={`${selectedClasse} · ${selectedTurma}${
          activeRegimePedagogico ? ` (${getRegimePedagogicoShortLabel(activeRegimePedagogico)})` : ''
        } · ${selectedPeriodo === 'FINAL' ? 'Pauta Final Anual' : `${selectedPeriodo}º Trimestre`}`}
        icon={<SigreIcon name="workspace_premium" size={20} filled className="text-[var(--sigre-accent)]" />}
        maxWidthClass="max-w-xl"
        closeOnBackdrop={!isHomologating}
        closeOnEscape={!isHomologating}
        footer={
          <>
            <button
              type="button"
              disabled={isHomologating}
              onClick={() => setIsHomologationReviewOpen(false)}
              className="h-10 px-4 rounded-full bg-[var(--sigre-bg)] hover:bg-[var(--sigre-border)] text-xs font-semibold text-[var(--sigre-ink)] transition-colors cursor-pointer disabled:opacity-50"
            >
              Cancelar
            </button>
            <ActionProgressButton
              type="button"
              isLoading={isHomologating}
              label="Homologar e Selar Pauta"
              loadingLabel="A selar homologação..."
              icon="verified"
              onClick={executeConfirmHomologation}
            />
          </>
        }
      >
        <div className="space-y-4">
          <p className="text-[13.5px] text-[var(--sigre-ink-secondary)] leading-relaxed">
            Confirme a conferência de disciplinas e os resultados consolidados antes de assinar a homologação oficial desta turma no SIGRE.
          </p>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div className="rounded-[14px] bg-[var(--sigre-bg)] p-3">
              <p className="text-[11px] font-semibold text-[var(--sigre-muted)]">Alunos</p>
              <p className="mt-0.5 text-[18px] font-bold text-[var(--sigre-ink)] tabular-nums">
                {turmaMetrics.total}
              </p>
            </div>
            <div className="rounded-[14px] bg-[var(--sigre-bg)] p-3">
              <p className="text-[11px] font-semibold text-[var(--sigre-muted)]">Média Geral</p>
              <p className="mt-0.5 text-[18px] font-bold text-[var(--sigre-ink)] tabular-nums">
                {turmaMetrics.mediaTurma}
              </p>
            </div>
            <div className="rounded-[14px] bg-[var(--sigre-bg)] p-3">
              <p className="text-[11px] font-semibold text-[var(--sigre-muted)]">Aprovados</p>
              <p className="mt-0.5 text-[18px] font-bold text-[#1E2024] tabular-nums">
                {turmaMetrics.aprovados}
              </p>
            </div>
            <div className="rounded-[14px] bg-[var(--sigre-bg)] p-3">
              <p className="text-[11px] font-semibold text-[var(--sigre-muted)]">Reprovados</p>
              <p
                className={`mt-0.5 text-[18px] font-bold tabular-nums ${
                  turmaMetrics.reprovados > 0 ? 'text-[#E05A4F]' : 'text-[var(--sigre-muted)]'
                }`}
              >
                {turmaMetrics.reprovados}
              </p>
            </div>
          </div>

          <div className="rounded-[16px] bg-[var(--sigre-bg)] p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[12px] font-bold text-[var(--sigre-ink)]">
                Conferência de Disciplinas Obrigatórias
              </p>
              <StatusPill tone={homologationDisciplineAudit.allReady ? 'success' : 'warning'}>
                {homologationDisciplineAudit.ready.length}/{homologationDisciplineAudit.required.length} com notas
              </StatusPill>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {homologationDisciplineAudit.required.map((disc) => {
                const isReady = homologationDisciplineAudit.ready.includes(disc);
                return (
                  <span
                    key={disc}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11.5px] font-semibold border ${
                      isReady
                        ? 'bg-[#1E2024] text-[#FFFFFF] border-[#1E2024]'
                        : 'bg-[#FFFFFF] text-[#383B42] border-[#E8E8ED]'
                    }`}
                  >
                    <SigreIcon name={isReady ? 'check_circle' : 'schedule'} size={13} filled={isReady} />
                    <span>{disc}</span>
                  </span>
                );
              })}
            </div>

            {homologationDisciplineAudit.missing.length > 0 && (
              <div className="rounded-[12px] bg-[#FDECEB] border border-[#E05A4F]/25 p-3 flex items-start gap-2 text-[12px] text-[#1E2024]">
                <SigreIcon name="warning" size={16} filled className="text-[#E05A4F] shrink-0 mt-0.5" />
                <span>
                  Faltam notas lançadas em{' '}
                  <strong>{homologationDisciplineAudit.missing.length} disciplina(s)</strong> (
                  {homologationDisciplineAudit.missing.slice(0, 4).join(', ')}
                  {homologationDisciplineAudit.missing.length > 4 ? '…' : ''}). Pode aguardar pelos docentes ou prosseguir com homologação parcial se justificado.
                </span>
              </div>
            )}
          </div>
        </div>
      </ModalShell>

      {/* Protecção de Reabertura de Pauta Homologada (Motivo Obrigatório + Auditoria wf.historico) */}
      <ConfirmDestructiveAction
        isOpen={isReopenPautaModalOpen}
        onClose={() => setIsReopenPautaModalOpen(false)}
        onConfirm={executeReopenHomologatedPauta}
        title={`Reabrir Pauta Homologada — ${selectedClasse} ${selectedTurma}`}
        description="Esta pauta já foi assinada e selada oficialmente pela Direcção. Reabri-la volta a permitir alterações nas notas e regista o motivo, o autor e a data/hora na linha temporal de auditoria."
        confirmLabel="Confirmar Reabertura"
        cancelLabel="Manter Homologada"
        busyLabel="A reabrir..."
        confirmIcon="lock_open"
        requireReason
        reasonLabel="Motivo oficial da reabertura"
        reasonPlaceholder="Ex.: Correcção de nota de exame de recurso ou revisão de reclamação"
        minReasonLength={6}
      />

      {/* Fingerprint Moment: Selo Oficial da Pauta Final Homologada */}
      {homologationSealData && (
        <InstitutionalSealModal
          isOpen={Boolean(homologationSealData)}
          onClose={() => setHomologationSealData(null)}
          modalId="director-pauta-homologated-seal-modal"
          badgeLabel="Pauta Final Homologada"
          variant="success"
          title={homologationSealData.title}
          subtitle={homologationSealData.subtitle}
          metrics={homologationSealData.metrics}
          signerName={
            `${currentUser?.firstName || ''} ${currentUser?.lastName || ''}`.trim() ||
            resolvedDirectorName ||
            'Director Escolar'
          }
          signerRole={pautaCargoLabel || 'Director(a) Escolar'}
          schoolName={effectiveSchoolName || schoolName || currentUser?.schoolName || 'Unidade Escolar'}
          timestampIso={homologationSealData.timestampIso}
          authenticityCode={homologationSealData.authenticityCode}
          auditNote="Homologação gravada na linha temporal oficial (wf.historico). Qualquer reabertura futura exige justificação escrita auditável."
          primaryAction={{
            label: 'Descarregar Pauta A4 Oficial',
            loadingLabel: 'A gerar Pauta A4...',
            icon: 'picture_as_pdf',
            onClick: async () => {
              setHomologationSealData(null);
              await handleGeneratePdf(selectedPeriodo);
            },
          }}
          secondaryAction={{
            label: 'Voltar às Turmas',
            icon: 'arrow_back',
            onClick: () => {
              setHomologationSealData(null);
              window.scrollTo({ top: 0, behavior: 'smooth' });
            },
          }}
        />
      )}
    </div>
  );
});
