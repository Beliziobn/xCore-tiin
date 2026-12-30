import {
  ANGOLA_EMBLEM_ASSET_URL as emblemAngolaImg,
  loadEmblemPngDataUrl,
} from './angolaEmblem';
import type { TurmaStudentListResult, TurmaStudentItem } from './turmaStudentsService';
import { runWithActionProgress } from './actionProgress';
import {
  drawSignatureInPdf,
  resolveSchoolSubdirectorSignature,
  resolveTeacherSignature,
} from './signatureRegistry';

/**
 * Carrega e obtém o construtor jsPDF sob demanda.
 */
async function getJsPDFConstructor(): Promise<any> {
  const mod: any = await import('jspdf');
  const jsPDF = mod?.jsPDF || mod?.default || mod;
  if (typeof jsPDF?.jsPDF === 'function') return jsPDF.jsPDF;
  if (typeof jsPDF === 'function') return jsPDF;
  return jsPDF?.default || jsPDF;
}

export interface ExportTurmaPdfOptions {
  onProgress?: (message: string) => void;
  openInNewTab?: boolean;
}

/**
 * Gera e descarrega a Lista Nominal de Alunos por Turma em PDF A4 nativo,
 * seguindo rigorosamente o mesmo sistema estrutural, margens (16mm / 14mm),
 * insígnia oficial (22mm), hierarquia tipográfica (10pt negrito / 8pt normal)
 * e grelhas em preto puro (#000000) da Ficha Individual (Anexo III).
 */
