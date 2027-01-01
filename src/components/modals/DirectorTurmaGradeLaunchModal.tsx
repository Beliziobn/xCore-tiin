import React, { useState, useMemo, useEffect } from 'react';
import {
  Save,
  CheckCircle2,
  Search,
  Users,
  ShieldCheck,
  Lock,
} from 'lucide-react';
import { ModalShell, ActionProgressButton, StatusPill } from '../ui/SigrePrimitives';
import { MobileFilterChips } from '../mobile-native/MobileFilterChips';
import type { UserAccount } from '../../types';
import {
  buildCanonicalMiniPautaId,
  calcMFD,
  calcMT,
  calcOfficialMFED,
  calcOfficialMT3ExamClass,
  canDirectorOrSubdirectorLaunchGrades,
  clampScoreForClass,
  consolidateTurmaPauta,
  formatNumericScoreClean,
  getAssignableDisciplinasForClass,
  getExistingMiniPautaRecord,
  getGradingScaleForClass,
  getStoredMiniPautas,
  getTurmaRosterAndTeacherInfo,
  isNationalExamClass,
  isPassingGradeForClass,
  isTwelfthGradeExamClass,
  restoreMiniPautaSnapshotAsync,
  saveTeacherMiniPautaAsync,
  type StudentMiniPautaRow,
} from '../../utils/miniPautaStorage';
import {
  getEvaluationRule,
  getRegimePedagogicoShortLabel,
  isFifthOrSixthClass,
  normalizeRegimePedagogico,
  QUALITATIVE_GRADES,
  suggestQualitativeFromScore,
  validateMiniPautaRows,
  type QualitativeGradeLabel,
  type RegimePedagogico,
} from '../../data/educationStructure';
import { resolveTurmaRegimePedagogico } from '../../services/schoolStructureService';
import { normalizeClasseName, normalizeTurmaName } from '../../utils/turmaStudentsService';
import { AuditLogger } from '../../services/auditLogger';
import {
  safeArray,
  safeTrim,
  sanitizeMiniPautaPayloadForSubmit,
} from '../../utils/gradeDataSanitizer';
import { showGlobalFeedback, showGlobalSaveToast } from '../ui/SaveFeedbackProvider';
import { areSameCanonicalSchool, isPlaceholderSchoolName } from '../../utils/schoolMatcher';

interface DirectorTurmaGradeLaunchModalProps {
  isOpen: boolean;
  onClose: () => void;
  classe: string;
  turma: string;
  sala?: string;
  turno?: 'Manhã' | 'Tarde' | 'Noite';
  schoolName: string;
  currentUser?: UserAccount | null;
  responsibleTeacherId?: string;
  responsibleTeacherName?: string;
  regimePedagogico?: RegimePedagogico;
  onSaved?: (message: string) => void;
}

interface TrimInputDraft {
  mac: number;
  nt: number;
  faltasInjustificadas: number;
  en?: number;
  qualitativa?: QualitativeGradeLabel | '';
  qualitativaManual?: boolean;
}

function resolveLeadershipRoleLabel(user?: UserAccount | null): string {
  if (!user) return 'Direcção Escolar';
  if (user.schoolRole === 'subdiretor_pedagogico') return 'Subdirector Pedagógico';
  if (user.schoolRole === 'subdiretor_administrativo') return 'Subdirector Administrativo';
  return user.cargoTitle || 'Director Geral';
}

