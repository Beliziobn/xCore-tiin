import React, { useState, useMemo, useEffect } from 'react';
import { StudentProfile } from '../../data/teacherData';
import type { TeacherTurmaAssignment } from '../../types';
import { exportPautaToPDF, PautaMetadata } from '../../utils/pautaPdfExporter';
import { ActionProgressButton, ModalShell } from '../ui/SigrePrimitives';
import { SigreIcon } from '../ui/SigreIcon';
import { useSaveFeedback } from '../ui/SaveFeedbackProvider';
import { triggerHaptic } from '../../utils/haptics';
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
import {
  isFifthOrSixthClass,
  normalizeRegimePedagogico,
  type RegimePedagogico,
} from '../../data/educationStructure';
import { resolveTurmaRegimePedagogico } from '../../services/schoolStructureService';
import emblemAngolaImg from '../../assets/images/Emblem_of_Angola.svg.webp';
import { subscribeSigreBroadcast } from '../../utils/realtimeBroadcast';
import {
  runWithActionProgress,
} from '../../utils/actionProgress';
import { A4ScaledPreviewShell } from '../documents/A4ScaledPreviewShell';
import {
  InstitutionalSealCard,
  generateSigreAuthenticityCode,
} from '../common/InstitutionalSealCard';
import { getUserFriendlyExportError } from '../../utils/safeDynamicImport';

export interface PautaPdfExportModalProps {
  isOpen: boolean;
  onClose: () => void;
  students: StudentProfile[];
  metadata?: PautaMetadata;
  teacherAssignedTurmas?: TeacherTurmaAssignment[];
  teacherFallbackDisciplinas?: string;
  selectedDisciplineInitial?: string;
}

