const emblemAngolaImg = new URL(
  '../assets/images/Emblem_of_Angola.svg.webp',
  import.meta.url
).href;

export const ANGOLA_EMBLEM_ASSET_URL = emblemAngolaImg;

export interface EmblemPngResult {
  dataUrl: string;
  ratio: number;
}

const emblemCache = new Map<string, EmblemPngResult>();
const inFlightCache = new Map<string, Promise<EmblemPngResult | null>>();
let cachedAngolaPngDataUrl: string | null = null;

function resolveCanonicalEmblemSrc(src?: string): string {
  const clean = (src || '').trim();
  if (!clean || clean.includes('/assets/aistudio/Emblem_of_Angola')) {
    return emblemAngolaImg;
  }
  return clean;
}

/**
 * Converte a imagem da Insígnia da República de Angola (ou qualquer <img> asset)
 * para PNG DataURL com rácio dimensional preservado, compatível com jsPDF, ExcelJS,
 * html-to-image e downloads HTML autónomos.
 */
export async function loadEmblemPngDataUrl(
  src: string = emblemAngolaImg
): Promise<EmblemPngResult | null> {
  const targetSrc = resolveCanonicalEmblemSrc(src);

  const cached = emblemCache.get(targetSrc);
  if (cached) return cached;

  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    return null;
  }

  const existingPromise = inFlightCache.get(targetSrc);
  if (existingPromise) {
    return existingPromise;
  }

  const promise = new Promise<EmblemPngResult | null>((resolve) => {
    let settled = false;
    const finish = (result: EmblemPngResult | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      inFlightCache.delete(targetSrc);
      if (result) {
        emblemCache.set(targetSrc, result);
        if (targetSrc === emblemAngolaImg) {
          cachedAngolaPngDataUrl = result.dataUrl;
        }
      }
      resolve(result);
    };

    const timer = setTimeout(() => finish(null), 2500);

    const img = new Image();
    const isExternalHttp =
      /^https?:\/\//i.test(targetSrc) &&
      typeof window !== 'undefined' &&
      !targetSrc.startsWith(window.location.origin);
    if (isExternalHttp) {
      img.crossOrigin = 'anonymous';
    }

    img.onload = () => {
      try {
        const w = img.naturalWidth || 240;
        const h = img.naturalHeight || 240;
        if (!w || !h) {
          finish(null);
          return;
        }
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          finish(null);
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        const pngDataUrl = canvas.toDataURL('image/png');
        finish({
          dataUrl: pngDataUrl,
          ratio: w / h,
        });
      } catch {
        finish(null);
      }
    };

    img.onerror = () => finish(null);
    img.src = targetSrc;
  });

  inFlightCache.set(targetSrc, promise);
  return promise;
}

export async function getAngolaEmblemPngDataUrl(): Promise<EmblemPngResult | null> {
  return loadEmblemPngDataUrl(emblemAngolaImg);
}

export async function preloadAngolaEmblemPng(): Promise<string | null> {
  const result = await getAngolaEmblemPngDataUrl();
  if (result?.dataUrl) {
    cachedAngolaPngDataUrl = result.dataUrl;
    return result.dataUrl;
  }
  return null;
}

export function getCachedAngolaEmblemSrc(): string {
  return cachedAngolaPngDataUrl || emblemAngolaImg;
}

/**
 * Converte todas as imagens (<img>) de um contentor clonado para PNG DataURL inline
 * e aguarda o decode antes da captura em PDF/PNG, garantindo que a Insígnia de Angola
 * e restantes imagens apareçam em todos os downloads e impressões.
 */
export async function prepareImagesInClone(container: HTMLElement): Promise<void> {
  if (typeof document === 'undefined') return;
  const imgs = Array.from(container.querySelectorAll('img'));
  await Promise.all(
    imgs.map(async (img) => {
      const rawSrc = img.getAttribute('src') || img.src || '';
      const resolvedSrc = resolveCanonicalEmblemSrc(rawSrc);
      if (resolvedSrc !== rawSrc) {
        img.src = resolvedSrc;
      }
      if (!resolvedSrc.startsWith('data:image/png')) {
        const converted = await loadEmblemPngDataUrl(resolvedSrc);
        if (converted?.dataUrl) {
          img.src = converted.dataUrl;
        }
      }
      img.style.visibility = 'visible';
      img.style.opacity = '1';
      try {
        await img.decode?.();
      } catch {
        // Ignore decode failures
      }
    })
  );
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  void preloadAngolaEmblemPng();
}
