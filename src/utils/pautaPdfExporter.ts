import { StudentProfile } from '../data/teacherData';
import {
  consolidateTurmaPauta,
  normalizeStudentMatchKey,
  getGradingScaleForClass,
  getDisciplinasForClass,
  formatGradeForClass,
  isPassingGradeForClass,
  calculateTrimesterAverage,
  normalizeGradeForClassScale,
  evaluateStudentDecretoOutcome,
  isArt35NegativeMention,
  isNationalExamClass,
  roundOfficialUnit,
} from './miniPautaStorage';
import { resolveSchoolLeadership } from './authApprovalStorage';
import { isPlaceholderSchoolName, resolveCanonicalSchool } from './schoolMatcher';
import { normalizeClasseName, normalizeTurmaName } from './turmaStudentsService';
import { getAngolaEmblemPngDataUrl } from './angolaEmblem';
import { runWithActionProgress } from './actionProgress';
import {
  drawSignatureInPdf,
  resolveSchoolDirectorSignature,
  resolveSchoolSubdirectorSignature,
  resolveTeacherSignature,
} from './signatureRegistry';

async function getJsPDFConstructor(): Promise<any> {
  const mod: any = await import('jspdf');
  const jsPDF = mod?.jsPDF || mod?.default || mod;
  if (typeof jsPDF?.jsPDF === 'function') return jsPDF.jsPDF;
  if (typeof jsPDF === 'function') return jsPDF;
  return jsPDF?.default || jsPDF;
}

export interface PautaMetadata {
  escola?: string;
  schoolId?: string;
  turma?: string;
  classe?: string;
  turno?: string;
  sala?: string;
  anoLectivo?: string;
  trimestre?: string;
  periodo?: 'I' | 'II' | 'III' | 'FINAL';
  professorTitular?: string;
  dataEmissao?: string;
  regimePedagogico?: 'REGIME_REGULAR' | 'MONODOCENCIA_ASSISTIDA' | string;
}

export interface ExportPautaOptions {
  students: StudentProfile[];
  metadata?: PautaMetadata;
  mode?: 'geral' | 'disciplina';
  periodo?: 'I' | 'II' | 'III' | 'FINAL';
  selectedDiscipline?: string;
  onProgress?: (message: string) => void;
  openInNewTab?: boolean;
}

// Short abbreviations for disciplines in table headers
const DISCIPLINE_ABBR: Record<string, string> = {
  'Comunicação Linguística': 'COM. LING',
  'Representação Matemática': 'REP. MAT',
  'Meio Físico e Social': 'M. FÍS/SOC',
  'Expressão Manual e Plástica': 'EXP. M.P',
  'Expressão Musical': 'EXP. MUS',
  'Expressão Motora': 'EXP. MOT',
  'Língua Portuguesa': 'L. PORT',
  'Matemática': 'MAT',
  'Estudo do Meio': 'EST. MEIO',
  'Educação Manual e Plástica': 'E.M.P',
  'Educação Musical': 'ED. MUS',
  'Educação Física': 'ED. FÍS',
  'Ciências da Natureza': 'C. NAT',
  'Ciências Naturais': 'C. NAT',
  'História': 'HIST',
  'Geografia': 'GEOG',
  'Educação Moral e Cívica': 'E.M.C',
  'Educação Visual e Plástica (EVP)': 'E.V.P',
  'Educação Visual e Plástica': 'E.V.P',
  'Língua Estrangeira (Inglês)': 'INGLÊS',
  'Biologia': 'BIOL',
  'Física': 'FÍS',
  'Química': 'QUÍM',
  'Educação Laboral': 'ED. LAB',
  'Informática': 'INFORM',
  'Filosofia': 'FILOS',
  'História e Geografia': 'HIST/GEO',
  'Ciências Integradas': 'C. INTEG',
  'Cidadania e Desenvolvimento': 'CID. DES',
  'Educação Física e Artística': 'ED. FÍS/ART',
  'Língua Francesa': 'FRANCÊS',
  'Língua de Angola': 'L. ANGOLA',
};

