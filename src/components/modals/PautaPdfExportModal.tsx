import React, { useState, useMemo, useEffect } from 'react';
import {
  X,
  FileDown,
  Printer,
  Award,
  BookOpen,
  Calendar,
  CheckCircle2,
  Loader2,
  Check,
  GraduationCap,
} from 'lucide-react';
import { StudentProfile } from '../../data/teacherData';
import type { TeacherTurmaAssignment } from '../../types';
import { exportPautaToPDF, PautaMetadata } from '../../utils/pautaPdfExporter';
import {
  consolidateTurmaPauta,
  normalizeStudentMatchKey,
  getGradingScaleForClass,
  getDisciplinasForClass,
  getAssignedDisciplinasForTeacherTurma,
  formatGradeForClass,
  isPassingGradeForClass,
  isArt35NegativeMention,
  isNationalExamClass,
  evaluateStudentDecretoOutcome,
} from '../../utils/miniPautaStorage';
import { normalizeClasseName, normalizeTurmaName } from '../../utils/turmaStudentsService';
import { resolveSchoolLeadership } from '../../utils/authApprovalStorage';
import { isPlaceholderSchoolName, resolveCanonicalSchool } from '../../utils/schoolMatcher';
import emblemAngolaImg from '../../assets/images/Emblem_of_Angola.svg.webp';

export interface PautaPdfExportModalProps {
  isOpen: boolean;
  onClose: () => void;
  students: StudentProfile[];
  metadata?: PautaMetadata;
  teacherAssignedTurmas?: TeacherTurmaAssignment[];
  selectedDisciplineInitial?: string;
}

