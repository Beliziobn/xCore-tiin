import React, { useState, useEffect, useMemo } from 'react';
import { 
  User, 
  ArrowLeft, 
  CheckCircle, 
  Save, 
  Award, 
  BookOpen, 
  ChevronLeft, 
  ChevronRight, 
  Phone, 
  FileText, 
  Calendar, 
  FileCheck, 
  MapPin, 
  Lock, 
  ChevronDown, 
  ChevronUp, 
  Megaphone, 
  LayoutDashboard, 
  GraduationCap,
  Sparkles,
  Check,
  Download
} from 'lucide-react';
import { StudentProfile, StudentGrade, defaultDisciplinasList } from '../../data/teacherData';
import { getDemandStatus, getStoredAnnouncements, isAnnouncementExpired } from '../../utils/announcementStorage';
import { ProfilePhotoUploader } from '../ProfilePhotoUploader';
import { AnnouncementDetailModal } from '../announcements/AnnouncementDetailModal';
import { StudentGradeHistoryChart } from '../charts/StudentGradeHistoryChart';
import { SchoolAnnouncement, TeacherTurmaAssignment, UserAccount } from '../../types';
import {
  getStoredTeachers,
  getEffectiveTeacherAssignments,
  getTeacherAssignmentTimestamp,
  isSameCanonicalTeacher,
} from '../../utils/teacherStorage';
import { areSameCanonicalSchool, isPlaceholderSchoolName } from '../../utils/schoolMatcher';
import {
  buildCanonicalMiniPautaId,
  calculateTrimesterAverage,
  getAssignedDisciplinasForTeacherTurma,
  getDisciplinasForClass,
  getGradingScaleForClass,
  getOfficialQualitativeLabel,
  getOfficialReportMetadata,
  getSpecialEvaluationAccommodations,
  getStoredMiniPautas,
  normalizeGradeForClassScale,
  numericToQualitativeLabel,
  qualitativeLabelToNumeric,
  QualitativeRatingLabel,
  roundOfficialUnit,
  saveTeacherMiniPauta,
} from '../../utils/miniPautaStorage';
import { normalizeClasseName, normalizeTurmaName } from '../../utils/turmaStudentsService';
import { resolveSchoolDirectorName } from '../../utils/authApprovalStorage';
import { exportStudentBoletimNotasToPDF } from '../../utils/boletimPdfExporter';

export type EducationalRegime = 'iniciacao' | 'primario_1_6' | 'secundario_7_9';

export type QualitativeGrade = QualitativeRatingLabel;

export const QUALITATIVE_RATINGS: {
  label: QualitativeGrade;
  sigla: string;
  score: number;
  badgeClass: string;
}[] = [
  { label: 'Excelente', sigla: 'E', score: 9, badgeClass: 'bg-neutral-100 text-neutral-900 border-neutral-300' },
  { label: 'Bom', sigla: 'B', score: 7, badgeClass: 'bg-neutral-100 text-neutral-900 border-neutral-300' },
  { label: 'Suficiente', sigla: 'S', score: 5, badgeClass: 'bg-neutral-100 text-neutral-800 border-neutral-300' },
  { label: 'Insuficiente', sigla: 'I', score: 3, badgeClass: 'bg-white text-red-700 border-red-300 font-bold' },
];

export function getRegimeForClass(classeStr: string = ''): EducationalRegime {
  const scale = getGradingScaleForClass(classeStr);
  if (scale.type === 'qualitativo') return 'iniciacao';
  if (scale.type === 'escala_0_20') return 'secundario_7_9';
  return 'primario_1_6';
}

export function scoreToQualitativeRating(score: number): QualitativeGrade {
  return numericToQualitativeLabel(score, 10);
}

export function numberToQualitativeGrade(val: number, maxScale: 10 | 20 = 10): QualitativeGrade {
  return numericToQualitativeLabel(val, maxScale);
}

export function qualitativeGradeToNumber(val: QualitativeGrade, maxScale: 10 | 20 = 10): number {
  return qualitativeLabelToNumeric(val, maxScale);
}

export type StudentProfileTab = 'resumo' | 'dados-pessoais' | 'desempenho' | 'documentos' | 'avisos';

interface StudentProfilePageProps {
  student?: StudentProfile;
  onBackToClass?: () => void;
  onBack?: () => void;
  onSaveStudent: (updatedStudent: StudentProfile) => void;
  allStudents?: StudentProfile[];
  onSelectAnotherStudent?: (student: StudentProfile) => void;
  currentUser?: UserAccount | null;
}