export async function exportTurmaStudentListToPDF(
  data: TurmaStudentListResult,
  options: ExportTurmaPdfOptions = {}
): Promise<void> {
  const { onProgress } = options;

  return runWithActionProgress(
    {
      label: `A emitir Lista Nominal (${data.metadata.classe} · ${data.metadata.turma})`,
      detail: 'A carregar motor PDF e insígnia oficial...',
      doneDetail: 'Lista nominal descarregada em PDF.',
      category: 'pdf',
    },
    async (report) => {
      onProgress?.('Preparando documento oficial A4...');
      report(22, 'A carregar motor PDF e insígnia oficial...');

      const [Ctor, emblemData] = await Promise.all([
        getJsPDFConstructor(),
        loadEmblemPngDataUrl(emblemAngolaImg),
      ]);
      report(52, `A gerar grelha nominal (${data.students.length} alunos)...`);

      const pdf = new Ctor({
        orientation: 'portrait',
        unit: 'mm',
        format: 'a4',
        compress: true,
      });

  const pageWidth = 210;
  const pageHeight = 297;
  const marginX = 16;
  const marginTop = 14;
  const marginBottom = 14;
  const usableWidth = pageWidth - marginX * 2; // 178mm
  const centerX = pageWidth / 2;

  const cleanTurma = data.metadata.turma.replace(/^Turma\s+/i, '');
  const cleanSala = data.metadata.sala.replace(/^Sala\s+/i, '');
  const isMultiScope =
    /todas/i.test(data.metadata.classe) ||
    /todas/i.test(data.metadata.turma) ||
    data.metadata.classe === 'ALL' ||
    data.metadata.turma === 'ALL';

  const formatDobPt = (raw?: string): string => {
    const clean = (raw || '').trim();
    if (!clean) return '—';
    const isoMatch = clean.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (isoMatch) return `${isoMatch[3]}/${isoMatch[2]}/${isoMatch[1]}`;
    return clean;
  };

  // Colunas da tabela nominal (soma = 178mm)
  const columns: {
    key: string;
    title: string;
    width: number;
    align: 'left' | 'center' | 'right';
  }[] = isMultiScope
    ? [
        { key: 'ordem', title: 'Nº', width: 14, align: 'center' },
        { key: 'nome', title: 'Nome Completo', width: 78, align: 'left' },
        { key: 'classeTurma', title: 'Classe / Turma', width: 34, align: 'center' },
        { key: 'genero', title: 'Sexo', width: 16, align: 'center' },
        { key: 'dataNascimento', title: 'Data de Nascimento', width: 36, align: 'center' },
      ]
    : [
        { key: 'ordem', title: 'Nº', width: 16, align: 'center' },
        { key: 'nome', title: 'Nome Completo', width: 104, align: 'left' },
        { key: 'genero', title: 'Sexo', width: 20, align: 'center' },
        { key: 'dataNascimento', title: 'Data de Nascimento', width: 38, align: 'center' },
      ];

  pdf.setDrawColor(0, 0, 0);
  pdf.setTextColor(0, 0, 0);
  pdf.setLineWidth(0.3);

  let y = marginTop;

  // =========================================================================
  // 1. CABEÇALHO INSTITUCIONAL COM INSÍGNIA DA REPÚBLICA DE ANGOLA
  // =========================================================================
  if (emblemData) {
    const emblemHeight = 22;
    const emblemWidth = emblemHeight * emblemData.ratio;
    pdf.addImage(
      emblemData.dataUrl,
      'PNG',
      centerX - emblemWidth / 2,
      y,
      emblemWidth,
      emblemHeight
    );
    y += emblemHeight + 5;
  } else {
    y += 8;
  }

  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(10);
  pdf.setTextColor(0, 0, 0);
  pdf.text('REPÚBLICA DE ANGOLA', centerX, y, { align: 'center' });
  y += 4.5;
  pdf.text('GOVERNO PROVINCIAL DE MALANJE', centerX, y, { align: 'center' });
  y += 4.5;
  pdf.text('ADMINISTRAÇÃO MUNICIPAL DO QUÊSSUA', centerX, y, { align: 'center' });
  y += 4.5;
  pdf.text('DIRECÇÃO MUNICIPAL DE EDUCAÇÃO', centerX, y, { align: 'center' });
  y += 6;

  pdf.setFontSize(10);
  pdf.text(
    `LISTA NOMINAL DOS ALUNOS POR TURMA — ANO LECTIVO ${data.metadata.anoLectivo}`,
    centerX,
    y,
    { align: 'center' }
  );
  y += 5.5;

  // =========================================================================
  // 2. IDENTIFICAÇÃO DA ESCOLA E DA TURMA (a), b), c) — BORDAS 0.3mm PRETAS)
  // =========================================================================
  const idRowH = 6.8;
  pdf.setLineWidth(0.3);

  // Linha 1: a) Malanje | b) Quêssua
  const halfW = usableWidth / 2;
  pdf.rect(marginX, y, halfW, idRowH);
  pdf.rect(marginX + halfW, y, halfW, idRowH);
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(8);
  pdf.text('a) Província: Malanje', marginX + 3, y + 4.6);
  pdf.text('b) Município: Quêssua', marginX + halfW + 3, y + 4.6);
  y += idRowH;

  // Linha 2: c) Escola / Instituição
  pdf.rect(marginX, y, usableWidth, idRowH);
  pdf.text(`c) Escola / Instituição: ${data.metadata.escola}`, marginX + 3, y + 4.6);
  y += idRowH;

  // Linha 3: Classe | Turma | Período | Sala
  const metaWidths = [42, 32, 68, 36]; // sum = 178
  const metaTexts = [
    `Classe: ${data.metadata.classe}`,
    `Turma: ${cleanTurma}`,
    `Período: ${data.metadata.turno}`,
    `Sala: ${cleanSala}`,
  ];
  let mx = marginX;
  for (let i = 0; i < metaWidths.length; i++) {
    pdf.rect(mx, y, metaWidths[i], idRowH);
    pdf.text(metaTexts[i], mx + 3, y + 4.6);
    mx += metaWidths[i];
  }
  y += idRowH;

  // Linha 4: Professor da Turma | Data de Emissão
  pdf.rect(marginX, y, halfW, idRowH);
  pdf.rect(marginX + halfW, y, halfW, idRowH);
  pdf.text(`Professor(a) da Turma: ${data.metadata.professorTitular}`, marginX + 3, y + 4.6);
  pdf.text(`Data de Emissão: ${data.metadata.dataEmissao}`, marginX + halfW + 3, y + 4.6);
  y += idRowH + 6;

  // =========================================================================
  // 3. TABELA NOMINAL DOS ALUNOS
  // =========================================================================
  const drawSectionTitle = (title: string) => {
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(10);
    pdf.setTextColor(0, 0, 0);
    pdf.text(title, marginX, y);
    y += 3;
  };

  const renderTableHeader = () => {
    const headerH = 7;
    let cx = marginX;
    pdf.setLineWidth(0.3);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(10);
    pdf.setTextColor(0, 0, 0);

    columns.forEach((col) => {
      pdf.rect(cx, y, col.width, headerH);
      const tx =
        col.align === 'center'
          ? cx + col.width / 2
          : col.align === 'right'
          ? cx + col.width - 2.5
          : cx + 2.5;
      pdf.text(col.title, tx, y + 4.8, { align: col.align });
      cx += col.width;
    });
    y += headerH;
  };

  const renderStudentRow = (student: TurmaStudentItem) => {
    const rowH = 6.5;
    let cx = marginX;
    pdf.setLineWidth(0.3);
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(8);
    pdf.setTextColor(0, 0, 0);

    columns.forEach((col) => {
      pdf.rect(cx, y, col.width, rowH);
      let val = '';
      if (col.key === 'ordem') {
        val = String(student.numeroOrdem).padStart(2, '0');
      } else if (col.key === 'nome') {
        val = student.nomeCompleto;
      } else if (col.key === 'classeTurma') {
        const c = (student.classe || '').replace(/\s*Classe/i, '');
        const t = (student.turma || '').replace(/^Turma\s+/i, 'T.');
        val = [c, t].filter(Boolean).join(' · ') || '—';
      } else if (col.key === 'genero') {
        val = student.genero;
      } else if (col.key === 'dataNascimento') {
        val = formatDobPt(student.dataNascimento);
      }

      const maxTextW = col.width - 4;
      let printVal = val;
      if (pdf.getTextWidth(printVal) > maxTextW) {
        while (pdf.getTextWidth(printVal + '...') > maxTextW && printVal.length > 3) {
          printVal = printVal.slice(0, -1);
        }
        printVal = printVal + '...';
      }

      const tx =
        col.align === 'center'
          ? cx + col.width / 2
          : col.align === 'right'
          ? cx + col.width - 2.5
          : cx + 2.5;
      pdf.text(printVal, tx, y + 4.4, { align: col.align });
      cx += col.width;
    });

    y += rowH;
  };

  onProgress?.('Renderizando lista nominal dos alunos...');
  drawSectionTitle('Relação Nominal dos Alunos');
  renderTableHeader();

  const rowH = 6.5;
  const maxPageY = pageHeight - marginBottom;

  if (data.students.length === 0) {
    pdf.rect(marginX, y, usableWidth, 10);
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(8);
    pdf.text('Nenhum aluno registado para os critérios selecionados.', centerX, y + 6.5, {
      align: 'center',
    });
    y += 10;
  } else {
    for (let i = 0; i < data.students.length; i++) {
      if (y + rowH > maxPageY) {
        pdf.addPage('a4', 'portrait');
        y = marginTop + 2;
        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(10);
        pdf.text(
          `${data.metadata.escola.toUpperCase()} — ${data.metadata.classe} (${data.metadata.turma}) — Continuação`,
          marginX,
          y
        );
        y += 4;
        renderTableHeader();
      }
      renderStudentRow(data.students[i]);
    }
  }

  y += 6;

  // =========================================================================
  // 4. ASSINATURAS DE HOMOLOGAÇÃO
  // =========================================================================
  const sigBlockHeight = 32;
  if (y + sigBlockHeight > maxPageY) {
    pdf.addPage('a4', 'portrait');
    y = marginTop + 8;
  } else {
    y += 6;
  }

  // Bloco de Assinaturas (10pt negrito + linha sólida 0.45mm + nome 8.5pt)
  const colCenter1 = marginX + usableWidth * 0.25;
  const colCenter2 = marginX + usableWidth * 0.75;

  pdf.setTextColor(0, 0, 0);
  pdf.setDrawColor(0, 0, 0);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(10);
  pdf.text('O(A) Professor(a) da Turma', colCenter1, y, { align: 'center' });
  pdf.text('O(A) Subdirector(a) Pedagógico(a)', colCenter2, y, { align: 'center' });
  {
    const profSig = resolveTeacherSignature({
      name: data.metadata.professorTitular,
      schoolName: data.metadata.escola,
    });
    if (profSig.shouldRender) {
      drawSignatureInPdf(pdf, profSig.dataUrl, colCenter1 - 28, y + 1.5, 56, 12);
    }
    const subSig = resolveSchoolSubdirectorSignature(data.metadata.escola);
    if (subSig.shouldRender) {
      drawSignatureInPdf(pdf, subSig.dataUrl, colCenter2 - 28, y + 1.5, 56, 12);
    }
  }
  y += 14.5;

  pdf.setLineWidth(0.45);
  pdf.line(colCenter1 - 38, y, colCenter1 + 38, y);
  pdf.line(colCenter2 - 38, y, colCenter2 + 38, y);
  y += 4.8;

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(8.5);
  pdf.text(data.metadata.professorTitular, colCenter1, y, { align: 'center' });
  pdf.text(data.metadata.subdiretorPedagogico, colCenter2, y, { align: 'center' });

  onProgress?.('Finalizando documento e descarregando...');
  report(92, 'A iniciar descarga do ficheiro PDF...');

  const safeClass = data.metadata.classe.replace(/[^a-zA-Z0-9]/g, '_');
  const safeTurma = data.metadata.turma.replace(/[^a-zA-Z0-9]/g, '_');
  const fileName = `Lista_Alunos_${safeClass}_${safeTurma}_Ordem_AZ.pdf`;

  pdf.save(fileName);
  onProgress?.('Download concluído com sucesso!');
    }
  );
}
