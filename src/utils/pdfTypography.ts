/**
 * Helpers de tipografia com espaçamento entre caracteres (tracking) para jsPDF.
 * Sem dependências externas nem acesso ao DOM.
 */

export interface PdfTrackingDocLike {
  getTextWidth(text: string): number;
  text(
    text: string,
    x: number,
    y: number,
    options?: { align?: 'left' | 'center' | 'right' | 'justify'; [key: string]: unknown }
  ): unknown;
  splitTextToSize?(text: string, maxWidth: number): string[];
}

export const PDF_TRACKING = {
  tight: -0.05,
  normal: 0,
  subtle: 0.08,
  header: 0.28,
  capsWide: 0.45,
} as const;

export function measureTrackedTextWidth(
  doc: PdfTrackingDocLike,
  text: string,
  tracking = 0
): number {
  const safe = String(text ?? '');
  if (!safe) return 0;
  const base = doc.getTextWidth(safe);
  if (!tracking || safe.length <= 1) return base;
  return base + (safe.length - 1) * tracking;
}

/**
 * Desenha uma linha de texto com tracking preciso (compatível com todas as versões de jsPDF).
 */
export function drawTrackedText(
  doc: PdfTrackingDocLike,
  text: string,
  x: number,
  y: number,
  options: {
    align?: 'left' | 'center' | 'right';
    tracking?: number;
  } = {}
): void {
  const safe = String(text ?? '');
  if (!safe) return;
  const align = options.align ?? 'left';
  const tracking = options.tracking ?? PDF_TRACKING.normal;

  if (!tracking || safe.length <= 1) {
    doc.text(safe, x, y, { align });
    return;
  }

  const totalWidth = measureTrackedTextWidth(doc, safe, tracking);
  let cursorX = x;
  if (align === 'center') cursorX = x - totalWidth / 2;
  else if (align === 'right') cursorX = x - totalWidth;

  for (let i = 0; i < safe.length; i++) {
    const ch = safe[i];
    doc.text(ch, cursorX, y, { align: 'left' });
    cursorX += doc.getTextWidth(ch) + tracking;
  }
}

/**
 * Divide texto em linhas respeitando tracking e largura máxima em mm.
 */
export function splitTrackedTextToSize(
  doc: PdfTrackingDocLike,
  text: string,
  maxWidth: number,
  tracking = 0
): string[] {
  const safe = String(text ?? '').trim();
  if (!safe) return [];
  if (maxWidth <= 0) return [safe];

  const paragraphs = safe.split(/\r?\n/);
  const lines: string[] = [];

  for (const para of paragraphs) {
    const words = para.split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      lines.push('');
      continue;
    }

    let current = words[0];
    for (let i = 1; i < words.length; i++) {
      const candidate = `${current} ${words[i]}`;
      if (measureTrackedTextWidth(doc, candidate, tracking) <= maxWidth) {
        current = candidate;
      } else {
        lines.push(current);
        current = words[i];
      }
    }
    lines.push(current);
  }

  return lines;
}

/**
 * Desenha parágrafo multi-linha com tracking e retorna a coordenada Y final.
 */
export function drawTrackedParagraph(
  doc: PdfTrackingDocLike,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  lineHeight: number,
  options: {
    align?: 'left' | 'center' | 'right';
    tracking?: number;
  } = {}
): number {
  const tracking = options.tracking ?? PDF_TRACKING.normal;
  const align = options.align ?? 'left';
  const lines = splitTrackedTextToSize(doc, text, maxWidth, tracking);
  let cursorY = y;
  for (const line of lines) {
    if (line) {
      drawTrackedText(doc, line, x, cursorY, { align, tracking });
    }
    cursorY += lineHeight;
  }
  return cursorY;
}

/**
 * Trunca texto com reticências para caber na largura máxima em mm.
 */
export function truncateTrackedToFit(
  doc: PdfTrackingDocLike,
  text: string,
  maxWidth: number,
  tracking = 0
): string {
  const safe = String(text ?? '');
  if (!safe || maxWidth <= 0) return '';
  if (measureTrackedTextWidth(doc, safe, tracking) <= maxWidth) return safe;

  const ellipsis = '…';
  let end = safe.length - 1;
  while (end > 0) {
    const candidate = `${safe.slice(0, end).trimEnd()}${ellipsis}`;
    if (measureTrackedTextWidth(doc, candidate, tracking) <= maxWidth) {
      return candidate;
    }
    end--;
  }
  return ellipsis;
}
