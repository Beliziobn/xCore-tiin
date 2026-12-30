import jsPDF from 'jspdf';
import type { DemandAudience, DemandEditalItem, DemandPriority, DemandStatus } from '../../types/admin';
import { getAngolaEmblemPngDataUrl } from '../../utils/angolaEmblem';
import {
  formatAudienceWithPreposition,
  resolveTargetSchoolsAddress,
} from '../../utils/institutionalGrammar';

export { resolveTargetSchoolsAddress };

export const AUDIENCE_LABELS: Record<DemandAudience, string> = {
  directores: 'Directores',
  professores: 'Professores',
  encarregados: 'Encarregados',
};

export const STATUS_LABELS: Record<DemandStatus, string> = {
  aberto: 'Em Aberto',
  em_curso: 'Em Curso',
  concluido: 'Cumprido',
  arquivado: 'Arquivado',
};

export const PRIORITY_LABELS: Record<DemandPriority, string> = {
  normal: 'Normal',
  alta: 'Alta',
  urgente: 'Urgente',
};

export function formatDatePt(iso?: string): string {
  if (!iso) return 'Por definir';
  const clean = String(iso).slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(clean)) {
    const [y, m, d] = clean.split('-');
    return `${d}/${m}/${y}`;
  }
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return String(iso);
  return parsed.toLocaleDateString('pt-PT');
}

export function formatAudienceLabel(audiences?: DemandAudience[]): string {
  const list = Array.isArray(audiences) && audiences.length > 0 ? audiences : ['directores', 'professores'];
  return list.map((a) => AUDIENCE_LABELS[a] || a).join(', ');
}

export function formatTargetSchoolsLabel(names?: string[]): string {
  return resolveTargetSchoolsAddress(names).headingTarget;
}

export function estimateReadingMinutes(text: string): number {
  const words = String(text || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean).length;
  return Math.max(1, Math.ceil(words / 180));
}

export function slugifyKey(value: string): string {
  return String(value || 'rede')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64) || 'rede';
}

export function resolveOfficialSignatory(item?: Partial<DemandEditalItem>): {
  roleLine: string;
  nameLine: string;
  originNote: string;
} {
  const issuedBy = String(item?.issuedBy || '').trim();
  const isEmail = issuedBy.includes('@');
  const cleanName = !issuedBy || isEmail || issuedBy === 'dev-local'
    ? 'Dr. Manuel Augusto Quissanga'
    : issuedBy;
  return {
    roleLine: 'Director Municipal da Educação do Quêssua',
    nameLine: cleanName,
    originNote: '(Assinado digitalmente na origem, DME)',
  };
}

export function buildCommuniqueParagraphs(item: {
  kind: 'demanda' | 'edital';
  title?: string;
  description?: string;
  dueDate?: string;
  priority?: DemandPriority;
  targetSchoolNames?: string[];
  targetAudiences?: DemandAudience[];
}): { opening: string; bodyParagraphs: string[]; closing: string } {
  const address = resolveTargetSchoolsAddress(item.targetSchoolNames);
  const audiencePhrase =
    Array.isArray(item.targetAudiences) && item.targetAudiences.length > 0 && item.targetAudiences.length < 3
      ? ` (${formatAudienceWithPreposition(item.targetAudiences)})`
      : '';
  const addresseeScope = `${address.inlineAddressee}${audiencePhrase}`;
  const kindLabel = item.kind === 'edital' ? 'Edital Oficial' : 'Demanda Oficial';
  const titleText = String(item.title || '').trim();
  const dueText = item.dueDate
    ? `devendo o seu cumprimento efectivo ocorrer até ao dia ${formatDatePt(item.dueDate)}.`
    : `devendo o seu cumprimento ocorrer no prazo estabelecido por esta Direcção.`;

  const opening = titleText
    ? `A Direcção Municipal de Educação do Quêssua (DME) comunica ${addresseeScope} que entra em execução o presente ${kindLabel} referente a "${titleText}", ${dueText}`
    : `A Direcção Municipal de Educação do Quêssua (DME) comunica ${addresseeScope} que entra em execução o presente ${kindLabel}, ${dueText}`;

  const rawDescription = String(item.description || '').trim();
  const bodyParagraphs = rawDescription
    ? rawDescription
        .split(/\n+/)
        .map((p) => p.trim())
        .filter(Boolean)
    : [];

  const closing =
    item.priority === 'urgente'
      ? 'Dado o carácter urgente desta orientação, solicita-se execução imediata e confirmação formal junto desta Direcção, garantindo o regular funcionamento da rede escolar municipal.'
      : item.priority === 'alta'
      ? 'Solicita-se especial atenção e prioridade na execução desta directiva, de modo a assegurar a organização administrativa e a continuidade das actividades lectivas.'
      : 'O cumprimento rigoroso e atempado desta directiva é obrigatório para assegurar a organização administrativa, a transparência institucional e a continuidade das actividades lectivas.';

  return { opening, bodyParagraphs, closing };
}

export function buildDemandsAuthHeaders(actor?: {
  email?: string;
  role?: string;
  schoolId?: string;
  schoolName?: string;
  token?: string;
}): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'x-sigre-client-request': 'sigre-quessua-2026',
  };
  if (actor?.token) {
    headers['Authorization'] = `Bearer ${actor.token}`;
  }
  if (actor?.email) {
    headers['x-admin-email'] = actor.email;
    headers['x-sigre-actor-email'] = actor.email;
  }
  if (actor?.role) {
    headers['x-sigre-actor-role'] = actor.role;
  }
  if (actor?.schoolId) {
    headers['x-sigre-actor-school-id'] = actor.schoolId;
  }
  if (actor?.schoolName) {
    headers['x-sigre-actor-school-name'] = actor.schoolName;
  }
  return headers;
}

