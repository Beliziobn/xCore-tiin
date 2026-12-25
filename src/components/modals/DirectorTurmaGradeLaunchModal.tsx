import React, { useState, useMemo, useEffect } from 'react';
import {
  X,
  Save,
  CheckCircle2,
  Search,
  Users,
  ShieldCheck,
  Lock,
} from 'lucide-react';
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
  formatGradeForClass,
  getAssignableDisciplinasForClass,
  getExistingMiniPautaRecord,
  getGradingScaleForClass,
  getStoredMiniPautas,
  getTurmaRosterAndTeacherInfo,
  isNationalExamClass,
  isPassingGradeForClass,
  isTwelfthGradeExamClass,
  QUALITATIVE_SCALE_OPTIONS,
  saveTeacherMiniPautaAsync,
  type StudentMiniPautaRow,
} from '../../utils/miniPautaStorage';
import { normalizeClasseName, normalizeTurmaName } from '../../utils/turmaStudentsService';
import { AuditLogger } from '../../services/auditLogger';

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
  onSaved?: (message: string) => void;
}

interface TrimInputDraft {
  mac: number;
  nt: number;
  faltasInjustificadas: number;
  en?: number;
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
  onSaved,
}) => {
  const normClasse = normalizeClasseName(classe || '4ª Classe');
  const normTurma = normalizeTurmaName(turma || 'Turma A');

  const [selectedTrimestre, setSelectedTrimestre] = useState<'I' | 'II' | 'III'>('I');
  const [selectedDiscipline, setSelectedDiscipline] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState('');
  const [version, setVersion] = useState(0);
  const [drafts, setDrafts] = useState<Record<string, TrimInputDraft>>({});
  const [rawStrings, setRawStrings] = useState<Record<string, string>>({});
  const [saveNotice, setSaveNotice] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const canLaunch = canDirectorOrSubdirectorLaunchGrades(currentUser);
  const gradingScale = useMemo(() => getGradingScaleForClass(normClasse), [normClasse]);
  const isQualScale = gradingScale.type === 'qualitativo';
  const examClassActive = useMemo(() => isNationalExamClass(normClasse), [normClasse]);
  const isExamThirdTrim = examClassActive && selectedTrimestre === 'III';
  const isTwelfth = useMemo(() => isTwelfthGradeExamClass(normClasse), [normClasse]);

  const consolidated = useMemo(() => {
    if (!isOpen) return null;
    return consolidateTurmaPauta(normClasse, normTurma, schoolName);
  }, [isOpen, normClasse, normTurma, schoolName, version]);

  const rosterInfo = useMemo(() => {
    if (!isOpen) return null;
    return getTurmaRosterAndTeacherInfo(schoolName, normClasse, normTurma);
  }, [isOpen, schoolName, normClasse, normTurma, version]);

  const availableDisciplines = useMemo(() => {
    const base = getAssignableDisciplinasForClass(normClasse);
    const fromPauta = consolidated?.disciplinas || [];
    return Array.from(new Set([...base, ...fromPauta]));
  }, [normClasse, consolidated]);

  useEffect(() => {
    if (!isOpen) return;
    setSearchQuery('');
    setSaveNotice(null);
    setDrafts({});
    setRawStrings({});
    if (availableDisciplines.length > 0) {
      setSelectedDiscipline((prev) =>
        prev && availableDisciplines.includes(prev) ? prev : availableDisciplines[0]
      );
    }
  }, [isOpen, normClasse, normTurma]);

  useEffect(() => {
    if (availableDisciplines.length > 0 && !availableDisciplines.includes(selectedDiscipline)) {
      setSelectedDiscipline(availableDisciplines[0]);
    }
  }, [availableDisciplines, selectedDiscipline]);

  const existingRecord = useMemo(() => {
    if (!isOpen || !selectedDiscipline) return undefined;
    return getExistingMiniPautaRecord(schoolName, normClasse, normTurma, selectedDiscipline);
  }, [isOpen, schoolName, normClasse, normTurma, selectedDiscipline, version]);

  const submittedDisciplinesMap = useMemo(() => {
    const map = new Map<string, ('I' | 'II' | 'III')[]>();
    if (!isOpen) return map;
    const all = getStoredMiniPautas();
    for (const r of all) {
      if (
        normalizeClasseName(r.classe) === normClasse &&
        normalizeTurmaName(r.turma) === normTurma
      ) {
        map.set(r.disciplina, r.trimestresSubmetidos || []);
      }
    }
    return map;
  }, [isOpen, normClasse, normTurma, version]);

  const students = consolidated?.students || [];
  const filteredStudents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return students;
    return students.filter(
      (s) =>
        s.nomeCompleto.toLowerCase().includes(q) ||
        s.codigo.toLowerCase().includes(q)
    );
  }, [students, searchQuery]);

  const draftKey = (studentId: string, trim: 'I' | 'II' | 'III') =>
    `${studentId}::${selectedDiscipline}::${trim}`;

  const getStudentTrimDraft = (
    studentId: string,
    trim: 'I' | 'II' | 'III'
  ): TrimInputDraft => {
    const key = draftKey(studentId, trim);
    if (drafts[key]) return drafts[key];
    const stu = students.find((s) => s.studentId === studentId);
    const existingDisc = stu?.byDiscipline[selectedDiscipline];
    const tData =
      trim === 'I'
        ? existingDisc?.t1
        : trim === 'II'
        ? existingDisc?.t2
        : existingDisc?.t3;
    return {
      mac: tData?.mac ?? 0,
      nt: tData?.npt ?? tData?.nt ?? 0,
      faltasInjustificadas: tData?.faltasInjustificadas ?? 0,
      en: existingDisc?.exameNacional ?? 0,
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
    setDrafts((prev) => ({
      ...prev,
      [key]: {
        ...current,
        [field]: clamped,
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

    const effectiveSala = sala || rosterInfo?.sala || consolidated?.sala || 'Sala 01';
    const effectiveTurno = turno || rosterInfo?.turno || consolidated?.turno || 'Manhã';

    const rows: StudentMiniPautaRow[] = students.map((stu, idx) => {
      const existingDisc = stu.byDiscipline[selectedDiscipline];
      const t1In = getStudentTrimDraft(stu.studentId, 'I');
      const t2In = getStudentTrimDraft(stu.studentId, 'II');
      const t3In = getStudentTrimDraft(stu.studentId, 'III');

      const mt1 = calcMT(t1In.mac, t1In.nt);
      const mt2 = calcMT(t2In.mac, t2In.nt);
      const mt3 =
        examClassActive && t3In.nt <= 0
          ? calcOfficialMT3ExamClass(mt1, mt2, t3In.mac)
          : calcMT(t3In.mac, t3In.nt);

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
        },
        t2: {
          mac: t2In.mac,
          nt: t2In.nt,
          npt: t2In.nt,
          mt: mt2,
          faltasInjustificadas: t2In.faltasInjustificadas,
        },
        t3: {
          mac: t3In.mac,
          nt: t3In.nt,
          npt: t3In.nt,
          mt: mt3,
          faltasInjustificadas: t3In.faltasInjustificadas,
        },
        exameNacional: enVal,
        mfed: mfedVal,
        mfd,
        observacao: mfd <= 0 ? 'Em Avaliação' : passed ? 'Transita' : 'Não Transita',
      };
    });

    const isPluri = [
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
    ].includes(normClasse);

    const saveRes = await saveTeacherMiniPautaAsync(
      {
        id: buildCanonicalMiniPautaId(schoolName, normClasse, normTurma, selectedDiscipline),
        teacherId: resolvedTeacherId,
        teacherName: resolvedTeacherName,
        schoolName,
        classe: normClasse,
        turma: normTurma,
        sala: effectiveSala,
        turno: effectiveTurno,
        anoLectivo: '2026/2027',
        regimeClasse: isPluri ? 'pluridocente' : 'monodocente',
        disciplina: selectedDiscipline,
        trimestresSubmetidos: [selectedTrimestre],
        status: 'submetida',
        updatedAt: new Date().toISOString(),
        _updatedAt: Date.now(),
        launchedByLeadership: true,
        lastEditedByName: leadershipName,
        lastEditedByRole: leadershipRole,
        rows,
      },
      { activeTrimestre: selectedTrimestre }
    );

    if (!saveRes.ok) {
      const codePrefix = saveRes.code ? `[${saveRes.code}] ` : '';
      setSaveError(`${codePrefix}${saveRes.error || 'Falha ao confirmar gravação das notas no Supabase.'}`);
      return;
    }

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
        },
      });
    } catch {}

    setDrafts({});
    setRawStrings({});
    setVersion((v) => v + 1);
    const msg = `Notas do ${selectedTrimestre}º Trimestre (${selectedDiscipline}, ${normClasse} ${normTurma}) guardadas pela Direcção.`;
    setSaveNotice(msg);
    onSaved?.(msg);
    setTimeout(() => setSaveNotice(null), 4000);
    } finally {
      setIsSaving(false);
    }
  };

  if (!isOpen) return null;

  const leadershipRoleLabel = resolveLeadershipRoleLabel(currentUser);
  const displayTeacherName =
    responsibleTeacherName || rosterInfo?.responsibleTeacherName || 'Sem docente atribuído';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-[#232529]/55 backdrop-blur-xs overflow-y-auto animate-in fade-in duration-150">
      <div
        role="dialog"
        aria-modal="true"
        className="w-full max-w-5xl bg-white rounded-[28px] shadow-[var(--shadow-soft-modal)] ring-1 ring-[#232529]/[0.06] overflow-hidden flex flex-col max-h-[92dvh]"
      >
        {/* Header locked to the specific Classe & Turma */}
        <div className="px-4 py-4 sm:px-6 bg-white text-[#232529] flex items-start sm:items-center justify-between gap-3 shrink-0 border-b border-[#E8E8ED]">
          <div className="min-w-0 space-y-0.5">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm sm:text-base font-bold text-[#232529] truncate">
                Lançar Notas — {normClasse} ({normTurma})
              </h3>
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold bg-[#F2F2F7] text-[#383B42] px-2.5 py-0.5 rounded-full">
                <ShieldCheck className="w-3 h-3 text-[#f75142]" />
                <span>{leadershipRoleLabel}</span>
              </span>
            </div>
            <p className="text-xs text-[#6E6E73] truncate">
              {sala || rosterInfo?.sala || 'Sala 01'} — {turno || rosterInfo?.turno || 'Manhã'} — Prof.: {displayTeacherName}
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="w-9 h-9 rounded-full bg-[#F2F2F7] hover:bg-[#E8E8ED] text-[#383B42] flex items-center justify-center transition-colors shrink-0 cursor-pointer"
          >
            <X className="w-4.5 h-4.5" />
          </button>
        </div>

        {!canLaunch ? (
          <div className="p-8 text-center space-y-2">
            <Lock className="w-8 h-8 text-slate-400 mx-auto" />
            <p className="text-sm font-bold text-slate-900">Acesso restrito</p>
            <p className="text-xs text-slate-600">
              Apenas Directores e Subdirectores podem lançar notas por turma.
            </p>
          </div>
        ) : (
          <>
            {/* Scoped Controls Bar (Discipline + Trimester + Search) */}
            <div className="p-3.5 sm:px-6 sm:py-4 bg-slate-50 border-b border-slate-200 grid grid-cols-1 md:grid-cols-3 gap-3 shrink-0">
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Disciplina
                </label>
                <select
                  value={selectedDiscipline}
                  onChange={(e) => setSelectedDiscipline(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-white text-xs font-bold text-slate-900 outline-none focus:border-[#f75142] cursor-pointer"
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
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Trimestre
                </label>
                <div className="grid grid-cols-3 gap-1.5">
                  {(['I', 'II', 'III'] as const).map((trim) => {
                    const submitted = Boolean(existingRecord?.trimestresSubmetidos?.includes(trim));
                    const active = selectedTrimestre === trim;
                    return (
                      <button
                        key={trim}
                        type="button"
                        onClick={() => setSelectedTrimestre(trim)}
                        className={`h-10 rounded-xl text-xs font-bold border transition-colors cursor-pointer flex items-center justify-center gap-1 ${
                          active
                            ? 'bg-[#f75142] text-white border-[#232529]'
                            : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                        }`}
                      >
                        <span>{trim}º Trim</span>
                        {submitted && (
                          <CheckCircle2
                            className={`w-3 h-3 ${active ? 'text-[#f75142]' : 'text-[#232529]'}`}
                          />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Pesquisar Aluno
                </label>
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Nome ou código..."
                    className="w-full h-10 pl-8 pr-3 rounded-xl border border-slate-300 bg-white text-xs text-slate-900 outline-none focus:border-[#f75142]"
                  />
                </div>
              </div>
            </div>

            {/* Compact Scale Indicator */}
            <div className="px-4 sm:px-6 py-2 bg-white border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-[11px] font-semibold text-slate-600 shrink-0">
              <span>
                Escala: <strong className="text-slate-900">{gradingScale.badgeText}</strong>
              </span>
              <span className="tabular-nums">
                {isExamThirdTrim
                  ? `MT3 = (MT1 + MT2 + MAC3) ÷ 3, MFED = ${isTwelfth ? '50/50' : '60/40'}`
                  : 'MT = (MAC + NPT) ÷ 2'}
              </span>
            </div>

            {saveNotice && (
              <div className="px-4 sm:px-6 py-2.5 bg-[#F2F2F7] border-b border-[#E8E8ED] text-xs font-semibold text-[#232529] flex items-center gap-2 shrink-0">
                <CheckCircle2 className="w-4 h-4 text-[#f75142] shrink-0" />
                <span>{saveNotice}</span>
              </div>
            )}

            {saveError && (
              <div
                role="alert"
                className="px-4 sm:px-6 py-2.5 bg-[#f75142] text-white border-b border-[#f75142] text-xs font-bold flex items-center justify-between gap-2 shrink-0"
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

            {/* Students List */}
            <div className="p-3.5 sm:p-6 overflow-y-auto flex-1">
              {filteredStudents.length === 0 ? (
                <div className="py-10 text-center bg-slate-50 rounded-2xl border border-dashed border-slate-300">
                  <Users className="w-8 h-8 text-slate-400 mx-auto mb-2" />
                  <p className="text-sm font-bold text-slate-800">
                    Nenhum aluno matriculado em {normClasse}, {normTurma}
                  </p>
                </div>
              ) : (
                <>
                  {/* Desktop Table */}
                  <div className="hidden md:block overflow-x-auto border border-slate-200 rounded-xl">
                    <table className="w-full border-collapse text-xs tabular-nums">
                      <thead>
                        <tr className="bg-slate-100 text-slate-800 font-bold uppercase text-[11px] border-b border-slate-200">
                          <th className="px-3 py-2.5 text-center w-12">Nº</th>
                          <th className="px-3 py-2.5 text-left">Aluno</th>
                          <th className="px-2 py-2.5 text-center w-12">Gén.</th>
                          <th className="px-3 py-2.5 text-center w-36">MAC</th>
                          <th className="px-3 py-2.5 text-center w-36">
                            {isExamThirdTrim ? 'EN (Exame)' : 'NPT'}
                          </th>
                          <th className="px-2 py-2.5 text-center w-20">Faltas</th>
                          <th className="px-3 py-2.5 text-center w-28 bg-slate-200/70">
                            {isExamThirdTrim ? 'MFED' : `MT${selectedTrimestre === 'I' ? '1' : selectedTrimestre === 'II' ? '2' : '3'}`}
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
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

                          return (
                            <tr
                              key={stu.studentId}
                              className={idx % 2 === 1 ? 'bg-slate-50/50' : 'bg-white'}
                            >
                              <td className="px-3 py-2 text-center font-bold text-slate-600">
                                {stu.numero}
                              </td>
                              <td className="px-3 py-2 font-bold text-slate-900">
                                {stu.nomeCompleto}
                              </td>
                              <td className="px-2 py-2 text-center font-semibold text-slate-500">
                                {stu.genero}
                              </td>
                              <td className="px-3 py-2 text-center">
                                {isQualScale ? (
                                  <select
                                    value={d.mac > 0 ? String(d.mac) : ''}
                                    onChange={(e) =>
                                      updateDraftField(stu.studentId, 'mac', Number(e.target.value) || 0)
                                    }
                                    className="w-full h-8 px-2 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-900"
                                  >
                                    <option value="">—</option>
                                    {QUALITATIVE_SCALE_OPTIONS.map((opt) => (
                                      <option key={opt.sigla} value={opt.score}>
                                        {opt.label} ({opt.sigla})
                                      </option>
                                    ))}
                                  </select>
                                ) : (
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
                                    className="w-20 h-8 px-2 text-center rounded-lg border border-slate-300 bg-white text-xs font-bold text-slate-900"
                                  />
                                )}
                              </td>
                              <td className="px-3 py-2 text-center">
                                {isQualScale ? (
                                  <select
                                    value={d.nt > 0 ? String(d.nt) : ''}
                                    onChange={(e) =>
                                      updateDraftField(stu.studentId, 'nt', Number(e.target.value) || 0)
                                    }
                                    className="w-full h-8 px-2 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-900"
                                  >
                                    <option value="">—</option>
                                    {QUALITATIVE_SCALE_OPTIONS.map((opt) => (
                                      <option key={opt.sigla} value={opt.score}>
                                        {opt.label} ({opt.sigla})
                                      </option>
                                    ))}
                                  </select>
                                ) : isExamThirdTrim ? (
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
                                    className="w-20 h-8 px-2 text-center rounded-lg border border-slate-300 bg-white text-xs font-bold text-slate-900"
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
                                    className="w-20 h-8 px-2 text-center rounded-lg border border-slate-300 bg-white text-xs font-bold text-slate-900"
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
                                  className="w-14 h-8 px-1.5 text-center rounded-lg border border-slate-200 bg-white text-xs text-slate-800"
                                />
                              </td>
                              <td className="px-3 py-2 text-center bg-slate-50 font-bold">
                                <span
                                  className={
                                    mt <= 0
                                      ? 'text-slate-400'
                                      : isPass
                                      ? 'text-slate-900'
                                      : 'text-rose-700'
                                  }
                                >
                                  {mt <= 0 ? '—' : formatGradeForClass(mt, normClasse, 'compact')}
                                </span>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  {/* Mobile Cards */}
                  <div className="md:hidden space-y-2.5">
                    {filteredStudents.map((stu) => {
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

                      return (
                        <div
                          key={stu.studentId}
                          className="p-3 rounded-[20px] shadow-[0_6px_20px_-14px_rgba(35,37,41,0.14)] ring-1 ring-[#232529]/[0.04] bg-white space-y-2.5"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="min-w-0">
                              <span className="text-[11px] font-bold text-slate-400 mr-1.5">
                                #{stu.numero}
                              </span>
                              <span className="text-xs font-bold text-slate-900 break-words">
                                {stu.nomeCompleto}
                              </span>
                            </div>
                            <span
                              className={`text-xs font-bold px-2 py-0.5 rounded-md border shrink-0 tabular-nums ${
                                mt <= 0
                                  ? 'bg-slate-50 text-slate-400 border-slate-200'
                                  : isPass
                                  ? 'bg-slate-100 text-slate-900 border-slate-300'
                                  : 'bg-rose-50 text-rose-700 border-rose-200'
                              }`}
                            >
                              {mt <= 0 ? '—' : formatGradeForClass(mt, normClasse, 'compact')}
                            </span>
                          </div>

                          <div className="grid grid-cols-3 gap-2">
                            <div>
                              <label className="block text-[10px] font-bold text-slate-500 uppercase mb-0.5">
                                MAC
                              </label>
                              {isQualScale ? (
                                <select
                                  value={d.mac > 0 ? String(d.mac) : ''}
                                  onChange={(e) =>
                                    updateDraftField(stu.studentId, 'mac', Number(e.target.value) || 0)
                                  }
                                  className="w-full h-9 px-2 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-900"
                                >
                                  <option value="">—</option>
                                  {QUALITATIVE_SCALE_OPTIONS.map((opt) => (
                                    <option key={opt.sigla} value={opt.score}>
                                      {opt.sigla}, {opt.label}
                                    </option>
                                  ))}
                                </select>
                              ) : (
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
                                  className="w-full h-9 px-2 text-center rounded-lg border border-slate-300 bg-white text-xs font-bold text-slate-900"
                                />
                              )}
                            </div>

                            <div>
                              <label className="block text-[10px] font-bold text-slate-500 uppercase mb-0.5">
                                {isExamThirdTrim ? 'EN' : 'NPT'}
                              </label>
                              {isQualScale ? (
                                <select
                                  value={d.nt > 0 ? String(d.nt) : ''}
                                  onChange={(e) =>
                                    updateDraftField(stu.studentId, 'nt', Number(e.target.value) || 0)
                                  }
                                  className="w-full h-9 px-2 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-900"
                                >
                                  <option value="">—</option>
                                  {QUALITATIVE_SCALE_OPTIONS.map((opt) => (
                                    <option key={opt.sigla} value={opt.score}>
                                      {opt.sigla}, {opt.label}
                                    </option>
                                  ))}
                                </select>
                              ) : isExamThirdTrim ? (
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
                                  className="w-full h-9 px-2 text-center rounded-lg border border-slate-300 bg-white text-xs font-bold text-slate-900"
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
                                  className="w-full h-9 px-2 text-center rounded-lg border border-slate-300 bg-white text-xs font-bold text-slate-900"
                                />
                              )}
                            </div>

                            <div>
                              <label className="block text-[10px] font-bold text-slate-500 uppercase mb-0.5">
                                Faltas
                              </label>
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
                                className="w-full h-9 px-2 text-center rounded-lg border border-slate-200 bg-white text-xs text-slate-800"
                              />
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </>
              )}
            </div>

            {/* Footer */}
            <div className="px-4 py-3 sm:px-6 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 shrink-0">
              <span className="text-xs font-semibold text-slate-600 tabular-nums">
                {evaluatedCount} / {students.length} alunos com nota
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="h-10 px-4 rounded-xl bg-white border border-slate-300 hover:bg-slate-100 text-xs font-bold text-slate-700 cursor-pointer"
                >
                  Fechar
                </button>
                <button
                  type="button"
                  onClick={() => void handleSaveGrades()}
                  disabled={isSaving || students.length === 0 || !selectedDiscipline}
                  className="h-10 px-4 rounded-xl bg-[#f75142] hover:brightness-95 disabled:opacity-45 text-white text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>{isSaving ? 'A gravar...' : `Guardar Notas (${selectedTrimestre}º Trim.)`}</span>
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