export async function exportPautaToPDF(options: ExportPautaOptions): Promise<void> {
  const {
    students,
    metadata = {},
    mode = 'geral',
    periodo = 'I',
    selectedDiscipline = 'Língua Portuguesa',
    onProgress,
  } = options;

  const pautaLabel =
    periodo === 'FINAL'
      ? `A emitir Pauta Final (${metadata.classe || 'Turma'})`
      : mode === 'geral'
      ? `A emitir Pauta Geral — ${periodo}.º Trimestre`
      : `A emitir Mini-Pauta (${selectedDiscipline})`;

  return runWithActionProgress(
    {
      label: pautaLabel,
      detail: 'A carregar motor PDF e insígnia oficial...',
      doneDetail: 'Pauta oficial descarregada em PDF.',
      category: 'pdf',
    },
    async (report) => {
      onProgress?.('Iniciando compilação da pauta oficial com jsPDF...');
      report(20, 'A carregar motor PDF e insígnia oficial...');

      const [Ctor, emblemData] = await Promise.all([
        getJsPDFConstructor(),
        getAngolaEmblemPngDataUrl(),
      ]);
      report(48, `A compor grelha oficial (${students.length} alunos)...`);

      const isAllDisciplines = mode === 'geral' || selectedDiscipline === 'TODAS';
  const isFinal = periodo === 'FINAL';

  // Landscape when showing all disciplines OR when showing Pauta Final of 1 discipline (to fit Iº, IIº, IIIº Trimestres + MFD)
  const isLandscape = isAllDisciplines || isFinal;
  const pdf = new Ctor({
    orientation: isLandscape ? 'landscape' : 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const pageWidth = isLandscape ? 297 : 210;
  const pageHeight = isLandscape ? 210 : 297;
  const marginX = 10;
  const contentWidth = pageWidth - marginX * 2; // 277mm for landscape, 190mm for portrait

  // Monochromatic scale colors + Art. 35.º n.º 2 (red bold strictly for negative outcomes/grades)
  const COLOR_PRIMARY = [15, 15, 15];
  const COLOR_TEXT = [20, 20, 20];
  const COLOR_MUTED = [110, 110, 110];
  const COLOR_BORDER = [190, 190, 190];
  const COLOR_ROW_ALT = [247, 247, 247];
  const COLOR_DANGER = [185, 28, 28];
  const COLOR_HONOR = [15, 15, 15];
  const COLOR_SUCCESS = [20, 20, 20];

  const periodoLabel =
    periodo === 'FINAL'
      ? 'PAUTA FINAL (Iº, IIº E IIIº TRIMESTRE)'
      : `${periodo}º TRIMESTRE`;

  const rawSchoolInput = (metadata.escola || '').trim();
  let canonicalSchoolName =
    rawSchoolInput && !isPlaceholderSchoolName(rawSchoolInput) ? rawSchoolInput : '';
  if (typeof window !== 'undefined' && typeof localStorage !== 'undefined') {
    try {
      const rawSchools = localStorage.getItem('ucore_admin_schools');
      const parsedSchools = rawSchools ? JSON.parse(rawSchools) : [];
      if (Array.isArray(parsedSchools) && parsedSchools.length > 0) {
        const matched = canonicalSchoolName
          ? resolveCanonicalSchool(parsedSchools, { schoolName: canonicalSchoolName })
          : undefined;
        canonicalSchoolName = matched?.name || canonicalSchoolName || parsedSchools[0]?.name || '';
      }
    } catch {}
  }

  const rawClasse = metadata.classe || '4ª Classe';
  const rawTurma = metadata.turma || 'Turma A';
  const rawSala = metadata.sala;

  const classScale = getGradingScaleForClass(rawClasse);
  const consolidatedPauta = consolidateTurmaPauta(
    rawClasse,
    rawTurma,
    canonicalSchoolName,
    rawSala,
    metadata.schoolId,
    metadata.regimePedagogico
  );
  const classDisciplinas = getDisciplinasForClass(
    rawClasse,
    metadata.regimePedagogico || consolidatedPauta.regimePedagogico
  );

  const resolvedEscola =
    canonicalSchoolName ||
    (!isPlaceholderSchoolName(consolidatedPauta.schoolName) ? consolidatedPauta.schoolName : '') ||
    'Unidade Escolar';

  const liveDiscTeacher =
    !isAllDisciplines && consolidatedPauta.teachersByDiscipline[selectedDiscipline]
      ? consolidatedPauta.teachersByDiscipline[selectedDiscipline].trim()
      : '';
  const liveTurmaTeacher = (
    consolidatedPauta.responsibleTeacherName ||
    consolidatedPauta.contributingTeachers[0]?.teacherName ||
    ''
  ).trim();
  const cleanProfMeta = (metadata.professorTitular || '').trim();
  const lowProfMeta = cleanProfMeta.toLowerCase();
  const isFakeProf =
    !cleanProfMeta ||
    lowProfMeta.includes('santar goes') ||
    lowProfMeta.includes('fert horlan') ||
    lowProfMeta.includes('professor(a) titular');
  const resolvedProfessorTitular =
    liveDiscTeacher || liveTurmaTeacher || (!isFakeProf ? cleanProfMeta : '');

  const defaultMeta = {
    escola: resolvedEscola,
    turma: rawTurma,
    classe: rawClasse,
    turno: metadata.turno || consolidatedPauta.turno || 'Manhã',
    sala: metadata.sala || consolidatedPauta.sala || 'Sala 01',
    anoLectivo: metadata.anoLectivo || consolidatedPauta.anoLectivo || '2026/2027',
    trimestre: metadata.trimestre || periodoLabel,
    professorTitular: resolvedProfessorTitular,
    dataEmissao:
      metadata.dataEmissao ||
      new Date().toLocaleDateString('pt-PT', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
      }),
  };
  const normValForClass = (raw: number) =>
    normalizeGradeForClassScale(raw, classScale.maxNumeric);

  // Helper to get trimester-specific or final values for a student & discipline from consolidated mini-pautas
  const getStudentDisciplineMetrics = (student: StudentProfile, subj: string) => {
    const consolidatedStu = consolidatedPauta.students.find(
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
    const baseMac = normValForClass(g.p1);
    const baseNt = normValForClass(g.trabalho);
    const mt1 = calculateTrimesterAverage(baseMac, baseNt);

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
    if (periodo === 'I') return m.t1.mt;
    if (periodo === 'II') return m.t2.mt;
    if (periodo === 'III') return m.t3.mt;
    return m.mfd;
  };

  // Strictly scope student list to (rawClasse, rawTurma) and reconcile with consolidated turma roster
  const targetNormClasse = normalizeClasseName(rawClasse);
  const targetNormTurma = normalizeTurmaName(rawTurma);
  const scopedPropStudents = students.filter(
    (s) =>
      normalizeClasseName(s.classe || rawClasse) === targetNormClasse &&
      normalizeTurmaName(s.turma || rawTurma) === targetNormTurma
  );

  const exportStudentList: StudentProfile[] = (() => {
    if (consolidatedPauta.students.length === 0) {
      return [...scopedPropStudents].sort((a, b) =>
        (a.name || '').localeCompare(b.name || '', 'pt', { sensitivity: 'base' })
      );
    }
    const propById = new Map<string, StudentProfile>();
    const propByName = new Map<string, StudentProfile>();
    scopedPropStudents.forEach((ps) => {
      if (ps.id) propById.set(ps.id, ps);
      const nk = normalizeStudentMatchKey(ps.name);
      if (nk) propByName.set(nk, ps);
    });
    return consolidatedPauta.students.map((cs, idx) => {
      const matched =
        (cs.studentId && propById.get(cs.studentId)) ||
        propByName.get(normalizeStudentMatchKey(cs.nomeCompleto));
      if (matched) {
        return {
          ...matched,
          numeroChamada: cs.numero || idx + 1,
          classe: rawClasse,
          turma: rawTurma,
          sala: cs.sala || matched.sala || defaultMeta.sala,
        };
      }
      return {
        id: cs.studentId || `std-export-${idx + 1}`,
        name: cs.nomeCompleto,
        numeroChamada: cs.numero || idx + 1,
        sala: cs.sala || defaultMeta.sala,
        turma: rawTurma,
        periodo: defaultMeta.turno,
        classe: rawClasse,
        genero: cs.genero || 'M',
        idade: 10,
        temDocumentos: true,
        presencaPercent: 100,
        faltas: 0,
        disciplinas: classDisciplinas,
        grades: [],
      } as StudentProfile;
    });
  })();

  // Pre-calculate statistics strictly for the chosen period, turma, and discipline filter
  const totalStudents = exportStudentList.length;
  let evaluatedCount = 0;
  let aprovadosCount = 0;
  let honraCount = 0;
  let riscoCount = 0;
  let reprovadosCount = 0;
  let somaMedias = 0;

  const sortedStudents = [...exportStudentList].sort((a, b) => (a.numeroChamada || 0) - (b.numeroChamada || 0));

  sortedStudents.forEach((st) => {
    let studentMedia: number | null = null;
    if (!isAllDisciplines) {
      studentMedia = getActivePeriodScore(st, selectedDiscipline);
    } else {
      const validScores = classDisciplinas
        .map((subj) => getActivePeriodScore(st, subj))
        .filter((v): v is number => v !== null);
      if (validScores.length > 0) {
        studentMedia = validScores.reduce((a, b) => a + b, 0) / validScores.length;
      }
    }
    if (studentMedia === null) return;
    evaluatedCount++;
    somaMedias += studentMedia;

    const honraCut = classScale.maxNumeric === 10 ? 8 : 16;
    const riscoCut = classScale.maxNumeric === 10 ? 5.4 : 10.5;

    if (studentMedia >= honraCut) {
      honraCount++;
      aprovadosCount++;
    } else if (isPassingGradeForClass(studentMedia, defaultMeta.classe)) {
      if (studentMedia < riscoCut || (st.presencaPercent ?? 100) < 75) {
        riscoCount++;
      }
      aprovadosCount++;
    } else {
      reprovadosCount++;
    }
  });

  const mediaGeralTurmaNum = evaluatedCount > 0 ? somaMedias / evaluatedCount : 0;
  const mediaGeralTurma =
    evaluatedCount > 0 ? formatGradeForClass(mediaGeralTurmaNum, defaultMeta.classe, 'compact') : '—';
  const taxaAprovacao =
    evaluatedCount > 0 ? ((aprovadosCount / evaluatedCount) * 100).toFixed(1) : '0.0';

  onProgress?.('Formatando grelha curricular e notas dos alunos...');

  const mtHeaderLabel = periodo === 'FINAL' ? 'MFD' : `MT${periodo === 'I' ? '1' : periodo === 'II' ? '2' : '3'}`;
  const isManySubjects = classDisciplinas.length > 7;
  const fixedNumW = 8;
  const fixedNameW = isManySubjects ? 44 : 56;
  const fixedSexoW = 9;
  const fixedMediaW = isManySubjects ? 16 : 21;
  const fixedObsW = isManySubjects ? 24 : 34;
  const availSubjW = contentWidth - (fixedNumW + fixedNameW + fixedSexoW + fixedMediaW + fixedObsW);
  const dynamicSubjW = Number((availSubjW / Math.max(1, classDisciplinas.length)).toFixed(2));

  interface TableColumn {
    key: string;
    title: string;
    width: number;
    align: 'left' | 'center' | 'right';
  }

  // Columns definition for Landscape All Disciplines (Sum = 277mm)
  const columnsGeneral: TableColumn[] = [
    { key: 'num', title: 'Nº', width: fixedNumW, align: 'center' },
    { key: 'nome', title: 'Nome Completo do Aluno', width: fixedNameW, align: 'left' },
    { key: 'sexo', title: 'Sexo', width: fixedSexoW, align: 'center' },
    ...classDisciplinas.map((subj, idx) => ({
      key: `subj_${idx}`,
      title: `${DISCIPLINE_ABBR[subj] || subj.slice(0, 7).toUpperCase()} (${mtHeaderLabel})`,
      width: dynamicSubjW,
      align: 'center' as const,
    })),
    { key: 'media', title: isFinal ? 'MÉDIA FINAL' : `MÉDIA ${periodo}º T`, width: fixedMediaW, align: 'center' as const },
    { key: 'resultado', title: 'OBSERVAÇÃO', width: fixedObsW, align: 'center' as const },
  ];

  const isExamClass = isNationalExamClass(defaultMeta.classe);

  // Columns definition for Single Discipline - Single Trimester (Portrait Sum = 190mm)
  // ONLY shows the selected trimester!
  const columnsSingleDisciplineTrimester: TableColumn[] = [
    { key: 'num', title: 'Nº', width: 10, align: 'center' },
    { key: 'nome', title: 'Nome Completo do Aluno', width: 80, align: 'left' },
    { key: 'sexo', title: 'Sexo', width: 12, align: 'center' },
    { key: 'p1', title: 'MAC', width: 20, align: 'center' },
    { key: 'trabalho', title: isExamClass && periodo === 'III' ? 'EN' : 'NPT', width: 20, align: 'center' },
    {
      key: 'media',
      title: isExamClass && periodo === 'III' ? 'MFED' : `MT${periodo === 'I' ? '1' : periodo === 'II' ? '2' : '3'}`,
      width: 20,
      align: 'center',
    },
    { key: 'resultado', title: 'OBSERVAÇÃO', width: 28, align: 'center' },
  ];

  // Columns definition for Single Discipline - Pauta Final (Landscape Sum = 277mm)
  // Shows Iº Trimestre, IIº Trimestre, IIIº Trimestre and MFD/MFED for ONLY the chosen discipline!
  const columnsSingleDisciplineFinal: TableColumn[] = [
    { key: 'num', title: 'Nº', width: 9, align: 'center' },
    { key: 'nome', title: 'Nome Completo do Aluno', width: 67, align: 'left' },
    { key: 'sexo', title: 'Sexo', width: 10, align: 'center' },
    { key: 't1_mac', title: 'T1 MAC', width: 16, align: 'center' },
    { key: 't1_nt', title: 'T1 NPT', width: 16, align: 'center' },
    { key: 't1_mt', title: 'MT1', width: 16, align: 'center' },
    { key: 't2_mac', title: 'T2 MAC', width: 16, align: 'center' },
    { key: 't2_nt', title: 'T2 NPT', width: 16, align: 'center' },
    { key: 't2_mt', title: 'MT2', width: 16, align: 'center' },
    { key: 't3_mac', title: 'T3 MAC', width: 16, align: 'center' },
    { key: 't3_nt', title: isExamClass ? 'EN' : 'T3 NPT', width: 16, align: 'center' },
    { key: 't3_mt', title: 'MT3', width: 16, align: 'center' },
    { key: 'mfd', title: isExamClass ? 'MFED' : 'MFD', width: 19, align: 'center' },
    { key: 'resultado', title: 'OBS.', width: 28, align: 'center' },
  ];

  const columns = isAllDisciplines
    ? columnsGeneral
    : isFinal
    ? columnsSingleDisciplineFinal
    : columnsSingleDisciplineTrimester;

  const renderHeader = (_pageNumber: number) => {
    let baseY = 10;
    if (emblemData) {
      const emblemH = isLandscape ? 12.5 : 14.5;
      const emblemW = emblemH * emblemData.ratio;
      pdf.addImage(
        emblemData.dataUrl,
        'PNG',
        pageWidth / 2 - emblemW / 2,
        5,
        emblemW,
        emblemH
      );
      baseY = isLandscape ? 20.5 : 22.5;
    }

    pdf.setFont('times', 'bold');
    pdf.setFontSize(9);
    pdf.setTextColor(0, 0, 0);
    pdf.text('REPÚBLICA DE ANGOLA', pageWidth / 2, baseY, { align: 'center' });
    pdf.setFont('times', 'normal');
    pdf.setFontSize(8.5);
    pdf.text('GOVERNO PROVINCIAL DE MALANJE', pageWidth / 2, baseY + 3.6, { align: 'center' });
    pdf.text('ADMINISTRAÇÃO MUNICIPAL DE QUÊSSUA', pageWidth / 2, baseY + 7.2, { align: 'center' });
    pdf.text('DIRECÇÃO MUNICIPAL DA EDUCAÇÃO', pageWidth / 2, baseY + 10.8, { align: 'center' });

    pdf.setFont('times', 'bold');
    pdf.setFontSize(9.5);
    pdf.text(defaultMeta.escola.toUpperCase(), pageWidth / 2, baseY + 14.8, { align: 'center' });

    const headerDocTitle = isFinal
      ? isAllDisciplines
        ? 'PAUTA FINAL GERAL'
        : `PAUTA FINAL — ${selectedDiscipline.toUpperCase()}`
      : isAllDisciplines
      ? `PAUTA TRIMESTRAL — ${periodo}º TRIMESTRE`
      : `MINI-PAUTA DO ${periodo}º TRIMESTRE`;
    pdf.setFontSize(9.2);
    pdf.text(headerDocTitle, pageWidth / 2, baseY + 18.8, {
      align: 'center',
    });

    // Structured 1-row boxed MED Angola identification grid (without Escala or Professor)
    const boxY = baseY + 21.0;
    const boxH = 5.6;
    pdf.setDrawColor(0, 0, 0);
    pdf.setLineWidth(0.25);
    pdf.rect(marginX, boxY, contentWidth, boxH, 'D');

    const col6W = contentWidth / 6;
    for (let i = 1; i < 6; i++) {
      pdf.line(marginX + col6W * i, boxY, marginX + col6W * i, boxY + boxH);
    }

    const cleanTurma = defaultMeta.turma.replace(/^Turma\s+/i, '').toUpperCase();
    const discLabel = isAllDisciplines ? 'Todas as Disciplinas' : selectedDiscipline;

    pdf.setFont('times', 'bold');
    pdf.setFontSize(6.8);
    pdf.setTextColor(0, 0, 0);
    pdf.text(`CLASSE: ${defaultMeta.classe}`, marginX + 1.5, boxY + 3.8);
    pdf.text(`TURMA: ${cleanTurma}`, marginX + col6W + 1.5, boxY + 3.8);
    pdf.text(`SALA: ${defaultMeta.sala}`, marginX + col6W * 2 + 1.5, boxY + 3.8);
    pdf.text(`TURNO: ${defaultMeta.turno}`, marginX + col6W * 3 + 1.5, boxY + 3.8);
    pdf.text(`ANO LECTIVO: ${defaultMeta.anoLectivo}`, marginX + col6W * 4 + 1.5, boxY + 3.8);
    pdf.text(`DISCIPLINA: ${discLabel.slice(0, 20)}`, marginX + col6W * 5 + 1.5, boxY + 3.8);

    return boxY + boxH + 2;
  };

  const renderTableHeader = (startY: number) => {
    const hHeight = 6.5;
    pdf.setFillColor(235, 235, 235); // Monochromatic gray header
    pdf.setDrawColor(0, 0, 0);
    pdf.rect(marginX, startY, contentWidth, hHeight, 'FD');

    pdf.setFont('times', 'bold');
    pdf.setFontSize(6.5);
    pdf.setTextColor(0, 0, 0);

    let currX = marginX;
    columns.forEach((col, idx) => {
      let tX = currX + 1.5;
      if (col.align === 'center') {
        tX = currX + col.width / 2;
      } else if (col.align === 'right') {
        tX = currX + col.width - 1.5;
      }
      pdf.text(col.title, tX, startY + 4.3, { align: col.align });
      if (idx < columns.length - 1) {
        pdf.line(currX + col.width, startY, currX + col.width, startY + hHeight);
      }
      currX += col.width;
    });

    return startY + hHeight;
  };

  const renderSummaryAndSignatures = (startY: number) => {
    const sigY = startY + 9;
    const leadership = resolveSchoolLeadership(null, defaultMeta.escola);
    const schoolDirectorName = leadership.directorName;
    const schoolSubDirectorName = leadership.subdirectorPedagogicoName;

    pdf.setFont('times', 'bold');
    pdf.setFontSize(8.2);
    pdf.setTextColor(0, 0, 0);
    pdf.setDrawColor(0, 0, 0);
    pdf.setLineWidth(0.45);

    if (!isAllDisciplines && !isFinal) {
      const leftSigX = pageWidth * 0.28;
      const rightSigX = pageWidth * 0.72;
      const lineHalf = isLandscape ? 38 : 30;

      pdf.text('O(A) PROFESSOR(A)', leftSigX, sigY, { align: 'center' });
      pdf.text('O(A) SUBDIRECTOR(A) PEDAGÓGICO(A)', rightSigX, sigY, { align: 'center' });

      const profSig = resolveTeacherSignature({
        name: defaultMeta.professorTitular,
        schoolName: defaultMeta.escola,
      });
      if (profSig.shouldRender) {
        drawSignatureInPdf(pdf, profSig.dataUrl, leftSigX - 24, sigY + 1, 48, 10);
      }
      const subSig = resolveSchoolSubdirectorSignature(defaultMeta.escola);
      if (subSig.shouldRender) {
        drawSignatureInPdf(pdf, subSig.dataUrl, rightSigX - 24, sigY + 1, 48, 10);
      }

      pdf.line(leftSigX - lineHalf, sigY + 12, leftSigX + lineHalf, sigY + 12);
      pdf.line(rightSigX - lineHalf, sigY + 12, rightSigX + lineHalf, sigY + 12);

      pdf.setFontSize(7.8);
      pdf.text((defaultMeta.professorTitular || 'Sem docente atribuído').slice(0, 40), leftSigX, sigY + 16.5, { align: 'center' });
      pdf.text(schoolSubDirectorName.slice(0, 40), rightSigX, sigY + 16.5, { align: 'center' });
    } else {
      const leftSigX = pageWidth * 0.28;
      const rightSigX = pageWidth * 0.72;
      const lineHalf = isLandscape ? 38 : 30;

      pdf.text('O(A) SUBDIRECTOR(A) PEDAGÓGICO(A)', leftSigX, sigY, { align: 'center' });
      pdf.text('O(A) DIRECTOR(A) DA ESCOLA', rightSigX, sigY, { align: 'center' });

      const subSig = resolveSchoolSubdirectorSignature(defaultMeta.escola);
      if (subSig.shouldRender) {
        drawSignatureInPdf(pdf, subSig.dataUrl, leftSigX - 24, sigY + 1, 48, 10);
      }
      const dirSig = resolveSchoolDirectorSignature(defaultMeta.escola);
      if (dirSig.shouldRender) {
        drawSignatureInPdf(pdf, dirSig.dataUrl, rightSigX - 24, sigY + 1, 48, 10);
      }

      pdf.line(leftSigX - lineHalf, sigY + 12, leftSigX + lineHalf, sigY + 12);
      pdf.line(rightSigX - lineHalf, sigY + 12, rightSigX + lineHalf, sigY + 12);

      pdf.setFontSize(7.8);
      pdf.text(schoolSubDirectorName.slice(0, 42), leftSigX, sigY + 16.5, { align: 'center' });
      pdf.text(schoolDirectorName.slice(0, 42), rightSigX, sigY + 16.5, { align: 'center' });
    }
  };

  let currentY = renderHeader(1);
  currentY = renderTableHeader(currentY);

  const rowHeight = 6.2;
  const minPass = classScale.minPassNumeric;
  const honraCut = classScale.maxNumeric === 10 ? 8 : 16;

  if (sortedStudents.length === 0) {
    const emptyRowsCount = isLandscape ? 20 : 25;
    for (let i = 0; i < emptyRowsCount; i++) {
      let cx = marginX;
      columns.forEach((col, cIdx) => {
        const isShaded =
          col.key === 'media' ||
          col.key === 'mfd' ||
          col.key === 'resultado' ||
          col.key === 't1_mt' ||
          col.key === 't2_mt' ||
          col.key === 't3_mt';
        if (isShaded) {
          pdf.setFillColor(242, 242, 242); // Monochromatic light gray
          pdf.rect(cx, currentY, col.width, rowHeight, 'F');
        }
        pdf.setDrawColor(0, 0, 0);
        pdf.rect(cx, currentY, col.width, rowHeight, 'D');
        if (cIdx === 0) {
          pdf.setFont('times', 'normal');
          pdf.setFontSize(7);
          pdf.setTextColor(0, 0, 0);
          pdf.text(`${i + 1}.`, cx + 1.5, currentY + 4.2);
        }
        cx += col.width;
      });
      currentY += rowHeight;
    }
  }

  sortedStudents.forEach((student, index) => {
    const isLastItem = index === sortedStudents.length - 1;
    const neededBottomSpace = isLastItem ? 38 : rowHeight + 5;

    if (currentY + neededBottomSpace > pageHeight - 8) {
      pdf.addPage();
      currentY = renderHeader(2);
      currentY = renderTableHeader(currentY);
    }

    const isAlt = index % 2 === 1;
    if (isAlt) {
      pdf.setFillColor(COLOR_ROW_ALT[0], COLOR_ROW_ALT[1], COLOR_ROW_ALT[2]);
      pdf.rect(marginX, currentY, contentWidth, rowHeight, 'F');
    }

    pdf.setDrawColor(COLOR_BORDER[0], COLOR_BORDER[1], COLOR_BORDER[2]);
    pdf.line(marginX, currentY + rowHeight, marginX + contentWidth, currentY + rowHeight);

    let colX = marginX;

    if (isAllDisciplines) {
      // All disciplines for the chosen periodo (I, II, III, or FINAL)
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(isManySubjects ? 5.8 : 6.5);
      pdf.setTextColor(COLOR_PRIMARY[0], COLOR_PRIMARY[1], COLOR_PRIMARY[2]);
      pdf.text(String(student.numeroChamada || index + 1), colX + fixedNumW / 2, currentY + 4.2, { align: 'center' });
      colX += fixedNumW;

      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(isManySubjects ? 5.8 : 6.8);
      pdf.setTextColor(COLOR_TEXT[0], COLOR_TEXT[1], COLOR_TEXT[2]);
      const maxNameChars = isManySubjects ? 26 : 34;
      const truncatedName = student.name.length > maxNameChars ? student.name.substring(0, maxNameChars - 2) + '…' : student.name;
      pdf.text(truncatedName, colX + 1.5, currentY + 4.2);
      colX += fixedNameW;

      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(isManySubjects ? 5.8 : 6.5);
      pdf.setTextColor(COLOR_MUTED[0], COLOR_MUTED[1], COLOR_MUTED[2]);
      pdf.text(student.genero || 'M', colX + fixedSexoW / 2, currentY + 4.2, { align: 'center' });
      colX += fixedSexoW;

      let sumSubj = 0;
      let validSubjCount = 0;
      classDisciplinas.forEach((subj) => {
        const val = getActivePeriodScore(student, subj);
        if (val === null) {
          pdf.setFont('helvetica', 'normal');
          pdf.setFontSize(isManySubjects ? 5.6 : 6.5);
          pdf.setTextColor(COLOR_MUTED[0], COLOR_MUTED[1], COLOR_MUTED[2]);
          pdf.text('—', colX + dynamicSubjW / 2, currentY + 4.2, { align: 'center' });
          colX += dynamicSubjW;
          return;
        }
        sumSubj += val;
        validSubjCount++;
        const valStr = formatGradeForClass(val, defaultMeta.classe, 'compact');

        pdf.setFont('helvetica', val < minPass ? 'bold' : 'normal');
        pdf.setFontSize(isManySubjects ? 5.6 : 6.5);
        if (val < minPass) {
          pdf.setTextColor(COLOR_DANGER[0], COLOR_DANGER[1], COLOR_DANGER[2]);
        } else if (val >= honraCut) {
          pdf.setTextColor(COLOR_HONOR[0], COLOR_HONOR[1], COLOR_HONOR[2]);
        } else {
          pdf.setTextColor(COLOR_TEXT[0], COLOR_TEXT[1], COLOR_TEXT[2]);
        }
        pdf.text(valStr, colX + dynamicSubjW / 2, currentY + 4.2, { align: 'center' });
        colX += dynamicSubjW;
      });

      if (validSubjCount === 0) {
        pdf.setFont('helvetica', 'normal');
        pdf.setFontSize(isManySubjects ? 5.8 : 6.5);
        pdf.setTextColor(COLOR_MUTED[0], COLOR_MUTED[1], COLOR_MUTED[2]);
        pdf.text('—', colX + fixedMediaW / 2, currentY + 4.2, { align: 'center' });
        colX += fixedMediaW;
        pdf.text('—', colX + fixedObsW / 2, currentY + 4.2, { align: 'center' });
      } else {
        const avgVal = roundOfficialUnit(sumSubj / validSubjCount);
        const avgStr = formatGradeForClass(avgVal, defaultMeta.classe, 'compact');
        const passed = isPassingGradeForClass(avgVal, defaultMeta.classe);

        const subjectScoreList = classDisciplinas
          .map((subj) => ({ subject: subj, finalScore: getActivePeriodScore(student, subj) }))
          .filter((x): x is { subject: string; finalScore: number } => x.finalScore !== null);

        const finalOutcome = isFinal
          ? evaluateStudentDecretoOutcome({
              classe: defaultMeta.classe,
              subjectScores: subjectScoreList,
            })
          : null;

        const obsLabel = isFinal && finalOutcome
          ? finalOutcome.status.toUpperCase()
          : passed
          ? 'POSITIVA'
          : 'NEGATIVA';
        const isObsRed = isArt35NegativeMention(obsLabel);

        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(isManySubjects ? 6.2 : 7);
        if (!passed) {
          pdf.setTextColor(COLOR_DANGER[0], COLOR_DANGER[1], COLOR_DANGER[2]);
        } else {
          pdf.setTextColor(COLOR_PRIMARY[0], COLOR_PRIMARY[1], COLOR_PRIMARY[2]);
        }
        pdf.text(avgStr, colX + fixedMediaW / 2, currentY + 4.2, { align: 'center' });
        colX += fixedMediaW;

        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(isManySubjects ? 5.5 : 6.2);
        if (isObsRed) {
          pdf.setTextColor(COLOR_DANGER[0], COLOR_DANGER[1], COLOR_DANGER[2]);
        } else {
          pdf.setTextColor(COLOR_PRIMARY[0], COLOR_PRIMARY[1], COLOR_PRIMARY[2]);
        }
        pdf.text(obsLabel.slice(0, 20), colX + fixedObsW / 2, currentY + 4.2, { align: 'center' });
      }
    } else if (!isFinal) {
      // Single Discipline + Single Trimester (I, II, or III): ONLY that trimester's MAC, NT, MT
      const m = getStudentDisciplineMetrics(student, selectedDiscipline);

      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(7);
      pdf.setTextColor(COLOR_PRIMARY[0], COLOR_PRIMARY[1], COLOR_PRIMARY[2]);
      pdf.text(String(student.numeroChamada || index + 1), colX + 5, currentY + 4.2, { align: 'center' });
      colX += 10;

      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(7);
      pdf.setTextColor(COLOR_TEXT[0], COLOR_TEXT[1], COLOR_TEXT[2]);
      pdf.text(student.name, colX + 2, currentY + 4.2);
      colX += 80;

      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(7);
      pdf.setTextColor(COLOR_MUTED[0], COLOR_MUTED[1], COLOR_MUTED[2]);
      pdf.text(student.genero || 'M', colX + 6, currentY + 4.2, { align: 'center' });
      colX += 12;

      if (!m) {
        pdf.setFont('helvetica', 'normal');
        pdf.setTextColor(COLOR_MUTED[0], COLOR_MUTED[1], COLOR_MUTED[2]);
        pdf.text('—', colX + 10, currentY + 4.2, { align: 'center' });
        colX += 20;
        pdf.text('—', colX + 10, currentY + 4.2, { align: 'center' });
        colX += 20;
        pdf.text('—', colX + 10, currentY + 4.2, { align: 'center' });
        colX += 20;
        pdf.text('—', colX + 14, currentY + 4.2, { align: 'center' });
      } else {
        const triObj = periodo === 'I' ? m.t1 : periodo === 'II' ? m.t2 : m.t3;
        const triNt = triObj.nt ?? triObj.npt ?? 0;
        const passed = isPassingGradeForClass(triObj.mt, defaultMeta.classe);

        pdf.setFont('helvetica', 'normal');
        pdf.setFontSize(7);
        pdf.setTextColor(COLOR_TEXT[0], COLOR_TEXT[1], COLOR_TEXT[2]);
        pdf.text(formatGradeForClass(triObj.mac, defaultMeta.classe, 'compact'), colX + 10, currentY + 4.2, { align: 'center' });
        colX += 20;

        pdf.text(formatGradeForClass(triNt, defaultMeta.classe, 'compact'), colX + 10, currentY + 4.2, { align: 'center' });
        colX += 20;

        pdf.setFont('helvetica', 'bold');
        if (!passed) {
          pdf.setTextColor(COLOR_DANGER[0], COLOR_DANGER[1], COLOR_DANGER[2]);
        } else {
          pdf.setTextColor(COLOR_SUCCESS[0], COLOR_SUCCESS[1], COLOR_SUCCESS[2]);
        }
        pdf.text(formatGradeForClass(triObj.mt, defaultMeta.classe, 'compact'), colX + 10, currentY + 4.2, { align: 'center' });
        colX += 20;

        const sitLabel = passed ? 'POSITIVA' : 'NEGATIVA';
        pdf.text(sitLabel, colX + 14, currentY + 4.2, { align: 'center' });
      }
    } else {
      // Single Discipline + Pauta Final: Iº, IIº, IIIº Trimestre + MFD of ONLY selectedDiscipline
      const m = getStudentDisciplineMetrics(student, selectedDiscipline);

      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(6.5);
      pdf.setTextColor(COLOR_PRIMARY[0], COLOR_PRIMARY[1], COLOR_PRIMARY[2]);
      pdf.text(String(student.numeroChamada || index + 1), colX + 4.5, currentY + 4.2, { align: 'center' });
      colX += 9;

      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(6.8);
      pdf.setTextColor(COLOR_TEXT[0], COLOR_TEXT[1], COLOR_TEXT[2]);
      const truncatedName = student.name.length > 38 ? student.name.substring(0, 36) + '…' : student.name;
      pdf.text(truncatedName, colX + 1.5, currentY + 4.2);
      colX += 67;

      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(6.5);
      pdf.setTextColor(COLOR_MUTED[0], COLOR_MUTED[1], COLOR_MUTED[2]);
      pdf.text(student.genero || 'M', colX + 5, currentY + 4.2, { align: 'center' });
      colX += 10;

      if (!m) {
        pdf.setFont('helvetica', 'normal');
        pdf.setFontSize(6.2);
        pdf.setTextColor(COLOR_MUTED[0], COLOR_MUTED[1], COLOR_MUTED[2]);
        for (let b = 0; b < 3; b++) {
          pdf.text('—', colX + 8, currentY + 4.2, { align: 'center' });
          colX += 16;
          pdf.text('—', colX + 8, currentY + 4.2, { align: 'center' });
          colX += 16;
          pdf.text('—', colX + 8, currentY + 4.2, { align: 'center' });
          colX += 16;
        }
        pdf.text('—', colX + 9.5, currentY + 4.2, { align: 'center' });
        colX += 19;
        pdf.text('—', colX + 14, currentY + 4.2, { align: 'center' });
      } else {
        const passed = isPassingGradeForClass(m.mfd, defaultMeta.classe);

        const drawTriBlock = (tri: { mac: number; nt?: number; npt?: number; mt: number }) => {
          const triNt = tri.nt ?? tri.npt ?? 0;
          pdf.setFont('helvetica', 'normal');
          pdf.setFontSize(6.2);
          pdf.setTextColor(COLOR_TEXT[0], COLOR_TEXT[1], COLOR_TEXT[2]);
          pdf.text(formatGradeForClass(tri.mac, defaultMeta.classe, 'compact'), colX + 8, currentY + 4.2, { align: 'center' });
          colX += 16;
          pdf.text(formatGradeForClass(triNt, defaultMeta.classe, 'compact'), colX + 8, currentY + 4.2, { align: 'center' });
          colX += 16;

          pdf.setFont('helvetica', 'bold');
          const triPass = isPassingGradeForClass(tri.mt, defaultMeta.classe);
          pdf.setTextColor(
            triPass ? COLOR_PRIMARY[0] : COLOR_DANGER[0],
            triPass ? COLOR_PRIMARY[1] : COLOR_DANGER[1],
            triPass ? COLOR_PRIMARY[2] : COLOR_DANGER[2]
          );
          pdf.text(formatGradeForClass(tri.mt, defaultMeta.classe, 'compact'), colX + 8, currentY + 4.2, { align: 'center' });
          colX += 16;
        };

        drawTriBlock(m.t1);
        drawTriBlock(m.t2);
        drawTriBlock(m.t3);

        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(7);
        pdf.setTextColor(
          passed ? COLOR_SUCCESS[0] : COLOR_DANGER[0],
          passed ? COLOR_SUCCESS[1] : COLOR_DANGER[1],
          passed ? COLOR_SUCCESS[2] : COLOR_DANGER[2]
        );
        pdf.text(formatGradeForClass(m.mfd, defaultMeta.classe, 'compact'), colX + 9.5, currentY + 4.2, { align: 'center' });
        colX += 19;

        pdf.setFontSize(6.2);
        pdf.text(passed ? 'TRANSITA' : 'NÃO TRANSITA', colX + 14, currentY + 4.2, { align: 'center' });
      }
    }

    currentY += rowHeight;
  });

  currentY += 2;
  if (currentY + 24 > pageHeight - 6) {
    pdf.addPage();
    currentY = renderHeader(2);
  }
  renderSummaryAndSignatures(currentY);

  onProgress?.('Concluindo exportação e descarregando ficheiro...');
  report(90, 'A finalizar e descarregar PDF...');

  const periodSlug =
    periodo === 'FINAL'
      ? 'Pauta_Final'
      : isAllDisciplines
      ? `Pauta_Final_${periodo}_Trimestre`
      : `Mini_Pauta_${periodo}_Trimestre`;
  const discSlug = isAllDisciplines ? 'Todas_Disciplinas' : selectedDiscipline.replace(/\s+/g, '_');
  const filename = `${periodSlug}_${discSlug}_${defaultMeta.classe.replace(/\s+/g, '_')}_${defaultMeta.turma.replace(/\s+/g, '_')}.pdf`;

  pdf.save(filename);
    }
  );
}