export const DirectorTurmaGradeLaunchModal: React.FC<DirectorTurmaGradeLaunchModalProps> = ({
  isOpen,
  onClose,
  classe,
  turma,
  sala,
  turno,
  schoolName,
  currentUser,
  responsibleTeacherId,
  responsibleTeacherName,
  regimePedagogico,
  onSaved,
}) => {
  const normClasse = normalizeClasseName(classe || '4ª Classe');
  const normTurma = normalizeTurmaName(turma || 'Turma A');
  const is5Or6 = isFifthOrSixthClass(normClasse);

  const [selectedTrimestre, setSelectedTrimestre] = useState<'I' | 'II' | 'III'>('I');
  const [selectedDiscipline, setSelectedDiscipline] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState('');
  const [version, setVersion] = useState(0);
  const [drafts, setDrafts] = useState<Record<string, TrimInputDraft>>({});
  const [rawStrings, setRawStrings] = useState<Record<string, string>>({});
  const [saveNotice, setSaveNotice] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const activeRegimePedagogico = useMemo<RegimePedagogico | undefined>(() => {
    if (!is5Or6) return undefined;
    if (regimePedagogico) return normalizeRegimePedagogico(regimePedagogico, 'REGIME_REGULAR');
    return resolveTurmaRegimePedagogico({
      schoolId: currentUser?.schoolId,
      schoolName,
      classe: normClasse,
      turma: normTurma,
      fallback: 'REGIME_REGULAR',
    });
  }, [is5Or6, regimePedagogico, currentUser?.schoolId, schoolName, normClasse, normTurma, isOpen, version]);

  const canLaunch = canDirectorOrSubdirectorLaunchGrades(currentUser);
  const gradingScale = useMemo(() => getGradingScaleForClass(normClasse), [normClasse]);
  const examClassActive = useMemo(() => isNationalExamClass(normClasse), [normClasse]);
  const isExamThirdTrim = examClassActive && selectedTrimestre === 'III';
  const showQualCol = gradingScale.showQualitative && !isExamThirdTrim;
  const isTwelfth = useMemo(() => isTwelfthGradeExamClass(normClasse), [normClasse]);

  const { consolidated, rosterInfo, consolidationError } = useMemo(() => {
    if (!isOpen) return { consolidated: null, rosterInfo: null, consolidationError: null as string | null };
    try {
      const c = consolidateTurmaPauta(
        normClasse,
        normTurma,
        schoolName,
        undefined,
        currentUser?.schoolId,
        activeRegimePedagogico
      );
      const r = getTurmaRosterAndTeacherInfo(
        schoolName,
        normClasse,
        normTurma,
        undefined,
        currentUser?.schoolId,
        activeRegimePedagogico
      );
      return { consolidated: c, rosterInfo: r, consolidationError: null as string | null };
    } catch (err: any) {
      console.error('[DirectorTurmaGradeLaunchModal] Erro ao consolidar dados da turma:', err);
      return {
        consolidated: null,
        rosterInfo: null,
        consolidationError: err?.message || 'Erro ao carregar a lista de alunos e notas da turma.',
      };
    }
  }, [isOpen, normClasse, normTurma, schoolName, currentUser?.schoolId, activeRegimePedagogico, version]);

  useEffect(() => {
    setLoadError(consolidationError);
  }, [consolidationError]);

  const availableDisciplines = useMemo(() => {
    const base = safeArray<string>(getAssignableDisciplinasForClass(normClasse, activeRegimePedagogico));
    if (is5Or6 && activeRegimePedagogico) {
      return Array.from(new Set(base.filter((d) => safeTrim(d).length > 0)));
    }
    const fromPauta = safeArray<string>(consolidated?.disciplinas);
    return Array.from(new Set([...base, ...fromPauta].filter((d) => safeTrim(d).length > 0)));
  }, [normClasse, is5Or6, activeRegimePedagogico, consolidated]);

  useEffect(() => {
    if (!isOpen) return;
    setSearchQuery('');
    setSaveNotice(null);
    setSaveError(null);
    setDrafts({});
    setRawStrings({});
    if (availableDisciplines.length > 0) {
      setSelectedDiscipline((prev) =>
        prev && availableDisciplines.includes(prev) ? prev : availableDisciplines[0]
      );
    } else {
      setSelectedDiscipline('');
    }
  }, [isOpen, normClasse, normTurma, activeRegimePedagogico]);

  useEffect(() => {
    if (availableDisciplines.length > 0 && !availableDisciplines.includes(selectedDiscipline)) {
      setSelectedDiscipline(availableDisciplines[0]);
    }
  }, [availableDisciplines, selectedDiscipline]);

  const existingRecord = useMemo(() => {
    if (!isOpen || !selectedDiscipline) return undefined;
    return getExistingMiniPautaRecord(
      schoolName,
      normClasse,
      normTurma,
      selectedDiscipline,
      activeRegimePedagogico
    );
  }, [isOpen, schoolName, normClasse, normTurma, selectedDiscipline, activeRegimePedagogico, version]);

  const submittedDisciplinesMap = useMemo(() => {
    const map = new Map<string, ('I' | 'II' | 'III')[]>();
    if (!isOpen) return map;
    const all = safeArray(getStoredMiniPautas());
    const cleanTargetSchool = safeTrim(schoolName);
    const hasSchoolFilter = Boolean(cleanTargetSchool && !isPlaceholderSchoolName(cleanTargetSchool));
    for (const r of all) {
      if (!r) continue;
      if (hasSchoolFilter) {
        const recSchool = safeTrim(r.schoolName);
        if (
          recSchool &&
          !isPlaceholderSchoolName(recSchool) &&
          !areSameCanonicalSchool({ name: recSchool }, { name: cleanTargetSchool })
        ) {
          continue;
        }
      }
      if (
        normalizeClasseName(r.classe) === normClasse &&
        normalizeTurmaName(r.turma) === normTurma
      ) {
        if (is5Or6 && activeRegimePedagogico) {
          const recRegRaw = (r as any).regimePedagogico || (r as any).regime_pedagogico;
          const recNivel = (r as any).nivelEnsino;
          const recReg = recRegRaw
            ? normalizeRegimePedagogico(recRegRaw, 'REGIME_REGULAR')
            : recNivel === 'primario_monodocencia_assistida' || r.regimeClasse === 'monodocencia_coadjuvada'
              ? 'MONODOCENCIA_ASSISTIDA'
              : recNivel === 'primario_regular'
                ? 'REGIME_REGULAR'
                : undefined;
          if (recReg && recReg !== activeRegimePedagogico) continue;
        }
        map.set(safeTrim(r.disciplina), safeArray<'I' | 'II' | 'III'>(r.trimestresSubmetidos));
      }
    }
    return map;
  }, [isOpen, schoolName, normClasse, normTurma, is5Or6, activeRegimePedagogico, version]);

  const students = useMemo(() => safeArray(consolidated?.students), [consolidated?.students]);
  const filteredStudents = useMemo(() => {
    const q = safeTrim(searchQuery).toLowerCase();
    if (!q) return students;
    return students.filter(
      (s) =>
        safeTrim(s?.nomeCompleto).toLowerCase().includes(q) ||
        safeTrim(s?.codigo).toLowerCase().includes(q)
    );
  }, [students, searchQuery]);

  const hasMandatoryFilters = Boolean(
    safeTrim(normClasse) &&
      safeTrim(normTurma) &&
      safeTrim(selectedDiscipline) &&
      (selectedTrimestre === 'I' || selectedTrimestre === 'II' || selectedTrimestre === 'III')
  );

  // Estados explícitos e mutuamente exclusivos para o carregamento da grelha (abertura instantânea)
  const viewState: 'error' | 'incomplete_filters' | 'empty' | 'ready' = loadError
    ? 'error'
    : !hasMandatoryFilters
    ? 'incomplete_filters'
    : students.length === 0 || filteredStudents.length === 0
    ? 'empty'
    : 'ready';

  const draftKey = (studentId: string, trim: 'I' | 'II' | 'III') =>
    `${studentId}::${selectedDiscipline}::${trim}`;

  const getStudentTrimDraft = (
    studentId: string,
    trim: 'I' | 'II' | 'III'
  ): TrimInputDraft => {
    const key = draftKey(studentId, trim);
    if (drafts[key]) return drafts[key];
    const stu = students.find((s) => s?.studentId === studentId);
    const existingDisc = stu?.byDiscipline?.[selectedDiscipline];
    const tData =
      trim === 'I'
        ? existingDisc?.t1
        : trim === 'II'
        ? existingDisc?.t2
        : existingDisc?.t3;
    const savedMt = tData?.mt ?? 0;
    return {
      mac: tData?.mac ?? 0,
      nt: tData?.npt ?? tData?.nt ?? 0,
      faltasInjustificadas: tData?.faltasInjustificadas ?? 0,
      en: existingDisc?.exameNacional ?? 0,
      qualitativa:
        tData?.qualitativa ||
        (gradingScale.showQualitative && savedMt > 0
          ? suggestQualitativeFromScore(savedMt, 10)
          : ''),
      qualitativaManual: Boolean(tData?.qualitativaManual),
    };
  };

  const updateDraftField = (
    studentId: string,
    field: 'mac' | 'nt' | 'faltasInjustificadas' | 'en',
    value: number
  ) => {
    const key = draftKey(studentId, selectedTrimestre);
    const current = getStudentTrimDraft(studentId, selectedTrimestre);
    const clamped =
      field === 'faltasInjustificadas'
        ? Math.max(0, Math.min(99, Math.round(value || 0)))
        : clampScoreForClass(value || 0, normClasse);
    const nextMac = field === 'mac' ? clamped : current.mac;
    const nextNt = field === 'nt' ? clamped : current.nt;
    const nextMt = calcMT(nextMac, nextNt);
    setDrafts((prev) => ({
      ...prev,
      [key]: {
        ...current,
        [field]: clamped,
        ...(showQualCol && (field === 'mac' || field === 'nt') && !current.qualitativaManual
          ? { qualitativa: nextMt > 0 ? suggestQualitativeFromScore(nextMt, 10) : '' }
          : {}),
      },
    }));
  };

  const updateDraftQualitativa = (studentId: string, val: QualitativeGradeLabel | '') => {
    const key = draftKey(studentId, selectedTrimestre);
    const current = getStudentTrimDraft(studentId, selectedTrimestre);
    setDrafts((prev) => ({
      ...prev,
      [key]: {
        ...current,
        qualitativa: val,
        qualitativaManual: Boolean(val),
      },
    }));
  };

  const handleNumericInputChange = (
    studentId: string,
    field: 'mac' | 'nt' | 'en',
    rawVal: string
  ) => {
    const rawKey = `${draftKey(studentId, selectedTrimestre)}::${field}`;
    const cleaned = rawVal.replace(',', '.');
    setRawStrings((prev) => ({ ...prev, [rawKey]: cleaned }));
    if (cleaned.trim() === '') {
      updateDraftField(studentId, field, 0);
      return;
    }
    const parsed = parseFloat(cleaned);
    if (!Number.isNaN(parsed)) {
      updateDraftField(studentId, field, parsed);
    }
  };

  const getNumericDisplayValue = (
    studentId: string,
    field: 'mac' | 'nt' | 'en',
    numericVal: number
  ): string => {
    const rawKey = `${draftKey(studentId, selectedTrimestre)}::${field}`;
    if (rawKey in rawStrings) return rawStrings[rawKey];
    return numericVal > 0 ? String(numericVal) : '';
  };

  const evaluatedCount = useMemo(() => {
    return students.filter((stu) => {
      const d = getStudentTrimDraft(stu.studentId, selectedTrimestre);
      return d.mac > 0 || d.nt > 0 || (isExamThirdTrim && (d.en ?? 0) > 0);
    }).length;
  }, [students, drafts, selectedDiscipline, selectedTrimestre, isExamThirdTrim]);

  const handleSaveGrades = async () => {
    if (isSaving || !canLaunch || !selectedDiscipline || students.length === 0) return;
    setIsSaving(true);
    setSaveError(null);
    setSaveNotice(null);
    try {

    const leadershipName =
      `${currentUser?.firstName || ''} ${currentUser?.lastName || ''}`.trim() ||
      currentUser?.email ||
      'Direcção Escolar';
    const leadershipRole = resolveLeadershipRoleLabel(currentUser);

    const resolvedTeacherId =
      existingRecord?.teacherId ||
      responsibleTeacherId ||
      rosterInfo?.responsibleTeacherId ||
      currentUser?.id ||
      'dir-apoio';
    const resolvedTeacherName =
      existingRecord?.teacherName ||
      responsibleTeacherName ||
      rosterInfo?.responsibleTeacherName ||
      leadershipName;

    const effectiveSala = sala || rosterInfo?.sala || consolidated?.sala || 'Sala por confirmar';
    const effectiveTurno = turno || rosterInfo?.turno || consolidated?.turno || 'Manhã';

    const evalRule = getEvaluationRule({ classe: normClasse });
    const validationRows: Array<{
      studentName: string;
      scores: Array<{ label: string; value: number | null | undefined }>;
      qualitativa?: string | null;
      hasAnyNumericScore?: boolean;
    }> = [];

    const rows: StudentMiniPautaRow[] = students.map((stu, idx) => {
      const existingDisc = stu?.byDiscipline?.[selectedDiscipline];
      const t1In = getStudentTrimDraft(stu.studentId, 'I');
      const t2In = getStudentTrimDraft(stu.studentId, 'II');
      const t3In = getStudentTrimDraft(stu.studentId, 'III');

      const mt1 = calcMT(t1In.mac, t1In.nt);
      const mt2 = calcMT(t2In.mac, t2In.nt);
      const mt3 =
        examClassActive && t3In.nt <= 0
          ? calcOfficialMT3ExamClass(mt1, mt2, t3In.mac)
          : calcMT(t3In.mac, t3In.nt);

      const resolveTrimQual = (
        inp: TrimInputDraft,
        mtVal: number
      ): { qualitativa?: QualitativeGradeLabel | ''; qualitativaManual?: boolean } => {
        if (!gradingScale.showQualitative) return {};
        if (inp.qualitativaManual) {
          return { qualitativa: inp.qualitativa || '', qualitativaManual: true };
        }
        const resolved = inp.qualitativa || (mtVal > 0 ? suggestQualitativeFromScore(mtVal, 10) : '');
        return resolved ? { qualitativa: resolved, qualitativaManual: false } : {};
      };

      const q1 = resolveTrimQual(t1In, mt1);
      const q2 = resolveTrimQual(t2In, mt2);
      const q3 = resolveTrimQual(t3In, mt3);

      const activeIn =
        selectedTrimestre === 'I' ? t1In : selectedTrimestre === 'II' ? t2In : t3In;
      const activeQual =
        selectedTrimestre === 'I' ? q1.qualitativa : selectedTrimestre === 'II' ? q2.qualitativa : q3.qualitativa;
      const baseKey = draftKey(stu.studentId, selectedTrimestre);
      const rawMacStr = rawStrings[`${baseKey}::mac`];
      const rawNtStr = rawStrings[`${baseKey}::nt`];
      const rawEnStr = rawStrings[`${baseKey}::en`];

      validationRows.push({
        studentName: stu.nomeCompleto,
        scores: [
          {
            label: 'MAC',
            value:
              rawMacStr !== undefined && rawMacStr.trim() !== ''
                ? parseFloat(rawMacStr)
                : activeIn.mac,
          },
          isExamThirdTrim
            ? {
                label: 'EN',
                value:
                  rawEnStr !== undefined && rawEnStr.trim() !== ''
                    ? parseFloat(rawEnStr)
                    : activeIn.en ?? 0,
              }
            : {
                label: 'NPT',
                value:
                  rawNtStr !== undefined && rawNtStr.trim() !== ''
                    ? parseFloat(rawNtStr)
                    : activeIn.nt,
              },
        ],
        qualitativa: activeQual || '',
        hasAnyNumericScore: activeIn.mac > 0 || activeIn.nt > 0,
      });

      const submittedSet = Array.from(
        new Set<'I' | 'II' | 'III'>([
          ...(existingDisc?.trimestresSubmetidos || []),
          selectedTrimestre,
        ])
      );

      const enVal =
        selectedTrimestre === 'III' && examClassActive
          ? (t3In.en ?? 0) > 0
            ? t3In.en!
            : null
          : existingDisc?.exameNacional ?? null;

      const mfedVal =
        examClassActive && (enVal ?? 0) > 0
          ? calcOfficialMFED(mt3, enVal!, normClasse)
          : null;

      const mfd = mfedVal ?? calcMFD(mt1, mt2, mt3, submittedSet);
      const passed = isPassingGradeForClass(mfd, normClasse);

      return {
        studentId: stu.studentId,
        numero: idx + 1,
        codigo: stu.codigo || `SIGRE-${String(idx + 1).padStart(3, '0')}`,
        nomeCompleto: stu.nomeCompleto,
        genero: stu.genero,
        sala: stu.sala || effectiveSala,
        t1: {
          mac: t1In.mac,
          nt: t1In.nt,
          npt: t1In.nt,
          mt: mt1,
          faltasInjustificadas: t1In.faltasInjustificadas,
          ...q1,
        },
        t2: {
          mac: t2In.mac,
          nt: t2In.nt,
          npt: t2In.nt,
          mt: mt2,
          faltasInjustificadas: t2In.faltasInjustificadas,
          ...q2,
        },
        t3: {
          mac: t3In.mac,
          nt: t3In.nt,
          npt: t3In.nt,
          mt: mt3,
          faltasInjustificadas: t3In.faltasInjustificadas,
          ...q3,
        },
        exameNacional: enVal,
        mfed: mfedVal,
        mfd,
        observacao: mfd <= 0 ? 'Em Avaliação' : passed ? 'Transita' : 'Não Transita',
      };
    });

    const validationRes = validateMiniPautaRows(evalRule, validationRows, { isSubmitting: true });
    if (!validationRes.valid) {
      setSaveError(validationRes.errors.slice(0, 3).join(', '));
      return;
    }

    const isCoadjuvada = is5Or6
      ? activeRegimePedagogico === 'MONODOCENCIA_ASSISTIDA'
      : false;
    const isPluri =
      (is5Or6 && activeRegimePedagogico === 'REGIME_REGULAR') ||
      [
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
      ].includes(normClasse);

    const sanitizedPayload = sanitizeMiniPautaPayloadForSubmit(
      {
        id: buildCanonicalMiniPautaId(
          schoolName,
          normClasse,
          normTurma,
          selectedDiscipline,
          activeRegimePedagogico
        ),
        teacherId: resolvedTeacherId,
        teacherName: resolvedTeacherName,
        schoolName,
        classe: normClasse,
        turma: normTurma,
        sala: effectiveSala,
        turno: effectiveTurno,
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
        regimeClasse: isCoadjuvada ? 'monodocencia_coadjuvada' : isPluri ? 'pluridocente' : 'monodocente',
        disciplina: selectedDiscipline,
        escalaAvaliacao: gradingScale.escalaCodigo,
        trimestresSubmetidos: [selectedTrimestre],
        status: 'submetida',
        updatedAt: new Date().toISOString(),
        _updatedAt: Date.now(),
        launchedByLeadership: true,
        lastEditedByName: leadershipName,
        lastEditedByRole: leadershipRole,
        rows,
      },
      { maxNumeric: gradingScale.maxNumeric, requireAtLeastOneRow: true }
    );

    if (!sanitizedPayload.ok || !sanitizedPayload.sanitizedRecord) {
      const errMsg = sanitizedPayload.errors.join(', ') || 'Dados de notas inválidos antes do envio.';
      setSaveError(errMsg);
      showGlobalSaveToast('error', errMsg);
      return;
    }

    const previousRecordSnapshot = existingRecord
      ? JSON.parse(JSON.stringify(existingRecord))
      : null;

    const saveRes = await saveTeacherMiniPautaAsync(
      sanitizedPayload.sanitizedRecord,
      { activeTrimestre: selectedTrimestre }
    );

    if (!saveRes.ok) {
      console.warn('[DirectorTurmaGradeLaunchModal] Falha técnica ao gravar notas:', {
        code: saveRes.code,
        error: saveRes.error,
        details: saveRes.details,
      });
      const friendlyErr =
        'Não foi possível confirmar o envio para o servidor central agora, mas nenhuma nota foi perdida — tudo continua protegido no rascunho local desta turma.';
      setSaveError(friendlyErr);
      showGlobalFeedback({
        variant: 'error',
        title: 'Envio adiado — notas protegidas localmente',
        description: friendlyErr,
      });
      return;
    }

    const isOfflineOrQueued = Boolean(saveRes.offline || saveRes.queued);
    const savedId = saveRes.id || sanitizedPayload.sanitizedRecord.id;
    const savedCount = rows.length;
    const undoGradeSave = async () => {
      await restoreMiniPautaSnapshotAsync({
        previousRecord: previousRecordSnapshot,
        savedRecordId: savedId,
      });
      setVersion((v) => v + 1);
      showGlobalFeedback({
        variant: 'info',
        title: 'Alteração desfeita — notas anteriores restauradas.',
      });
    };

    try {
      AuditLogger.log({
        action: 'GRADE_SUBMIT',
        severity: 'INFO',
        actorId: currentUser?.id || 'dir-leadership',
        actorEmail: currentUser?.email,
        actorRole: leadershipRole,
        targetId: `${normClasse}::${normTurma}::${selectedDiscipline}`,
        targetType: 'GRADE',
        schoolId: schoolName,
        details: `Lançamento de notas pela Direcção (${leadershipRole}) — ${normClasse} ${normTurma}, ${selectedDiscipline} (${selectedTrimestre}º Trimestre)`,
        metadata: {
          launchedByLeadership: true,
          leadershipName,
          classe: normClasse,
          turma: normTurma,
          disciplina: selectedDiscipline,
          trimestre: selectedTrimestre,
          offline: isOfflineOrQueued,
        },
      });
    } catch {}

    setDrafts({});
    setRawStrings({});
    setVersion((v) => v + 1);

    if (isOfflineOrQueued) {
      const offlineDesc = `Sem ligação agora — ${savedCount} notas de ${selectedDiscipline} (${normClasse} ${normTurma}) estão protegidas neste dispositivo e subirão automaticamente assim que a rede voltar.`;
      setSaveNotice(`Guardado na Caderneta Offline · ${offlineDesc}`);
      showGlobalFeedback({
        variant: 'offline',
        title: 'Guardado na Caderneta Offline',
        description: offlineDesc,
        actionLabel: 'Desfazer',
        onAction: undoGradeSave,
      });
      onSaved?.('Guardado na Caderneta Offline');
      setTimeout(() => setSaveNotice(null), 5000);
      return;
    }

    const msg = `Notas do ${selectedTrimestre}º Trimestre (${selectedDiscipline}, ${normClasse} ${normTurma}) guardadas pela Direcção.`;
    setSaveNotice(msg);
    showGlobalFeedback({
      variant: 'success',
      title: `Notas de ${selectedDiscipline} guardadas`,
      description: `${savedCount} alunos actualizados (${normClasse} ${normTurma} · ${selectedTrimestre}º Trimestre).`,
      actionLabel: 'Desfazer',
      onAction: undoGradeSave,
    });
    onSaved?.(msg);
    setTimeout(() => setSaveNotice(null), 4000);
    } catch (err: any) {
      console.warn('[DirectorTurmaGradeLaunchModal] Erro inesperado ao gravar notas:', err);
      const friendlyErr =
        'Não foi possível confirmar o envio para o servidor central agora, mas nenhuma nota foi perdida — tudo continua protegido no rascunho local desta turma.';
      setSaveError(friendlyErr);
      showGlobalFeedback({
        variant: 'error',
        title: 'Envio interrompido — notas protegidas localmente',
        description: friendlyErr,
      });
    } finally {
      setIsSaving(false);
    }
  };

  const leadershipRoleLabel = resolveLeadershipRoleLabel(currentUser);
  const displayTeacherName =
    responsibleTeacherName || rosterInfo?.responsibleTeacherName || 'Sem docente atribuído';

  return (
    <ModalShell
      isOpen={isOpen}
      onClose={onClose}
      title={`Lançar Notas — ${normClasse} (${normTurma})`}
      subtitle={`${sala || rosterInfo?.sala || 'Sala por confirmar'}, ${turno || rosterInfo?.turno || 'Manhã'}, Prof.: ${displayTeacherName}`}
      icon={<ShieldCheck className="w-5 h-5" />}
      size="lg"
      headerRight={
        <div className="flex flex-wrap items-center justify-end gap-1.5">
          {is5Or6 && activeRegimePedagogico && (
            <StatusPill variant={activeRegimePedagogico === 'MONODOCENCIA_ASSISTIDA' ? 'coral' : 'neutral'}>
              {normClasse}, {getRegimePedagogicoShortLabel(activeRegimePedagogico)}
            </StatusPill>
          )}
          <StatusPill tone="neutral">{leadershipRoleLabel}</StatusPill>
        </div>
      }
      footer={
        canLaunch ? (
          <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-2.5 sm:gap-3 w-full">
            <span className="text-[12px] md:text-xs font-semibold text-[#5F6368] md:text-[#6E6E73] tabular-nums text-center sm:text-left">
              {evaluatedCount} / {students.length} alunos com nota
            </span>
            <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="h-12 md:h-10 px-4 rounded-full bg-[#FFFFFF] md:bg-[#F3F5F8] border border-[#C4C7C5] md:border-0 hover:bg-[#F8F9FA] md:hover:bg-[#E8E8ED] text-[14px] md:text-xs font-semibold text-[#1F1F1F] md:text-[#232529] transition-colors cursor-pointer"
              >
                Fechar
              </button>
              <ActionProgressButton
                type="button"
                onClick={() => void handleSaveGrades()}
                busy={isSaving}
                busyLabel="A gravar..."
                disabled={students.length === 0 || !selectedDiscipline}
                variant="primary"
                className="max-md:w-full max-md:h-12 max-md:text-[14.5px] max-md:bg-[#E05A4F]"
                icon={<Save className="w-4 h-4 md:w-3.5 md:h-3.5" />}
              >
                Guardar Notas ({selectedTrimestre}º Trim.)
              </ActionProgressButton>
            </div>
          </div>
        ) : undefined
      }
    >
      {!canLaunch ? (
        <div className="p-8 text-center space-y-2">
          <Lock className="w-8 h-8 text-[#6E6E73] mx-auto" />
          <p className="text-sm font-bold text-[#232529]">Acesso restrito</p>
          <p className="text-xs text-[#6E6E73]">
            Apenas Directores e Subdirectores podem lançar notas por turma.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {/* Mobile Context Chips + Search (< 768px) */}
          <div className="md:hidden space-y-3 bg-[#FFFFFF] p-3.5 rounded-[16px] border border-[#E1E3E8]">
            <div>
              <span className="block text-[11px] font-semibold uppercase tracking-wide text-[#5F6368] mb-1.5">
                Disciplina
              </span>
              <MobileFilterChips
                chips={safeArray<string>(availableDisciplines).map((disc) => {
                  const submittedTrims = safeArray<'I' | 'II' | 'III'>(submittedDisciplinesMap.get(disc));
                  const hasTrim = submittedTrims.includes(selectedTrimestre);
                  return {
                    id: disc,
                    label: disc,
                    icon: hasTrim ? <CheckCircle2 className="w-3.5 h-3.5 text-[#E05A4F]" /> : undefined,
                  };
                })}
                activeId={selectedDiscipline}
                onChange={setSelectedDiscipline}
              />
            </div>

            <div>
              <span className="block text-[11px] font-semibold uppercase tracking-wide text-[#5F6368] mb-1.5">
                Trimestre
              </span>
              <MobileFilterChips
                chips={(['I', 'II', 'III'] as const).map((trim) => {
                  const submitted = safeArray<'I' | 'II' | 'III'>(existingRecord?.trimestresSubmetidos).includes(trim);
                  return {
                    id: trim,
                    label: `${trim}º Trimestre`,
                    icon: submitted ? <CheckCircle2 className="w-3.5 h-3.5 text-[#E05A4F]" /> : undefined,
                  };
                })}
                activeId={selectedTrimestre}
                onChange={(id) => setSelectedTrimestre(id as 'I' | 'II' | 'III')}
              />
            </div>

            <div className="relative">
              <Search className="w-4 h-4 text-[#5F6368] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Pesquisar aluno por nome ou código..."
                className="w-full h-11 pl-10 pr-3.5 rounded-[12px] border border-[#C4C7C5] bg-[#FFFFFF] text-[16px] text-[#1F1F1F] placeholder:text-[#5F6368] outline-none focus:border-2 focus:border-[#E05A4F]"
              />
            </div>
          </div>

          {/* Desktop Scoped Controls Bar (Discipline + Trimester + Search) */}
          <div className="hidden md:grid p-4 bg-[#F8F9FA] rounded-[20px] ring-1 ring-[#E8E8ED] md:grid-cols-3 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-[#6E6E73] mb-1.5">
                Disciplina
              </label>
              <select
                value={selectedDiscipline}
                onChange={(e) => setSelectedDiscipline(e.target.value)}
                className="w-full h-10 px-3.5 rounded-[14px] ring-1 ring-[#E8E8ED] bg-white text-xs font-semibold text-[#232529] outline-none focus:ring-2 focus:ring-[#E05A4F] cursor-pointer"
              >
                {availableDisciplines.map((disc) => {
                  const submittedTrims = submittedDisciplinesMap.get(disc) || [];
                  const hasTrim = submittedTrims.includes(selectedTrimestre);
                  return (
                    <option key={disc} value={disc}>
                      {hasTrim ? `✓ ${disc}` : disc}
                    </option>
                  );
                })}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[#6E6E73] mb-1.5">
                Trimestre
              </label>
              <div className="grid grid-cols-3 gap-1.5 bg-[#F3F5F8] p-1 rounded-full">
                {(['I', 'II', 'III'] as const).map((trim) => {
                  const submitted = Boolean(existingRecord?.trimestresSubmetidos?.includes(trim));
                  const active = selectedTrimestre === trim;
                  return (
                    <button
                      key={trim}
                      type="button"
                      onClick={() => setSelectedTrimestre(trim)}
                      className={`h-8 rounded-full text-xs font-semibold transition-colors cursor-pointer flex items-center justify-center gap-1 ${
                        active
                          ? 'bg-[#E05A4F] text-white'
                          : 'text-[#383B42] hover:bg-white'
                      }`}
                    >
                      <span>{trim}º Trim</span>
                      {submitted && (
                        <CheckCircle2
                          className={`w-3 h-3 ${active ? 'text-white' : 'text-[#E05A4F]'}`}
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[#6E6E73] mb-1.5">
                Pesquisar Aluno
              </label>
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[#6E6E73] absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Nome ou código..."
                  className="w-full h-10 pl-9 pr-3.5 rounded-[14px] ring-1 ring-[#E8E8ED] bg-white text-xs text-[#232529] outline-none focus:ring-2 focus:ring-[#E05A4F]"
                />
              </div>
            </div>
          </div>

          {/* Compact Scale Indicator */}
          <div className="px-4 py-2.5 rounded-[14px] bg-[#F3F5F8] md:bg-[#F3F5F8] border border-[#E1E3E8] md:border-0 flex flex-wrap items-center justify-between gap-2 text-[11px] font-semibold text-[#5F6368] md:text-[#6E6E73]">
            <span>
              Escala: <strong className="text-[#1F1F1F] md:text-[#232529]">{gradingScale.badgeText}</strong>
            </span>
            <span className="tabular-nums font-mono text-[#1F1F1F] md:text-[#383B42]">
              {isExamThirdTrim
                ? `MT3 = (MT1 + MT2 + MAC3) ÷ 3, MFED = ${isTwelfth ? '50/50' : '60/40'}`
                : 'MT = (MAC + NPT) ÷ 2'}
            </span>
          </div>

          {saveNotice && (
            <div className="px-4 py-3 rounded-[16px] bg-[#F8F9FA] ring-1 ring-[#E8E8ED] text-xs font-semibold text-[#232529] flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-[#E05A4F] shrink-0" />
              <span>{saveNotice}</span>
            </div>
          )}

          {saveError && (
            <div
              role="alert"
              className="px-4 py-3 rounded-[16px] bg-[#E05A4F] text-white text-xs font-semibold flex items-center justify-between gap-2"
            >
              <span>{saveError}</span>
              <button
                type="button"
                onClick={() => setSaveError(null)}
                className="underline text-white/90 hover:text-white shrink-0 cursor-pointer"
              >
                Fechar
              </button>
            </div>
          )}

          {/* Estados explícitos e mutuamente exclusivos antes de renderizar a grelha */}
          {viewState === 'error' ? (
            <div className="py-10 px-6 text-center bg-[#F8F9FA] rounded-[20px] ring-1 ring-[#E05A4F]/30 space-y-3">
              <p className="text-sm font-bold text-[#232529]">Não foi possível carregar a grelha de notas</p>
              <p className="text-xs text-[#6E6E73]">{loadError}</p>
              <button
                type="button"
                onClick={() => {
                  setLoadError(null);
                  setVersion((v) => v + 1);
                }}
                className="h-9 px-4 rounded-full bg-[#E05A4F] text-white text-xs font-semibold cursor-pointer"
              >
                Tentar novamente
              </button>
            </div>
          ) : viewState === 'incomplete_filters' ? (
            <div className="py-10 px-6 text-center bg-[#F8F9FA] rounded-[20px] ring-1 ring-[#E8E8ED] space-y-1.5">
              <p className="text-sm font-bold text-[#232529]">Seleccione os filtros obrigatórios</p>
              <p className="text-xs text-[#6E6E73]">
                Confirme a Classe, Turma, Disciplina e Trimestre antes de lançar as notas.
              </p>
            </div>
          ) : viewState === 'empty' ? (
            <div className="py-10 text-center bg-[#F8F9FA] rounded-[20px] ring-1 ring-[#E8E8ED]">
              <Users className="w-8 h-8 text-[#6E6E73] mx-auto mb-2" />
              <p className="text-sm font-bold text-[#232529]">
                {students.length === 0
                  ? `Nenhum aluno encontrado para ${normClasse}, ${normTurma} (${selectedDiscipline})`
                  : `Nenhum aluno corresponde à pesquisa "${searchQuery}"`}
              </p>
            </div>
          ) : (
            <>
              {/* Desktop Table */}
              <div className="hidden md:block overflow-x-auto ring-1 ring-[#E8E8ED] rounded-[20px] bg-white">
                <table className="w-full border-collapse text-xs tabular-nums">
                  <thead>
                    <tr className="bg-[#F8F9FA] text-[#6E6E73] font-semibold text-[11px] border-b border-[#E8E8ED]">
                      <th className="px-3 py-3 text-center w-12">N.º</th>
                      <th className="px-3 py-3 text-left">Aluno</th>
                      <th className="px-2 py-3 text-center w-12">Gén.</th>
                      <th className="px-3 py-3 text-center w-28">MAC</th>
                      <th className="px-3 py-3 text-center w-28">
                        {isExamThirdTrim ? 'EN (Exame)' : 'NPT'}
                      </th>
                      <th className="px-2 py-3 text-center w-20">Faltas</th>
                      <th className="px-3 py-3 text-center w-24 bg-[#F3F5F8]">
                        {isExamThirdTrim ? 'MFED' : `MT${selectedTrimestre === 'I' ? '1' : selectedTrimestre === 'II' ? '2' : '3'}`}
                      </th>
                      {showQualCol && (
                        <th className="px-3 py-3 text-center w-36 bg-[#F8F9FA]">
                          Qualitativa
                        </th>
                      )}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E8E8ED]">
                    {filteredStudents.map((stu, idx) => {
                      const d = getStudentTrimDraft(stu.studentId, selectedTrimestre);
                      const t1 = getStudentTrimDraft(stu.studentId, 'I');
                      const t2 = getStudentTrimDraft(stu.studentId, 'II');
                      const mt = isExamThirdTrim
                        ? (d.en ?? 0) > 0
                          ? calcOfficialMFED(
                              calcOfficialMT3ExamClass(calcMT(t1.mac, t1.nt), calcMT(t2.mac, t2.nt), d.mac),
                              d.en!,
                              normClasse
                            )
                          : calcOfficialMT3ExamClass(calcMT(t1.mac, t1.nt), calcMT(t2.mac, t2.nt), d.mac)
                        : calcMT(d.mac, d.nt);
                      const isPass = mt <= 0 || isPassingGradeForClass(mt, normClasse);
                      const effectiveQual: QualitativeGradeLabel | '' = showQualCol
                        ? d.qualitativaManual
                          ? (d.qualitativa || '')
                          : d.qualitativa || (mt > 0 ? suggestQualitativeFromScore(mt, 10) : '')
                        : '';

                      return (
                        <tr
                          key={stu.studentId}
                          className={idx % 2 === 1 ? 'bg-[#F8F9FA]' : 'bg-white'}
                        >
                          <td className="px-3 py-2 text-center font-mono font-semibold text-[#6E6E73]">
                            {stu.numero}
                          </td>
                          <td className="px-3 py-2 font-semibold text-[#232529]">
                            {stu.nomeCompleto}
                          </td>
                          <td className="px-2 py-2 text-center font-semibold text-[#6E6E73]">
                            {stu.genero}
                          </td>
                          <td className="px-3 py-2 text-center">
                            <input
                              type="number"
                              min={gradingScale.min}
                              max={gradingScale.max}
                              step="0.5"
                              value={getNumericDisplayValue(stu.studentId, 'mac', d.mac)}
                              onChange={(e) =>
                                handleNumericInputChange(stu.studentId, 'mac', e.target.value)
                              }
                              placeholder="0"
                              className="w-20 h-8 px-2 text-center rounded-[10px] ring-1 ring-[#E8E8ED] bg-[#F3F5F8] focus:bg-white text-xs font-mono font-bold text-[#232529]"
                            />
                          </td>
                          <td className="px-3 py-2 text-center">
                            {isExamThirdTrim ? (
                              <input
                                type="number"
                                min={gradingScale.min}
                                max={gradingScale.max}
                                step="0.5"
                                value={getNumericDisplayValue(stu.studentId, 'en', d.en ?? 0)}
                                onChange={(e) =>
                                  handleNumericInputChange(stu.studentId, 'en', e.target.value)
                                }
                                placeholder="0"
                                className="w-20 h-8 px-2 text-center rounded-[10px] ring-1 ring-[#E8E8ED] bg-[#F3F5F8] focus:bg-white text-xs font-mono font-bold text-[#232529]"
                              />
                            ) : (
                              <input
                                type="number"
                                min={gradingScale.min}
                                max={gradingScale.max}
                                step="0.5"
                                value={getNumericDisplayValue(stu.studentId, 'nt', d.nt)}
                                onChange={(e) =>
                                  handleNumericInputChange(stu.studentId, 'nt', e.target.value)
                                }
                                placeholder="0"
                                className="w-20 h-8 px-2 text-center rounded-[10px] ring-1 ring-[#E8E8ED] bg-[#F3F5F8] focus:bg-white text-xs font-mono font-bold text-[#232529]"
                              />
                            )}
                          </td>
                          <td className="px-2 py-2 text-center">
                            <input
                              type="number"
                              min={0}
                              max={99}
                              value={d.faltasInjustificadas || ''}
                              onChange={(e) =>
                                updateDraftField(
                                  stu.studentId,
                                  'faltasInjustificadas',
                                  Number(e.target.value) || 0
                                )
                              }
                              placeholder="0"
                              className="w-14 h-8 px-1.5 text-center rounded-[10px] ring-1 ring-[#E8E8ED] bg-[#F3F5F8] focus:bg-white text-xs font-mono text-[#383B42]"
                            />
                          </td>
                          <td className="px-3 py-2 text-center bg-[#F8F9FA] font-bold">
                            <span
                              className={
                                mt <= 0
                                  ? 'text-[#6E6E73]'
                                  : isPass
                                  ? 'text-[#232529]'
                                  : 'text-[#E05A4F]'
                              }
                            >
                              {mt <= 0 ? '—' : formatNumericScoreClean(mt)}
                            </span>
                          </td>
                          {showQualCol && (
                            <td className="px-3 py-2 text-center bg-[#F8F9FA]">
                              <select
                                value={effectiveQual}
                                onChange={(e) =>
                                  updateDraftQualitativa(
                                    stu.studentId,
                                    e.target.value as QualitativeGradeLabel | ''
                                  )
                                }
                                className={`w-full h-8 px-2 rounded-[10px] ring-1 bg-white text-xs font-semibold ${
                                  effectiveQual === 'Insuficiente'
                                    ? 'ring-[#E05A4F]/40 text-[#E05A4F]'
                                    : 'ring-[#E8E8ED] text-[#232529]'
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
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Mobile Cards (Material Design 3 Light) */}
              <div className="md:hidden space-y-3">
                {safeArray(filteredStudents).map((stu) => {
                  const d = getStudentTrimDraft(stu.studentId, selectedTrimestre);
                  const t1 = getStudentTrimDraft(stu.studentId, 'I');
                  const t2 = getStudentTrimDraft(stu.studentId, 'II');
                  const mt = isExamThirdTrim
                    ? (d.en ?? 0) > 0
                      ? calcOfficialMFED(
                          calcOfficialMT3ExamClass(calcMT(t1.mac, t1.nt), calcMT(t2.mac, t2.nt), d.mac),
                          d.en!,
                          normClasse
                        )
                      : calcOfficialMT3ExamClass(calcMT(t1.mac, t1.nt), calcMT(t2.mac, t2.nt), d.mac)
                    : calcMT(d.mac, d.nt);
                  const isPass = mt <= 0 || isPassingGradeForClass(mt, normClasse);
                  const effectiveQual: QualitativeGradeLabel | '' = showQualCol
                    ? d.qualitativaManual
                      ? (d.qualitativa || '')
                      : d.qualitativa || (mt > 0 ? suggestQualitativeFromScore(mt, 10) : '')
                    : '';

                  return (
                    <div
                      key={stu.studentId}
                      className="p-4 rounded-[16px] border border-[#E1E3E8] bg-[#FFFFFF] space-y-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <span className="text-[12px] font-mono font-bold text-[#5F6368] mr-1.5">
                            #{stu.numero}
                          </span>
                          <span className="text-[15px] font-semibold text-[#1F1F1F] break-words leading-snug">
                            {stu.nomeCompleto}
                          </span>
                          <p className="text-[12px] text-[#5F6368] mt-0.5 tabular-nums">
                            {stu.codigo || '—'}, Gén. {stu.genero || '—'}
                          </p>
                        </div>
                        <div className="flex flex-col items-end gap-1 shrink-0">
                          <span
                            className={`text-[13px] font-bold px-2.5 py-1 rounded-full tabular-nums ${
                              mt <= 0
                                ? 'bg-[#F3F5F8] text-[#5F6368]'
                                : isPass
                                ? 'bg-[#F3F5F8] text-[#1F1F1F]'
                                : 'bg-[#FDECEB] text-[#C94237]'
                            }`}
                          >
                            {isExamThirdTrim ? 'MFED' : `MT${selectedTrimestre === 'I' ? '1' : selectedTrimestre === 'II' ? '2' : '3'}`}:{' '}
                            {mt <= 0 ? '—' : formatNumericScoreClean(mt)}
                          </span>
                          {mt > 0 && (
                            <span
                              className={`text-[11px] font-semibold ${
                                isPass ? 'text-[#5F6368]' : 'text-[#C94237]'
                              }`}
                            >
                              {isPass ? 'Positiva' : 'Negativa'}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="grid grid-cols-3 gap-2.5">
                        <div>
                          <label className="block text-[11px] font-semibold text-[#5F6368] mb-1">
                            MAC
                          </label>
                          <input
                            type="number"
                            inputMode="decimal"
                            min={gradingScale.min}
                            max={gradingScale.max}
                            step="0.5"
                            value={getNumericDisplayValue(stu.studentId, 'mac', d.mac)}
                            onChange={(e) =>
                              handleNumericInputChange(stu.studentId, 'mac', e.target.value)
                            }
                            placeholder="0"
                            className="w-full min-h-[48px] px-2 text-center rounded-[12px] border border-[#C4C7C5] bg-[#FFFFFF] text-[16px] font-mono font-bold text-[#1F1F1F] outline-none focus:border-2 focus:border-[#E05A4F]"
                          />
                        </div>

                        <div>
                          <label className="block text-[11px] font-semibold text-[#5F6368] mb-1">
                            {isExamThirdTrim ? 'EN (Exame)' : 'NPT'}
                          </label>
                          {isExamThirdTrim ? (
                            <input
                              type="number"
                              inputMode="decimal"
                              min={gradingScale.min}
                              max={gradingScale.max}
                              step="0.5"
                              value={getNumericDisplayValue(stu.studentId, 'en', d.en ?? 0)}
                              onChange={(e) =>
                                handleNumericInputChange(stu.studentId, 'en', e.target.value)
                              }
                              placeholder="0"
                              className="w-full min-h-[48px] px-2 text-center rounded-[12px] border border-[#C4C7C5] bg-[#FFFFFF] text-[16px] font-mono font-bold text-[#1F1F1F] outline-none focus:border-2 focus:border-[#E05A4F]"
                            />
                          ) : (
                            <input
                              type="number"
                              inputMode="decimal"
                              min={gradingScale.min}
                              max={gradingScale.max}
                              step="0.5"
                              value={getNumericDisplayValue(stu.studentId, 'nt', d.nt)}
                              onChange={(e) =>
                                handleNumericInputChange(stu.studentId, 'nt', e.target.value)
                              }
                              placeholder="0"
                              className="w-full min-h-[48px] px-2 text-center rounded-[12px] border border-[#C4C7C5] bg-[#FFFFFF] text-[16px] font-mono font-bold text-[#1F1F1F] outline-none focus:border-2 focus:border-[#E05A4F]"
                            />
                          )}
                        </div>

                        <div>
                          <label className="block text-[11px] font-semibold text-[#5F6368] mb-1">
                            Faltas
                          </label>
                          <input
                            type="number"
                            inputMode="numeric"
                            min={0}
                            max={99}
                            value={d.faltasInjustificadas || ''}
                            onChange={(e) =>
                              updateDraftField(
                                stu.studentId,
                                'faltasInjustificadas',
                                Number(e.target.value) || 0
                              )
                            }
                            placeholder="0"
                            className="w-full min-h-[48px] px-2 text-center rounded-[12px] border border-[#C4C7C5] bg-[#FFFFFF] text-[16px] font-mono text-[#1F1F1F] outline-none focus:border-2 focus:border-[#E05A4F]"
                          />
                        </div>
                      </div>

                      {showQualCol && (
                        <div>
                          <label className="block text-[11px] font-semibold text-[#5F6368] mb-1">
                            Avaliação Qualitativa
                          </label>
                          <select
                            value={effectiveQual}
                            onChange={(e) =>
                              updateDraftQualitativa(
                                stu.studentId,
                                e.target.value as QualitativeGradeLabel | ''
                              )
                            }
                            className={`w-full min-h-[48px] px-3 rounded-[12px] border bg-[#FFFFFF] text-[16px] font-semibold outline-none focus:border-2 focus:border-[#E05A4F] ${
                              effectiveQual === 'Insuficiente'
                                ? 'border-[#E05A4F] text-[#C94237]'
                                : 'border-[#C4C7C5] text-[#1F1F1F]'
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
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>
      )}
    </ModalShell>
  );
};

