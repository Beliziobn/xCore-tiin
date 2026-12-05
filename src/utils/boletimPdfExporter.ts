import { getAngolaEmblemPngDataUrl, prepareImagesInClone } from './angolaEmblem';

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

  onProgress?.('Preparando documento A4...');

  let stage: HTMLDivElement | null = null;
  try {
    // Clona offscreen e converte todas as imagens (.webp / etc.) para PNG DataURL inline antes da captura
    onProgress?.('Renderizando elementos gráficos...');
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

    await prepareImagesInClone(clone);
    await new Promise((r) => requestAnimationFrame(() => r(null)));

    const { toPng } = await import('html-to-image');
    const dataUrl = await toPng(clone, {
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
    const Ctor = await getJsPDFConstructor();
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
    npp: number;
    npt: number;
    media: number;
    status?: string;
  }>;
  scaleLabel?: string;
  isQualitative?: boolean;
  passingThreshold?: number;
  maxScale?: number;
  directorName?: string;
  teacherName?: string;
}

/**
 * Gera e descarrega directamente o Boletim Individual de Notas em formato A4 (jsPDF)
 * com cabeçalho oficial da República de Angola / MED, tabela de disciplinas e assinaturas.
 */
export async function exportStudentBoletimNotasToPDF(
  options: StudentBoletimNotasOptions
): Promise<void> {
  const Ctor = await getJsPDFConstructor();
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

  const emblemData = await getAngolaEmblemPngDataUrl();
  let headerY = 16;

  if (emblemData) {
    const emblemHeight = 15;
    const emblemWidth = emblemHeight * emblemData.ratio;
    pdf.addImage(
      emblemData.dataUrl,
      'PNG',
      pageWidth / 2 - emblemWidth / 2,
      8.5,
      emblemWidth,
      emblemHeight
    );
    headerY = 27.5;
  }

  // Cabeçalho institucional
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(9);
  pdf.setTextColor(71, 85, 105);
  pdf.text('REPÚBLICA DE ANGOLA', pageWidth / 2, headerY, { align: 'center' });
  pdf.text('MINISTÉRIO DA EDUCAÇÃO · DIRECÇÃO MUNICIPAL DA EDUCAÇÃO DO QUÊSSUA', pageWidth / 2, headerY + 4.8, {
    align: 'center',
  });

  pdf.setFontSize(12);
  pdf.setTextColor(0, 33, 51);
  pdf.text(schoolTitle.toUpperCase(), pageWidth / 2, headerY + 11.5, { align: 'center' });

  // Faixa de título
  const barY = headerY + 16;
  pdf.setFillColor(0, 33, 51);
  pdf.roundedRect(marginX, barY, contentW, 9, 1.5, 1.5, 'F');
  pdf.setTextColor(255, 255, 255);
  pdf.setFontSize(11);
  pdf.text('BOLETIM INDIVIDUAL DE NOTAS E APROVEITAMENTO', pageWidth / 2, barY + 6, { align: 'center' });

  // Caixa de identificação do aluno
  let y = barY + 13.5;
  pdf.setFillColor(248, 250, 252);
  pdf.setDrawColor(203, 213, 225);
  pdf.roundedRect(marginX, y, contentW, 24, 1.5, 1.5, 'FD');

  pdf.setTextColor(15, 23, 42);
  pdf.setFontSize(9);
  pdf.setFont('helvetica', 'bold');
  pdf.text('ALUNO(A):', marginX + 4, y + 6.5);
  pdf.setFont('helvetica', 'normal');
  pdf.text(options.studentName || 'Estudante', marginX + 26, y + 6.5);

  pdf.setFont('helvetica', 'bold');
  pdf.text('ANO LECTIVO:', marginX + 128, y + 6.5);
  pdf.setFont('helvetica', 'normal');
  pdf.text(anoLectivo, marginX + 154, y + 6.5);

  pdf.setFont('helvetica', 'bold');
  pdf.text('CLASSE:', marginX + 4, y + 13.5);
  pdf.setFont('helvetica', 'normal');
  pdf.text(options.classe || '---', marginX + 26, y + 13.5);

  pdf.setFont('helvetica', 'bold');
  pdf.text('TURMA:', marginX + 76, y + 13.5);
  pdf.setFont('helvetica', 'normal');
  pdf.text(options.turma || '---', marginX + 93, y + 13.5);

  pdf.setFont('helvetica', 'bold');
  pdf.text('SALA:', marginX + 128, y + 13.5);
  pdf.setFont('helvetica', 'normal');
  pdf.text(options.sala || '---', marginX + 142, y + 13.5);

  pdf.setFont('helvetica', 'bold');
  pdf.text('ESCALA:', marginX + 4, y + 20.5);
  pdf.setFont('helvetica', 'normal');
  pdf.text(
    options.scaleLabel || (options.isQualitative ? 'Avaliação Qualitativa' : `0 a ${maxScale} valores (Positiva >= ${passing})`),
    marginX + 26,
    y + 20.5
  );

  // Cabeçalho da tabela de notas
  y = y + 29;
  const colWidths = [74, 22, 22, 22, 22, 20];
  const headers = ['Disciplina', 'MAC', 'NPP', 'NPT', 'Média', 'Situação'];

  pdf.setFillColor(241, 245, 249);
  pdf.setDrawColor(148, 163, 184);
  pdf.rect(marginX, y, contentW, 8, 'FD');

  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(8.5);
  pdf.setTextColor(0, 33, 51);
  let cx = marginX;
  headers.forEach((h, idx) => {
    const align = idx === 0 ? 'left' : 'center';
    const tx = idx === 0 ? cx + 3 : cx + colWidths[idx] / 2;
    pdf.text(h, tx, y + 5.3, { align });
    cx += colWidths[idx];
  });

  y += 8;
  const fmtNum = (n: number) => (Number.isFinite(n) ? n.toFixed(1).replace('.', ',') : '0,0');

  let sumMedia = 0;
  let evaluatedCount = 0;
  let reprovadas = 0;

  options.grades.forEach((row, rIdx) => {
    if (y > 245) {
      pdf.addPage();
      y = 20;
    }
    if (rIdx % 2 === 1) {
      pdf.setFillColor(248, 250, 252);
      pdf.rect(marginX, y, contentW, 7.5, 'F');
    }
    pdf.setDrawColor(226, 232, 240);
    pdf.rect(marginX, y, contentW, 7.5, 'S');

    const hasValue = row.mac > 0 || row.npp > 0 || row.npt > 0 || row.media > 0;
    const isPass = hasValue && row.media >= passing;
    if (hasValue) {
      sumMedia += row.media;
      evaluatedCount++;
      if (!isPass) reprovadas++;
    }

    const statusText = !hasValue ? 'Pendente' : isPass ? 'Positiva' : 'Negativa';
    const cells = [
      row.subject,
      hasValue ? fmtNum(row.mac) : '--',
      hasValue ? fmtNum(row.npp) : '--',
      hasValue ? fmtNum(row.npt) : '--',
      hasValue ? fmtNum(row.media) : '--',
      statusText,
    ];

    cx = marginX;
    cells.forEach((val, cIdx) => {
      pdf.setFont('helvetica', cIdx === 0 || cIdx === 4 ? 'bold' : 'normal');
      pdf.setFontSize(8.5);
      if (cIdx === 5 && hasValue) {
        if (isPass) pdf.setTextColor(16, 149, 106);
        else pdf.setTextColor(225, 29, 72);
      } else {
        pdf.setTextColor(15, 23, 42);
      }
      const align = cIdx === 0 ? 'left' : 'center';
      const tx = cIdx === 0 ? cx + 3 : cx + colWidths[cIdx] / 2;
      const truncated = cIdx === 0 && val.length > 36 ? `${val.slice(0, 34)}...` : val;
      pdf.text(truncated, tx, y + 5, { align });
      cx += colWidths[cIdx];
    });
    y += 7.5;
  });

  // Resumo final
  y += 6;
  const overallAvg = evaluatedCount > 0 ? sumMedia / evaluatedCount : 0;
  const overallStatus =
    evaluatedCount === 0
      ? 'EM AVALIAÇÃO'
      : reprovadas === 0 && overallAvg >= passing
      ? 'APROVADO(A)'
      : 'EM RECUPERAÇÃO';

  pdf.setFillColor(241, 245, 249);
  pdf.setDrawColor(203, 213, 225);
  pdf.roundedRect(marginX, y, contentW, 13, 1.5, 1.5, 'FD');
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(9.5);
  pdf.setTextColor(0, 33, 51);
  pdf.text(
    `Média Geral: ${evaluatedCount > 0 ? `${fmtNum(overallAvg)} / ${maxScale} val` : 'Sem notas lançadas'}`,
    marginX + 5,
    y + 8
  );
  pdf.text(`Resultado: ${overallStatus}`, marginX + contentW - 5, y + 8, { align: 'right' });

  // Assinaturas
  const sigY = Math.max(y + 28, 250);
  pdf.setDrawColor(100, 116, 139);
  pdf.line(marginX + 6, sigY, marginX + 76, sigY);
  pdf.line(marginX + contentW - 76, sigY, marginX + contentW - 6, sigY);

  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(8);
  pdf.setTextColor(71, 85, 105);
  pdf.text('O(A) Professor(a) Titular', marginX + 41, sigY + 4.5, { align: 'center' });
  pdf.text('O(A) Director(a) da Escola', marginX + contentW - 41, sigY + 4.5, { align: 'center' });

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(7.5);
  if (options.teacherName) {
    pdf.text(options.teacherName, marginX + 41, sigY + 9, { align: 'center' });
  }
  if (options.directorName) {
    pdf.text(options.directorName, marginX + contentW - 41, sigY + 9, { align: 'center' });
  }

  const emittedAt = new Date().toLocaleDateString('pt-PT');
  pdf.setTextColor(148, 163, 184);
  pdf.setFontSize(7);
  pdf.text(
    `Emitido pelo SIGRE em ${emittedAt} · Fórmula oficial MED Angola: MT = (MAC + NPP + NPT) / 3`,
    pageWidth / 2,
    288,
    { align: 'center' }
  );

  const safeName = (options.studentName || 'Aluno').trim().replace(/[^a-zA-Z0-9À-ÿ_-]/g, '_');
  pdf.save(`Boletim_Notas_${safeName}.pdf`);
}