export const PautaPdfExportModal: React.FC<PautaPdfExportModalProps> = ({
  isOpen,
  onClose,
  students,
  metadata,
  teacherAssignedTurmas,
  selectedDisciplineInitial,
}) => {
  const safeMetadata: PautaMetadata = metadata || {};
  const hasTeacherScope = Boolean(teacherAssignedTurmas && teacherAssignedTurmas.length > 0);
  const [selectedClasse, setSelectedClasse] = useState<string>(safeMetadata.classe || '4ª Classe');
  const [selectedTurma, setSelectedTurma] = useState<string>(safeMetadata.turma || 'Turma A');
  const [selectedPeriodo, setSelectedPeriodo] = useState<'I' | 'II' | 'III' | 'FINAL'>('I');
  const [selectedDisciplineFilter, setSelectedDisciplineFilter] = useState<string>(
    selectedDisciplineInitial || 'Matemática'
  );
  const [miniPautasTick, setMiniPautasTick] = useState(0);
  const [isExporting, setIsExporting] = useState(false);
  const [exportMessage, setExportMessage] = useState<string | null>(null);
  const [exportSuccess, setExportSuccess] = useState(false);

  const isAllDisciplines = selectedDisciplineFilter === 'TODAS';
  const isFinal = selectedPeriodo === 'FINAL';
  const classScale = useMemo(() => getGradingScaleForClass(selectedClasse), [selectedClasse]);
  const fullClassDisciplinas = useMemo(() => getDisciplinasForClass(selectedClasse), [selectedClasse]);

  const scopedClasses = useMemo(() => {
    if (!hasTeacherScope || !teacherAssignedTurmas) return null;
    return Array.from(new Set(teacherAssignedTurmas.map((a) => normalizeClasseName(a.gradeClass))));
  }, [hasTeacherScope, teacherAssignedTurmas]);

  const scopedTurmasForClass = useMemo(() => {
    if (!hasTeacherScope || !teacherAssignedTurmas) return null;
    const normC = normalizeClasseName(selectedClasse);
    return Array.from(
      new Set(
        teacherAssignedTurmas
          .filter((a) => normalizeClasseName(a.gradeClass) === normC)
          .map((a) => normalizeTurmaName(a.turma))
      )
    );
  }, [hasTeacherScope, teacherAssignedTurmas, selectedClasse]);

  const classDisciplinas = useMemo(() => {
    if (!hasTeacherScope || !teacherAssignedTurmas) return fullClassDisciplinas;
    const normC = normalizeClasseName(selectedClasse);
    const normT = normalizeTurmaName(selectedTurma);
    const matches = teacherAssignedTurmas.filter(
      (a) => normalizeClasseName(a.gradeClass) === normC && normalizeTurmaName(a.turma) === normT
    );
    if (matches.length === 0) return fullClassDisciplinas;
    const merged = matches.flatMap((m) =>
      getAssignedDisciplinasForTeacherTurma(m.subject, undefined, selectedClasse)
    );
    return merged.length > 0 ? Array.from(new Set(merged)) : fullClassDisciplinas;
  }, [hasTeacherScope, teacherAssignedTurmas, selectedClasse, selectedTurma, fullClassDisciplinas]);

  const allowAllDisciplinesOption = !hasTeacherScope || classDisciplinas.length >= fullClassDisciplinas.length;

  useEffect(() => {
    if (!isOpen) return;
    if (safeMetadata.classe) {
      setSelectedClasse(safeMetadata.classe);
    }
    if (safeMetadata.turma) {
      setSelectedTurma(safeMetadata.turma);
    }
    if (selectedDisciplineInitial) {
      setSelectedDisciplineFilter(selectedDisciplineInitial);
    }
  }, [isOpen, safeMetadata.classe, safeMetadata.turma, selectedDisciplineInitial]);

  useEffect(() => {
    if (!isOpen) return;
    if (
      selectedDisciplineFilter !== 'TODAS' &&
      classDisciplinas.length > 0 &&
      !classDisciplinas.includes(selectedDisciplineFilter)
    ) {
      setSelectedDisciplineFilter(classDisciplinas[0]);
    } else if (selectedDisciplineFilter === 'TODAS' && !allowAllDisciplinesOption && classDisciplinas.length > 0) {
      setSelectedDisciplineFilter(classDisciplinas[0]);
    }
  }, [isOpen, classDisciplinas, selectedDisciplineFilter, allowAllDisciplinesOption]);

  useEffect(() => {
    const onUpdated = () => setMiniPautasTick((v) => v + 1);
    let bc: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        bc = new BroadcastChannel('sigre_realtime_channel');
        bc.onmessage = (ev) => {
          const msgType = ev?.data?.type;
          if (
            msgType === 'MINI_PAUTAS_UPDATED' ||
            msgType === 'TEACHER_ASSIGNMENTS_UPDATED' ||
            msgType === 'CARGO_UPDATED' ||
            msgType === 'SCHOOLS_UPDATED'
          ) {
            onUpdated();
          }
        };
      } catch {}
    }
    window.addEventListener('sigre-minipautas-updated', onUpdated);
    window.addEventListener('ucore-teachers-updated', onUpdated);
    window.addEventListener('ucore-schools-updated', onUpdated);
    window.addEventListener('sigre-user-cargo-updated', onUpdated);
    window.addEventListener('ucore-auth-changed', onUpdated);
    window.addEventListener('sigre-data-synced', onUpdated);
    window.addEventListener('storage', onUpdated);
    return () => {
      window.removeEventListener('sigre-minipautas-updated', onUpdated);
      window.removeEventListener('ucore-teachers-updated', onUpdated);
      window.removeEventListener('ucore-schools-updated', onUpdated);
      window.removeEventListener('sigre-user-cargo-updated', onUpdated);
      window.removeEventListener('ucore-auth-changed', onUpdated);
      window.removeEventListener('sigre-data-synced', onUpdated);
      window.removeEventListener('storage', onUpdated);
      if (bc) {
        try {
          bc.close();
        } catch {}
      }
    };
  }, []);

  const consolidatedForModal = useMemo(() => {
    const turma = selectedTurma || safeMetadata.turma || 'Turma A';
    const escola =
      safeMetadata.escola ||
      students[0]?.escola ||
      (students[0] as any)?.schoolName ||
      '';
    return consolidateTurmaPauta(selectedClasse, turma, escola, safeMetadata.sala);
  }, [selectedClasse, selectedTurma, safeMetadata.turma, safeMetadata.escola, safeMetadata.sala, students, isOpen, miniPautasTick]);

  const modalScopedStudents = useMemo(() => {
    const targetC = normalizeClasseName(selectedClasse);
    const targetT = normalizeTurmaName(selectedTurma || safeMetadata.turma || 'Turma A');
    const filteredProps = students.filter(
      (s) =>
        normalizeClasseName(s.classe || selectedClasse) === targetC &&
        normalizeTurmaName(s.turma || targetT) === targetT
    );
    if (consolidatedForModal.students.length === 0) {
      return filteredProps;
    }
    const propById = new Map<string, StudentProfile>();
    const propByName = new Map<string, StudentProfile>();
    filteredProps.forEach((ps) => {
      if (ps.id) propById.set(ps.id, ps);
      const nk = normalizeStudentMatchKey(ps.name);
      if (nk) propByName.set(nk, ps);
    });
    return consolidatedForModal.students.map((cs, idx) => {
      const matched =
        (cs.studentId && propById.get(cs.studentId)) ||
        propByName.get(normalizeStudentMatchKey(cs.nomeCompleto));
      if (matched) {
        return {
          ...matched,
          numeroChamada: cs.numero || idx + 1,
          classe: selectedClasse,
          turma: selectedTurma,
          sala: cs.sala || matched.sala || consolidatedForModal.sala,
        };
      }
      return {
        id: cs.studentId || `std-modal-${idx + 1}`,
        name: cs.nomeCompleto,
        numeroChamada: cs.numero || idx + 1,
        sala: cs.sala || consolidatedForModal.sala,
        turma: selectedTurma,
        periodo: consolidatedForModal.turno,
        classe: selectedClasse,
        genero: cs.genero || 'M',
        idade: 10,
        temDocumentos: true,
        presencaPercent: 100,
        faltas: 0,
        disciplinas: fullClassDisciplinas,
        grades: [],
      } as StudentProfile;
    });
  }, [students, selectedClasse, selectedTurma, safeMetadata.turma, consolidatedForModal, fullClassDisciplinas]);

  const normGradeForSelectedClass = (raw: number): number => {
    if (classScale.maxNumeric === 10 && raw > 10) return Number((raw / 2).toFixed(1));
    if (classScale.maxNumeric === 20 && raw <= 10 && raw > 0) return Number((raw * 2).toFixed(1));
    return Number(raw.toFixed(1));
  };

  // Helper to compute trimester-specific and final metrics per discipline using consolidated mini-pautas first
  const getStudentDisciplineMetrics = (student: StudentProfile, subj: string) => {
    const consolidatedStu = consolidatedForModal.students.find(
      (cs) =>
        (cs.studentId && cs.studentId === student.id) ||
        normalizeStudentMatchKey(cs.nomeCompleto) === normalizeStudentMatchKey(student.name)
    );
    const consolidatedDisc = consolidatedStu?.byDiscipline[subj];
    if (consolidatedDisc) {
      return {
        t1: consolidatedDisc.t1,
        t2: consolidatedDisc.t2,
        t3: consolidatedDisc.t3,
        mfd: consolidatedDisc.mfd,
      };
    }

    const g: any = (student.grades || []).find((x) => x.subject === subj);
    if (!g) {
      return null;
    }
    if (g.t1 && g.t2 && g.t3) {
      return {
        t1: g.t1,
        t2: g.t2,
        t3: g.t3,
        mfd: g.mfd ?? g.media ?? 0,
      };
    }
    const baseMac = normGradeForSelectedClass(g.p1);
    const baseNt = normGradeForSelectedClass(g.trabalho);
    const mt1 = Number(((baseMac + baseNt) / 2).toFixed(1));

    return {
      t1: { mac: baseMac, nt: baseNt, npt: baseNt, mt: mt1 },
      t2: { mac: 0, nt: 0, npt: 0, mt: 0 },
      t3: { mac: 0, nt: 0, npt: 0, mt: 0 },
      mfd: mt1,
    };
  };

  const getActivePeriodScore = (student: StudentProfile, subj: string): number | null => {
    const m = getStudentDisciplineMetrics(student, subj);
    if (!m) return null;
    if (selectedPeriodo === 'I') return m.t1.mt;
    if (selectedPeriodo === 'II') return m.t2.mt;
    if (selectedPeriodo === 'III') return m.t3.mt;
    return m.mfd;
  };

  // Statistics strictly for the chosen period, turma, and discipline filter
  const stats = useMemo(() => {
    const total = modalScopedStudents.length;
    let evaluatedCount = 0;
    let aprovados = 0;
    let honra = 0;
    let risco = 0;
    let reprovados = 0;
    let somaMedias = 0;
    const minPass = classScale.minPassNumeric;
    const honraCut = classScale.maxNumeric === 10 ? 8 : 16;
    const riscoCut = classScale.maxNumeric === 10 ? 5.4 : 10.5;

    modalScopedStudents.forEach((st) => {
      let m: number | null = null;
      if (!isAllDisciplines) {
        m = getActivePeriodScore(st, selectedDisciplineFilter);
      } else {
        const validScores = classDisciplinas
          .map((subj) => getActivePeriodScore(st, subj))
          .filter((v): v is number => v !== null);
        if (validScores.length > 0) {
          m = validScores.reduce((a, b) => a + b, 0) / validScores.length;
        }
      }
      if (m === null) return;
      evaluatedCount++;
      somaMedias += m;
      if (m >= honraCut) {
        honra++;
        aprovados++;
      } else if (isPassingGradeForClass(m, selectedClasse)) {
        if (m < riscoCut || (st.presencaPercent ?? 100) < 75) {
          risco++;
        }
        aprovados++;
      } else {
        reprovados++;
      }
    });

    const avgNum = evaluatedCount > 0 ? somaMedias / evaluatedCount : 0;
    const mediaTurma =
      evaluatedCount > 0 ? formatGradeForClass(avgNum, selectedClasse) : '—';
    const taxaAprovacao =
      evaluatedCount > 0 ? Math.round((aprovados / evaluatedCount) * 100) : 0;

    return { total, aprovados, honra, risco, reprovados, mediaTurma, taxaAprovacao, minPass, honraCut };
  }, [modalScopedStudents, isAllDisciplines, selectedDisciplineFilter, selectedPeriodo, selectedClasse, classScale, classDisciplinas]);

  const periodoFullTitle =
    selectedPeriodo === 'FINAL'
      ? 'PAUTA FINAL (Iº, IIº E IIIº TRIMESTRE)'
      : `MINI-PAUTA DO ${selectedPeriodo}º TRIMESTRE`;

  const resolvedSchoolName = useMemo(() => {
    const candidates = [
      safeMetadata.escola,
      consolidatedForModal.schoolName,
      (students[0] as any)?.escola,
      (students[0] as any)?.schoolName,
    ];
    const cleanCand = candidates.find(
      (c): c is string =>
        Boolean(c && c.trim() && !c.toLowerCase().includes('luanda') && !isPlaceholderSchoolName(c))
    );
    try {
      const rawSchools = localStorage.getItem('ucore_admin_schools');
      const parsedSchools = rawSchools ? JSON.parse(rawSchools) : [];
      if (Array.isArray(parsedSchools) && parsedSchools.length > 0) {
        const matched = cleanCand
          ? resolveCanonicalSchool(parsedSchools, { schoolName: cleanCand })
          : undefined;
        if (matched?.name) return matched.name;
        if (!cleanCand && parsedSchools[0]?.name) return parsedSchools[0].name;
      }
    } catch {}
    return cleanCand || 'Unidade Escolar';
  }, [safeMetadata.escola, consolidatedForModal.schoolName, students]);

  const resolvedSala = safeMetadata.sala || consolidatedForModal.sala || 'Sala 01';
  const resolvedTurno = safeMetadata.turno || consolidatedForModal.turno || 'Manhã';
  const resolvedAnoLectivo = safeMetadata.anoLectivo || consolidatedForModal.anoLectivo || '2026/2027';

  const resolvedProfessorName = useMemo(() => {
    const liveDisciplineTeacher =
      !isAllDisciplines && consolidatedForModal.teachersByDiscipline[selectedDisciplineFilter]
        ? consolidatedForModal.teachersByDiscipline[selectedDisciplineFilter].trim()
        : '';
    if (liveDisciplineTeacher) return liveDisciplineTeacher;

    const liveTurmaTeacher = (
      consolidatedForModal.responsibleTeacherName ||
      consolidatedForModal.contributingTeachers[0]?.teacherName ||
      ''
    ).trim();
    if (liveTurmaTeacher) return liveTurmaTeacher;

    const cleanProp = (safeMetadata.professorTitular || '').trim();
    const low = cleanProp.toLowerCase();
    const isFake =
      !cleanProp ||
      low.includes('santar goes') ||
      low.includes('fert horlan') ||
      low.includes('professor(a) titular');
    return !isFake ? cleanProp : '';
  }, [safeMetadata.professorTitular, isAllDisciplines, consolidatedForModal, selectedDisciplineFilter]);

  const schoolLeadership = useMemo(() => {
    return resolveSchoolLeadership(null, resolvedSchoolName);
  }, [resolvedSchoolName, miniPautasTick]);

  const resolvedDirectorName = schoolLeadership.directorName;
  const resolvedSubDirectorName = schoolLeadership.subdirectorPedagogicoName;

  const handleDownload = async () => {
    setIsExporting(true);
    setExportSuccess(false);
    setExportMessage('Formatando documento oficial com jsPDF...');

    try {
      await exportPautaToPDF({
        students: modalScopedStudents,
        metadata: {
          escola: resolvedSchoolName,
          turma: selectedTurma || safeMetadata.turma || 'Turma A',
          classe: selectedClasse,
          turno: resolvedTurno,
          sala: resolvedSala,
          anoLectivo: resolvedAnoLectivo,
          trimestre: periodoFullTitle,
          periodo: selectedPeriodo,
          professorTitular: resolvedProfessorName,
        },
        mode: isAllDisciplines ? 'geral' : 'disciplina',
        periodo: selectedPeriodo,
        selectedDiscipline: selectedDisciplineFilter,
        onProgress: (msg) => setExportMessage(msg),
      });

      setExportSuccess(true);
      setExportMessage('Pauta gerada e descarregada com sucesso!');
      setTimeout(() => {
        setExportSuccess(false);
        setExportMessage(null);
      }, 4000);
    } catch (err) {
      console.error('Erro ao gerar pauta PDF:', err);
      setExportMessage('Erro na compilação do PDF. Tente novamente.');
      setTimeout(() => setExportMessage(null), 3500);
    } finally {
      setIsExporting(false);
    }
  };

  const handlePrint = () => {
    window.print();
  };

  // Prompt Mestre v4 Seção 18.4: Fecho seguro do diálogo com tecla Escape
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isExporting) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isExporting, onClose]);

  if (!isOpen) return null;

  return (
    <div
      id="pauta-pdf-export-modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pauta-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-slate-950/80 backdrop-blur-xs animate-in fade-in duration-200 print:p-0 print:bg-white print:static"
    >
      <div className="bg-white rounded-3xl shadow-2xl border border-neutral-200 w-full max-w-6xl max-h-[92vh] flex flex-col overflow-hidden animate-in zoom-in-95 duration-150 print:max-h-none print:rounded-none print:border-0 print:shadow-none print:overflow-visible">
        {/* Header Bar */}
        <div className="no-print print:hidden bg-white text-[#232529] px-5 sm:px-6 py-4 flex items-center justify-between gap-4 border-b border-[#232529]/[0.06] shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-neutral-800 border border-neutral-700 flex items-center justify-center text-white font-bold">
              <Award className="w-4 h-4" />
            </div>
            <h3 id="pauta-modal-title" className="text-base sm:text-lg font-bold tracking-tight text-white">
              {isFinal ? 'Pauta Final (PDF)' : isAllDisciplines ? `Pauta do ${selectedPeriodo}º Trimestre (PDF)` : `Mini-Pauta do ${selectedPeriodo}º Trimestre (PDF)`}
            </h3>
          </div>

          <button
            id="btn-close-pauta-modal"
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-xl bg-neutral-800 hover:bg-neutral-700 text-neutral-300 hover:text-white flex items-center justify-center transition-colors cursor-pointer"
            title="Fechar janela"
            aria-label="Fechar janela"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Toolbar: Configuração Independente de Período, Disciplina e Classe */}
        <div className="no-print print:hidden p-4 sm:p-5 bg-neutral-50 border-b border-neutral-200 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex flex-wrap items-center gap-2.5">
            {/* 1. Seletor de Período (Iº, IIº, IIIº Trimestre ou Pauta Final) */}
            <div className="flex flex-wrap items-center bg-white border border-neutral-200 rounded-xl p-1 shadow-2xs w-full sm:w-auto gap-1">
              {(
                [
                  { id: 'I', label: 'Iº Trimestre' },
                  { id: 'II', label: 'IIº Trimestre' },
                  { id: 'III', label: 'IIIº Trimestre' },
                  { id: 'FINAL', label: 'Pauta Final' },
                ] as const
              ).map((p) => (
                <button
                  key={p.id}
                  onClick={() => setSelectedPeriodo(p.id)}
                  className={`flex-1 sm:flex-initial px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
                    selectedPeriodo === p.id
                      ? 'bg-white text-[#232529] shadow-[var(--shadow-soft-pill)]'
                      : 'text-neutral-600 hover:text-neutral-900'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>

            {/* 2. Seletor de Disciplina (Independente: mantém a disciplina ao trocar de trimestre!) */}
            <div className="flex items-center gap-1.5 bg-white border border-neutral-200 rounded-xl px-3 py-1.5 shadow-2xs">
              <BookOpen className="w-3.5 h-3.5 text-neutral-700" />
              <span className="text-xs font-bold text-neutral-500">Disciplina:</span>
              <select
                value={selectedDisciplineFilter}
                onChange={(e) => setSelectedDisciplineFilter(e.target.value)}
                className="text-xs font-bold text-neutral-900 bg-transparent outline-none cursor-pointer"
              >
                {allowAllDisciplinesOption && (
                  <option value="TODAS">Todas as Disciplinas ({classDisciplinas.length})</option>
                )}
                {classDisciplinas.map((d) => (
                  <option key={d} value={d}>
                    Apenas {d}
                  </option>
                ))}
              </select>
            </div>

            {/* 3. Seletor de Classe e Escala */}
            <div className="flex items-center gap-1.5 bg-white border border-neutral-200 rounded-xl px-3 py-1.5 shadow-2xs">
              <GraduationCap className="w-3.5 h-3.5 text-neutral-700" />
              <span className="text-xs font-bold text-neutral-500">Classe:</span>
              <select
                value={selectedClasse}
                onChange={(e) => {
                  const nextC = e.target.value;
                  setSelectedClasse(nextC);
                  if (hasTeacherScope && teacherAssignedTurmas) {
                    const turmasForNext = Array.from(
                      new Set(
                        teacherAssignedTurmas
                          .filter((a) => normalizeClasseName(a.gradeClass) === normalizeClasseName(nextC))
                          .map((a) => normalizeTurmaName(a.turma))
                      )
                    );
                    if (turmasForNext.length > 0 && !turmasForNext.includes(normalizeTurmaName(selectedTurma))) {
                      setSelectedTurma(turmasForNext[0]);
                    }
                  } else {
                    const nextDiscs = getDisciplinasForClass(nextC);
                    if (selectedDisciplineFilter !== 'TODAS' && !nextDiscs.includes(selectedDisciplineFilter)) {
                      setSelectedDisciplineFilter(nextDiscs[0] || 'Língua Portuguesa');
                    }
                  }
                }}
                className="text-xs font-bold text-neutral-800 bg-transparent outline-none cursor-pointer"
              >
                {scopedClasses && scopedClasses.length > 0 ? (
                  scopedClasses.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))
                ) : (
                  <>
                    <optgroup label="Qualitativa — Anexo I (4 Níveis)">
                      <option value="Iniciação">Iniciação</option>
                      <option value="1ª Classe">1ª Classe</option>
                      <option value="2ª Classe">2ª Classe</option>
                      <option value="3ª Classe">3ª Classe</option>
                      <option value="4ª Classe">4ª Classe</option>
                      <option value="PRAEER - Etapa 1">PRAEER - Etapa 1</option>
                      <option value="PRAEER - Etapa 2">PRAEER - Etapa 2</option>
                    </optgroup>
                    <optgroup label="Mista 1–10 Valores + Qualitativa (Anexo I)">
                      <option value="5ª Classe">5ª Classe</option>
                      <option value="6ª Classe">6ª Classe</option>
                      <option value="PRAEER - Etapa 3">PRAEER - Etapa 3</option>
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
                  </>
                )}
              </select>
            </div>

            {scopedTurmasForClass && scopedTurmasForClass.length > 0 && (
              <div className="flex items-center gap-1.5 bg-white border border-neutral-200 rounded-xl px-3 py-1.5 shadow-2xs">
                <span className="text-xs font-bold text-neutral-500">Turma:</span>
                <select
                  value={selectedTurma}
                  onChange={(e) => setSelectedTurma(e.target.value)}
                  className="text-xs font-bold text-neutral-800 bg-transparent outline-none cursor-pointer"
                >
                  {scopedTurmasForClass.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          {/* Botões de Ação de Download e Impressão */}
          <div className="flex items-center gap-2.5 w-full sm:w-auto">
            <button
              onClick={handlePrint}
              className="inline-flex items-center justify-center gap-1.5 text-xs font-bold text-neutral-700 bg-white hover:bg-neutral-100 border border-neutral-200 px-3.5 py-2 rounded-xl transition-all shadow-2xs cursor-pointer"
              title="Imprimir visualização da pauta"
            >
              <Printer className="w-4 h-4 text-neutral-500" />
              <span>Imprimir</span>
            </button>

            <button
              id="btn-baixar-pauta-pdf-action"
              onClick={handleDownload}
              disabled={isExporting}
              className={`inline-flex items-center justify-center gap-2 text-xs font-bold text-white px-5 py-2 rounded-xl transition-all shadow-sm cursor-pointer ${
                isExporting
                  ? 'bg-neutral-400 cursor-not-allowed'
                  : exportSuccess
                  ? 'bg-neutral-800 hover:bg-neutral-700'
                  : 'bg-[#f75142] hover:bg-[#f75142] active:scale-95'
              }`}
            >
              {isExporting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Gerando PDF...</span>
                </>
              ) : exportSuccess ? (
                <>
                  <Check className="w-4 h-4" />
                  <span>PDF Descarregado!</span>
                </>
              ) : (
                <>
                  <FileDown className="w-4 h-4" />
                  <span>
                    Baixar{' '}
                    {selectedPeriodo === 'FINAL'
                      ? 'Pauta Final'
                      : isAllDisciplines
                      ? `Pauta Final ${selectedPeriodo}º Trim.`
                      : `Mini-Pauta ${selectedPeriodo}º Trim.`}{' '}
                    ({isAllDisciplines ? 'Todas' : selectedDisciplineFilter})
                  </span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Notificação de Status (Escala Monocromática) */}
        {exportMessage && (
          <div className="no-print print:hidden px-5 py-2.5 text-xs font-bold flex items-center gap-2 border-b bg-neutral-100 text-neutral-900 border-neutral-300 shrink-0">
            {exportSuccess ? (
              <CheckCircle2 className="w-4 h-4 text-neutral-800 shrink-0" />
            ) : (
              <Loader2 className="w-4 h-4 text-neutral-700 animate-spin shrink-0" />
            )}
            <span>{exportMessage}</span>
          </div>
        )}

        {/* Modal Body: Documento Escolar Único (Folha de Mini-Pauta / Pauta em Escala Monocromática) */}
        <div className="flex-1 overflow-y-auto overflow-x-auto p-2.5 sm:p-6 bg-neutral-200/80 print:p-0 print:bg-white print:overflow-visible">
          <div
            id="pauta-pdf-export-sheet"
            className="bg-white w-full max-w-4xl mx-auto shadow-md border border-neutral-300 p-3.5 sm:p-8 text-black overflow-x-auto box-border print:max-w-none print:border-0 print:shadow-none print:p-0 print:overflow-visible"
          >
            {/* Cabeçalho Institucional Oficial MED — Quêssua / Malanje */}
            <div className="text-center font-serif space-y-0.5 mb-3">
              <div className="flex justify-center mb-2">
                <img
                  src={emblemAngolaImg}
                  alt="Insígnia da República de Angola"
                  className="w-16 sm:w-20 h-auto max-h-20 object-contain mx-auto"
                />
              </div>
              <p className="text-xs sm:text-sm font-bold uppercase tracking-widest text-black">
                REPÚBLICA DE ANGOLA
              </p>
              <p className="text-[11px] sm:text-xs font-normal uppercase tracking-wide text-black">
                GOVERNO PROVINCIAL DE MALANJE
              </p>
              <p className="text-[11px] sm:text-xs font-normal uppercase tracking-wide text-black">
                ADMINISTRAÇÃO MUNICIPAL DE QUÊSSUA
              </p>
              <p className="text-[11px] sm:text-xs font-normal uppercase tracking-wide text-black">
                DIRECÇÃO MUNICIPAL DA EDUCAÇÃO
              </p>
              <p className="text-xs sm:text-sm font-bold uppercase tracking-wide text-black pt-0.5">
                {resolvedSchoolName.toUpperCase()}
              </p>
              <div className="pt-1.5">
                <span className="inline-block border-y border-black px-5 py-1 text-xs sm:text-sm font-bold uppercase tracking-wider text-black">
                  {isFinal
                    ? isAllDisciplines
                      ? 'PAUTA FINAL GERAL'
                      : `PAUTA FINAL — ${selectedDisciplineFilter.toUpperCase()}`
                    : isAllDisciplines
                    ? `PAUTA TRIMESTRAL — ${selectedPeriodo}º TRIMESTRE`
                    : `MINI-PAUTA DO ${selectedPeriodo}º TRIMESTRE`}
                </span>
              </div>
            </div>

            {/* Quadro Estruturado de Identificação Oficial MED (Sem Escala e sem Professor) */}
            <div className="border border-black font-serif text-[10px] sm:text-[11px] text-black mb-2">
              <div className="grid grid-cols-2 sm:grid-cols-6 divide-y sm:divide-y-0 sm:divide-x divide-black">
                <div className="px-2 py-1">
                  <span className="font-bold uppercase">Classe: </span>
                  <span>{selectedClasse}</span>
                </div>
                <div className="px-2 py-1">
                  <span className="font-bold uppercase">Turma: </span>
                  <span>{(selectedTurma || safeMetadata.turma || 'A').replace(/^Turma\s+/i, '')}</span>
                </div>
                <div className="px-2 py-1">
                  <span className="font-bold uppercase">Sala: </span>
                  <span>{resolvedSala}</span>
                </div>
                <div className="px-2 py-1">
                  <span className="font-bold uppercase">Turno: </span>
                  <span>{resolvedTurno}</span>
                </div>
                <div className="px-2 py-1">
                  <span className="font-bold uppercase">Ano Lectivo: </span>
                  <span className="font-bold">{resolvedAnoLectivo}</span>
                </div>
                <div className="px-2 py-1">
                  <span className="font-bold uppercase">Disciplina: </span>
                  <span>{isAllDisciplines ? 'Todas as Disciplinas' : selectedDisciplineFilter}</span>
                </div>
              </div>
            </div>

            {/* Tabela Escolar Tradicional em Escala Monocromática */}
            <div className="w-full overflow-x-auto">
              <table className="w-full table-fixed border-collapse border border-black text-[10px] sm:text-[11px] font-serif text-black tabular-nums">
                <thead>
                  {isAllDisciplines ? (
                    <tr className="bg-neutral-100 text-black font-bold uppercase text-[9px] sm:text-[10px]">
                      <th className="border border-black py-1 px-1 text-center w-[5%] bg-white">Nº</th>
                      <th className="border border-black py-1 px-1.5 text-left w-[25%] bg-white truncate">
                        NOME COMPLETO
                      </th>
                      {classDisciplinas.map((subj) => (
                        <th
                          key={subj}
                          className="border border-black py-1 px-0.5 text-center truncate"
                          title={subj}
                        >
                          {subj.length > 8 ? subj.slice(0, 6) + '.' : subj}
                        </th>
                      ))}
                      <th className="border border-black py-1 px-1 text-center bg-neutral-200 w-[8%]">
                        {isFinal ? 'MFD' : `MT${selectedPeriodo === 'I' ? '1' : selectedPeriodo === 'II' ? '2' : '3'}`}
                      </th>
                      <th className="border border-black py-1 px-1 text-center bg-neutral-200 w-[12%] truncate">
                        OBSERVAÇÃO
                      </th>
                    </tr>
                  ) : !isFinal ? (
                    <>
                      <tr className="font-bold uppercase">
                        <th
                          rowSpan={2}
                          className="border border-black py-1 px-1 text-center w-[6%] bg-white align-middle"
                        >
                          N.º                         </th>
                        <th
                          rowSpan={2}
                          className="border border-black py-1 px-2 text-center w-[46%] bg-white align-middle"
                        >
                          NOME COMPLETO
                        </th>
                        <th
                          colSpan={3}
                          className="border border-black py-1 px-1 text-center w-[32%] bg-neutral-100"
                        >
                          {selectedDisciplineFilter}
                        </th>
                        <th
                          rowSpan={2}
                          className="border border-black py-1 px-1 text-center w-[16%] bg-neutral-200 align-middle truncate"
                        >
                          OBSERVAÇÃO
                        </th>
                      </tr>
                      <tr className="font-bold uppercase text-[10px]">
                        <th className="border border-black py-1 px-1 text-center bg-neutral-100">MAC</th>
                        <th className="border border-black py-1 px-1 text-center bg-neutral-100">
                          {isNationalExamClass(selectedClasse) && selectedPeriodo === 'III' ? 'EN' : 'NPT'}
                        </th>
                        <th className="border border-black py-1 px-1 text-center bg-neutral-200">
                          {isNationalExamClass(selectedClasse) && selectedPeriodo === 'III'
                            ? 'MFED'
                            : `MT${selectedPeriodo === 'I' ? '1' : selectedPeriodo === 'II' ? '2' : '3'}`}
                        </th>
                      </tr>
                    </>
                  ) : (
                    <>
                      <tr className="font-bold uppercase text-[9px] sm:text-[10px]">
                        <th
                          rowSpan={2}
                          className="border border-black py-1 px-0.5 text-center w-[4%] bg-white align-middle"
                        >
                          N.º                         </th>
                        <th
                          rowSpan={2}
                          className="border border-black py-1 px-1.5 text-center w-[26%] bg-white align-middle truncate"
                        >
                          NOME COMPLETO
                        </th>
                        <th colSpan={3} className="border border-black py-1 px-0.5 text-center w-[18%] bg-neutral-100">
                          1º TRIMESTRE
                        </th>
                        <th colSpan={3} className="border border-black py-1 px-0.5 text-center w-[18%] bg-neutral-100">
                          2º TRIMESTRE
                        </th>
                        <th colSpan={3} className="border border-black py-1 px-0.5 text-center w-[18%] bg-neutral-100">
                          3º TRIMESTRE
                        </th>
                        <th
                          rowSpan={2}
                          className="border border-black py-1 px-0.5 text-center w-[6%] bg-neutral-200 align-middle"
                        >
                          {isNationalExamClass(selectedClasse) ? 'MFED' : 'MFD'}
                        </th>
                        <th
                          rowSpan={2}
                          className="border border-black py-1 px-1 text-center w-[10%] bg-neutral-200 align-middle truncate"
                        >
                          OBSERVAÇÃO
                        </th>
                      </tr>
                      <tr className="font-bold uppercase text-[8px] sm:text-[9px]">
                        <th className="border border-black py-0.5 px-0.5 text-center bg-neutral-100">MAC</th>
                        <th className="border border-black py-0.5 px-0.5 text-center bg-neutral-100">NPT</th>
                        <th className="border border-black py-0.5 px-0.5 text-center bg-neutral-200">MT1</th>
                        <th className="border border-black py-0.5 px-0.5 text-center bg-neutral-100">MAC</th>
                        <th className="border border-black py-0.5 px-0.5 text-center bg-neutral-100">NPT</th>
                        <th className="border border-black py-0.5 px-0.5 text-center bg-neutral-200">MT2</th>
                        <th className="border border-black py-0.5 px-0.5 text-center bg-neutral-100">MAC</th>
                        <th className="border border-black py-0.5 px-0.5 text-center bg-neutral-100">
                          {isNationalExamClass(selectedClasse) ? 'EN' : 'NPT'}
                        </th>
                        <th className="border border-black py-0.5 px-0.5 text-center bg-neutral-200">MT3</th>
                      </tr>
                    </>
                  )}
                </thead>
                <tbody>
                  {Array.from({ length: Math.max(25, modalScopedStudents.length) }, (_, idx) => {
                    const st = modalScopedStudents[idx];
                    if (!st) {
                      return (
                        <tr key={`empty-line-${idx}`} className="h-5">
                          <td className="border border-black px-1 text-left">{idx + 1}.</td>
                          <td className="border border-black px-1.5 truncate"></td>
                          {isAllDisciplines ? (
                            <>
                              {classDisciplinas.map((subj) => (
                                <td key={subj} className="border border-black px-0.5 text-center"></td>
                              ))}
                              <td className="border border-black px-0.5 text-center bg-neutral-100/80"></td>
                              <td className="border border-black px-1 text-center bg-neutral-100/80"></td>
                            </>
                          ) : !isFinal ? (
                            <>
                              <td className="border border-black px-1 text-center"></td>
                              <td className="border border-black px-1 text-center"></td>
                              <td className="border border-black px-1 text-center bg-neutral-100/80"></td>
                              <td className="border border-black px-1 text-center bg-neutral-100/80"></td>
                            </>
                          ) : (
                            <>
                              <td className="border border-black px-0.5 text-center"></td>
                              <td className="border border-black px-0.5 text-center"></td>
                              <td className="border border-black px-0.5 text-center bg-neutral-100/80"></td>
                              <td className="border border-black px-0.5 text-center"></td>
                              <td className="border border-black px-0.5 text-center"></td>
                              <td className="border border-black px-0.5 text-center bg-neutral-100/80"></td>
                              <td className="border border-black px-0.5 text-center"></td>
                              <td className="border border-black px-0.5 text-center"></td>
                              <td className="border border-black px-0.5 text-center bg-neutral-100/80"></td>
                              <td className="border border-black px-0.5 text-center bg-neutral-100/80"></td>
                              <td className="border border-black px-1 text-center bg-neutral-100/80"></td>
                            </>
                          )}
                        </tr>
                      );
                    }

                    if (isAllDisciplines) {
                      const scores = classDisciplinas.map((subj) => ({
                        subj,
                        val: getActivePeriodScore(st, subj),
                      }));
                      const validVals = scores
                        .map((x) => x.val)
                        .filter((v): v is number => v !== null);
                      const mediaPeriodo =
                        validVals.length > 0
                          ? validVals.reduce((acc, v) => acc + v, 0) / validVals.length
                          : null;
                      const pass =
                        mediaPeriodo !== null &&
                        isPassingGradeForClass(mediaPeriodo, selectedClasse);
                      const finalEval =
                        isFinal && validVals.length > 0
                          ? evaluateStudentDecretoOutcome({
                              classe: selectedClasse,
                              subjectScores: scores
                                .filter((x): x is { subj: string; val: number } => x.val !== null)
                                .map((x) => ({ subject: x.subj, finalScore: x.val })),
                            })
                          : null;
                      const obsText =
                        mediaPeriodo === null
                          ? ''
                          : isFinal && finalEval
                          ? finalEval.status
                          : pass
                          ? 'Positiva'
                          : 'Negativa';
                      const obsRed = isArt35NegativeMention(obsText);

                      return (
                        <tr key={st.id} className="h-5">
                          <td className="border border-black px-1 text-left">
                            {st.numeroChamada || idx + 1}.
                          </td>
                          <td className="border border-black px-1.5 font-medium truncate">{st.name}</td>
                          {scores.map(({ subj, val }) => {
                            const neg = val !== null && val > 0 && !isPassingGradeForClass(val, selectedClasse);
                            return (
                              <td
                                key={subj}
                                className={`border border-black px-0.5 text-center truncate ${
                                  neg ? 'text-red-700 font-bold' : ''
                                }`}
                              >
                                {val === null ? '' : formatGradeForClass(val, selectedClasse, 'compact')}
                              </td>
                            );
                          })}
                          <td
                            className={`border border-black px-0.5 text-center font-bold bg-neutral-100/80 truncate ${
                              mediaPeriodo !== null && mediaPeriodo > 0 && !pass ? 'text-red-700' : ''
                            }`}
                          >
                            {mediaPeriodo === null ? '' : formatGradeForClass(mediaPeriodo, selectedClasse, 'compact')}
                          </td>
                          <td
                            className={`border border-black px-1 text-center bg-neutral-100/80 truncate ${
                              obsRed ? 'text-red-700 font-bold' : ''
                            }`}
                          >
                            {obsText}
                          </td>
                        </tr>
                      );
                    }

                    const m = getStudentDisciplineMetrics(st, selectedDisciplineFilter);
                    const cellTone = (v: number) =>
                      v > 0 && !isPassingGradeForClass(v, selectedClasse) ? 'text-red-700 font-bold' : '';

                    if (!isFinal) {
                      const tri = m
                        ? selectedPeriodo === 'I'
                          ? m.t1
                          : selectedPeriodo === 'II'
                          ? m.t2
                          : m.t3
                        : null;
                      const pass = tri ? isPassingGradeForClass(tri.mt, selectedClasse) : false;
                      const obsText = tri ? (pass ? 'Positiva' : 'Negativa') : '';
                      return (
                        <tr key={st.id} className="h-5">
                          <td className="border border-black px-1 text-left">
                            {st.numeroChamada || idx + 1}.
                          </td>
                          <td className="border border-black px-1.5 font-medium truncate">{st.name}</td>
                          <td className={`border border-black px-1 text-center ${tri ? cellTone(tri.mac) : ''}`}>
                            {tri ? formatGradeForClass(tri.mac, selectedClasse, 'compact') : ''}
                          </td>
                          <td className={`border border-black px-1 text-center ${tri ? cellTone(tri.npt ?? tri.nt ?? 0) : ''}`}>
                            {tri ? formatGradeForClass(tri.npt ?? tri.nt ?? 0, selectedClasse, 'compact') : ''}
                          </td>
                          <td className={`border border-black px-1 text-center font-bold bg-neutral-100/80 ${tri ? cellTone(tri.mt) : ''}`}>
                            {tri ? formatGradeForClass(tri.mt, selectedClasse, 'compact') : ''}
                          </td>
                          <td
                            className={`border border-black px-1 text-center bg-neutral-100/80 truncate ${
                              isArt35NegativeMention(obsText) ? 'text-red-700 font-bold' : ''
                            }`}
                          >
                            {obsText}
                          </td>
                        </tr>
                      );
                    }

                    const pass = m ? isPassingGradeForClass(m.mfd, selectedClasse) : false;
                    const finalObsText = m ? (pass ? 'Transita' : 'Não Transita') : '';
                    return (
                      <tr key={st.id} className="h-5">
                        <td className="border border-black px-0.5 text-left">
                          {st.numeroChamada || idx + 1}.
                        </td>
                        <td className="border border-black px-1.5 font-medium truncate">{st.name}</td>
                        <td className={`border border-black px-0.5 text-center ${m ? cellTone(m.t1.mac) : ''}`}>
                          {m ? formatGradeForClass(m.t1.mac, selectedClasse, 'compact') : ''}
                        </td>
                        <td className={`border border-black px-0.5 text-center ${m ? cellTone(m.t1.npt ?? m.t1.nt ?? 0) : ''}`}>
                          {m ? formatGradeForClass(m.t1.npt ?? m.t1.nt ?? 0, selectedClasse, 'compact') : ''}
                        </td>
                        <td className={`border border-black px-0.5 text-center font-bold bg-neutral-100/80 ${m ? cellTone(m.t1.mt) : ''}`}>
                          {m ? formatGradeForClass(m.t1.mt, selectedClasse, 'compact') : ''}
                        </td>
                        <td className={`border border-black px-0.5 text-center ${m ? cellTone(m.t2.mac) : ''}`}>
                          {m ? formatGradeForClass(m.t2.mac, selectedClasse, 'compact') : ''}
                        </td>
                        <td className={`border border-black px-0.5 text-center ${m ? cellTone(m.t2.npt ?? m.t2.nt ?? 0) : ''}`}>
                          {m ? formatGradeForClass(m.t2.npt ?? m.t2.nt ?? 0, selectedClasse, 'compact') : ''}
                        </td>
                        <td className={`border border-black px-0.5 text-center font-bold bg-neutral-100/80 ${m ? cellTone(m.t2.mt) : ''}`}>
                          {m ? formatGradeForClass(m.t2.mt, selectedClasse, 'compact') : ''}
                        </td>
                        <td className={`border border-black px-0.5 text-center ${m ? cellTone(m.t3.mac) : ''}`}>
                          {m ? formatGradeForClass(m.t3.mac, selectedClasse, 'compact') : ''}
                        </td>
                        <td className={`border border-black px-0.5 text-center ${m ? cellTone(m.t3.npt ?? m.t3.nt ?? 0) : ''}`}>
                          {m ? formatGradeForClass(m.t3.npt ?? m.t3.nt ?? 0, selectedClasse, 'compact') : ''}
                        </td>
                        <td className={`border border-black px-0.5 text-center font-bold bg-neutral-100/80 ${m ? cellTone(m.t3.mt) : ''}`}>
                          {m ? formatGradeForClass(m.t3.mt, selectedClasse, 'compact') : ''}
                        </td>
                        <td className={`border border-black px-0.5 text-center font-bold bg-neutral-100/80 ${m ? cellTone(m.mfd) : ''}`}>
                          {m ? formatGradeForClass(m.mfd, selectedClasse, 'compact') : ''}
                        </td>
                        <td
                          className={`border border-black px-1 text-center bg-neutral-100/80 truncate ${
                            isArt35NegativeMention(finalObsText) ? 'text-red-700 font-bold' : ''
                          }`}
                        >
                          {finalObsText}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Rodapé Oficial de Assinaturas (Ministério da Educação — Dados Reais do Sistema) */}
            <div className="pt-7 pb-2 grid grid-cols-1 sm:grid-cols-2 gap-6 text-center font-serif text-xs text-black">
              {!isAllDisciplines && !isFinal ? (
                <>
                  <div>
                    <p className="font-bold uppercase" style={{ marginBottom: '36px' }}>O(A) Professor(a)</p>
                    <div
                      style={{
                        width: '215px',
                        maxWidth: '100%',
                        borderBottom: '1.5px solid #000000',
                        margin: '0 auto 6px auto',
                        height: '2px',
                      }}
                    />
                    <p className="font-bold text-[11px]">
                      {resolvedProfessorName || 'Sem docente atribuído'}
                    </p>
                  </div>
                  <div>
                    <p className="font-bold uppercase" style={{ marginBottom: '36px' }}>
                      O(A) Subdirector(a) Pedagógico(a)
                    </p>
                    <div
                      style={{
                        width: '215px',
                        maxWidth: '100%',
                        borderBottom: '1.5px solid #000000',
                        margin: '0 auto 6px auto',
                        height: '2px',
                      }}
                    />
                    <p className="font-bold text-[11px]">{resolvedSubDirectorName}</p>
                  </div>
                </>
              ) : (
                <>
                  <div>
                    <p className="font-bold uppercase" style={{ marginBottom: '36px' }}>
                      O(A) Subdirector(a) Pedagógico(a)
                    </p>
                    <div
                      style={{
                        width: '215px',
                        maxWidth: '100%',
                        borderBottom: '1.5px solid #000000',
                        margin: '0 auto 6px auto',
                        height: '2px',
                      }}
                    />
                    <p className="font-bold text-[11px]">{resolvedSubDirectorName}</p>
                  </div>
                  <div>
                    <p className="font-bold uppercase" style={{ marginBottom: '36px' }}>
                      O(A) Director(a) da Escola
                    </p>
                    <div
                      style={{
                        width: '215px',
                        maxWidth: '100%',
                        borderBottom: '1.5px solid #000000',
                        margin: '0 auto 6px auto',
                        height: '2px',
                      }}
                    />
                    <p className="font-bold text-[11px]">{resolvedDirectorName}</p>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
