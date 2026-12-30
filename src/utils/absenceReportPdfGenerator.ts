/**
 * Gerador Oficial em PDF (A4 Nativo) do Mapa Consolidado e Relatório de Assiduidade e Faltas.
 *
 * Desenhado segundo o padrão rigoroso dos documentos institucionais do Ministério da Educação
 * e da Direcção Municipal da Educação do Quêssua (República de Angola):
 * - Insígnia da República de Angola centralizada no cabeçalho oficial;
 * - Tipografia institucional clássica (Times para cabeçalho/títulos solenes e Helvetica para mapas tabulares);
 * - Duplo filete horizontal de separação, grelhas a preto puro (#000000) com linhas de 0.3mm;
 * - Paginação automática limpa com cabeçalho de continuação, repetição de títulos de tabela e rodapé oficial.
 *
 * Carrega `jspdf` dinamicamente para preservar o bundle inicial leve.
 */

import {
  ANGOLA_EMBLEM_ASSET_URL,
  loadEmblemPngDataUrl,
} from './angolaEmblem';
import { runWithActionProgress } from './actionProgress';
import {
  formatDatePtShort,
  type AbsenceReportRecord,
} from './absenceReportStorage';
import {
  drawSignatureInPdf,
  resolveMunicipalDirectorSignature,
  resolveSchoolDirectorSignature,
} from './signatureRegistry';

async function getJsPDFConstructor(): Promise<any> {
  const mod: any = await import('jspdf');
  const jsPDF = mod?.jsPDF || mod?.default || mod;
  if (typeof jsPDF?.jsPDF === 'function') return jsPDF.jsPDF;
  if (typeof jsPDF === 'function') return jsPDF;
  return jsPDF?.default || jsPDF;
}

const PT_MONTHS_LOWER = [
  'janeiro',
  'fevereiro',
  'março',
  'abril',
  'maio',
  'junho',
  'julho',
  'agosto',
  'setembro',
  'outubro',
  'novembro',
  'dezembro',
];

function formatDateExtensoAngola(isoOrDate?: string): string {
  const parsed = isoOrDate ? new Date(isoOrDate) : new Date();
  const d = Number.isNaN(parsed.getTime()) ? new Date() : parsed;
  const day = String(d.getDate()).padStart(2, '0');
  const month = PT_MONTHS_LOWER[d.getMonth()] || 'janeiro';
  const year = d.getFullYear();
  return `${day} de ${month} de ${year}`;
}

function formatDateTimePt(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  const hh = String(d.getHours()).padStart(2, '0');
  const mi = String(d.getMinutes()).padStart(2, '0');
  return `${dd}/${mm}/${yyyy} às ${hh}:${mi}`;
}

function getStatusInstitutionalLabel(status: AbsenceReportRecord['status']): string {
  if (status === 'homologado') return 'HOMOLOGADO / VISTO PELA DME';
  if (status === 'devolvido') return 'DEVOLVIDO PARA ESCLARECIMENTO';
  return 'SUBMETIDO À APRECIAÇÃO DA DME';
}

function truncateCellText(pdf: any, text: string, maxWidth: number): string {
  const clean = String(text || '—').trim() || '—';
  if (pdf.getTextWidth(clean) <= maxWidth) return clean;
  let out = clean;
  while (out.length > 3 && pdf.getTextWidth(`${out}...`) > maxWidth) {
    out = out.slice(0, -1);
  }
  return `${out}...`;
}

export interface ExportAbsenceReportPdfOptions {
  onProgress?: (msg: string) => void;
}