export const StudentProfilePage: React.FC<StudentProfilePageProps> = ({
  student,
  onBackToClass,
  onBack,
  onSaveStudent,
  allStudents = [],
  onSelectAnotherStudent,
  currentUser,
}) => {
  // Fallback neutro caso student não seja fornecido
  const currentStudent: StudentProfile = student || {
    id: 'student-empty',
    numeroChamada: 0,
    name: 'Sem Aluno Selecionado',
    genero: 'M',
    turma: '---',
    periodo: '---',
    classe: '---',
    sala: '---',
    encarregado: '---',
    telefone: '---',
    temDocumentos: false,
    presencaPercent: 0,
    disciplinas: defaultDisciplinasList,
    grades: defaultDisciplinasList.map((subject) => ({
      subject,
      p1: 0,
      p2: 0,
      trabalho: 0,
      media: 0,
      status: 'Reprovado',
    })),
  };

  const detectedRegime = useMemo(() => getRegimeForClass(currentStudent.classe), [currentStudent.classe]);
  const [activeRegime, setActiveRegime] = useState<EducationalRegime>(detectedRegime);
  const [activeTab, setActiveTab] = useState<StudentProfileTab>('resumo');
  const [grades, setGrades] = useState<StudentGrade[]>(currentStudent.grades);
  const [encarregado, setEncarregado] = useState(currentStudent.encarregado);
  const [telefone, setTelefone] = useState(currentStudent.telefone);
  const [apreciacaoDescritiva, setApreciacaoDescritiva] = useState(
    currentStudent.apreciacaoDescritiva || currentStudent.observacoes || ''
  );
  const [studentPhoto, setStudentPhoto] = useState<string | null>(currentStudent.foto || null);
  const [selectedSubject, setSelectedSubject] = useState<string>(currentStudent.disciplinas[0] || 'Língua Portuguesa');
  const [selectedTrimestre, setSelectedTrimestre] = useState<'I' | 'II' | 'III'>('I');
  const [isSavedRecently, setIsSavedRecently] = useState(false);
  const [isMuralExpanded, setIsMuralExpanded] = useState(false);
  const [selectedAnnouncement, setSelectedAnnouncement] = useState<SchoolAnnouncement | null>(null);

  const studentAlbinismo = Boolean(
    currentStudent.albinismo || (currentStudent as any)?.registrationData?.albinismo
  );
  const studentTemNEE = Boolean(
    currentStudent.temNecessidadesEspeciais ||
      (currentStudent as any)?.isEnsinoEspecial ||
      (currentStudent as any)?.registrationData?.temNecessidadesEspeciais
  );
  const studentTiposDeficiencia: string[] = Array.isArray(currentStudent.tiposDeficiencia)
    ? currentStudent.tiposDeficiencia
    : Array.isArray((currentStudent as any)?.registrationData?.tiposDeficiencia)
    ? (currentStudent as any).registrationData.tiposDeficiencia
    : [];
  const evaluationAccommodations = useMemo(
    () =>
      getSpecialEvaluationAccommodations({
        albinismo: studentAlbinismo,
        temNecessidadesEspeciais: studentTemNEE,
        tiposDeficiencia: studentTiposDeficiencia,
      }),
    [studentAlbinismo, studentTemNEE, studentTiposDeficiencia]
  );
  const officialReportMeta = useMemo(
    () => getOfficialReportMetadata(currentStudent.classe || ''),
    [currentStudent.classe]
  );

  // Status oficial de lançamento de notas e permissão exclusiva do professor titular
  const demandStatus = useMemo(() => getDemandStatus('notas'), []);
  const isGradeEntryLocked = !demandStatus.isAllowed;
  const isProfessorUser = currentUser?.role === 'professor';

  const [teacherVersion, setTeacherVersion] = useState(0);
  const [miniPautasVersion, setMiniPautasVersion] = useState(0);

  useEffect(() => {
    const onTeachersUpdated = () => setTeacherVersion((v) => v + 1);
    const onMiniPautasUpdated = () => setMiniPautasVersion((v) => v + 1);
    const onStorageEvent = (e: StorageEvent) => {
      if (
        !e.key ||
        e.key === 'sigre_teacher_mini_pautas_v5_blank' ||
        e.key === 'ucore_teacher_students'
      ) {
        setMiniPautasVersion((v) => v + 1);
      }
      if (
        !e.key ||
        e.key === 'ucore_registered_teachers_v2' ||
        e.key === 'ucore_director_teachers_v1' ||
        e.key === 'ucore_admin_teachers' ||
        e.key === 'ucore_registered_users' ||
        e.key === 'ucore_teachers_sync_ping'
      ) {
        setTeacherVersion((v) => v + 1);
      }
    };
    let bc: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        bc = new BroadcastChannel('sigre_realtime_channel');
        bc.onmessage = (ev) => {
          if (ev?.data?.type === 'TEACHER_ASSIGNMENTS_UPDATED') {
            setTeacherVersion((v) => v + 1);
          } else if (ev?.data?.type === 'MINI_PAUTAS_UPDATED') {
            setMiniPautasVersion((v) => v + 1);
          }
        };
      } catch {}
    }
    window.addEventListener('ucore-teachers-updated', onTeachersUpdated);
    window.addEventListener('sigre-minipautas-updated', onMiniPautasUpdated);
    window.addEventListener('ucore-students-updated', onMiniPautasUpdated);
    window.addEventListener('sigre-data-synced', onTeachersUpdated);
    window.addEventListener('sigre-data-synced', onMiniPautasUpdated);
    window.addEventListener('storage', onStorageEvent);
    return () => {
      window.removeEventListener('ucore-teachers-updated', onTeachersUpdated);
      window.removeEventListener('sigre-minipautas-updated', onMiniPautasUpdated);
      window.removeEventListener('ucore-students-updated', onMiniPautasUpdated);
      window.removeEventListener('sigre-data-synced', onTeachersUpdated);
      window.removeEventListener('sigre-data-synced', onMiniPautasUpdated);
      window.removeEventListener('storage', onStorageEvent);
      if (bc) {
        try {
          bc.close();
        } catch {}
      }
    };
  }, []);

  const teacherAssignmentScope = useMemo(() => {
    if (!isProfessorUser || !currentUser) {
      return { assignedTurmas: [] as TeacherTurmaAssignment[], fallbackDisciplinas: '' };
    }
    const uEmail = (currentUser.email || '').trim().toLowerCase();
    const uName = `${currentUser.firstName || ''} ${currentUser.lastName || ''}`.trim();
    const cleanSchool = (currentUser.schoolName || '').trim();
    const userCand = {
      id: currentUser.id,
      biNif: currentUser.biNumber,
      email: uEmail,
      name: uName,
      schoolId: currentUser.schoolId,
      schoolName: cleanSchool,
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
        if (isSameCanonicalTeacher(t, userCand)) candidates.push(t);
      });

      const rawDir = localStorage.getItem('ucore_director_teachers_v1');
      if (rawDir) {
        const parsedDir = JSON.parse(rawDir);
        if (Array.isArray(parsedDir)) {
          parsedDir.forEach((t: any) => {
            if (isSameCanonicalTeacher(t, userCand)) candidates.push(t);
          });
        }
      }

      const rawAdmin = localStorage.getItem('ucore_admin_teachers');
      if (rawAdmin) {
        const parsedAdmin = JSON.parse(rawAdmin);
        if (Array.isArray(parsedAdmin)) {
          parsedAdmin.forEach((t: any) => {
            if (isSameCanonicalTeacher(t, userCand)) candidates.push(t);
          });
        }
      }

      const rawUsers = localStorage.getItem('ucore_registered_users');
      if (rawUsers) {
        const parsedUsers = JSON.parse(rawUsers);
        if (Array.isArray(parsedUsers)) {
          parsedUsers.forEach((u: any) => {
            if (
              u &&
              (Array.isArray(u.assignedTurmas) || typeof u._clearAssignments === 'boolean') &&
              isSameCanonicalTeacher(
                {
                  ...u,
                  biNif: u.biNumber || u.biNif,
                  name: `${u.firstName || ''} ${u.lastName || ''}`.trim() || u.name,
                },
                userCand
              )
            ) {
              candidates.push(u);
            }
          });
        }
      }

      if (candidates.length === 0) {
        return { assignedTurmas: [] as TeacherTurmaAssignment[], fallbackDisciplinas: '' };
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
        fallbackDisciplinas: bestRec.disciplinas || bestRec.subject || '',
      };
    } catch {}
    return { assignedTurmas: [] as TeacherTurmaAssignment[], fallbackDisciplinas: '' };
  }, [isProfessorUser, currentUser, teacherVersion]);

  const matchingAssignmentsForStudent = useMemo(() => {
    const stuC = normalizeClasseName(currentStudent.classe || '');
    const stuT = normalizeTurmaName(currentStudent.turma || '');
    return teacherAssignmentScope.assignedTurmas.filter(
      (a) => normalizeClasseName(a.gradeClass) === stuC && normalizeTurmaName(a.turma) === stuT
    );
  }, [teacherAssignmentScope.assignedTurmas, currentStudent.classe, currentStudent.turma]);

  const allowedSubjectsForStudent = useMemo(() => {
    if (!isProfessorUser || matchingAssignmentsForStudent.length === 0) return [] as string[];
    const merged = matchingAssignmentsForStudent.flatMap((asg) =>
      getAssignedDisciplinasForTeacherTurma(
        asg.subject,
        teacherAssignmentScope.fallbackDisciplinas,
        currentStudent.classe
      )
    );
    return Array.from(new Set(merged));
  }, [
    isProfessorUser,
    matchingAssignmentsForStudent,
    teacherAssignmentScope.fallbackDisciplinas,
    currentStudent.classe,
  ]);

  const canEditAnyGrade =
    isProfessorUser && !isGradeEntryLocked && matchingAssignmentsForStudent.length > 0;

  const canEditSubjectGrade = (subjectName: string) => {
    if (!canEditAnyGrade) return false;
    const normSubj = subjectName.trim().toLowerCase();
    return allowedSubjectsForStudent.some((d) => d.trim().toLowerCase() === normSubj);
  };

  // Carregar comunicados pertinentes
  const allAnnouncements = useMemo(() => getStoredAnnouncements(), []);
  const classAnnouncements = useMemo(() => {
    return allAnnouncements.filter(ad => ad.demandType === 'notas' || ad.demandType === 'geral');
  }, [allAnnouncements]);

  // Sincronização de estado se o aluno, o trimestre ou as mini-pautas mudarem
  useEffect(() => {
    const nextRegime = getRegimeForClass(currentStudent.classe);
    setActiveRegime(nextRegime);
    setEncarregado(currentStudent.encarregado);
    setTelefone(currentStudent.telefone);
    setApreciacaoDescritiva(currentStudent.apreciacaoDescritiva || currentStudent.observacoes || '');
    setStudentPhoto(currentStudent.foto || null);

    const maxScale = nextRegime === 'secundario_7_9' ? 20 : 10;
    const passing = nextRegime === 'secundario_7_9' ? 10 : 5;
    const normClasse = normalizeClasseName(currentStudent.classe || '');
    const normTurma = normalizeTurmaName(currentStudent.turma || '');
    const stuSchool = String((currentStudent as any).escola || (currentStudent as any).schoolName || currentUser?.schoolName || '').trim();
    const storedPautas = getStoredMiniPautas().filter((mp) => {
      if (
        normalizeClasseName(mp.classe || '') !== normClasse ||
        normalizeTurmaName(mp.turma || '') !== normTurma
      ) {
        return false;
      }
      if (
        stuSchool &&
        !isPlaceholderSchoolName(stuSchool) &&
        mp.schoolName &&
        !isPlaceholderSchoolName(mp.schoolName)
      ) {
        return areSameCanonicalSchool({ name: mp.schoolName }, { name: stuSchool });
      }
      return true;
    });

    const trimKey = selectedTrimestre === 'II' ? 't2' : selectedTrimestre === 'III' ? 't3' : 't1';

    const officialDiscs = getDisciplinasForClass(currentStudent.classe || '');
    const existingGradesMap = new Map<string, StudentGrade>();
    (currentStudent.grades || []).forEach((g) => {
      if (g?.subject) existingGradesMap.set(g.subject.trim().toLowerCase(), g);
    });
    const combinedSubjects: string[] = [...officialDiscs];
    storedPautas.forEach((mp) => {
      if (mp.disciplina && !combinedSubjects.some((d) => d.trim().toLowerCase() === mp.disciplina.trim().toLowerCase())) {
        combinedSubjects.push(mp.disciplina);
      }
    });

    const hydrated = combinedSubjects.map((subj) => {
      const g = existingGradesMap.get(subj.trim().toLowerCase()) || {
        subject: subj,
        p1: 0,
        p2: 0,
        trabalho: 0,
        media: 0,
        status: 'Recuperação' as const,
      };
      const matchedPauta = storedPautas.find(
        (mp) => (mp.disciplina || '').trim().toLowerCase() === subj.trim().toLowerCase()
      );
      const matchedRow = matchedPauta?.rows?.find(
        (r) =>
          r.studentId === currentStudent.id ||
          (r.nomeCompleto || '').trim().toLowerCase() === (currentStudent.name || '').trim().toLowerCase()
      );
      const trimGrades = matchedRow ? matchedRow[trimKey] : undefined;
      const trimNt = trimGrades ? (trimGrades.nt ?? trimGrades.npt ?? 0) : 0;
      const hasStoredTrim = Boolean(
        matchedRow &&
          (matchedPauta?.trimestresSubmetidos?.includes(selectedTrimestre) ||
            (trimGrades && (trimGrades.mac > 0 || trimNt > 0 || trimGrades.mt > 0)))
      );

      const rawP1 = hasStoredTrim ? (trimGrades?.mac ?? 0) : selectedTrimestre === 'I' ? (g.p1 ?? 0) : 0;
      const rawTrab = hasStoredTrim ? trimNt : selectedTrimestre === 'I' ? (g.trabalho ?? 0) : 0;

      const p1 =
        nextRegime === 'iniciacao'
          ? Math.max(0, Math.min(10, roundOfficialUnit(Number(rawP1) || 5)))
          : normalizeGradeForClassScale(rawP1, maxScale);
      const trabalho =
        nextRegime === 'iniciacao'
          ? Math.max(0, Math.min(10, roundOfficialUnit(Number(rawTrab) || 5)))
          : normalizeGradeForClassScale(rawTrab, maxScale);
      const media = calculateTrimesterAverage(p1, trabalho);
      return {
        ...g,
        subject: subj,
        p1,
        p2: 0,
        trabalho,
        media,
        status: (media >= passing ? 'Aprovado' : 'Recuperação') as 'Aprovado' | 'Recuperação',
      };
    });
    setGrades(hydrated);
  }, [currentStudent.id, currentStudent.classe, currentStudent.turma, selectedTrimestre, miniPautasVersion]);

  // Média Geral calculada (arredondamento oficial às unidades — Art. 16.º, n.º 2)
  const overallAverage = useMemo(() => {
    if (!grades || grades.length === 0) return 0;
    const sum = grades.reduce((acc, g) => acc + g.media, 0);
    return roundOfficialUnit(sum / grades.length);
  }, [grades]);

  // Situação Geral do Aluno
  const overallApproved = useMemo(() => {
    const threshold = activeRegime === 'secundario_7_9' ? 10 : 5;
    return overallAverage >= threshold;
  }, [overallAverage, activeRegime]);

  // Troca de Regime Avaliativo
  const handleRegimeChange = (newRegime: EducationalRegime) => {
    if (!canEditAnyGrade) return;
    setActiveRegime(newRegime);
    setGrades((prev) => {
      if (newRegime === 'primario_1_6') {
        return prev.map((g) => {
          const p1 = normalizeGradeForClassScale(g.p1, 10);
          const trabalho = normalizeGradeForClassScale(g.trabalho, 10);
          const media = calculateTrimesterAverage(p1, trabalho);
          return {
            ...g,
            p1,
            p2: 0,
            trabalho,
            media,
            status: media >= 5.0 ? 'Aprovado' : 'Recuperação',
          };
        });
      } else if (newRegime === 'secundario_7_9') {
        return prev.map((g) => {
          const p1 = normalizeGradeForClassScale(g.p1, 20);
          const trabalho = normalizeGradeForClassScale(g.trabalho, 20);
          const media = calculateTrimesterAverage(p1, trabalho);
          return {
            ...g,
            p1,
            p2: 0,
            trabalho,
            media,
            status: media >= 10.0 ? 'Aprovado' : 'Recuperação',
          };
        });
      }
      return prev;
    });
  };

  // Edição numérica de notas (fórmula oficial Decreto 424/25: MT = (MAC + NPT) / 2, arredondado às unidades)
  const handleNumericGradeChange = (index: number, field: 'p1' | 'trabalho', rawValue: number) => {
    const targetSubject = grades[index]?.subject || '';
    if (!canEditSubjectGrade(targetSubject)) return;

    const maxLimit = activeRegime === 'primario_1_6' ? 10 : 20;
    const passingThreshold = activeRegime === 'primario_1_6' ? 5 : 10;
    const clampedVal = roundOfficialUnit(Math.min(maxLimit, Math.max(0, isNaN(rawValue) ? 0 : rawValue)));

    setGrades((prev) => {
      const copy = [...prev];
      const current = { ...copy[index], [field]: clampedVal, p2: 0 };
      const media = calculateTrimesterAverage(current.p1, current.trabalho);
      current.media = media;
      current.status = media >= passingThreshold ? 'Aprovado' : 'Recuperação';
      copy[index] = current;
      return copy;
    });
  };

  // Edição qualitativa para Pré-Escolar e 1ª a 4ª Classe (Anexo I Decreto 424/25: E, B, S, I na âncora 1–10)
  const handleQualitativeGradeChange = (index: number, field: 'p1' | 'trabalho', qualVal: QualitativeGrade) => {
    const targetSubject = grades[index]?.subject || '';
    if (!canEditSubjectGrade(targetSubject)) return;

    const numScore = qualitativeLabelToNumeric(qualVal, 10);

    setGrades((prev) => {
      const copy = [...prev];
      const current = { ...copy[index], [field]: numScore, p2: 0 };
      const media = calculateTrimesterAverage(current.p1, current.trabalho);
      const calculatedRating = numericToQualitativeLabel(media, 10);
      current.media = media;
      current.status =
        calculatedRating === 'Excelente' ||
        calculatedRating === 'Bom' ||
        calculatedRating === 'Suficiente'
          ? 'Aprovado'
          : 'Recuperação';
      copy[index] = current;
      return copy;
    });
  };

  // Salvar ficha e notas do aluno + sincronizar com Mini-Pauta oficial (Firestore + Pauta da Direcção)
  const handleSave = () => {
    const updatedGrades = canEditAnyGrade ? grades : currentStudent.grades;
    const updated: StudentProfile = {
      ...currentStudent,
      encarregado,
      telefone,
      apreciacaoDescritiva: apreciacaoDescritiva.trim() || undefined,
      observacoes: apreciacaoDescritiva.trim() || currentStudent.observacoes,
      grades: updatedGrades,
      foto: studentPhoto || undefined,
    };
    onSaveStudent(updated);

    if (canEditAnyGrade && currentStudent.id !== 'student-empty') {
      const resolvedSchool = String(
        (currentStudent as any).escola ||
          (currentStudent as any).schoolName ||
          currentUser?.schoolName ||
          ''
      ).trim();
      const normClasse = normalizeClasseName(currentStudent.classe || '');
      const normTurma = normalizeTurmaName(currentStudent.turma || '');
      const turnoVal: 'Manhã' | 'Tarde' | 'Noite' =
        currentStudent.periodo === 'Tarde' || currentStudent.periodo === 'Noite'
          ? currentStudent.periodo
          : 'Manhã';
      const teacherFullName =
        `${currentUser?.firstName || ''} ${currentUser?.lastName || ''}`.trim() ||
        'Professor(a) Titular';
      const teacherId = currentUser?.id || 'prof-titular';
      const scaleCfg = getGradingScaleForClass(normClasse);
      const normClasseLower = normClasse.toLowerCase();
      const regimeClasse: 'monodocente' | 'pluridocente' =
        scaleCfg.type === 'escala_0_20' || /(^|\s)(5|6)(ª|a|\b)/.test(normClasseLower)
          ? 'pluridocente'
          : 'monodocente';
      const nowTs = Date.now();
      const nowIso = new Date(nowTs).toISOString();

      updatedGrades.forEach((g) => {
        if (!canEditSubjectGrade(g.subject)) return;
        const mt = calculateTrimesterAverage(g.p1, g.trabalho);
        const zeroTrim = { mac: 0, nt: 0, npt: 0, mt: 0 };
        const activeTrimPayload = { mac: g.p1, nt: g.trabalho, npt: g.trabalho, mt };
        saveTeacherMiniPauta(
          {
            id: buildCanonicalMiniPautaId(resolvedSchool, normClasse, normTurma, g.subject),
            teacherId,
            teacherName: teacherFullName,
            schoolName: resolvedSchool,
            classe: normClasse,
            turma: normTurma,
            sala: currentStudent.sala || 'Sala 01',
            turno: turnoVal,
            anoLectivo: '2026/2027',
            regimeClasse,
            disciplina: g.subject,
            trimestresSubmetidos: [selectedTrimestre],
            status: 'submetida',
            updatedAt: nowIso,
            _updatedAt: nowTs,
            rows: [
              {
                studentId: currentStudent.id,
                numero: currentStudent.numeroChamada || 1,
                codigo: currentStudent.id,
                nomeCompleto: currentStudent.name,
                genero: currentStudent.genero === 'F' ? 'F' : 'M',
                sala: currentStudent.sala || 'Sala 01',
                t1: selectedTrimestre === 'I' ? activeTrimPayload : zeroTrim,
                t2: selectedTrimestre === 'II' ? activeTrimPayload : zeroTrim,
                t3: selectedTrimestre === 'III' ? activeTrimPayload : zeroTrim,
                mfd: mt,
                observacao: mt >= scaleCfg.passingScore ? 'Positiva' : 'Negativa',
              },
            ],
          },
          { activeTrimestre: selectedTrimestre }
        );
      });
    }

    setIsSavedRecently(true);
    setTimeout(() => setIsSavedRecently(false), 3000);
  };

  // Gerar e descarregar Boletim Individual de Notas oficial (PDF)
  const [isExportingBoletim, setIsExportingBoletim] = useState(false);
  const handleDownloadBoletim = async () => {
    if (isExportingBoletim) return;
    setIsExportingBoletim(true);
    try {
      const scaleCfg = getGradingScaleForClass(currentStudent.classe || '');
      const schoolTitle = (currentUser?.schoolName || '').trim() || 'Unidade Escolar';
      const directorName = resolveSchoolDirectorName(schoolTitle);
      const teacherDisplayName = currentUser
        ? `${currentUser.firstName || ''} ${currentUser.lastName || ''}`.trim()
        : undefined;

      await exportStudentBoletimNotasToPDF({
        studentName: currentStudent.name,
        classe: currentStudent.classe,
        turma: currentStudent.turma,
        sala: currentStudent.sala,
        schoolName: schoolTitle,
        numeroChamada: currentStudent.numeroChamada,
        anoLectivo: '2026/2027',
        grades: grades.map((g) => ({
          subject: g.subject,
          mac: g.p1,
          nt: g.trabalho,
          npt: g.trabalho,
          media: g.media,
          status: g.status,
        })),
        scaleLabel: scaleCfg.badgeLabel,
        isQualitative: scaleCfg.type === 'qualitativo',
        passingThreshold: scaleCfg.passingScore,
        maxScale: scaleCfg.maxNumeric,
        directorName,
        teacherName: teacherDisplayName,
        apreciacaoDescritiva: apreciacaoDescritiva.trim() || undefined,
        albinismo: studentAlbinismo,
        temNecessidadesEspeciais: studentTemNEE,
        tiposDeficiencia: studentTiposDeficiencia,
        attendancePercent: currentStudent.presencaPercent,
      });
    } finally {
      setIsExportingBoletim(false);
    }
  };

  const handlePhotoChange = (newPhoto: string | null) => {
    setStudentPhoto(newPhoto);
    const updated: StudentProfile = {
      ...currentStudent,
      foto: newPhoto || undefined,
      encarregado,
      telefone,
      grades: canEditAnyGrade ? grades : currentStudent.grades,
    };
    onSaveStudent(updated);
  };

  const handleBack = onBackToClass || onBack || (() => {});

  // Navegação entre alunos
  const currentIndex = allStudents.findIndex((s) => s.id === currentStudent.id);
  const hasPrev = currentIndex > 0;
  const hasNext = currentIndex >= 0 && currentIndex < allStudents.length - 1;
  const totalStudents = allStudents.length || 1;
  const displayCurrentNum = currentIndex >= 0 ? currentIndex + 1 : 1;

  return (
    <div className="w-full max-w-6xl mx-auto px-4 sm:px-6 pt-5 pb-20 font-sans">
      {/* -------------------------------------------------------------
          1. Linha de Retorno e Navegação Superior
          ------------------------------------------------------------- */}
      <div className="flex flex-wrap items-center justify-between gap-4 mb-6 pb-4 border-b border-[#e1e8ef]">
        <button
          onClick={handleBack}
          className="inline-flex items-center gap-2 text-xs font-semibold text-[#18364a] hover:text-[#002133] bg-white hover:bg-slate-50 border border-[#e1e8ef] px-3.5 py-2 rounded-lg transition-colors cursor-pointer group"
        >
          <ArrowLeft className="w-3.5 h-3.5 text-slate-600 group-hover:-translate-x-0.5 transition-transform" />
          <span>Voltar para Minha Turma</span>
        </button>

        <div className="flex items-center gap-2">
          {hasPrev && onSelectAnotherStudent && (
            <button
              onClick={() => onSelectAnotherStudent(allStudents[currentIndex - 1])}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#18364a] hover:text-[#002133] bg-white border border-[#e1e8ef] px-3 py-1.5 rounded-lg transition-colors cursor-pointer"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              <span>Anterior</span>
            </button>
          )}

          <div className="text-xs font-medium text-[#5c7285] px-2 tabular-nums">
            Ficha <strong className="text-[#06283a]">{displayCurrentNum}</strong> / <strong className="text-[#06283a]">{totalStudents}</strong>
          </div>

          {hasNext && onSelectAnotherStudent && (
            <button
              onClick={() => onSelectAnotherStudent(allStudents[currentIndex + 1])}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#18364a] hover:text-[#002133] bg-white border border-[#e1e8ef] px-3 py-1.5 rounded-lg transition-colors cursor-pointer"
            >
              <span>Próximo</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* -------------------------------------------------------------
          2. Identidade do Aluno + Matrícula (Lado a Lado)
          ------------------------------------------------------------- */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 mb-6 items-stretch">
        {/* Cartão Coral de Identidade (Fundo claro com faixa coral lateral) */}
        <div className="lg:col-span-4 flex flex-col">
          <div className="student-card flex-1 flex flex-col justify-between">
            <div>
              {/* Avatar com upload integrado */}
              <div className="avatar relative flex items-center justify-center">
                <ProfilePhotoUploader
                  id="student-photo-uploader"
                  photo={studentPhoto}
                  onPhotoChange={handlePhotoChange}
                  fallbackIcon={<User className="w-8 h-8 text-[#ff5148]" strokeWidth={2.4} />}
                  shape="circle"
                  badgePosition="bottom-right"
                  className="w-full h-full rounded-full flex items-center justify-center cursor-pointer"
                />
              </div>

              {/* Nome do Aluno */}
              <h2 className="name" title={currentStudent.name}>
                {currentStudent.name}
              </h2>

              {/* Status & Gênero */}
              <div className="flex items-center gap-2 flex-wrap mt-2 text-xs text-[#5c7285]">
                <span className="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-800 border border-emerald-200 font-semibold">
                  Aluno ativo
                </span>
                <span>
                  · {currentStudent.genero === 'F' ? 'Feminino' : 'Masculino'}
                  {currentStudent.idade ? ` · ${currentStudent.idade} anos` : ''}
                </span>
              </div>
            </div>

            {/* Informações de contexto integradas */}
            <div className="pt-5 mt-5 border-t border-[#e1e8ef] text-xs space-y-2 text-[#5c7285]">
              <div className="flex items-center justify-between">
                <span>Enquadramento:</span>
                <strong className="text-[#06283a] font-bold">
                  Turma {currentStudent.turma} · {currentStudent.classe}
                </strong>
              </div>
              <div className="flex items-center justify-between">
                <span>Turno / Sala:</span>
                <span className="font-semibold text-[#18364a]">
                  {currentStudent.periodo} · {currentStudent.sala}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span>Condição:</span>
                <span className="font-semibold text-[#18364a]">
                  {currentStudent.condicaoMatricula === 'repetente' ? 'Repetente' : 'Pela Primeira Vez'}
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Cartão de Matrícula (Grade Uniforme de 3 Colunas) */}
        <div className="lg:col-span-8 flex flex-col">
          <div className="enrollment-card flex-1 flex flex-col justify-between">
            <div className="pb-3 border-b border-[#e1e8ef] flex items-center justify-between">
              <div className="flex items-center gap-2">
                <GraduationCap className="w-4 h-4 text-[#ff5148]" />
                <span className="text-xs font-black uppercase tracking-wider text-[#06283a]">
                  Dados da Matrícula Escolar
                </span>
              </div>
              <span className="text-xs font-semibold text-[#5c7285]">
                Ano Letivo 2026
              </span>
            </div>

            <div className="enrollment-grid">
              {/* Turma */}
              <div className="enrollment-item">
                <div className="label">Turma</div>
                <div className="value">{currentStudent.turma}</div>
                <div className="caption">Turma Atribuída</div>
              </div>

              {/* Período */}
              <div className="enrollment-item">
                <div className="label">Período</div>
                <div className="value">{currentStudent.periodo}</div>
                <div className="caption">Turno Regular</div>
              </div>

              {/* Classe */}
              <div className="enrollment-item">
                <div className="label">Classe</div>
                <div className="value">{currentStudent.classe}</div>
                <div className="caption">Grau de Ensino</div>
              </div>

              {/* Sala */}
              <div className="enrollment-item">
                <div className="label">Sala</div>
                <div className="value">{currentStudent.sala}</div>
                <div className="caption">Pavilhão de Aulas</div>
              </div>

              {/* Responsável / Encarregado */}
              <div className="enrollment-item">
                <div className="label">Responsável</div>
                <input
                  type="text"
                  value={encarregado}
                  onChange={(e) => setEncarregado(e.target.value)}
                  className="w-full mt-1.5 bg-[#f8f6f5] hover:bg-slate-100/90 focus:bg-white border border-[#e1e8ef] rounded-lg px-2.5 py-1.5 text-xs font-bold text-[#06283a] focus:outline-none focus:ring-1 focus:ring-[#ff5148] transition-colors"
                  placeholder="Nome do encarregado"
                />
                <div className="caption">Encarregado Legal</div>
              </div>

              {/* Telefone */}
              <div className="enrollment-item">
                <div className="label">Telefone</div>
                <input
                  type="text"
                  value={telefone}
                  onChange={(e) => setTelefone(e.target.value)}
                  className="w-full mt-1.5 bg-[#f8f6f5] hover:bg-slate-100/90 focus:bg-white border border-[#e1e8ef] rounded-lg px-2.5 py-1.5 text-xs font-mono font-bold text-[#06283a] focus:outline-none focus:ring-1 focus:ring-[#ff5148] transition-colors"
                  placeholder="+244..."
                />
                <div className="caption">Linha de Emergência</div>
              </div>
            </div>

            <div className="mt-5 pt-3 border-t border-[#e1e8ef] flex items-center justify-between text-xs text-[#7c8fa3]">
              <span>ID Matrícula: <strong className="font-mono text-[#06283a]">UC-{currentStudent.numeroChamada || 1}-2026</strong></span>
              <span className="font-medium">Documento: {currentStudent.tipoDocumento || (currentStudent.temDocumentos ? 'Bilhete de Identidade' : 'Aguardando')}</span>
            </div>
          </div>
        </div>
      </div>

      {/* -------------------------------------------------------------
          3. Indicadores Acadêmicos Rápidos (Linha de 4 Cartões)
          ------------------------------------------------------------- */}
      <div className="summary-metrics">
          {/* 1. Média Geral */}
        <div className="metric-card highlight">
          <div className="label">Média Geral</div>
          <div className="value">
            {activeRegime === 'iniciacao' ? (
              <span>{numberToQualitativeGrade(overallAverage, 10)}</span>
            ) : (
              <>
                {overallAverage.toFixed(1).replace('.', ',')}
                <span className="text-xs font-bold uppercase tracking-wider text-[#ff5148] ml-1.5">
                  {activeRegime === 'primario_1_6' ? '/ 10 val' : '/ 20 val'}
                </span>
              </>
            )}
          </div>
          <div className="text-xs text-[#7c8fa3] mt-2">
            {activeRegime === 'iniciacao'
              ? 'Escala Qualitativa (MB, B, S, M, P)'
              : activeRegime === 'primario_1_6'
              ? 'Escala 0 a 10 valores'
              : 'Escala 0 a 20 valores'}
          </div>
        </div>

        {/* 2. Disciplinas */}
        <div className="metric-card">
          <div className="label">Disciplinas</div>
          <div className="value">{grades.length}</div>
          <div className="text-xs text-[#7c8fa3] mt-2">
            Matérias curriculares
          </div>
        </div>

        {/* 3. Frequência */}
        <div className="metric-card">
          <div className="label">Frequência</div>
          <div className="value">{currentStudent.presencaPercent ?? 94}%</div>
          <div className="text-xs text-[#7c8fa3] mt-2">
            Assiduidade registrada
          </div>
        </div>

        {/* 4. Situação Acadêmica */}
        <div className="metric-card">
          <div className="label">Situação</div>
          <div className="mt-2">
            <span className={`inline-flex items-center px-2.5 py-1 rounded-md text-xs font-bold uppercase tracking-wider border ${
              overallApproved
                ? 'bg-[#e6faf2] text-[#087a58] border-emerald-200'
                : 'bg-rose-50 text-rose-700 border-rose-200'
            }`}>
              {overallApproved ? 'Aprovado' : 'Recuperação'}
            </span>
          </div>
          <div className="text-xs text-[#7c8fa3] mt-2">
            {overallApproved ? 'Aproveitamento positivo' : 'Apoio pedagógico indicado'}
          </div>
        </div>
      </div>

      {/* -------------------------------------------------------------
          4. Abas de Navegação
          ------------------------------------------------------------- */}
      <div className="mt-8 mb-6 flex items-center gap-2 overflow-x-auto pb-2 border-b border-[#e1e8ef] tabular-nums">
        <button
          onClick={() => setActiveTab('resumo')}
          className={`flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
            activeTab === 'resumo'
              ? 'bg-[#002133] text-white'
              : 'bg-white text-[#5c7285] hover:text-[#06283a] border border-[#e1e8ef]'
          }`}
        >
          <LayoutDashboard className="w-3.5 h-3.5" />
          <span>Resumo</span>
        </button>

        <button
          onClick={() => setActiveTab('dados-pessoais')}
          className={`flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
            activeTab === 'dados-pessoais'
              ? 'bg-[#002133] text-white'
              : 'bg-white text-[#5c7285] hover:text-[#06283a] border border-[#e1e8ef]'
          }`}
        >
          <User className="w-3.5 h-3.5" />
          <span>Dados pessoais</span>
        </button>

        <button
          onClick={() => setActiveTab('desempenho')}
          className={`flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
            activeTab === 'desempenho'
              ? 'bg-[#002133] text-white'
              : 'bg-white text-[#5c7285] hover:text-[#06283a] border border-[#e1e8ef]'
          }`}
        >
          <Award className="w-3.5 h-3.5" />
          <span>Desempenho ({grades.length})</span>
        </button>

        <button
          onClick={() => setActiveTab('documentos')}
          className={`flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
            activeTab === 'documentos'
              ? 'bg-[#002133] text-white'
              : 'bg-white text-[#5c7285] hover:text-[#06283a] border border-[#e1e8ef]'
          }`}
        >
          <FileCheck className="w-3.5 h-3.5" />
          <span>Documentos</span>
        </button>

        <button
          onClick={() => setActiveTab('avisos')}
          className={`flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
            activeTab === 'avisos'
              ? 'bg-[#002133] text-white'
              : 'bg-white text-[#5c7285] hover:text-[#06283a] border border-[#e1e8ef]'
          }`}
        >
          <Megaphone className="w-3.5 h-3.5" />
          <span>Avisos{classAnnouncements.length > 0 ? ` (${classAnnouncements.length})` : ''}</span>
        </button>
      </div>

      {/* -------------------------------------------------------------
          5. Conteúdo das Abas
          ------------------------------------------------------------- */}

      {/* Alerta se lançamento de notas estiver bloqueado ou em modo consulta */}
      {isGradeEntryLocked && (activeTab === 'resumo' || activeTab === 'desempenho') && (
        <div className="mb-6 p-4 rounded-2xl bg-white border border-rose-200 shadow-2xs flex items-start gap-3 text-xs text-[#18364a]">
          <div className="w-8 h-8 rounded-xl bg-rose-50 border border-rose-100 flex items-center justify-center shrink-0">
            <Lock className="w-4 h-4 text-rose-600" />
          </div>
          <div className="flex-1">
            <p className="font-bold text-[#06283a] text-sm">
              Prazo Oficial de Lançamento de Notas Encerrado
            </p>
            <p className="mt-0.5 text-[#5c7285] leading-relaxed">
              {demandStatus.message || `O período para inserção e edição de notas encerrou em ${demandStatus.formattedExpirationDate}. O sistema bloqueou a gravação de novas notas nas pautas em conformidade com o edital regimental.`}
            </p>
          </div>
        </div>
      )}

      {!isGradeEntryLocked && !canEditAnyGrade && (activeTab === 'resumo' || activeTab === 'desempenho') && (
        <div className="mb-6 p-4 rounded-2xl bg-white border border-slate-200 shadow-2xs flex items-start gap-3 text-xs text-[#18364a]">
          <div className="w-8 h-8 rounded-xl bg-slate-100 border border-slate-200 flex items-center justify-center shrink-0">
            <Lock className="w-4 h-4 text-[#06283a]" />
          </div>
          <div className="flex-1">
            <p className="font-bold text-[#06283a] text-sm">
              Consulta de Notas (Somente Leitura)
            </p>
            <p className="mt-0.5 text-[#5c7285] leading-relaxed">
              {!isProfessorUser
                ? 'Apenas o professor titular da turma e disciplina pode lançar ou editar notas. A direcção escolar e o subdirector pedagógico têm acesso exclusivo para consulta.'
                : `Este aluno pertence à ${currentStudent.classe} · ${currentStudent.turma}, que não faz parte das suas turmas atribuídas para edição de notas.`}
            </p>
          </div>
        </div>
      )}

      {/* Adaptações de Avaliação (Art. 29.º — Albinismo / NEE) */}
      {evaluationAccommodations.length > 0 && (activeTab === 'resumo' || activeTab === 'desempenho') && (
        <div className="mb-6 p-4 rounded-xl bg-white border border-neutral-300 text-xs text-neutral-800">
          <div className="font-bold text-neutral-900 uppercase tracking-wider text-[11px] mb-1.5">
            Adaptações de Avaliação — Art. 29.º ({studentAlbinismo ? 'Albinismo' : 'Educação Especial'})
          </div>
          <ul className="space-y-1 text-neutral-700 list-disc pl-4">
            {evaluationAccommodations.map((item, i) => (
              <li key={i}>{item}</li>
            ))}
          </ul>
        </div>
      )}

      {/* ABA: RESUMO ou DESEMPENHO */}
      {(activeTab === 'resumo' || activeTab === 'desempenho') && (
        <div className="space-y-8">
          {/* Gráfico de Barras de Histórico de Notas por Trimestre */}
          <StudentGradeHistoryChart
            grades={grades}
            studentName={currentStudent.name}
            studentId={currentStudent.id}
            regime={activeRegime}
            selectedSubject={selectedSubject}
            onSelectSubject={setSelectedSubject}
          />

          {/* Pauta de Notas Unificada */}
          <div className="bg-white rounded-2xl border border-neutral-300 shadow-xs overflow-hidden">
            {/* Barra superior da Pauta */}
            <div className="px-5 py-3.5 bg-neutral-50 border-b border-neutral-200 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <BookOpen className="w-4 h-4 text-neutral-900" />
                <span className="text-xs font-black uppercase tracking-wider text-neutral-900">
                  Pauta de Avaliação Curricular
                </span>
                <span className="text-[10px] font-bold text-neutral-700 bg-white border border-neutral-300 px-2 py-0.5 rounded-md">
                  {activeRegime === 'primario_1_6' && '5ª e 6ª Classe • Escala 1 a 10 (Positiva ≥ 5)'}
                  {activeRegime === 'secundario_7_9' && '7ª a 13ª Classe • Escala 0 a 20 (Positiva ≥ 10)'}
                  {activeRegime === 'iniciacao' && 'Pré-Escolar e 1ª a 4ª Classe • Qualitativa (Anexo I)'}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {/* Seletor de Trimestre (I, II, III) vinculado à Mini-Pauta */}
                <div className="inline-flex items-center bg-white border border-neutral-300 rounded-lg p-0.5 shadow-2xs">
                  {(['I', 'II', 'III'] as const).map((trim) => (
                    <button
                      key={trim}
                      type="button"
                      onClick={() => setSelectedTrimestre(trim)}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition-colors cursor-pointer ${
                        selectedTrimestre === trim
                          ? 'bg-neutral-900 text-white'
                          : 'text-neutral-600 hover:text-neutral-900'
                      }`}
                    >
                      {trim}º Trim.
                    </button>
                  ))}
                </div>

                {/* Seletor de Regime Avaliativo */}
                <div className="flex items-center gap-1.5 text-xs bg-white border border-neutral-300 rounded-lg px-2.5 py-1 shadow-2xs">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-neutral-500">Escala:</span>
                  <select
                    value={activeRegime}
                    disabled={!canEditAnyGrade}
                    onChange={(e) => handleRegimeChange(e.target.value as EducationalRegime)}
                    className="text-xs font-bold text-neutral-900 bg-transparent border-none focus:outline-none cursor-pointer disabled:cursor-not-allowed disabled:opacity-70 py-0.5 pr-1"
                    title="Alterar regime avaliativo"
                  >
                    <option value="iniciacao">Pré-Escolar e 1ª a 4ª Classe (Qualitativa Anexo I)</option>
                    <option value="primario_1_6">5ª e 6ª Classe / PRAEER Etapa 3 (1 a 10)</option>
                    <option value="secundario_7_9">7ª a 13ª Classe e Módulos 1 a 3 (0 a 20)</option>
                  </select>
                </div>
              </div>
            </div>

            {/* Tabela Unificada com Header Fixo (Sticky) */}
            <div className="overflow-x-auto max-h-[500px]">
              <table className="grades-table tabular-nums">
                <thead>
                  <tr>
                    <th className="text-left w-[240px]">Componente Curricular</th>
                    {activeRegime === 'iniciacao' ? (
                      <>
                        <th className="text-center">MAC ({selectedTrimestre}ºT)</th>
                        <th className="text-center">NPT ({selectedTrimestre}ºT)</th>
                        <th className="text-center">Menção (MT)</th>
                        <th className="text-center">Situação</th>
                      </>
                    ) : (
                      <>
                        <th className="text-center" title="Média das Avaliações Contínuas">MAC ({selectedTrimestre}ºT)</th>
                        <th className="text-center" title="Nota da Prova Trimestral">NPT ({selectedTrimestre}ºT)</th>
                        <th className="text-center" title="(MAC + NPT) / 2">MT</th>
                        <th className="text-center">Menção</th>
                        <th className="text-center">Situação</th>
                      </>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {grades.map((grade, idx) => {
                    const isSelected = grade.subject === selectedSubject;
                    const maxVal = activeRegime === 'primario_1_6' ? 10 : 20;
                    const passingThreshold = activeRegime === 'primario_1_6' ? 5 : 10;
                    const roundedMedia = roundOfficialUnit(grade.media);
                    const isApproved = roundedMedia >= passingThreshold;

                    if (activeRegime === 'iniciacao') {
                      const qP1 = numericToQualitativeLabel(grade.p1, 10);
                      const qTrab = numericToQualitativeLabel(grade.trabalho, 10);

                      const qFinal = numericToQualitativeLabel(roundedMedia, 10);
                      const isQualApproved = qFinal === 'Excelente' || qFinal === 'Bom' || qFinal === 'Suficiente';
                      const ratingConfig = QUALITATIVE_RATINGS.find((r) => r.label === qFinal);

                      return (
                        <tr
                          key={grade.subject}
                          onClick={() => setSelectedSubject(grade.subject)}
                          className={`cursor-pointer transition-colors ${
                            isSelected ? 'is-selected font-bold' : 'hover:bg-neutral-50'
                          }`}
                        >
                          <td className="py-3 px-4">
                            <div className="flex items-center gap-2">
                              <span className="w-5 h-5 rounded flex items-center justify-center text-[10px] font-mono font-bold bg-neutral-100 text-neutral-700">
                                {idx + 1}
                              </span>
                              <span className="text-xs text-neutral-900 truncate">{grade.subject}</span>
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-center">
                            <select
                              value={qP1}
                              disabled={!canEditSubjectGrade(grade.subject)}
                              onChange={(e) => handleQualitativeGradeChange(idx, 'p1', e.target.value as QualitativeGrade)}
                              className={`text-xs font-bold py-1 px-2 rounded-lg border border-neutral-300 bg-white focus:outline-none focus:ring-1 focus:ring-neutral-900 disabled:bg-neutral-100 disabled:text-neutral-500 disabled:cursor-not-allowed cursor-pointer ${
                                qP1 === 'Insuficiente' ? 'text-red-700' : 'text-neutral-900'
                              }`}
                            >
                              {QUALITATIVE_RATINGS.map((item) => (
                                <option key={item.label} value={item.label}>{item.label}</option>
                              ))}
                            </select>
                          </td>
                          <td className="py-2.5 px-3 text-center">
                            <select
                              value={qTrab}
                              disabled={!canEditSubjectGrade(grade.subject)}
                              onChange={(e) => handleQualitativeGradeChange(idx, 'trabalho', e.target.value as QualitativeGrade)}
                              className={`text-xs font-bold py-1 px-2 rounded-lg border border-neutral-300 bg-white focus:outline-none focus:ring-1 focus:ring-neutral-900 disabled:bg-neutral-100 disabled:text-neutral-500 disabled:cursor-not-allowed cursor-pointer ${
                                qTrab === 'Insuficiente' ? 'text-red-700' : 'text-neutral-900'
                              }`}
                            >
                              {QUALITATIVE_RATINGS.map((item) => (
                                <option key={item.label} value={item.label}>{item.label}</option>
                              ))}
                            </select>
                          </td>
                          <td className="py-2.5 px-3 text-center">
                            <span className={`inline-block px-2.5 py-0.5 rounded-md text-[10px] font-black uppercase tracking-wider border ${
                              ratingConfig?.badgeClass || 'bg-neutral-100 text-neutral-900 border-neutral-300'
                            }`}>
                              {qFinal}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-center">
                            <span className={`inline-block px-2.5 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider border ${
                              isQualApproved
                                ? 'bg-neutral-100 text-neutral-900 border-neutral-300'
                                : 'bg-white text-red-700 border-red-300'
                            }`}>
                              {isQualApproved ? 'Positiva' : 'Negativa'}
                            </span>
                          </td>
                        </tr>
                      );
                    }

                    const officialMention = getOfficialQualitativeLabel(roundedMedia, currentStudent.classe);
                    const isMacNeg = grade.p1 > 0 && roundOfficialUnit(grade.p1) < passingThreshold;
                    const isNptNeg = grade.trabalho > 0 && roundOfficialUnit(grade.trabalho) < passingThreshold;

                    return (
                      <tr
                        key={grade.subject}
                        onClick={() => setSelectedSubject(grade.subject)}
                        className={`cursor-pointer transition-colors ${
                          isSelected ? 'is-selected font-bold' : 'hover:bg-neutral-50'
                        }`}
                      >
                        <td className="py-3 px-4">
                          <div className="flex items-center gap-2">
                            <span className="w-5 h-5 rounded flex items-center justify-center text-[10px] font-mono font-bold bg-neutral-100 text-neutral-700">
                              {idx + 1}
                            </span>
                            <span className="text-xs text-neutral-900 truncate">{grade.subject}</span>
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-center">
                          <input
                            type="number"
                            min="0"
                            max={maxVal}
                            step="1"
                            value={roundOfficialUnit(grade.p1)}
                            disabled={!canEditSubjectGrade(grade.subject)}
                            onChange={(e) => handleNumericGradeChange(idx, 'p1', parseFloat(e.target.value))}
                            className={`w-16 text-center font-bold py-1 px-1.5 rounded-md border border-neutral-300 text-xs focus:outline-none focus:ring-1 focus:ring-neutral-900 disabled:bg-neutral-100 disabled:cursor-not-allowed transition-colors ${
                              isMacNeg ? 'text-red-700' : 'text-neutral-900'
                            }`}
                          />
                        </td>
                        <td className="py-2.5 px-3 text-center">
                          <input
                            type="number"
                            min="0"
                            max={maxVal}
                            step="1"
                            value={roundOfficialUnit(grade.trabalho)}
                            disabled={!canEditSubjectGrade(grade.subject)}
                            onChange={(e) => handleNumericGradeChange(idx, 'trabalho', parseFloat(e.target.value))}
                            className={`w-16 text-center font-bold py-1 px-1.5 rounded-md border border-neutral-300 text-xs focus:outline-none focus:ring-1 focus:ring-neutral-900 disabled:bg-neutral-100 disabled:cursor-not-allowed transition-colors ${
                              isNptNeg ? 'text-red-700' : 'text-neutral-900'
                            }`}
                          />
                        </td>
                        <td className="py-2.5 px-3 text-center">
                          <span className={`font-bold text-xs px-2.5 py-1 rounded-md border ${
                            !isApproved && roundedMedia > 0
                              ? 'bg-white text-red-700 border-red-300'
                              : 'bg-neutral-100 text-neutral-900 border-neutral-200'
                          }`}>
                            {roundedMedia}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-center">
                          <span className={`text-xs ${!isApproved && roundedMedia > 0 ? 'font-bold text-red-700' : 'font-medium text-neutral-700'}`}>
                            {roundedMedia > 0 ? officialMention : '—'}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-center">
                          <span className={`inline-block px-2.5 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider border ${
                            isApproved
                              ? 'bg-neutral-100 text-neutral-900 border-neutral-300'
                              : 'bg-white text-red-700 border-red-300'
                          }`}>
                            {isApproved ? 'Positiva' : 'Negativa'}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Apreciação Pedagógica Descritiva (Art. 16.º, n.º 3) */}
            <div className="px-5 py-3.5 border-t border-neutral-200 bg-white">
              <label className="block text-[11px] font-bold uppercase tracking-wider text-neutral-700 mb-1.5">
                Apreciação Pedagógica Descritiva (Art. 16.º, n.º 3)
              </label>
              <textarea
                rows={2}
                value={apreciacaoDescritiva}
                disabled={!canEditAnyGrade}
                onChange={(e) => setApreciacaoDescritiva(e.target.value)}
                placeholder="Registe a apreciação qualitativa descritiva sobre o aproveitamento e comportamento do aluno..."
                className="w-full rounded-lg border border-neutral-300 px-3 py-2 text-xs text-neutral-900 focus:outline-none focus:ring-1 focus:ring-neutral-900 disabled:bg-neutral-50 disabled:text-neutral-600"
              />
            </div>

            {/* Rodapé da Pauta de Notas com Média Geral e Botão Salvar */}
            <div className="px-5 py-4 bg-neutral-50 border-t border-neutral-200 flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-4 text-xs">
                <span className="text-neutral-600">Total: <strong className="text-neutral-900">{grades.length}</strong> disciplinas</span>
                <span className="text-neutral-600">
                  Média Geral:{' '}
                  <strong className={`text-sm ${!overallApproved && overallAverage > 0 ? 'text-red-700 font-bold' : 'text-neutral-900'}`}>
                    {activeRegime === 'iniciacao'
                      ? numericToQualitativeLabel(overallAverage, 10)
                      : `${overallAverage} / ${activeRegime === 'primario_1_6' ? '10' : '20'} (${getOfficialQualitativeLabel(overallAverage, currentStudent.classe)})`}
                  </strong>
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                {isSavedRecently && (
                  <div className="flex items-center gap-1.5 text-xs font-bold text-neutral-900 animate-in fade-in">
                    <CheckCircle className="w-4 h-4" />
                    <span>Notas salvas e sincronizadas!</span>
                  </div>
                )}
                <button
                  type="button"
                  onClick={handleDownloadBoletim}
                  disabled={isExportingBoletim}
                  className="px-4 py-2 rounded-lg text-xs font-bold flex items-center gap-2 transition-all border border-neutral-300 bg-white hover:bg-neutral-100 text-neutral-900 cursor-pointer active:scale-95 disabled:opacity-60"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{isExportingBoletim ? 'A gerar PDF...' : officialReportMeta.shortTitle}</span>
                </button>
                {canEditAnyGrade ? (
                  <button
                    onClick={handleSave}
                    className="px-6 py-2 rounded-lg text-xs font-black uppercase tracking-wider flex items-center gap-2 transition-all shadow-xs bg-neutral-900 hover:bg-neutral-800 text-white cursor-pointer active:scale-95"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>Guardar Notas</span>
                  </button>
                ) : (
                  <span className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-bold bg-neutral-200/80 text-neutral-700">
                    <Lock className="w-3.5 h-3.5" />
                    <span>Modo Consulta</span>
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Ficha Biográfica e Mural Oficial visíveis na aba Resumo */}
          {activeTab === 'resumo' && (
            <>
              {/* Ficha Biográfica em 2 Colunas Amplas */}
              <div className="bg-white rounded-2xl border border-[#e1e8ef] shadow-xs overflow-hidden">
            <div className="px-6 py-4 bg-slate-50/70 border-b border-[#e1e8ef] flex items-center justify-between">
              <div className="flex items-center gap-2">
                <FileText className="w-4 h-4 text-[#ff5148]" />
                <span className="text-xs font-black uppercase tracking-wider text-[#06283a]">
                  Ficha Biográfica e Documentação
                </span>
              </div>
              <span className={`px-2 py-0.5 rounded-md text-[11px] font-semibold border ${
                currentStudent.temDocumentos ? 'bg-[#e6faf2] text-[#087a58] border-emerald-200' : 'bg-rose-50 text-rose-700 border-rose-200'
              }`}>
                {currentStudent.temDocumentos ? 'Válida' : 'Pendente'}
              </span>
            </div>

            <div className="biographic-grid">
              {/* 1. Documento de Identificação */}
              <div className="biographic-item space-y-1.5">
                <div className="text-[10px] font-black uppercase tracking-wider text-[#7c8fa3]">
                  Documento de Identificação
                </div>
                <div className="font-black text-[#06283a] text-sm">
                  {currentStudent.tipoDocumento === 'Cedula pessoal' 
                    ? 'Cédula Pessoal' 
                    : currentStudent.tipoDocumento || (currentStudent.temDocumentos ? 'Bilhete de Identidade (BI)' : 'Sem Documento')}
                </div>
                {currentStudent.numeroDocumento ? (
                  <div className="text-xs font-mono font-bold text-[#18364a] pt-1 flex items-center gap-1.5">
                    <span className="text-[#7c8fa3] font-sans font-medium text-[11px]">Nº:</span>
                    <span>{currentStudent.numeroDocumento}</span>
                  </div>
                ) : (
                  <div className="text-xs text-[#7c8fa3] italic">
                    {currentStudent.temDocumentos ? 'Documento Regularizado' : 'Aguardando registro civil'}
                  </div>
                )}
                {currentStudent.anexoDocumentoNome && (
                  <div className="pt-1 text-xs text-[#087a58] font-bold flex items-center gap-1.5">
                    <FileCheck className="w-3.5 h-3.5" />
                    <span className="truncate">{currentStudent.anexoDocumentoNome}</span>
                  </div>
                )}
              </div>

              {/* 2. Nascimento & Idade */}
              <div className="biographic-item space-y-1.5">
                <div className="text-[10px] font-black uppercase tracking-wider text-[#7c8fa3]">
                  Nascimento & Idade
                </div>
                <div className="font-black text-[#06283a] text-sm flex items-center gap-1.5">
                  <Calendar className="w-3.5 h-3.5 text-[#ff5148]" />
                  <span>
                    {currentStudent.dataNascimento 
                      ? new Date(currentStudent.dataNascimento).toLocaleDateString('pt-PT') 
                      : '14/05/2016'}
                  </span>
                </div>
                <div className="text-xs text-[#5c7285] pt-1">
                  Idade: <strong className="text-[#06283a]">{currentStudent.idade ?? 10} Anos</strong>
                </div>
                <div className="text-xs text-[#5c7285]">
                  Condição: <strong className="text-[#06283a]">{currentStudent.condicaoMatricula === 'repetente' ? 'Repetente' : 'Pela Primeira Vez'}</strong>
                </div>
              </div>

              {/* 3. Filiação */}
              <div className="biographic-item space-y-1.5">
                <div className="text-[10px] font-black uppercase tracking-wider text-[#7c8fa3]">
                  Filiação
                </div>
                <div className="text-xs text-[#18364a] space-y-1">
                  <div>
                    <span className="text-[#7c8fa3]">Pai:</span>{' '}
                    <strong className="text-[#06283a]">{currentStudent.nomePai || 'Manuel Golph'}</strong>
                  </div>
                  <div>
                    <span className="text-[#7c8fa3]">Mãe:</span>{' '}
                    <strong className="text-[#06283a]">{currentStudent.nomeMae || 'Francisca Golph'}</strong>
                  </div>
                </div>
                <div className="text-xs text-[#5c7285] pt-1">
                  Parentesco do Encarregado: <strong className="text-[#06283a]">{currentStudent.parentescoEncarregado || 'Pai'}</strong>
                </div>
              </div>

              {/* 4. Residência & Observações */}
              <div className="biographic-item space-y-1.5">
                <div className="text-[10px] font-black uppercase tracking-wider text-[#7c8fa3]">
                  Residência & Observações
                </div>
                <div className="flex items-start gap-1.5 text-xs text-[#18364a]">
                  <MapPin className="w-3.5 h-3.5 text-[#ff5148] shrink-0 mt-0.5" />
                  <span>{currentStudent.endereco || 'Bairro Palanca, Luanda'}</span>
                </div>
                {currentStudent.telefoneAlternativo && (
                  <div className="text-xs text-[#5c7285]">
                    Telefone alternativo: <span className="font-mono font-bold text-[#06283a]">{currentStudent.telefoneAlternativo}</span>
                  </div>
                )}
                <div className="text-xs text-[#5c7285] pt-1">
                  Obs: <span className="italic text-[#18364a]">{currentStudent.observacoes || 'Apto para atividades letivas e físicas.'}</span>
                </div>
              </div>
            </div>
          </div>

          {/* Mural Oficial Recolhido por Padrão */}
          <div className="bg-white rounded-2xl border border-[#e1e8ef] shadow-xs overflow-hidden">
            <div 
              onClick={() => setIsMuralExpanded(!isMuralExpanded)}
              className="px-6 py-4 flex items-center justify-between cursor-pointer select-none hover:bg-slate-50/70 transition-colors"
            >
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-xl bg-slate-900 text-white flex items-center justify-center shrink-0 shadow-2xs">
                  <Megaphone className="w-4 h-4" />
                </div>
                <div>
                  <h4 className="text-xs font-black uppercase tracking-wider text-[#06283a]">
                    Mural Oficial
                  </h4>
                  <p className="text-xs text-[#5c7285] mt-0.5">
                    {classAnnouncements.length} {classAnnouncements.length === 1 ? 'comunicado' : 'comunicados'} para esta turma
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-[#ff5148]">
                  {isMuralExpanded ? 'Recolher' : 'Expandir'}
                </span>
                <div className="w-6 h-6 rounded-full bg-slate-100 flex items-center justify-center text-[#5c7285]">
                  {isMuralExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                </div>
              </div>
            </div>

            {/* Conteúdo do Mural Aberto */}
            {isMuralExpanded && (
              <div className="px-6 pb-6 pt-2 border-t border-[#e1e8ef] space-y-3">
                {classAnnouncements.map((ad) => (
                  <div
                    key={ad.id}
                    onClick={() => setSelectedAnnouncement(ad)}
                    className="p-3.5 rounded-xl border border-[#e1e8ef] hover:border-slate-300 hover:bg-slate-50/70 transition-all cursor-pointer flex items-center justify-between gap-4"
                  >
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded bg-slate-100 text-[#06283a]">
                          {ad.category}
                        </span>
                        <h5 className="text-xs font-bold text-[#06283a]">{ad.title}</h5>
                      </div>
                      <p className="text-xs text-[#5c7285] line-clamp-1">{ad.summary}</p>
                    </div>
                    <div className="shrink-0 text-right">
                      <span className="text-[10px] font-bold text-[#7c8fa3] block">
                        Prazo: {new Date(ad.expirationDate).toLocaleDateString('pt-PT')}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
            </>
          )}
        </div>
      )}

      {/* ABA: DADOS PESSOAIS */}
      {activeTab === 'dados-pessoais' && (
        <div className="space-y-6">
          <div className="bg-white rounded-2xl border border-[#e1e8ef] p-6 shadow-xs">
            <div className="flex items-center justify-between pb-4 mb-6 border-b border-[#e1e8ef]">
              <div className="flex items-center gap-2">
                <User className="w-4 h-4 text-[#ff5148]" />
                <h3 className="text-sm font-black uppercase tracking-wider text-[#06283a]">
                  Ficha Biográfica e de Contacto
                </h3>
              </div>
              <button
                onClick={handleSave}
                className="px-4 py-2 rounded-lg text-xs font-semibold bg-[#002133] hover:bg-[#0b3d5c] text-white transition-colors cursor-pointer"
              >
                Atualizar Dados
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 text-xs">
              <div className="space-y-4">
                <div>
                  <label className="block text-[11px] font-black uppercase tracking-wider text-[#7c8fa3] mb-1">
                    Nome Completo do Aluno
                  </label>
                  <input
                    type="text"
                    disabled
                    value={currentStudent.name}
                    className="w-full bg-slate-50 border border-[#e1e8ef] rounded-lg px-3 py-2 text-xs font-bold text-[#06283a]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-black uppercase tracking-wider text-[#7c8fa3] mb-1">
                    Nome do Pai
                  </label>
                  <input
                    type="text"
                    disabled
                    value={currentStudent.nomePai || 'Manuel Golph'}
                    className="w-full bg-slate-50 border border-[#e1e8ef] rounded-lg px-3 py-2 text-xs font-bold text-[#06283a]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-black uppercase tracking-wider text-[#7c8fa3] mb-1">
                    Nome da Mãe
                  </label>
                  <input
                    type="text"
                    disabled
                    value={currentStudent.nomeMae || 'Francisca Golph'}
                    className="w-full bg-slate-50 border border-[#e1e8ef] rounded-lg px-3 py-2 text-xs font-bold text-[#06283a]"
                  />
                </div>
              </div>

              <div className="space-y-4">
                <div>
                  <label className="block text-[11px] font-black uppercase tracking-wider text-[#7c8fa3] mb-1">
                    Encarregado de Educação
                  </label>
                  <input
                    type="text"
                    value={encarregado}
                    onChange={(e) => setEncarregado(e.target.value)}
                    className="w-full bg-white border border-[#e1e8ef] rounded-lg px-3 py-2 text-xs font-bold text-[#06283a] focus:ring-1 focus:ring-[#ff5148]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-black uppercase tracking-wider text-[#7c8fa3] mb-1">
                    Telefone do Encarregado
                  </label>
                  <input
                    type="text"
                    value={telefone}
                    onChange={(e) => setTelefone(e.target.value)}
                    className="w-full bg-white border border-[#e1e8ef] rounded-lg px-3 py-2 text-xs font-mono font-bold text-[#06283a] focus:ring-1 focus:ring-[#ff5148]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-black uppercase tracking-wider text-[#7c8fa3] mb-1">
                    Endereço de Residência
                  </label>
                  <input
                    type="text"
                    disabled
                    value={currentStudent.endereco || 'Bairro Palanca, Luanda'}
                    className="w-full bg-slate-50 border border-[#e1e8ef] rounded-lg px-3 py-2 text-xs font-bold text-[#06283a]"
                  />
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ABA: DOCUMENTOS */}
      {activeTab === 'documentos' && (
        <div className="space-y-6">
          <div className="bg-white rounded-2xl border border-[#e1e8ef] p-6 shadow-xs">
            <div className="flex items-center justify-between pb-4 mb-6 border-b border-[#e1e8ef]">
              <div className="flex items-center gap-2">
                <FileCheck className="w-4 h-4 text-[#ff5148]" />
                <h3 className="text-sm font-black uppercase tracking-wider text-[#06283a]">
                  Registro Civil e Arquivo Escolar
                </h3>
              </div>
              <span className={`px-2.5 py-0.5 rounded-md text-xs font-semibold border ${
                currentStudent.temDocumentos ? 'bg-[#e6faf2] text-[#087a58] border-emerald-200' : 'bg-rose-50 text-rose-700 border-rose-200'
              }`}>
                {currentStudent.temDocumentos ? 'Documentação Regularizada' : 'Registro Pendente'}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 text-xs">
              <div className="p-4 rounded-xl border border-[#e1e8ef] bg-[#f8f6f5] space-y-2">
                <span className="text-[10px] font-black uppercase tracking-wider text-[#7c8fa3] block">
                  Tipo de Documento
                </span>
                <p className="font-bold text-[#06283a] text-sm">
                  {currentStudent.tipoDocumento === 'Cedula pessoal' ? 'Cédula Pessoal' : (currentStudent.tipoDocumento || 'Bilhete de Identidade')}
                </p>
                <p className="text-[#5c7285]">
                  Nº Documento: <strong className="font-mono text-[#06283a]">{currentStudent.numeroDocumento || '004928192LA049'}</strong>
                </p>
              </div>

              <div className="p-4 rounded-xl border border-[#e1e8ef] bg-[#f8f6f5] space-y-2">
                <span className="text-[10px] font-black uppercase tracking-wider text-[#7c8fa3] block">
                  Certidão / Anexo Digital
                </span>
                <p className="font-bold text-[#06283a] text-sm flex items-center gap-1.5">
                  <FileCheck className="w-4 h-4 text-[#087a58]" />
                  <span>{currentStudent.anexoDocumentoNome || 'bi_albert_golph_2026.pdf'}</span>
                </p>
                <p className="text-[#5c7285]">
                  Verificado pela Secretaria em 12/02/2026
                </p>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ABA: AVISOS */}
      {activeTab === 'avisos' && (
        <div className="space-y-4">
          <div className="bg-white rounded-2xl border border-[#e1e8ef] p-6 shadow-xs">
            <div className="flex items-center justify-between pb-4 mb-5 border-b border-[#e1e8ef]">
              <div className="flex items-center gap-2">
                <Megaphone className="w-4 h-4 text-[#ff5148]" />
                <h3 className="text-sm font-black uppercase tracking-wider text-[#06283a]">
                  Mural Oficial de Comunicados & Editais
                </h3>
              </div>
              <span className="text-xs text-[#5c7285] font-bold">
                {classAnnouncements.length} comunicados ativos
              </span>
            </div>

            <div className="space-y-3">
              {classAnnouncements.map((ad) => (
                <div
                  key={ad.id}
                  onClick={() => setSelectedAnnouncement(ad)}
                  className="p-4 rounded-xl border border-[#e1e8ef] hover:border-slate-300 hover:bg-slate-50/70 transition-all cursor-pointer flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded bg-slate-100 text-[#06283a]">
                        {ad.category}
                      </span>
                      <h5 className="text-xs font-bold text-[#06283a]">{ad.title}</h5>
                    </div>
                    <p className="text-xs text-[#5c7285]">{ad.summary}</p>
                  </div>
                  <div className="shrink-0 text-left sm:text-right">
                    <span className="text-[11px] font-bold text-[#7c8fa3]">
                      Prazo: {new Date(ad.expirationDate).toLocaleDateString('pt-PT')}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Modal de Detalhe de Anúncio se selecionado */}
      {selectedAnnouncement && (
        <AnnouncementDetailModal
          announcement={selectedAnnouncement}
          onClose={() => setSelectedAnnouncement(null)}
        />
      )}
    </div>
  );
};
