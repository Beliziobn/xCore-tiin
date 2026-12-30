import { getAngolaEmblemPngDataUrl, prepareImagesInClone } from './angolaEmblem';
import {
  evaluateStudentDecretoOutcome,
  getOfficialQualitativeLabel,
  getOfficialReportMetadata,
  getSpecialEvaluationAccommodations,
  isArt35NegativeMention,
  roundOfficialUnit,
} from './decreto424Engine';
import { runWithActionProgress } from './actionProgress';
import {
  drawSignatureInPdf,
  resolveSchoolDirectorSignature,
  resolveTeacherSignature,
} from './signatureRegistry';

/**
 * Helper to lazily load and obtain the jsPDF constructor on demand
 */
async function getJsPDFConstructor(): Promise<any> {
  const mod: any = await import('jspdf');
  const jsPDF = mod?.jsPDF || mod?.default || mod;
  if (typeof jsPDF?.jsPDF === 'function') return jsPDF.jsPDF;
  if (typeof jsPDF === 'function') return jsPDF;
  return jsPDF?.default || jsPDF;
}

export interface ExportPdfOptions {
  studentName?: string;
  matriculaCode?: string;
  onProgress?: (status: string) => void;
}

/**
 * Exporta o Boletim Oficial de Matrícula para PDF em formato A4 padronizado (210mm x 297mm)
 * Preserva logótipo da instituição, insígnia nacional, assinatura digital e carimbo.
 */
export async function exportBoletimToPDF(
  element: HTMLElement,
  options: ExportPdfOptions = {}
): Promise<void> {
  const { studentName = 'Aluno', matriculaCode = 'MAT-2025', onProgress } = options;

  return runWithActionProgress(
    {
      label: `A emitir Boletim de Matrícula (${studentName})`,
      detail: 'A preparar documento A4...',
      doneDetail: 'Boletim descarregado em PDF.',
      category: 'pdf',
    },
    async (report) => {
      onProgress?.('Preparando documento A4...');
      report(18, 'A preparar documento A4...');

      let stage: HTMLDivElement | null = null;
      try {
        onProgress?.('Renderizando elementos gráficos...');
        report(34, 'A carregar recursos e elementos gráficos...');
        const targetW = element.offsetWidth || 794;
        const clone = element.cloneNode(true) as HTMLElement;
        clone.style.width = `${targetW}px`;
        clone.style.minWidth = `${targetW}px`;
        clone.style.maxWidth = `${targetW}px`;
        clone.style.margin = '0';
        clone.style.border = 'none';
        clone.style.outline = 'none';
        clone.style.boxShadow = 'none';
        clone.style.backgroundColor = '#ffffff';

        stage = document.createElement('div');
        stage.style.position = 'fixed';
        stage.style.left = '-10000px';
        stage.style.top = '0';
        stage.style.width = `${targetW}px`;
        stage.style.background = '#ffffff';
        stage.style.zIndex = '-9999';
        stage.style.pointerEvents = 'none';
        stage.appendChild(clone);
        document.body.appendChild(stage);

        // Load image conversion, html-to-image, and jsPDF in parallel (eliminates sequential waterfall)
        const [, htmlToImageMod, Ctor] = await Promise.all([
          prepareImagesInClone(clone),
          import('html-to-image'),
          getJsPDFConstructor(),
        ]);
        await new Promise((r) => requestAnimationFrame(() => r(null)));

        report(62, 'A capturar folha oficial A4...');
        const dataUrl = await htmlToImageMod.toPng(clone, {
          quality: 0.98,
          pixelRatio: 2.2,
          backgroundColor: '#ffffff',
          cacheBust: false,
          skipFonts: true,
          fontEmbedCSS: '',
          style: {
            border: 'none',
            boxShadow: 'none',
            outline: 'none',
            fontFamily: "'Times New Roman', Times, serif",
          },
          filter: (node) => {
            if (node instanceof HTMLElement && node.classList.contains('no-print')) {
              return false;
            }
            return true;
          },
        });

        onProgress?.('Gerando ficheiro PDF oficial...');
        report(86, 'A gerar ficheiro PDF oficial...');
        const pdf = new Ctor({
          orientation: 'portrait',
          unit: 'mm',
          format: 'a4',
          compress: true,
        });

        const pageWidth = 210;
        const pageHeight = 297;
        const margin = 10;
        const maxW = pageWidth - margin * 2;
        const maxH = pageHeight - margin * 2;

        const elW = clone.offsetWidth || targetW;
        const elH = clone.offsetHeight || element.offsetHeight || 900;
        const ratio = elH / elW;

        let renderW = maxW;
        let renderH = renderW * ratio;
        if (renderH > maxH) {
          renderH = maxH;
          renderW = renderH / ratio;
        }
        const offsetX = (pageWidth - renderW) / 2;

        pdf.addImage(dataUrl, 'PNG', offsetX, margin, renderW, renderH, undefined, 'FAST');

        const safeName = studentName.trim().replace(/[^a-zA-Z0-9À-ÿ_-]/g, '_') || 'Aluno';
        const safeMatricula = matriculaCode.trim().replace(/[^a-zA-Z0-9_-]/g, '_') || 'MAT';
        const fileName = `Boletim_Matricula_${safeMatricula}_${safeName}.pdf`;

        pdf.save(fileName);
        onProgress?.('Download do PDF concluído!');
      } catch (error) {
        console.error('Erro ao gerar PDF do boletim:', error);
        throw error;
      } finally {
        if (stage?.parentNode) {
          stage.parentNode.removeChild(stage);
        }
      }
    }
  );
}

