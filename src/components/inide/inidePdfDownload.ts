export function hasPdfMagicBytes(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 5 &&
    bytes[0] === 0x25 && // %
    bytes[1] === 0x50 && // P
    bytes[2] === 0x44 && // D
    bytes[3] === 0x46 && // F
    bytes[4] === 0x2d // -
  );
}

function triggerAnchorDownload(href: string, safeName: string) {
  const link = document.createElement('a');
  link.href = href;
  link.download = safeName;
  link.rel = 'noopener';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

export async function downloadPdfFileSafely(
  src?: string,
  fileName = 'documento-inide.pdf'
): Promise<boolean> {
  const safeName = fileName.toLowerCase().endsWith('.pdf') ? fileName : `${fileName}.pdf`;
  if (!src) return false;

  if (src.startsWith('data:application/pdf') || src.startsWith('blob:')) {
    try {
      triggerAnchorDownload(src, safeName);
      return true;
    } catch {
      return false;
    }
  }

  const downloadUrl = src.startsWith('/api/')
    ? `${src}${src.includes('?') ? '&' : '?'}download=1`
    : src;

  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const resp = await fetch(downloadUrl, {
        method: 'GET',
        headers: { Accept: 'application/pdf,*/*' },
      });
      if (!resp.ok) {
        if ((resp.status === 429 || resp.status >= 500) && attempt === 0) {
          await new Promise((r) => setTimeout(r, 550));
          continue;
        }
        return false;
      }
      const ctype = (resp.headers.get('content-type') || '').toLowerCase();
      if (ctype.includes('text/html') || ctype.includes('application/json')) {
        return false;
      }
      const blob = await resp.blob();
      if (blob.size < 5) return false;
      const headBytes = new Uint8Array(await blob.slice(0, 5).arrayBuffer());
      if (!hasPdfMagicBytes(headBytes)) {
        return false;
      }
      const objUrl = URL.createObjectURL(blob);
      triggerAnchorDownload(objUrl, safeName);
      setTimeout(() => URL.revokeObjectURL(objUrl), 5000);
      return true;
    } catch {
      if (attempt === 0) {
        await new Promise((r) => setTimeout(r, 550));
        continue;
      }
      if (downloadUrl.startsWith('/api/')) {
        try {
          triggerAnchorDownload(downloadUrl, safeName);
          return true;
        } catch {
          return false;
        }
      }
      return false;
    }
  }
  return false;
}