export async function exportDemandEditalPdf(item: DemandEditalItem): Promise<void> {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = 210;
  const marginX = 24;
  const contentWidth = pageWidth - marginX * 2;
  let y = 18;

  // Insígnia da República de Angola
  try {
    const emblem = await getAngolaEmblemPngDataUrl();
    if (emblem?.dataUrl) {
      const h = 18;
      const w = h * (emblem.ratio || 1);
      doc.addImage(emblem.dataUrl, 'PNG', (pageWidth - w) / 2, y, w, h);
      y += h + 5;
    } else {
      y += 6;
    }
  } catch {
    y += 6;
  }

  // Cabeçalho institucional
  doc.setFont('times', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(25, 25, 28);
  doc.text('REPÚBLICA DE ANGOLA', pageWidth / 2, y, { align: 'center' });
  y += 5;

  doc.setFont('times', 'normal');
  doc.setFontSize(10);
  doc.text('GOVERNO PROVINCIAL DE MALANJE', pageWidth / 2, y, { align: 'center' });
  y += 4.5;
  doc.text('ADMINISTRAÇÃO MUNICIPAL DO QUÊSSUA', pageWidth / 2, y, { align: 'center' });
  y += 4.8;
  doc.setFont('times', 'bold');
  doc.text('DIRECÇÃO MUNICIPAL DE EDUCAÇÃO DO QUÊSSUA (DME)', pageWidth / 2, y, { align: 'center' });
  y += 14;

  // Destinatário alinhado à direita (metade direita da página)
  const address = resolveTargetSchoolsAddress(item.targetSchoolNames);
  const rightX = 122;
  doc.setFont('times', 'bold');
  doc.setFontSize(10);
  const headingPrepLines = doc.splitTextToSize(address.headingPreposition, pageWidth - marginX - rightX);
  doc.text(headingPrepLines, rightX, y);
  y += headingPrepLines.length * 4.5 + 0.5;
  doc.setFont('times', 'normal');
  const schoolLines = doc.splitTextToSize(address.headingTarget, pageWidth - marginX - rightX);
  doc.text(schoolLines, rightX, y);
  y += schoolLines.length * 4.5;
  const audienceLines = doc.splitTextToSize(`Destinatários: ${formatAudienceLabel(item.targetAudiences)}`, pageWidth - marginX - rightX);
  doc.text(audienceLines, rightX, y);
  y += audienceLines.length * 4.5 + 1;
  doc.setFont('times', 'bold');
  doc.text('QUÊSSUA', rightX, y);
  y += 14;

  // Título e metadados
  doc.setFont('times', 'bold');
  doc.setFontSize(12);
  doc.text(`COMUNICADO OFICIAL N.º ${item.referenceCode}`, marginX, y);
  y += 6.5;

  doc.setFontSize(10.5);
  const subjectLines = doc.splitTextToSize(`ASSUNTO: ${item.title}`, contentWidth);
  doc.text(subjectLines, marginX, y);
  y += subjectLines.length * 5.2 + 1;

  doc.setFont('times', 'normal');
  doc.setFontSize(10);
  const prazoLabel = `PRAZO: ${formatDatePt(item.dueDate)}`;
  doc.text(prazoLabel, marginX, y);
  if (item.priority === 'urgente') {
    const prazoW = doc.getTextWidth(prazoLabel + '   ');
    doc.setFont('times', 'bold');
    doc.setTextColor(190, 48, 36);
    doc.text('Carácter Urgente', marginX + prazoW, y);
    doc.setTextColor(25, 25, 28);
  }
  y += 12;

  // Corpo com avanço de parágrafo
  const { opening, bodyParagraphs, closing } = buildCommuniqueParagraphs(item);
  const paragraphs = [opening, ...bodyParagraphs, closing];
  doc.setFont('times', 'normal');
  doc.setFontSize(11);

  for (const para of paragraphs) {
    if (y > 248) {
      doc.addPage();
      y = 22;
    }
    const lines = doc.splitTextToSize(`        ${para}`, contentWidth);
    doc.text(lines, marginX, y, { align: 'left' });
    y += lines.length * 5.6 + 5;
  }

  // Bloco de data e assinatura
  const sigY = Math.max(y + 18, 224);
  doc.setFont('times', 'normal');
  doc.setFontSize(10.5);
  doc.text(`Quêssua, Malanje, aos ${formatDatePt(item.createdAt)}.`, pageWidth / 2, sigY, { align: 'center' });

  const signatory = resolveOfficialSignatory(item);
  doc.setFont('times', 'bold');
  doc.text(signatory.roleLine, pageWidth / 2, sigY + 12, { align: 'center' });

  doc.setFont('times', 'italic');
  doc.setFontSize(8.5);
  doc.setTextColor(110, 110, 115);
  doc.text(signatory.originNote, pageWidth / 2, sigY + 26, { align: 'center' });

  doc.setDrawColor(40, 40, 45);
  doc.setLineWidth(0.35);
  doc.line(pageWidth / 2 - 36, sigY + 29, pageWidth / 2 + 36, sigY + 29);

  doc.setFont('times', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(25, 25, 28);
  doc.text(signatory.nameLine, pageWidth / 2, sigY + 34, { align: 'center' });

  const safeCode = String(item.referenceCode || item.id).replace(/[^a-zA-Z0-9_-]/g, '-');
  doc.save(`${safeCode}.pdf`);
}