export interface StudentBoletimNotasOptions {
  studentName: string;
  studentId?: string;
  classe: string;
  turma: string;
  sala?: string;
  schoolName?: string;
  numeroChamada?: number;
  anoLectivo?: string;
  grades: Array<{
    subject: string;
    mac: number;
    nt?: number;
    npp?: number;
    npt?: number;
    media: number;
    qualitativa?: string;
    status?: string;
  }>;
  scaleLabel?: string;
  isQualitative?: boolean;
  passingThreshold?: number;
  maxScale?: number;
  directorName?: string;
  teacherName?: string;
  apreciacaoDescritiva?: string;
  albinismo?: boolean;
  temNecessidadesEspeciais?: boolean;
  tiposDeficiencia?: string[];
  attendancePercent?: number | null;
}

/**
 * Gera e descarrega directamente o Relatório Oficial de Desempenho Escolar (RDEC / RDEA / Relatório de Avaliação)
 * em formato A4 (jsPDF) em estrita conformidade com o Decreto Executivo n.º 424/25, de 18 de Junho de 2025.
 */
export async function exportStudentBoletimNotasToPDF(
  options: StudentBoletimNotasOptions
): Promise<void> {
  return runWithActionProgress(
    {
      label: `A emitir Boletim de Notas (${options.studentName || 'Aluno'})`,
      detail: 'A carregar motor PDF e insígnia oficial...',
      doneDetail: 'Boletim de notas descarregado.',
      category: 'pdf',
    },
    async (report) => {
      report(20, 'A carregar motor PDF e insígnia oficial...');
      const [Ctor, emblemData] = await Promise.all([
        getJsPDFConstructor(),
        getAngolaEmblemPngDataUrl(),
      ]);
      report(48, 'A compor pauta individual do estudante...');
      const pdf = new Ctor({
        orientation: 'portrait',
        unit: 'mm',
        format: 'a4',
        compress: true,
      });

      const pageWidth = 210;
      const marginX = 14;
      const contentW = pageWidth - marginX * 2;
      const maxScale = options.maxScale || 10;
      const passing = options.passingThreshold ?? (maxScale === 20 ? 10 : 5);
      const schoolTitle = (options.schoolName || 'Unidade Escolar').trim();
      const anoLectivo = options.anoLectivo || '2026/2027';
      const reportMeta = getOfficialReportMetadata(options.classe || '');
      const accommodations = getSpecialEvaluationAccommodations({
        albinismo: options.albinismo,
        temNecessidadesEspeciais: options.temNecessidadesEspeciais,
        tiposDeficiencia: options.tiposDeficiencia,
      });

      const COLOR_INK: [number, number, number] = [20, 20, 20];
      const COLOR_MUTED: [number, number, number] = [80, 80, 80];
      // Art. 35.º, n.º 2 — Vermelho e negrito exclusivamente para classificações e menções negativas
      const COLOR_DANGER: [number, number, number] = [185, 28, 28];

      let headerY = 14;

      if (emblemData) {
    const emblemHeight = 14;
    const emblemWidth = emblemHeight * emblemData.ratio;
    pdf.addImage(
      emblemData.dataUrl,
      'PNG',
      pageWidth / 2 - emblemWidth / 2,
      8,
      emblemWidth,
      emblemHeight
    );
    headerY = 26;
  }

  // Cabeçalho institucional limpo (Administração Municipal e Direcção Municipal em linhas separadas)
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(8.5);
  pdf.setTextColor(...COLOR_INK);
  pdf.text('REPÚBLICA DE ANGOLA', pageWidth / 2, headerY, { align: 'center' });
  pdf.text('GOVERNO PROVINCIAL DE MALANJE', pageWidth / 2, headerY + 4, { align: 'center' });
  pdf.text('ADMINISTRAÇÃO MUNICIPAL DE QUÊSSUA', pageWidth / 2, headerY + 8, { align: 'center' });
  pdf.text('DIRECÇÃO MUNICIPAL DA EDUCAÇÃO', pageWidth / 2, headerY + 12, { align: 'center' });

  pdf.setFontSize(11);
  pdf.text(schoolTitle.toUpperCase(), pageWidth / 2, headerY + 17.5, { align: 'center' });

  // Faixa de título oficial (RDEC / RDEA / Relatório de Avaliação)
  const barY = headerY + 21;
  pdf.setFillColor(20, 20, 20);
  pdf.rect(marginX, barY, contentW, 8.5, 'F');
  pdf.setTextColor(255, 255, 255);
  pdf.setFontSize(9.5);
  pdf.text(reportMeta.title, pageWidth / 2, barY + 5.6, { align: 'center' });

  // Caixa de identificação do aluno (limpa, sem linhas de preenchimento nem escala redundante)
  let y = barY + 12;
  pdf.setFillColor(248, 248, 248);
  pdf.setDrawColor(180, 180, 180);
  pdf.rect(marginX, y, contentW, 17, 'FD');

  pdf.setTextColor(...COLOR_INK);
  pdf.setFontSize(8.5);
  pdf.setFont('helvetica', 'bold');
  pdf.text('ALUNO(A):', marginX + 4, y + 6);
  pdf.setFont('helvetica', 'normal');
  pdf.text(options.studentName || 'Estudante', marginX + 24, y + 6);

  pdf.setFont('helvetica', 'bold');
  pdf.text('ANO LECTIVO:', marginX + 128, y + 6);
  pdf.setFont('helvetica', 'normal');
  pdf.text(anoLectivo, marginX + 153, y + 6);

  pdf.setFont('helvetica', 'bold');
  pdf.text('CLASSE:', marginX + 4, y + 12.8);
  pdf.setFont('helvetica', 'normal');
  pdf.text(options.classe || '---', marginX + 24, y + 12.8);

  pdf.setFont('helvetica', 'bold');
  pdf.text('TURMA:', marginX + 76, y + 12.8);
  pdf.setFont('helvetica', 'normal');
  pdf.text(options.turma || '---', marginX + 92, y + 12.8);

  pdf.setFont('helvetica', 'bold');
  pdf.text('SALA:', marginX + 128, y + 12.8);
  pdf.setFont('helvetica', 'normal');
  pdf.text(options.sala || '---', marginX + 141, y + 12.8);

  // Cabeçalho da tabela de notas (Iniciação & 1.ª Classe: Numérica 0–10 + Qualitativa; Restantes: Numérica apenas)
  y = y + 21;
  const colWidths = options.isQualitative
    ? [64, 20, 20, 20, 32, 26]
    : [76, 26, 26, 26, 28];
  const headers = options.isQualitative
    ? ['Disciplina', 'MAC', 'NPT', 'MT', 'Qualitativa', 'Situação']
    : ['Disciplina', 'MAC', 'NPT', 'MT', 'Situação'];

  pdf.setFillColor(238, 238, 238);
  pdf.setDrawColor(140, 140, 140);
  pdf.rect(marginX, y, contentW, 7.5, 'FD');

  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(8);
  pdf.setTextColor(...COLOR_INK);
  let cx = marginX;
  headers.forEach((h, idx) => {
    const align = idx === 0 ? 'left' : 'center';
    const tx = idx === 0 ? cx + 3 : cx + colWidths[idx] / 2;
    pdf.text(h, tx, y + 5, { align });
    cx += colWidths[idx];
  });

  y += 7.5;
  const fmtUnit = (n: number) => {
    if (!Number.isFinite(n) || n <= 0) return '—';
    return String(roundOfficialUnit(n));
  };

  let sumMedia = 0;
  let evaluatedCount = 0;
  const subjectScoresForOutcome: Array<{ subject: string; finalScore: number }> = [];

  options.grades.forEach((row, rIdx) => {
    if (y > 240) {
      pdf.addPage();
      y = 20;
    }
    if (rIdx % 2 === 1) {
      pdf.setFillColor(248, 248, 248);
      pdf.rect(marginX, y, contentW, 7.2, 'F');
    }
    pdf.setDrawColor(215, 215, 215);
    pdf.rect(marginX, y, contentW, 7.2, 'S');

    const nptVal = row.npt ?? row.nt ?? 0;
    const macRound = row.mac > 0 ? roundOfficialUnit(row.mac) : 0;
    const nptRound = nptVal > 0 ? roundOfficialUnit(nptVal) : 0;
    const mediaRound = row.media > 0 ? roundOfficialUnit(row.media) : 0;
    const hasValue = macRound > 0 || nptRound > 0 || mediaRound > 0;
    const isPass = hasValue && mediaRound >= passing;

    if (hasValue) {
      sumMedia += mediaRound;
      evaluatedCount++;
      subjectScoresForOutcome.push({ subject: row.subject, finalScore: mediaRound });
    }

    const mentionLabel = hasValue
      ? row.qualitativa || getOfficialQualitativeLabel(mediaRound, options.classe)
      : '—';
    const statusText = !hasValue ? 'Pendente' : isPass ? 'Positiva' : 'Negativa';

    const cells = options.isQualitative
      ? [
          row.subject,
          fmtUnit(macRound),
          fmtUnit(nptRound),
          fmtUnit(mediaRound),
          mentionLabel,
          statusText,
        ]
      : [
          row.subject,
          fmtUnit(macRound),
          fmtUnit(nptRound),
          fmtUnit(mediaRound),
          statusText,
        ];

    cx = marginX;
    cells.forEach((val, cIdx) => {
      const isNegativeCell =
        hasValue &&
        !isPass &&
        (cIdx >= 3 || isArt35NegativeMention(val));
      const isNegativeSubScore =
        (cIdx === 1 && macRound > 0 && macRound < passing) ||
        (cIdx === 2 && nptRound > 0 && nptRound < passing);

      if (isNegativeCell || isNegativeSubScore) {
        pdf.setTextColor(...COLOR_DANGER);
        pdf.setFont('helvetica', 'bold');
      } else {
        pdf.setTextColor(...COLOR_INK);
        pdf.setFont('helvetica', cIdx === 0 || cIdx === 3 ? 'bold' : 'normal');
      }

      pdf.setFontSize(8);
      const align = cIdx === 0 ? 'left' : 'center';
      const tx = cIdx === 0 ? cx + 3 : cx + colWidths[cIdx] / 2;
      const maxLen = options.isQualitative ? 30 : 36;
      const truncated = cIdx === 0 && val.length > maxLen ? `${val.slice(0, maxLen - 2)}...` : val;
      pdf.text(truncated, tx, y + 4.8, { align });
      cx += colWidths[cIdx];
    });
    y += 7.2;
  });

  // Resumo final calculado pelo motor oficial do Decreto 424/25
  y += 5;
  const overallAvg = evaluatedCount > 0 ? roundOfficialUnit(sumMedia / evaluatedCount) : 0;
  const outcome = evaluateStudentDecretoOutcome({
    classe: options.classe || '',
    subjectScores: subjectScoresForOutcome,
    attendancePercent:
      typeof options.attendancePercent === 'number' ? options.attendancePercent : undefined,
  });
  const outcomeIsNeg = outcome.isNegativeHighlight || isArt35NegativeMention(outcome.status);

  pdf.setFillColor(246, 246, 246);
  pdf.setDrawColor(170, 170, 170);
  pdf.rect(marginX, y, contentW, 12, 'FD');

  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(9);
  pdf.setTextColor(...COLOR_INK);
  const avgSummaryText =
    evaluatedCount === 0
      ? 'Média Geral: Sem classificações lançadas'
      : options.isQualitative
      ? `Média Geral: ${overallAvg} / ${maxScale} (${getOfficialQualitativeLabel(overallAvg, options.classe)})`
      : `Média Geral: ${overallAvg} / ${maxScale}`;
  pdf.text(avgSummaryText, marginX + 4, y + 7.5);

  if (outcomeIsNeg) {
    pdf.setTextColor(...COLOR_DANGER);
  } else {
    pdf.setTextColor(...COLOR_INK);
  }
  pdf.text(`Resultado: ${outcome.status.toUpperCase()}`, marginX + contentW - 4, y + 7.5, {
    align: 'right',
  });
  y += 15;

  // Apreciação Pedagógica Descritiva (Art. 16.º, n.º 3)
  const trimmedApreciacao = (options.apreciacaoDescritiva || '').trim();
  if (trimmedApreciacao) {
    if (y > 235) {
      pdf.addPage();
      y = 20;
    }
    const lines = pdf.splitTextToSize(trimmedApreciacao, contentW - 8);
    const boxH = Math.max(14, 7 + lines.length * 4.2);
    pdf.setFillColor(255, 255, 255);
    pdf.setDrawColor(180, 180, 180);
    pdf.rect(marginX, y, contentW, boxH, 'FD');
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(8);
    pdf.setTextColor(...COLOR_INK);
    pdf.text('APRECIAÇÃO PEDAGÓGICA DESCRITIVA (Art. 16.º, n.º 3)', marginX + 4, y + 5);
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(8);
    pdf.setTextColor(...COLOR_MUTED);
    pdf.text(lines, marginX + 4, y + 9.5);
    y += boxH + 4;
  }

  // Adaptações de Avaliação — Art. 29.º (Albinismo e/ou NEE)
  if (accommodations.length > 0) {
    if (y > 235) {
      pdf.addPage();
      y = 20;
    }
    const bulletLines = accommodations.flatMap((item) =>
      pdf.splitTextToSize(`• ${item}`, contentW - 8)
    );
    const boxH = Math.max(14, 7 + bulletLines.length * 4.2);
    pdf.setFillColor(250, 250, 250);
    pdf.setDrawColor(160, 160, 160);
    pdf.rect(marginX, y, contentW, boxH, 'FD');
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(8);
    pdf.setTextColor(...COLOR_INK);
    pdf.text('ADAPTAÇÕES DE AVALIAÇÃO — ART. 29.º (EDUCAÇÃO ESPECIAL / ALBINISMO)', marginX + 4, y + 5);
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(7.8);
    pdf.setTextColor(...COLOR_INK);
    pdf.text(bulletLines, marginX + 4, y + 9.5);
    y += boxH + 4;
  }

  // Assinaturas (sem termo "Visto:")
  if (y > 246) {
    pdf.addPage();
    y = 24;
  }
  const roleY = Math.max(y + 12, 246);
  const sigY = roleY + 13;
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(8.5);
  pdf.setTextColor(0, 0, 0);
  pdf.text('O(A) Professor(a) Titular', marginX + 41, roleY, { align: 'center' });
  pdf.text('O(A) Director(a) da Escola', marginX + contentW - 41, roleY, { align: 'center' });

  {
    const teacherSig = resolveTeacherSignature({
      name: options.teacherName,
      schoolName: options.schoolName,
    });
    if (teacherSig.shouldRender) {
      drawSignatureInPdf(pdf, teacherSig.dataUrl, marginX + 13, roleY + 1.5, 56, 10.5);
    }
    const dirSig = resolveSchoolDirectorSignature(options.schoolName);
    if (dirSig.shouldRender) {
      drawSignatureInPdf(pdf, dirSig.dataUrl, marginX + contentW - 69, roleY + 1.5, 56, 10.5);
    }
  }

  pdf.setDrawColor(0, 0, 0);
  pdf.setLineWidth(0.45);
  pdf.line(marginX + 4, sigY, marginX + 78, sigY);
  pdf.line(marginX + contentW - 78, sigY, marginX + contentW - 4, sigY);

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(8);
  if (options.teacherName) {
    pdf.text(options.teacherName, marginX + 41, sigY + 4.8, { align: 'center' });
  }
  if (options.directorName) {
    pdf.text(options.directorName, marginX + contentW - 41, sigY + 4.8, { align: 'center' });
  }

  const emittedAt = new Date().toLocaleDateString('pt-PT');
  pdf.setTextColor(120, 120, 120);
  pdf.setFontSize(7);
  pdf.text(
    `Emitido pelo SIGRE em ${emittedAt} · ${reportMeta.legalBasis} · MT = (MAC + NPT) / 2`,
    pageWidth / 2,
    288,
    { align: 'center' }
  );

  const safeName = (options.studentName || 'Aluno').trim().replace(/[^a-zA-Z0-9À-ÿ_-]/g, '_');
  const filePrefix =
    reportMeta.code === 'RDEC'
      ? 'RDEC'
      : reportMeta.code === 'RDEA'
      ? 'RDEA'
      : 'Relatorio_Avaliacao';
  report(92, 'A iniciar descarga do PDF...');
  pdf.save(`${filePrefix}_${safeName}.pdf`);
    }
  );
}