export const PautaPdfExportModal: React.FC<PautaPdfExportModalProps> = ({
  isOpen,
  onClose,
  students,
  metadata,
  teacherAssignedTurmas,
  teacherFallbackDisciplinas,
  selectedDisciplineInitial,
}) => {
  const safeMetadata: PautaMetadata = metadata || {};
  const hasTeacherScope = Boolean(teacherAssignedTurmas && teacherAssignedTurmas.length > 0);
  const [selectedClasse, setSelectedClasse] = useState<string>(safeMetadata.classe || '4ª Classe');
  const [selectedTurma, setSelectedTurma] = useState<string>(safeMetadata.turma || 'Turma A');
  const [selectedRegime56, setSelectedRegime56] = useState<RegimePedagogico>(() => {
    const initClasse = safeMetadata.classe || '4ª Classe';
    if (safeMetadata.regimePedagogico) {
      return normalizeRegimePedagogico(safeMetadata.regimePedagogico, 'REGIME_REGULAR');
    }
    if (isFifthOrSixthClass(initClasse)) {
      return (
        resolveTurmaRegimePedagogico({
          schoolId: safeMetadata.schoolId,
          schoolName: safeMetadata.escola,
          classe: initClasse,
          turma: safeMetadata.turma || 'Turma A',
          fallback: 'REGIME_REGULAR',
        }) || 'REGIME_REGULAR'
      );
    }
    return 'REGIME_REGULAR';
  });
  const [selectedPeriodo, setSelectedPeriodo] = useState<'I' | 'II' | 'III' | 'FINAL'>('I');
  const [selectedDisciplineFilter, setSelectedDisciplineFilter] = useState<string>(
    selectedDisciplineInitial || 'Matemática'
  );
  const { notifySuccess, notifyError } = useSaveFeedback();
  const [miniPautasTick, setMiniPautasTick] = useState(0);
  const [isExporting, setIsExporting] = useState(false);
  const [exportMessage, setExportMessage] = useState<string | null>(null);
  const [exportSuccess, setExportSuccess] = useState(false);

  const isSelected56 = isFifthOrSixthClass(selectedClasse);
  const activeRegimePedagogico = isSelected56 ? selectedRegime56 : undefined;
  const isAllDisciplines = selectedDisciplineFilter === 'TODAS';
  const isFinal = selectedPeriodo === 'FINAL';
  const classScale = useMemo(() => getGradingScaleForClass(selectedClasse), [selectedClasse]);
  const fullClassDisciplinas = useMemo(
    () => getDisciplinasForClass(selectedClasse, activeRegimePedagogico),
    [selectedClasse, activeRegimePedagogico]
  );

  const inferPdfAssignmentRegime = (
    asg: TeacherTurmaAssignment,
    normC: string
  ): RegimePedagogico | undefined => {
    if (!isFifthOrSixthClass(normC)) return undefined;
    const rawReg = (asg as any)?.regimePedagogico || (asg as any)?.regime_pedagogico;
    if (rawReg === 'MONODOCENCIA_ASSISTIDA' || rawReg === 'monodocencia_coadjuvada') {
      return 'MONODOCENCIA_ASSISTIDA';
    }
    if (rawReg === 'REGIME_REGULAR') return 'REGIME_REGULAR';
    const rawTurmaId = String((asg as any)?.turmaId || '');
    if (rawTurmaId.includes('monodocencia-assistida') || rawTurmaId.includes('monodocencia_assistida')) {
      return 'MONODOCENCIA_ASSISTIDA';
    }
    return resolveTurmaRegimePedagogico({
      schoolId: safeMetadata.schoolId,
      schoolName: safeMetadata.escola,
      classe: normC,
      turma: normalizeTurmaName(asg.turma),
      turmaId: rawTurmaId || undefined,
      fallback: 'REGIME_REGULAR',
    });
  };

  const scopedClassOptions = useMemo(() => {
    if (!hasTeacherScope || !teacherAssignedTurmas) return null;
    const seen = new Set<string>();
    const list: Array<{ value: string; classe: string; regime?: RegimePedagogico; label: string }> = [];
    for (const a of teacherAssignedTurmas) {
      const normC = normalizeClasseName(a.gradeClass);
      const reg = inferPdfAssignmentRegime(a, normC);
      const value = isFifthOrSixthClass(normC) ? `${normC}::${reg || 'REGIME_REGULAR'}` : normC;
      if (seen.has(value)) continue;
      seen.add(value);
      const label = isFifthOrSixthClass(normC)
        ? `${normC} — ${reg === 'MONODOCENCIA_ASSISTIDA' ? 'Monodocência Assistida' : 'Regime Geral'}`
        : normC;
      list.push({ value, classe: normC, regime: reg, label });
    }
    return list;
  }, [hasTeacherScope, teacherAssignedTurmas, safeMetadata.schoolId, safeMetadata.escola]);

  const scopedTurmasForClass = useMemo(() => {
    if (!hasTeacherScope || !teacherAssignedTurmas) return null;
    const normC = normalizeClasseName(selectedClasse);
    return Array.from(
      new Set(
        teacherAssignedTurmas
          .filter((a) => {
            if (normalizeClasseName(a.gradeClass) !== normC) return false;
            if (isFifthOrSixthClass(normC) && activeRegimePedagogico) {
              const reg = inferPdfAssignmentRegime(a, normC);
              if (reg && reg !== activeRegimePedagogico) return false;
            }
            return true;
          })
          .map((a) => normalizeTurmaName(a.turma))
      )
    );
  }, [hasTeacherScope, teacherAssignedTurmas, selectedClasse, activeRegimePedagogico, safeMetadata.schoolId, safeMetadata.escola]);

  const classDisciplinas = useMemo(() => {
    if (!hasTeacherScope || !teacherAssignedTurmas) return fullClassDisciplinas;
    const normC = normalizeClasseName(selectedClasse);
    const normT = normalizeTurmaName(selectedTurma);
    const matches = teacherAssignedTurmas.filter(
      (a) => normalizeClasseName(a.gradeClass) === normC && normalizeTurmaName(a.turma) === normT
    );
    if (matches.length === 0) return fullClassDisciplinas;
    const merged = matches.flatMap((m) =>
      getAssignedDisciplinasForTeacherTurma(
        m.subject,
        teacherFallbackDisciplinas,
        selectedClasse,
        activeRegimePedagogico
      )
    );
    return merged.length > 0 ? Array.from(new Set(merged)) : fullClassDisciplinas;
  }, [
    hasTeacherScope,
    teacherAssignedTurmas,
    teacherFallbackDisciplinas,
    selectedClasse,
    selectedTurma,
    fullClassDisciplinas,
    activeRegimePedagogico,
  ]);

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
    const targetClasse = safeMetadata.classe || selectedClasse;
    const targetTurma = safeMetadata.turma || selectedTurma;
    if (isFifthOrSixthClass(targetClasse)) {
      if (safeMetadata.regimePedagogico) {
        setSelectedRegime56(
          normalizeRegimePedagogico(safeMetadata.regimePedagogico, 'REGIME_REGULAR')
        );
      } else {
        setSelectedRegime56(
          resolveTurmaRegimePedagogico({
            schoolId: safeMetadata.schoolId,
            schoolName: safeMetadata.escola,
            classe: targetClasse,
            turma: targetTurma,
            fallback: 'REGIME_REGULAR',
          }) || 'REGIME_REGULAR'
        );
      }
    }
  }, [isOpen, safeMetadata.classe, safeMetadata.turma, safeMetadata.regimePedagogico, safeMetadata.schoolId, safeMetadata.escola, selectedDisciplineInitial]);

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
    const unsubBroadcast = subscribeSigreBroadcast((ev) => {
      const msgType = ev?.data?.type;
      if (
        msgType === 'MINI_PAUTAS_UPDATED' ||
        msgType === 'TEACHER_ASSIGNMENTS_UPDATED' ||
        msgType === 'CARGO_UPDATED' ||
        msgType === 'SCHOOLS_UPDATED'
      ) {
        onUpdated();
      }
    });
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
      unsubBroadcast();
    };
  }, []);

  const consolidatedForModal = useMemo(() => {
    const turma = selectedTurma || safeMetadata.turma || 'Turma A';
    const escola =
      safeMetadata.escola ||
      students[0]?.escola ||
      (students[0] as any)?.schoolName ||
      '';
    const resolvedSchoolId =
      safeMetadata.schoolId ||
      (students[0] as any)?.schoolId ||
      undefined;
    return consolidateTurmaPauta(
      selectedClasse,
      turma,
      escola,
      safeMetadata.sala,
      resolvedSchoolId,
      activeRegimePedagogico
    );
  }, [selectedClasse, selectedTurma, safeMetadata.turma, safeMetadata.escola, safeMetadata.schoolId, safeMetadata.sala, students, isOpen, miniPautasTick, activeRegimePedagogico]);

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
      low.includes('professor(a) titular');
    return !isFake ? cleanProp : '';
  }, [safeMetadata.professorTitular, isAllDisciplines, consolidatedForModal, selectedDisciplineFilter]);

  const schoolLeadership = useMemo(() => {
    return resolveSchoolLeadership(null, resolvedSchoolName);
  }, [resolvedSchoolName, miniPautasTick]);

  const resolvedDirectorName = schoolLeadership.directorName;
  const resolvedSubDirectorName = schoolLeadership.subdirectorPedagogicoName;

  const [issuedSeal, setIssuedSeal] = useState<{
    timestampIso: string;
    authenticityCode: string;
  } | null>(null);

  useEffect(() => {
    if (!isOpen) setIssuedSeal(null);
  }, [isOpen, selectedClasse, selectedTurma, selectedPeriodo, selectedDisciplineFilter]);

  const handleDownload = async () => {
    if (isExporting) return;
    setIsExporting(true);
    setExportSuccess(false);
    const turmaDisplay = `${selectedClasse} ${selectedTurma || safeMetadata.turma || 'Turma A'}`.trim();
    const totalAlunos = modalScopedStudents.length;
    setExportMessage(`A auditar notas, faltas e critérios de transição da ${turmaDisplay}...`);

    try {
      await runWithActionProgress(
        {
          label: `Pauta Oficial A4 — ${turmaDisplay}`,
          detail: `A auditar notas, faltas e critérios de transição da ${turmaDisplay}...`,
          doneDetail: 'Pauta Oficial A4 concluída e pronta.',
          category: 'pdf',
        },
        async (report) => {
          report(28, `A auditar notas, faltas e critérios de transição da ${turmaDisplay}...`);
          const stage2Msg = `A calcular médias finais e situações pedagógicas de ${totalAlunos} alunos...`;
          report(58, stage2Msg);
          setExportMessage(stage2Msg);

          const stage3Msg = 'A diagramar folha oficial A4 com insígnia e assinatura da Direcção...';
          report(82, stage3Msg);
          setExportMessage(stage3Msg);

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
              schoolId: safeMetadata.schoolId,
              regimePedagogico: activeRegimePedagogico,
            },
            mode: isAllDisciplines ? 'geral' : 'disciplina',
            periodo: selectedPeriodo,
            selectedDiscipline: selectedDisciplineFilter,
            onProgress: (msg) => {
              setExportMessage(msg);
              report(94, msg);
            },
          });
        }
      );

      const timestampIso = new Date().toISOString();
      const authenticityCode = generateSigreAuthenticityCode({
        classe: selectedClasse,
        turma: selectedTurma || safeMetadata.turma || 'Turma A',
        disciplina: isAllDisciplines ? 'GERAL' : selectedDisciplineFilter,
        periodo: selectedPeriodo,
        schoolName: resolvedSchoolName,
        timestampIso,
      });
      setIssuedSeal({ timestampIso, authenticityCode });
      setExportSuccess(true);
      triggerHaptic('seal');
      notifySuccess('Pauta Oficial A4 concluída e descarregada.');
      setExportMessage('Pauta Oficial A4 concluída e pronta.');
      setTimeout(() => {
        setExportSuccess(false);
        setExportMessage(null);
      }, 4000);
    } catch (err) {
      triggerHaptic('warning');
      const friendly = getUserFriendlyExportError(
        err,
        'Não foi possível gerar o PDF da pauta. Tente novamente ou utilize Imprimir A4.'
      );
      notifyError(friendly);
      setExportMessage(friendly);
      setTimeout(() => setExportMessage(null), 5000);
    } finally {
      setIsExporting(false);
    }
  };

  const handlePrint = () => {
    triggerHaptic('selection');
    window.print();
  };

  if (!isOpen) return null;

  return (
    <ModalShell
      id="pauta-pdf-export-modal"
      isOpen={isOpen}
      onClose={onClose}
      closeOnEscape={!isExporting}
      title={
        isFinal
          ? 'Pauta Final (PDF)'
          : isAllDisciplines
            ? `Pauta do ${selectedPeriodo}º Trimestre (PDF)`
            : `Mini-Pauta do ${selectedPeriodo}º Trimestre (PDF)`
      }
      icon={<SigreIcon name="workspace_premium" size={20} />}
      maxWidthClass="max-w-6xl"
      bodyClassName="flex-1 flex flex-col overflow-hidden bg-[#F3F5F8] print:bg-white"
      printClean
    >

        {/* Modal Toolbar: Configuração Independente de Período, Disciplina e Classe */}
        <div className="no-print print:hidden p-4 sm:p-5 bg-[#F3F5F8] border-b border-[#E8E8ED] flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex flex-wrap items-center gap-2.5">
            {/* 1. Seletor de Período (Iº, IIº, IIIº Trimestre ou Pauta Final) */}
            <div className="flex flex-wrap items-center bg-white rounded-full p-1 ring-1 ring-[#E8E8ED] w-full sm:w-auto gap-1">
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
                  onClick={() => {
                    triggerHaptic('selection');
                    setSelectedPeriodo(p.id);
                  }}
                  className={`flex-1 sm:flex-initial px-3.5 py-1.5 rounded-full text-xs font-semibold transition-all active:scale-[0.97] cursor-pointer whitespace-nowrap ${
                    selectedPeriodo === p.id
                      ? 'bg-[#E05A4F] text-white shadow-[var(--shadow-soft-pill)]'
                      : 'text-[#6E6E73] hover:text-[#1E2024]'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>

            {/* 2. Seletor de Disciplina */}
            <div className="flex items-center gap-1.5 bg-white ring-1 ring-[#E8E8ED] rounded-full px-3.5 py-2">
              <SigreIcon name="menu_book" size={14} className="text-[#383B42]" />
              <span className="text-xs font-semibold text-[#6E6E73]">Disciplina:</span>
              <select
                value={selectedDisciplineFilter}
                onChange={(e) => {
                  triggerHaptic('selection');
                  setSelectedDisciplineFilter(e.target.value);
                }}
                className="text-xs font-semibold text-[#1E2024] bg-transparent outline-none cursor-pointer"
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
            <div className="flex items-center gap-1.5 bg-white ring-1 ring-[#E8E8ED] rounded-full px-3.5 py-2">
              <SigreIcon name="school" size={14} className="text-[#383B42]" />
              <span className="text-xs font-semibold text-[#6E6E73]">Classe:</span>
              <select
                value={
                  isFifthOrSixthClass(selectedClasse)
                    ? `${selectedClasse}::${selectedRegime56}`
                    : selectedClasse
                }
                onChange={(e) => {
                  const [nextC, rawReg] = e.target.value.split('::');
                  const explicitReg =
                    rawReg === 'MONODOCENCIA_ASSISTIDA' || rawReg === 'REGIME_REGULAR'
                      ? (rawReg as RegimePedagogico)
                      : undefined;
                  setSelectedClasse(nextC);
                  if (explicitReg) setSelectedRegime56(explicitReg);
                  if (hasTeacherScope && teacherAssignedTurmas) {
                    const turmasForNext = Array.from(
                      new Set(
                        teacherAssignedTurmas
                          .filter((a) => {
                            if (normalizeClasseName(a.gradeClass) !== normalizeClasseName(nextC)) {
                              return false;
                            }
                            if (explicitReg && isFifthOrSixthClass(nextC)) {
                              const reg = inferPdfAssignmentRegime(a, normalizeClasseName(nextC));
                              if (reg && reg !== explicitReg) return false;
                            }
                            return true;
                          })
                          .map((a) => normalizeTurmaName(a.turma))
                      )
                    );
                    if (turmasForNext.length > 0 && !turmasForNext.includes(normalizeTurmaName(selectedTurma))) {
                      setSelectedTurma(turmasForNext[0]);
                    }
                    const nextDiscs = getDisciplinasForClass(nextC, explicitReg);
                    if (selectedDisciplineFilter !== 'TODAS' && !nextDiscs.includes(selectedDisciplineFilter)) {
                      setSelectedDisciplineFilter(nextDiscs[0] || 'Língua Portuguesa');
                    }
                  } else {
                    const nextRegime = isFifthOrSixthClass(nextC)
                      ? explicitReg ||
                        resolveTurmaRegimePedagogico({
                          schoolId: safeMetadata.schoolId,
                          schoolName: safeMetadata.escola,
                          classe: nextC,
                          turma: selectedTurma,
                          fallback: selectedRegime56,
                        }) ||
                        selectedRegime56
                      : undefined;
                    if (nextRegime) setSelectedRegime56(nextRegime);
                    const nextDiscs = getDisciplinasForClass(nextC, nextRegime);
                    if (selectedDisciplineFilter !== 'TODAS' && !nextDiscs.includes(selectedDisciplineFilter)) {
                      setSelectedDisciplineFilter(nextDiscs[0] || 'Língua Portuguesa');
                    }
                  }
                }}
                className="text-xs font-semibold text-[#1E2024] bg-transparent outline-none cursor-pointer"
              >
                {scopedClassOptions && scopedClassOptions.length > 0 ? (
                  scopedClassOptions.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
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
                    <optgroup label="Ensino Primário — 5.ª e 6.ª Classes (0–10 · Anexo I)">
                      <option value="5ª Classe::REGIME_REGULAR">5ª Classe — Regime Geral (9 disc.)</option>
                      <option value="5ª Classe::MONODOCENCIA_ASSISTIDA">5ª Classe — Monodocência Assistida (7 disc.)</option>
                      <option value="6ª Classe::REGIME_REGULAR">6ª Classe — Regime Geral (9 disc.)</option>
                      <option value="6ª Classe::MONODOCENCIA_ASSISTIDA">6ª Classe — Monodocência Assistida (7 disc.)</option>
                    </optgroup>
                    <optgroup label="PRAEER, Mista 1–10 Valores + Qualitativa (Anexo I)">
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
              <div className="flex items-center gap-1.5 bg-white ring-1 ring-[#E8E8ED] rounded-full px-3.5 py-2">
                <span className="text-xs font-semibold text-[#6E6E73]">Turma:</span>
                <select
                  value={selectedTurma}
                  onChange={(e) => {
                    triggerHaptic('selection');
                    const nextT = e.target.value;
                    setSelectedTurma(nextT);
                    if (isFifthOrSixthClass(selectedClasse)) {
                      setSelectedRegime56(
                        resolveTurmaRegimePedagogico({
                          schoolId: safeMetadata.schoolId,
                          schoolName: safeMetadata.escola,
                          classe: selectedClasse,
                          turma: nextT,
                          fallback: selectedRegime56,
                        }) || selectedRegime56
                      );
                    }
                  }}
                  className="text-xs font-semibold text-[#1E2024] bg-transparent outline-none cursor-pointer"
                >
                  {scopedTurmasForClass.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {isSelected56 && (
              <div className="inline-flex items-center p-0.5 rounded-full bg-white ring-1 ring-[#E8E8ED]">
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic('selection');
                    setSelectedRegime56('REGIME_REGULAR');
                  }}
                  className={`px-3 py-1.5 rounded-full text-[11px] font-semibold transition-all active:scale-[0.97] cursor-pointer ${
                    selectedRegime56 === 'REGIME_REGULAR'
                      ? 'bg-[#1E2024] text-white shadow-[var(--shadow-soft-pill)]'
                      : 'text-[#6E6E73] hover:text-[#1E2024]'
                  }`}
                >
                  Regime Regular · 9 disc.
                </button>
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic('selection');
                    setSelectedRegime56('MONODOCENCIA_ASSISTIDA');
                  }}
                  className={`px-3 py-1.5 rounded-full text-[11px] font-semibold transition-all active:scale-[0.97] cursor-pointer ${
                    selectedRegime56 === 'MONODOCENCIA_ASSISTIDA'
                      ? 'bg-[#FDECEB] text-[#C94237] shadow-[var(--shadow-soft-pill)]'
                      : 'text-[#6E6E73] hover:text-[#1E2024]'
                  }`}
                >
                  Monodocência Assistida · 7 disc.
                </button>
              </div>
            )}
          </div>

          {/* Botões de Ação de Download e Impressão */}
          <div className="flex items-center gap-2.5 w-full sm:w-auto">
            <button
              onClick={handlePrint}
              className="inline-flex items-center justify-center gap-1.5 text-xs font-semibold text-[#1E2024] bg-white hover:bg-[#F3F5F8] ring-1 ring-[#E8E8ED] px-4 py-2 rounded-full transition-all active:scale-[0.97] cursor-pointer"
              title="Imprimir visualização da pauta"
            >
              <SigreIcon name="print" size={16} className="text-[#383B42]" />
              <span>Imprimir</span>
            </button>

            <ActionProgressButton
              id="btn-baixar-pauta-pdf-action"
              type="button"
              variant="primary"
              size="sm"
              actionKey={`pauta-pdf-${selectedClasse}-${selectedTurma}-${selectedPeriodo}`}
              onClick={handleDownload}
              busy={isExporting}
              busyLabel="A gerar PDF..."
              icon={<SigreIcon name={exportSuccess ? 'check' : 'download'} size={16} />}
              label={
                exportSuccess
                  ? 'PDF Descarregado!'
                  : `Descarregar ${
                      selectedPeriodo === 'FINAL'
                        ? 'Pauta Final'
                        : isAllDisciplines
                          ? `Pauta Final ${selectedPeriodo}º Trim.`
                          : `Mini-Pauta ${selectedPeriodo}º Trim.`
                    } (${isAllDisciplines ? 'Todas' : selectedDisciplineFilter})`
              }
            />
          </div>
        </div>

        {/* Notificação de Status */}
        {exportMessage && (
          <div className="no-print print:hidden px-5 py-2.5 text-xs font-semibold flex items-center gap-2 border-b bg-[#F3F5F8] text-[#1E2024] border-[#E8E8ED] shrink-0">
            <SigreIcon
              name={exportSuccess ? 'check_circle' : 'progress_activity'}
              size={16}
              spinning={!exportSuccess}
              className="text-[#E05A4F] shrink-0"
            />
            <span>{exportMessage}</span>
          </div>
        )}

        {/* Modal Body: Documento Escolar Único */}
        <div className="flex-1 overflow-y-auto overflow-x-auto p-2.5 sm:p-6 bg-[#F3F5F8] print:p-0 print:bg-white print:overflow-visible space-y-4">
          {issuedSeal && (
            <div className="no-print print:hidden max-w-4xl mx-auto">
              <InstitutionalSealCard
                variant="success"
                badgeLabel="PAUTA OFICIAL EMITIDA"
                title={isFinal ? 'Pauta Final Exportada em PDF' : `Pauta do ${selectedPeriodo}º Trimestre Exportada`}
                subtitle={`${selectedClasse} · ${selectedTurma || safeMetadata.turma || 'Turma A'} · ${isAllDisciplines ? 'Todas as Disciplinas' : selectedDisciplineFilter}`}
                metrics={[
                  { label: 'Alunos', value: modalScopedStudents.length, tone: 'neutral' },
                  { label: 'Período', value: isFinal ? 'Final' : `${selectedPeriodo}º Trim.`, tone: 'neutral' },
                ]}
                signerName={resolvedDirectorName}
                signerRole="Director(a) da Escola"
                schoolName={resolvedSchoolName}
                timestampIso={issuedSeal.timestampIso}
                authenticityCode={issuedSeal.authenticityCode}
                primaryAction={{
                  label: 'Imprimir A4',
                  icon: 'print',
                  onClick: handlePrint,
                }}
                secondaryAction={{
                  label: 'Fechar',
                  icon: 'close',
                  onClick: onClose,
                }}
              />
            </div>
          )}

          <A4ScaledPreviewShell
            orientation="landscape"
            title={isFinal ? 'Pauta Final (Paisagem)' : `Pauta ${selectedPeriodo}º Trimestre (Paisagem)`}
            onPrint={handlePrint}
          >
            <div
              id="pauta-pdf-export-sheet"
              className="bg-white w-[1123px] max-w-none mx-auto shadow-[var(--shadow-soft-card)] ring-1 ring-[#E8E8ED] p-8 text-black box-border print:w-full print:max-w-none print:ring-0 print:shadow-none print:p-0 print:overflow-visible"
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
          </A4ScaledPreviewShell>
        </div>
    </ModalShell>
  );
};
