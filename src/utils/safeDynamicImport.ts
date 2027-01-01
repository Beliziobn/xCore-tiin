/**
 * Centralized dynamic import guard for heavy export engines
 * (`exceljs`, `xlsx`, `jspdf`, `html-to-image`).
 *
 * Prevents leaking raw chunk-loading/network errors to the UI and provides
 * a clear, human Portuguese (Angola) message when offline.
 */

export const OFFLINE_EXPORT_ENGINE_MESSAGE =
  'Sem ligação agora: o motor de exportação não está em cache local. Ligue-se uma vez ou utilize Imprimir A4.';

export type ExportEngineName = 'exceljs' | 'xlsx' | 'jspdf' | 'html-to-image';

export class OfflineExportError extends Error {
  public readonly engine: ExportEngineName | string;
  public readonly isOfflineChunkError = true;

  constructor(engine: ExportEngineName | string, cause?: unknown) {
    super(OFFLINE_EXPORT_ENGINE_MESSAGE);
    this.name = 'OfflineExportError';
    this.engine = engine;
    if (cause !== undefined) {
      (this as { cause?: unknown }).cause = cause;
    }
  }
}

export function isOfflineOrChunkError(err: unknown): boolean {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return true;
  }
  const msg = String(
    (err && typeof err === 'object' && 'message' in err ? (err as { message?: unknown }).message : err) || ''
  ).toLowerCase();
  const name = String(
    (err && typeof err === 'object' && 'name' in err ? (err as { name?: unknown }).name : '') || ''
  ).toLowerCase();
  return (
    name.includes('chunkloaderror') ||
    msg.includes('failed to fetch dynamically imported module') ||
    msg.includes('error loading dynamically imported module') ||
    msg.includes('importing a module script failed') ||
    msg.includes('loading chunk') ||
    msg.includes('networkerror') ||
    msg.includes('load failed') ||
    msg.includes('offline')
  );
}

export function getUserFriendlyExportError(
  err: unknown,
  fallback = 'Não foi possível concluir a exportação neste momento. Tente novamente ou utilize Imprimir A4.'
): string {
  if (err instanceof OfflineExportError) {
    return OFFLINE_EXPORT_ENGINE_MESSAGE;
  }
  if (isOfflineOrChunkError(err)) {
    return OFFLINE_EXPORT_ENGINE_MESSAGE;
  }
  return fallback;
}

export async function safeDynamicImport<T>(
  engine: ExportEngineName | string,
  loader: () => Promise<T>
): Promise<T> {
  try {
    return await loader();
  } catch (err) {
    if (isOfflineOrChunkError(err)) {
      throw new OfflineExportError(engine, err);
    }
    throw new Error(getUserFriendlyExportError(err));
  }
}

export async function loadExcelJsSafe(): Promise<any> {
  return safeDynamicImport('exceljs', () => import('exceljs'));
}

export async function loadXlsxSafe(): Promise<typeof import('xlsx')> {
  return safeDynamicImport('xlsx', () => import('xlsx'));
}

export async function loadJsPdfSafe(): Promise<any> {
  return safeDynamicImport('jspdf', () => import('jspdf'));
}

export async function loadHtmlToImageSafe(): Promise<typeof import('html-to-image')> {
  return safeDynamicImport('html-to-image', () => import('html-to-image'));
}