export async function exportAbsenceReportOfficialPdf(
  report: AbsenceReportRecord,
  options: ExportAbsenceReportPdfOptions = {}
): Promise<void> {
  const { onProgress } = options;

  return runWithActionProgress(
    {
      label: `A emitir Relatório Oficial de Faltas (${report.protocolo})`,
      detail: 'A carregar motor PDF e Insígnia da República de Angola...',
      doneDetail: 'Relatório oficial descarregado em PDF A4.',
      category: 'pdf',
    },
    async (progress) => {
      onProgress?.('A preparar documento institucional A4...');
      progress(20, 'A carregar motor PDF e Insígnia oficial...');

      const [JsPDFCtor, emblemData] = await Promise.all([
        getJsPDFConstructor(),
        loadEmblemPngDataUrl(ANGOLA_EMBLEM_ASSET_URL),
      ]);

      progress(48, 'A compor mapas nominais de assiduidade e faltas...');

      const pdf = new JsPDFCtor({
        orientation: 'portrait',
        unit: 'mm',
        format: 'a4',
        compress: true,
      });

      const pageWidth = 210;
      const pageHeight = 297;
      const marginX = 15;
      const marginTop = 13;
      const footerReserve = 17;
      const maxY = pageHeight - footerReserve;
      const usableW = pageWidth - marginX * 2; // 180mm
      const centerX = pageWidth / 2;

      const drawRunningPageHeader = () => {
        pdf.setDrawColor(0, 0, 0);
        pdf.setTextColor(30, 30, 30);
        pdf.setFont('times', 'bold');
        pdf.setFontSize(8);
        pdf.text(
          `REPÚBLICA DE ANGOLA · DME ${(report.municipio || 'QUÊSSUA').toUpperCase()} · MAPA DE ASSIDUIDADE E FALTAS`,
          marginX,
          marginTop
        );
        pdf.setFont('helvetica', 'normal');
        pdf.setFontSize(7.5);
        pdf.text(
          `Protocolo: ${report.protocolo} · ${report.periodLabel}`,
          pageWidth - marginX,
          marginTop,
          { align: 'right' }
        );
        pdf.setLineWidth(0.35);
        pdf.line(marginX, marginTop + 2, pageWidth - marginX, marginTop + 2);
        pdf.setTextColor(0, 0, 0);
        return marginTop + 7.5;
      };

      let y = marginTop;

      const ensureSpace = (neededHeight: number, onNewPage?: () => void) => {
        if (y + neededHeight > maxY) {
          pdf.addPage('a4', 'portrait');
          y = drawRunningPageHeader();
          if (onNewPage) onNewPage();
        }
      };

      const drawSectionBar = (romanAndTitle: string) => {
        ensureSpace(14);
        pdf.setFillColor(238, 240, 243);
        pdf.setDrawColor(0, 0, 0);
        pdf.setLineWidth(0.35);
        pdf.rect(marginX, y, usableW, 6.8, 'FD');
        pdf.setFont('times', 'bold');
        pdf.setFontSize(9.5);
        pdf.setTextColor(0, 0, 0);
        pdf.text(romanAndTitle, marginX + 3, y + 4.7);
        y += 6.8;
      };

      // =========================================================================
      // 1. CABEÇALHO INSTITUCIONAL OFICIAL — REPÚBLICA DE ANGOLA
      // =========================================================================
      if (emblemData) {
        const emblemH = 21;
        const emblemW = emblemH * emblemData.ratio;
        pdf.addImage(
          emblemData.dataUrl,
          'PNG',
          centerX - emblemW / 2,
          y,
          emblemW,
          emblemH
        );
        y += emblemH + 4;
      } else {
        y += 5;
      }

      pdf.setTextColor(0, 0, 0);
      pdf.setFont('times', 'bold');
      pdf.setFontSize(10.5);
      pdf.text('REPÚBLICA DE ANGOLA', centerX, y, { align: 'center' });
      y += 4.3;

      pdf.setFontSize(9.5);
      pdf.text(`GOVERNO PROVINCIAL DE ${(report.provincia || 'Malanje').toUpperCase()}`, centerX, y, {
        align: 'center',
      });
      y += 4.1;

      pdf.text(`ADMINISTRAÇÃO MUNICIPAL DO ${(report.municipio || 'Quêssua').toUpperCase()}`, centerX, y, {
        align: 'center',
      });
      y += 4.1;

      pdf.text('DIRECÇÃO MUNICIPAL DA EDUCAÇÃO', centerX, y, { align: 'center' });
      y += 4.4;

      pdf.setFont('times', 'bold');
      pdf.setFontSize(9.5);
      pdf.text((report.schoolName || 'UNIDADE ESCOLAR').toUpperCase(), centerX, y, { align: 'center' });
      y += 3.2;

      // Duplo filete horizontal institucional (0.75mm + 0.25mm)
      pdf.setDrawColor(0, 0, 0);
      pdf.setLineWidth(0.75);
      pdf.line(marginX, y, pageWidth - marginX, y);
      y += 1.2;
      pdf.setLineWidth(0.25);
      pdf.line(marginX, y, pageWidth - marginX, y);
      y += 5.5;

      // =========================================================================
      // 2. TÍTULO SOLENE DO DOCUMENTO
      // =========================================================================
      pdf.setFont('times', 'bold');
      pdf.setFontSize(11.5);
      pdf.text(
        'MAPA CONSOLIDADO E RELATÓRIO OFICIAL DE ASSIDUIDADE E FALTAS',
        centerX,
        y,
        { align: 'center' }
      );
      y += 4.6;

      pdf.setFont('times', 'normal');
      pdf.setFontSize(9);
      pdf.text(
        `Período de Referência: ${report.periodLabel} (${formatDatePtShort(report.periodStart)} a ${formatDatePtShort(report.periodEnd)})  ·  Ano Lectivo ${report.anoLectivo}`,
        centerX,
        y,
        { align: 'center' }
      );
      y += 5.5;

      // =========================================================================
      // 3. QUADRO DE IDENTIFICAÇÃO E CONTROLO PROTOCOLAR
      // =========================================================================
      const idRowH = 6.6;
      pdf.setLineWidth(0.3);
      pdf.setDrawColor(0, 0, 0);

      // Linha 1: Província | Município | Protocolo
      const w1 = [54, 56, 70];
      const drawMetaCell = (
        x: number,
        top: number,
        w: number,
        h: number,
        label: string,
        value: string,
        highlight = false
      ) => {
        if (highlight) {
          pdf.setFillColor(246, 247, 249);
          pdf.rect(x, top, w, h, 'FD');
        } else {
          pdf.rect(x, top, w, h);
        }
        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(7.4);
        pdf.text(label, x + 2.2, top + 4.4);
        const labelW = pdf.getTextWidth(label) + 1.2;
        pdf.setFont('helvetica', 'normal');
        pdf.setFontSize(7.8);
        const val = truncateCellText(pdf, value, Math.max(10, w - labelW - 4.2));
        pdf.text(val, x + 2.2 + labelW, top + 4.4);
      };

      drawMetaCell(marginX, y, w1[0], idRowH, 'a) Província:', report.provincia || 'Malanje');
      drawMetaCell(marginX + w1[0], y, w1[1], idRowH, 'b) Município:', report.municipio || 'Quêssua');
      drawMetaCell(marginX + w1[0] + w1[1], y, w1[2], idRowH, 'c) Protocolo N.º:', report.protocolo, true);
      y += idRowH;

      // Linha 2: Unidade Escolar | Estado DME
      drawMetaCell(marginX, y, 110, idRowH, 'd) Unidade Escolar:', report.schoolName);
      drawMetaCell(
        marginX + 110,
        y,
        70,
        idRowH,
        'e) Estado DME:',
        getStatusInstitutionalLabel(report.status),
        true
      );
      y += idRowH;

      // Linha 3: Subscritor | Cargo | Emissão
      drawMetaCell(marginX, y, 76, idRowH, 'f) Remetente:', report.submittedBy);
      drawMetaCell(marginX + 76, y, 50, idRowH, 'g) Cargo:', report.submittedByRole || 'Direcção Escolar');
      drawMetaCell(marginX + 126, y, 54, idRowH, 'h) Data/Hora:', formatDateTimePt(report.submittedAt));
      y += idRowH + 5;

      // =========================================================================
      // 4. QUADRO SÍNTESE DE INDICADORES DO PERÍODO
      // =========================================================================
      const s = report.summary;
      const kpiCols = [
        { label: 'DOCENTES QUADRO', value: String(s.totalDocentesEscola), sub: `${s.docentesComRegisto} c/ ponto` },
        { label: 'REGISTOS DOCENTES', value: String(s.totalRegistosDocentes), sub: `${s.presencasDocentes} presenças` },
        {
          label: 'FALTAS DOCENTES',
          value: String(s.faltasDocentes),
          sub: `${s.faltasDocentesJustificadas} just. / ${s.faltasDocentesInjustificadas} inj.`,
        },
        {
          label: 'ASSIDUIDADE DOC.',
          value: s.taxaAssiduidadeDocente === null ? '—' : `${s.taxaAssiduidadeDocente}%`,
          sub: 'Média do período',
        },
        {
          label: 'CHAMADAS ALUNOS',
          value: String(s.totalRegistosDiscentes),
          sub: `${s.totalTurmasAvaliadas} turma(s)`,
        },
        {
          label: 'FALTAS DISCENTES',
          value: String(s.faltasDiscentes),
          sub: s.taxaAssiduidadeDiscente === null ? 'Sem registos' : `Taxa ${s.taxaAssiduidadeDiscente}%`,
        },
      ];

      const kpiW = usableW / kpiCols.length; // 30mm each
      const kpiHeaderH = 5.4;
      const kpiBodyH = 10.2;

      kpiCols.forEach((col, idx) => {
        const cx = marginX + idx * kpiW;
        pdf.setFillColor(242, 243, 245);
        pdf.rect(cx, y, kpiW, kpiHeaderH, 'FD');
        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(6.2);
        pdf.text(col.label, cx + kpiW / 2, y + 3.7, { align: 'center' });

        pdf.rect(cx, y + kpiHeaderH, kpiW, kpiBodyH);
        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(10.5);
        pdf.text(col.value, cx + kpiW / 2, y + kpiHeaderH + 5.2, { align: 'center' });
        pdf.setFont('helvetica', 'normal');
        pdf.setFontSize(6.5);
        pdf.setTextColor(75, 75, 75);
        pdf.text(truncateCellText(pdf, col.sub, kpiW - 2.5), cx + kpiW / 2, y + kpiHeaderH + 8.9, {
          align: 'center',
        });
        pdf.setTextColor(0, 0, 0);
      });

      y += kpiHeaderH + kpiBodyH + 5.5;

      // =========================================================================
      // 5. SECÇÃO I — RELAÇÃO NOMINAL DE FALTAS DO PESSOAL DOCENTE
      // =========================================================================
      type TableCol = { title: string; w: number; align: 'left' | 'center' | 'right' };

      const tCols: TableCol[] = [
        { title: 'N.º', w: 10, align: 'center' },
        { title: 'Nome Completo do Docente', w: 54, align: 'left' },
        { title: 'Turno', w: 18, align: 'center' },
        { title: 'Data', w: 22, align: 'center' },
        { title: 'Situação', w: 24, align: 'center' },
        { title: 'Justificativa / Observação Oficial', w: 52, align: 'left' },
      ];

      const renderTableHeader = (
        cols: Array<{ title: string; w: number; align: 'left' | 'center' | 'right' }>
      ) => {
        const h = 6.5;
        let cx = marginX;
        pdf.setLineWidth(0.3);
        pdf.setDrawColor(0, 0, 0);
        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(7.6);
        cols.forEach((c) => {
          pdf.setFillColor(246, 246, 248);
          pdf.rect(cx, y, c.w, h, 'FD');
          const tx =
            c.align === 'center' ? cx + c.w / 2 : c.align === 'right' ? cx + c.w - 2 : cx + 2;
          pdf.text(c.title, tx, y + 4.4, { align: c.align });
          cx += c.w;
        });
        y += h;
      };

      drawSectionBar('I. RELAÇÃO NOMINAL DE FALTAS DO PESSOAL DOCENTE');
      renderTableHeader(tCols);

      if (report.teacherAbsenceRows.length === 0) {
        ensureSpace(9);
        pdf.rect(marginX, y, usableW, 8.5);
        pdf.setFont('times', 'italic');
        pdf.setFontSize(8.5);
        pdf.text(
          'Nada a constar. Não foram registadas faltas do pessoal docente durante o período de referência.',
          centerX,
          y + 5.4,
          { align: 'center' }
        );
        y += 8.5;
      } else {
        report.teacherAbsenceRows.forEach((row, index) => {
          pdf.setFont('helvetica', 'normal');
          pdf.setFontSize(7.5);
          const obsLines: string[] = pdf.splitTextToSize(row.observacao || '—', tCols[5].w - 3.6);
          const lineCount = Math.min(3, Math.max(1, obsLines.length));
          const rowH = Math.max(6.4, lineCount * 3.5 + 2.6);

          ensureSpace(rowH, () => renderTableHeader(tCols));

          let cx = marginX;
          const values = [
            String(index + 1).padStart(2, '0'),
            row.teacherName,
            row.shift || '—',
            formatDatePtShort(row.date),
            row.justified ? 'Justificada' : 'Injustificada',
            '',
          ];

          tCols.forEach((col, ci) => {
            pdf.rect(cx, y, col.w, rowH);
            if (ci === 5) {
              const displayLines = obsLines.slice(0, 3);
              displayLines.forEach((ln, li) => {
                pdf.text(ln, cx + 1.8, y + 4.1 + li * 3.4);
              });
            } else {
              pdf.setFont('helvetica', ci === 4 && !row.justified ? 'bold' : 'normal');
              pdf.setFontSize(7.5);
              const tx =
                col.align === 'center'
                  ? cx + col.w / 2
                  : col.align === 'right'
                  ? cx + col.w - 2
                  : cx + 2;
              pdf.text(truncateCellText(pdf, values[ci], col.w - 3.2), tx, y + 4.2, {
                align: col.align,
              });
            }
            cx += col.w;
          });
          y += rowH;
        });

        // Linha de subtotal docente
        ensureSpace(6.8);
        pdf.setFillColor(246, 246, 248);
        pdf.rect(marginX, y, usableW, 6.4, 'FD');
        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(7.6);
        pdf.text(
          `TOTAL DE FALTAS DOCENTES NO PERÍODO: ${s.faltasDocentes}   (Justificadas: ${s.faltasDocentesJustificadas}  ·  Injustificadas: ${s.faltasDocentesInjustificadas})`,
          marginX + 2.5,
          y + 4.3
        );
        y += 6.4;
      }

      y += 5;

      // =========================================================================
      // 6. SECÇÃO II — MAPA SÍNTESE DE ASSIDUIDADE DOCENTE (COBERTURA DO PONTO)
      // =========================================================================
      if (report.teacherSummaries.length > 0) {
        const tsCols: TableCol[] = [
          { title: 'N.º', w: 10, align: 'center' },
          { title: 'Docente Avaliado no Ponto', w: 72, align: 'left' },
          { title: 'Turno', w: 22, align: 'center' },
          { title: 'Dias Reg.', w: 20, align: 'center' },
          { title: 'Presenças', w: 20, align: 'center' },
          { title: 'Faltas', w: 18, align: 'center' },
          { title: 'Taxa', w: 18, align: 'center' },
        ];

        drawSectionBar('II. MAPA SÍNTESE DE ASSIDUIDADE POR DOCENTE');
        renderTableHeader(tsCols);

        report.teacherSummaries.forEach((row, idx) => {
          const rowH = 6.0;
          ensureSpace(rowH, () => renderTableHeader(tsCols));
          let cx = marginX;
          const vals = [
            String(idx + 1).padStart(2, '0'),
            row.teacherName,
            row.shift || '—',
            String(row.totalRegistos),
            String(row.presencas),
            String(row.faltas),
            row.taxaAssiduidade === null ? '—' : `${row.taxaAssiduidade}%`,
          ];
          tsCols.forEach((col, ci) => {
            pdf.rect(cx, y, col.w, rowH);
            pdf.setFont('helvetica', ci === 5 && row.faltas > 0 ? 'bold' : 'normal');
            pdf.setFontSize(7.5);
            const tx =
              col.align === 'center' ? cx + col.w / 2 : col.align === 'right' ? cx + col.w - 2 : cx + 2;
            pdf.text(truncateCellText(pdf, vals[ci], col.w - 3.2), tx, y + 4.1, { align: col.align });
            cx += col.w;
          });
          y += rowH;
        });
        y += 5;
      }

      // =========================================================================
      // 7. SECÇÃO III — MAPA DE ASSIDUIDADE DISCENTE POR TURMA E FALTAS
      // =========================================================================
      const romanDiscente = report.teacherSummaries.length > 0 ? 'III' : 'II';
      const stCols: TableCol[] = [
        { title: 'N.º', w: 10, align: 'center' },
        { title: 'Turma / Classe', w: 66, align: 'left' },
        { title: 'Alunos Aval.', w: 22, align: 'center' },
        { title: 'Chamadas', w: 22, align: 'center' },
        { title: 'Presenças', w: 20, align: 'center' },
        { title: 'Faltas', w: 20, align: 'center' },
        { title: 'Taxa', w: 20, align: 'center' },
      ];

      drawSectionBar(`${romanDiscente}. MAPA CONSOLIDADO DE ASSIDUIDADE DISCENTE POR TURMA`);
      renderTableHeader(stCols);

      if (report.studentTurmaSummaries.length === 0) {
        ensureSpace(9);
        pdf.rect(marginX, y, usableW, 8.5);
        pdf.setFont('times', 'italic');
        pdf.setFontSize(8.5);
        pdf.text(
          'Sem registos de chamada discente contabilizados para este período na unidade escolar.',
          centerX,
          y + 5.4,
          { align: 'center' }
        );
        y += 8.5;
      } else {
        report.studentTurmaSummaries.forEach((row, idx) => {
          const rowH = 6.0;
          ensureSpace(rowH, () => renderTableHeader(stCols));
          let cx = marginX;
          const vals = [
            String(idx + 1).padStart(2, '0'),
            row.turma,
            String(row.totalAlunosComRegisto),
            String(row.totalRegistos),
            String(row.presencas),
            String(row.faltas),
            row.taxaAssiduidade === null ? '—' : `${row.taxaAssiduidade}%`,
          ];
          stCols.forEach((col, ci) => {
            pdf.rect(cx, y, col.w, rowH);
            pdf.setFont('helvetica', ci === 5 && row.faltas > 0 ? 'bold' : 'normal');
            pdf.setFontSize(7.5);
            const tx =
              col.align === 'center' ? cx + col.w / 2 : col.align === 'right' ? cx + col.w - 2 : cx + 2;
            pdf.text(truncateCellText(pdf, vals[ci], col.w - 3.2), tx, y + 4.1, { align: col.align });
            cx += col.w;
          });
          y += rowH;
        });
      }

      // Alunos com faltas acumuladas (máx 35 linhas para manter documento objectivo)
      if (report.studentAbsenceAlerts.length > 0) {
        y += 4;
        const saCols: TableCol[] = [
          { title: 'N.º', w: 10, align: 'center' },
          { title: 'Nome Completo do Aluno', w: 62, align: 'left' },
          { title: 'Turma', w: 34, align: 'center' },
          { title: 'Faltas', w: 16, align: 'center' },
          { title: 'Datas das Faltas', w: 40, align: 'left' },
          { title: 'Taxa', w: 18, align: 'center' },
        ];

        ensureSpace(15);
        pdf.setFont('times', 'bold');
        pdf.setFontSize(8.8);
        pdf.text(
          `${romanDiscente}.1 Relação Nominal de Alunos com Faltas no Período (${report.studentAbsenceAlerts.length} aluno(s))`,
          marginX,
          y + 3.5
        );
        y += 5;
        renderTableHeader(saCols);

        const maxAlerts = 35;
        const slice = report.studentAbsenceAlerts.slice(0, maxAlerts);
        slice.forEach((al, idx) => {
          const rowH = 5.9;
          ensureSpace(rowH, () => renderTableHeader(saCols));
          const formattedDates = al.datasFaltas.map((d) => formatDatePtShort(d).slice(0, 5)).join(', ');
          let cx = marginX;
          const vals = [
            String(idx + 1).padStart(2, '0'),
            al.studentName,
            al.turma,
            String(al.faltas),
            formattedDates || '—',
            al.taxaAssiduidade === null ? '—' : `${al.taxaAssiduidade}%`,
          ];
          saCols.forEach((col, ci) => {
            pdf.rect(cx, y, col.w, rowH);
            pdf.setFont('helvetica', ci === 3 ? 'bold' : 'normal');
            pdf.setFontSize(7.3);
            const tx =
              col.align === 'center' ? cx + col.w / 2 : col.align === 'right' ? cx + col.w - 2 : cx + 2;
            pdf.text(truncateCellText(pdf, vals[ci], col.w - 3.2), tx, y + 4.0, { align: col.align });
            cx += col.w;
          });
          y += rowH;
        });

        if (report.studentAbsenceAlerts.length > maxAlerts) {
          ensureSpace(6.5);
          pdf.rect(marginX, y, usableW, 6.2);
          pdf.setFont('times', 'italic');
          pdf.setFontSize(7.8);
          pdf.text(
            `Nota: Existem mais ${report.studentAbsenceAlerts.length - maxAlerts} aluno(s) com registo de falta constante no sistema digital da escola.`,
            marginX + 2.5,
            y + 4.2
          );
          y += 6.2;
        }
      }

      y += 5.5;

      // =========================================================================
      // 8. SECÇÃO IV — PARECER DA DIRECÇÃO ESCOLAR & DESPACHO DA DME
      // =========================================================================
      const romanDespacho = report.teacherSummaries.length > 0 ? 'IV' : 'III';
      drawSectionBar(`${romanDespacho}. PARECER DA DIRECÇÃO ESCOLAR E DESPACHO SUPERIOR DA DME`);

      const dirText =
        report.directorObservations?.trim() ||
        'Sem ocorrências ou observações extraordinárias a declarar pela Direcção Escolar no período.';
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(8);
      const dirLines: string[] = pdf.splitTextToSize(dirText, usableW - 6);
      const dirBoxH = Math.max(15, 7 + dirLines.length * 3.8 + 4);

      ensureSpace(dirBoxH);
      pdf.setDrawColor(0, 0, 0);
      pdf.setLineWidth(0.3);
      pdf.rect(marginX, y, usableW, dirBoxH);
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(7.8);
      pdf.text('1. Observações e Enquadramento da Direcção Escolar:', marginX + 2.5, y + 4.8);
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(8);
      dirLines.forEach((ln, idx) => {
        pdf.text(ln, marginX + 2.5, y + 9.2 + idx * 3.8);
      });
      y += dirBoxH;

      // Caixa de Despacho da DME
      const hasDmeDecision = report.status === 'homologado' || report.status === 'devolvido';
      const dmeText = hasDmeDecision
        ? report.dmeDespacho || getStatusInstitutionalLabel(report.status)
        : 'Aguardando apreciação e despacho da Direcção Municipal da Educação do Quêssua.';
      const dmeLines: string[] = pdf.splitTextToSize(dmeText, usableW - 6);
      const dmeBoxH = hasDmeDecision ? Math.max(18, 12 + dmeLines.length * 3.8 + 4) : 20;

      ensureSpace(dmeBoxH);
      pdf.rect(marginX, y, usableW, dmeBoxH);
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(7.8);
      pdf.text(
        `2. Despacho da Direcção Municipal da Educação (DME) — [${getStatusInstitutionalLabel(report.status)}]:`,
        marginX + 2.5,
        y + 4.8
      );
      pdf.setFont('helvetica', hasDmeDecision ? 'normal' : 'italic');
      pdf.setFontSize(8);
      dmeLines.forEach((ln, idx) => {
        pdf.text(ln, marginX + 2.5, y + 9.4 + idx * 3.8);
      });
      if (hasDmeDecision && report.dmeReviewedBy) {
        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(7.2);
        pdf.text(
          `Despachado por: ${report.dmeReviewedBy} · Data: ${formatDateTimePt(report.dmeReviewedAt)}`,
          marginX + 2.5,
          y + dmeBoxH - 2.6
        );
      } else {
        // Linhas pautadas discretas para despacho manual caso impresso em papel
        pdf.setDrawColor(160, 160, 160);
        pdf.setLineWidth(0.2);
        pdf.line(marginX + 3, y + 14.5, pageWidth - marginX - 3, y + 14.5);
        pdf.line(marginX + 3, y + 18.2, pageWidth - marginX - 3, y + 18.2);
        pdf.setDrawColor(0, 0, 0);
      }
      y += dmeBoxH + 7;

      // =========================================================================
      // 9. BLOCO OFICIAL DE AUTENTICAÇÃO, ASSINATURAS E CARIMBO
      // =========================================================================
      ensureSpace(38);

      pdf.setFont('times', 'normal');
      pdf.setFontSize(9.5);
      pdf.setTextColor(0, 0, 0);
      pdf.text(
        `${report.municipio || 'Quêssua'}, aos ${formatDateExtensoAngola(report.submittedAt)}.`,
        centerX,
        y,
        { align: 'center' }
      );
      y += 9;

      const leftCenter = marginX + usableW * 0.25;
      const rightCenter = marginX + usableW * 0.75;

      pdf.setFont('times', 'bold');
      pdf.setFontSize(9);
      pdf.text('O(A) DIRECTOR(A) DA ESCOLA', leftCenter, y, { align: 'center' });
      pdf.text('VISTO / HOMOLOGAÇÃO (DME)', rightCenter, y, { align: 'center' });
      {
        const dirSig = resolveSchoolDirectorSignature(report.schoolName, report.schoolId);
        if (dirSig.shouldRender) {
          drawSignatureInPdf(pdf, dirSig.dataUrl, leftCenter - 28, y + 1.5, 56, 12);
        }
        const munSig = resolveMunicipalDirectorSignature();
        if (munSig.shouldRender) {
          drawSignatureInPdf(pdf, munSig.dataUrl, rightCenter - 28, y + 1.5, 56, 12);
        }
      }
      y += 14.5;

      pdf.setDrawColor(0, 0, 0);
      pdf.setLineWidth(0.4);
      pdf.line(leftCenter - 36, y, leftCenter + 36, y);
      pdf.line(rightCenter - 36, y, rightCenter + 36, y);
      y += 4.5;

      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(8.2);
      pdf.text(truncateCellText(pdf, report.submittedBy || 'Direcção Escolar', 72), leftCenter, y, {
        align: 'center',
      });
      pdf.text(
        truncateCellText(
          pdf,
          report.dmeReviewedBy || 'Direcção Municipal da Educação',
          72
        ),
        rightCenter,
        y,
        { align: 'center' }
      );
      y += 3.8;

      pdf.setFont('times', 'italic');
      pdf.setFontSize(7.2);
      pdf.setTextColor(90, 90, 90);
      pdf.text('(Assinatura Digital da Unidade Escolar)', leftCenter, y, { align: 'center' });
      pdf.text('(Assinatura Digital e Despacho DME)', rightCenter, y, { align: 'center' });
      pdf.setTextColor(0, 0, 0);

      // =========================================================================
      // 10. RODAPÉ OFICIAL NUMERADO EM TODAS AS PÁGINAS
      // =========================================================================
      const totalPages = pdf.getNumberOfPages();
      for (let pageNum = 1; pageNum <= totalPages; pageNum += 1) {
        pdf.setPage(pageNum);
        const footerY = pageHeight - 11.5;
        pdf.setDrawColor(120, 120, 120);
        pdf.setLineWidth(0.2);
        pdf.line(marginX, footerY - 3, pageWidth - marginX, footerY - 3);

        pdf.setFont('helvetica', 'normal');
        pdf.setFontSize(7);
        pdf.setTextColor(75, 75, 75);
        pdf.text(
          `SIGRE Quêssua · Documento Oficial · Protocolo ${report.protocolo}`,
          marginX,
          footerY
        );
        pdf.text(
          truncateCellText(pdf, report.schoolName, 68),
          centerX,
          footerY,
          { align: 'center' }
        );
        pdf.text(
          `Página ${pageNum} de ${totalPages}`,
          pageWidth - marginX,
          footerY,
          { align: 'right' }
        );
      }

      progress(92, 'A iniciar descarga do ficheiro PDF oficial...');
      onProgress?.('A transferir PDF institucional...');

      const safeSchool = (report.schoolName || 'Escola')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-zA-Z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, 32);
      const fileName = `Relatorio_Oficial_Faltas_${safeSchool}_${report.periodMonth}_${report.protocolo}.pdf`;
      pdf.save(fileName);
    }
  );
}
