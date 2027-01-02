import React, { lazy, type ComponentType } from 'react';
import { trackStorageWrite } from './perfMonitor';

/**
 * Blindagem de Carregamento & Recuperação de Runtime para Domínio Personalizado
 * (Cloudflare Workers / Static Assets `xcore-tin` — sigredmedoquessua.com)
 *
 * Responsabilidades:
 * 1. Desregistar Service Workers antigos/presos e limpar Cache Storage obsoleto no arranque.
 * 2. Intercetar erros de atualização de chunks após deploy (vite:preloadError, ChunkLoadError,
 *    Failed to fetch dynamically imported module) e forçar uma recarga limpa controlada sem loop infinito.
 * 3. Higienizar chaves JSON corrompidas no localStorage/sessionStorage que possam bloquear o arranque.
 * 4. Fornecer ação manual "Limpar Cache e Recarregar" para o GlobalErrorBoundary.
 */

const CHUNK_RELOAD_GUARD_KEY = 'sigre_chunk_reload_guard_ts';
const CHUNK_RELOAD_COOLDOWN_MS = 20_000;
const SW_CLEANUP_DONE_KEY = 'sigre_sw_cache_cleanup_v2';
const LS_HYGIENE_DONE_KEY = 'sigre_ls_hygiene_done_v1';

let recoveryInstalled = false;

/**
 * Verifica se uma mensagem de erro corresponde a falha de carregamento de chunk/módulo
 * causada por cache desatualizado na Cloudflare ou navegador após novo deploy no Worker `xcore-tin`.
 */
export function isChunkOrModuleLoadError(errOrMessage: unknown): boolean {
  if (!errOrMessage) return false;
  let raw = '';
  try {
    raw =
      typeof errOrMessage === 'string'
        ? errOrMessage
        : errOrMessage instanceof Error
        ? `${errOrMessage.name}: ${errOrMessage.message}`
        : String((errOrMessage as any)?.message ?? errOrMessage);
  } catch {
    return false;
  }

  const msg = raw.toLowerCase();
  return (
    msg.includes('failed to fetch dynamically imported module') ||
    msg.includes('error loading dynamically imported module') ||
    msg.includes('importing a module script failed') ||
    msg.includes('chunkloaderror') ||
    msg.includes('loading chunk') ||
    msg.includes('loading css chunk') ||
    msg.includes('unable to preload css') ||
    msg.includes('failed to load module script') ||
    msg.includes('expected a javascript module script') ||
    msg.includes('mime type of "text/html"') ||
    msg.includes('outdated optimize dep') ||
    msg.includes('invalid hook call') ||
    msg.includes("cannot read properties of null (reading 'usestate')") ||
    msg.includes("cannot read properties of null (reading 'useeffect')") ||
    msg.includes("cannot read properties of null (reading 'usecontext')") ||
    msg.includes("cannot read properties of null (reading 'usememo')")
  );
}

let bootViteReactDepsHash: string | null = null;
let viteReactDepsHashMismatched = false;

function inspectViteDepsResourceUrl(url: string): void {
  if (!url || !url.includes('/.vite/deps/react')) return;
  try {
    const parsed = new URL(url, window.location.origin);
    const v = parsed.searchParams.get('v');
    if (!v) return;
    if (!bootViteReactDepsHash) {
      bootViteReactDepsHash = v;
    } else if (v !== bootViteReactDepsHash) {
      viteReactDepsHashMismatched = true;
    }
  } catch {}
}

function checkViteDevReactHashMismatch(): boolean {
  if (viteReactDepsHashMismatched) return true;
  if (typeof window === 'undefined' || typeof performance === 'undefined') return false;
  try {
    const isDev = Boolean((import.meta as any).env?.DEV);
    if (!isDev) return false;
    const entries = performance.getEntriesByType('resource');
    for (let i = 0; i < entries.length; i++) {
      inspectViteDepsResourceUrl(entries[i].name);
      if (viteReactDepsHashMismatched) return true;
    }
  } catch {}
  return viteReactDepsHashMismatched;
}

/**
 * Remove Service Workers obsoletos e caches da Cache Storage API que possam
 * estar a reter versões antigas do index.html ou chunks JS no domínio personalizado.
 */
export async function cleanupStaleServiceWorkersAndCaches(forceAll: boolean = false): Promise<void> {
  if (typeof window === 'undefined') return;

  try {
    // 1. Desregistar Service Workers obsoletos (sem matar o /sw.js ativo em arranque normal)
    if ('serviceWorker' in navigator && typeof navigator.serviceWorker.getRegistrations === 'function') {
      const registrations = await navigator.serviceWorker.getRegistrations();
      const staleRegistrations = forceAll
        ? registrations
        : registrations.filter((reg) => {
            const scriptUrl =
              reg.active?.scriptURL || reg.waiting?.scriptURL || reg.installing?.scriptURL || '';
            return Boolean(scriptUrl && !scriptUrl.endsWith('/sw.js'));
          });
      if (staleRegistrations.length > 0) {
        await Promise.allSettled(
          staleRegistrations.map(async (reg) => {
            try {
              await reg.unregister();
            } catch {}
          })
        );
      }
    }

    // 2. Limpar buckets legados da Cache Storage API (mantendo o cache ativo em arranque normal)
    if ('caches' in window && typeof window.caches?.keys === 'function') {
      const alreadyCleaned = !forceAll && sessionStorage.getItem(SW_CLEANUP_DONE_KEY) === '1';
      if (!alreadyCleaned) {
        const keys = await window.caches.keys();
        const staleKeys = forceAll
          ? keys
          : keys.filter((k) => /workbox|legacy|old|v1$/i.test(k) && !k.includes('sigre-pwa'));
        if (staleKeys.length > 0) {
          await Promise.allSettled(
            staleKeys.map(async (key) => {
              try {
                await window.caches.delete(key);
              } catch {}
            })
          );
        }
        try {
          sessionStorage.setItem(SW_CLEANUP_DONE_KEY, '1');
        } catch {}
      }
    }
  } catch {
    // Ignora silenciosamente em sandboxes restritos
  }
}

const PROTECTED_LOCAL_STORAGE_KEYS = new Set<string>([
  'ucore_active_user',
  'ucore_active_role',
  'ucore_session_view',
  'sigre_session_persistent_active',
  'sigre_session_last_active_at',
  'ucore_session_settings',
  'sigre_theme',
  'sigre_pending_offline_queue',
  'sigre_pending_outbox',
  'sigre_deleted_entities_tombstones_v1',
  'ucore_registered_users',
  'sigre_cookie_consent_v1',
  'sigre_dashboard_stats_cache_v1',
  'ucore_admin_schools',
  'ucore_admin_teachers',
  'ucore_admin_directors',
  'ucore_admin_students',
  'ucore_registered_students_v2',
  'ucore_director_students',
  'ucore_teacher_students',
  'ucore_registered_teachers_v2',
  'ucore_director_teachers_v1',
  'ucore_registered_directors_v2',
  'ucore_pending_applications',
  'ucore_dme_staff_list',
  'ucore_registered_staff_v1',
  'ucore_director_classes',
  'ucore_director_rooms',
  'sigre_real_rooms_v1',
  'sigre_real_turmas_v1',
  'sigre_cadastramento_efectividade_v2',
  'sigre_declaracao_servico_v1',
  'sigre_guias_ferias_records_v1',
  'sigre_guias_colocacao_records_v1',
  'sigre_fichas_avaliacao_records_v1',
  'cadastro-docente-registos',
  'sigre_teacher_mini_pautas_v5_blank',
  'sigre_minipauta_workflow_v1',
  'sigre_quick_services_local_cache',
  'ucore_student_attendance_records_v2',
  'ucore_teacher_attendance_records_v2',
]);

const OBSOLETE_LOCAL_STORAGE_KEYS = [
  'ucore_chat_channels',
  'ucore_chat_channels_v2',
  'ucore_legacy_backup_v1',
];

const MAX_SAFE_LOCAL_STORAGE_CHARS = 2_500_000;

function compactOversizedValueForStorage(value: unknown): string | null {
  try {
    const compacted = JSON.stringify(value, (k, v) => {
      if (
        typeof v === 'string' &&
        v.length > 20_000 &&
        (v.startsWith('data:') ||
          /anexo|foto|photo|avatar|image|document|pdf|base64/i.test(k))
      ) {
        return '';
      }
      return v;
    });
    return compacted && compacted.length <= MAX_SAFE_LOCAL_STORAGE_CHARS ? compacted : null;
  } catch {
    return null;
  }
}

/**
 * Remove chaves obsoletas e caches gigantes (> 350 KB de texto UTF-16) no arranque
 * antes do React montar, impedindo bloqueios de JSON.parse/JSON.stringify na thread principal.
 */
export function pruneOversizedLocalStorageKeys(): void {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return;

  try {
    for (const legacyKey of OBSOLETE_LOCAL_STORAGE_KEYS) {
      if (localStorage.getItem(legacyKey) !== null) {
        localStorage.removeItem(legacyKey);
      }
    }

    const keysToPurge: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key || PROTECTED_LOCAL_STORAGE_KEYS.has(key)) continue;
      const raw = localStorage.getItem(key);
      if (raw && raw.length > MAX_SAFE_LOCAL_STORAGE_CHARS) {
        keysToPurge.push(key);
      }
    }

    for (const key of keysToPurge) {
      try {
        localStorage.removeItem(key);
        console.info(`[SIGRE Recovery] Cache gigante removido no arranque para libertar memória: ${key}`);
      } catch {}
    }
  } catch {}
}

/**
 * Grava em localStorage de forma não-bloqueante (requestIdleCallback) e com limite de tamanho
 * para impedir que JSON.stringify congele a interface em dispositivos móveis ou produção.
 */
const lastIdleWrittenValues = new Map<string, string>();

export function scheduleIdleLocalStorageWrite(
  key: string,
  getValue: () => unknown,
  onWritten?: (serialized: string) => void,
  delayMs: number = 600
): () => void {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') {
    return () => {};
  }
  let cancelled = false;
  let idleId: number | null = null;
  let timerId: ReturnType<typeof setTimeout> | null = null;
  let baselineRaw: string | null = null;
  try {
    baselineRaw = localStorage.getItem(key);
  } catch {
    baselineRaw = null;
  }

  const commit = () => {
    if (cancelled) return;
    try {
      const currentRaw = localStorage.getItem(key);
      // Se outro sincronizador (ex.: Supabase Realtime/SWR) já atualizou esta chave enquanto
      // esta escrita ociosa aguardava na fila, NÃO sobrescrever dados mais recentes com estado React antigo!
      if (currentRaw !== baselineRaw) {
        if (currentRaw !== null) {
          lastIdleWrittenValues.set(key, currentRaw);
          onWritten?.(currentRaw);
        }
        return;
      }
      const rawValue = getValue();
      let serialized = JSON.stringify(rawValue);
      if (serialized.length > MAX_SAFE_LOCAL_STORAGE_CHARS) {
        const compacted = compactOversizedValueForStorage(rawValue);
        if (!compacted) return;
        serialized = compacted;
      }
      if (currentRaw === serialized || lastIdleWrittenValues.get(key) === serialized) {
        lastIdleWrittenValues.set(key, serialized);
        onWritten?.(serialized);
        return;
      }
      trackStorageWrite(key, serialized.length);
      localStorage.setItem(key, serialized);
      lastIdleWrittenValues.set(key, serialized);
      onWritten?.(serialized);
    } catch {
      // Ignora quota cheia ou indisponibilidade de storage
    }
  };

  timerId = setTimeout(() => {
    if (cancelled) return;
    const ric = (window as any).requestIdleCallback;
    if (typeof ric === 'function') {
      idleId = ric(commit, { timeout: 2500 });
    } else {
      commit();
    }
  }, delayMs);

  return () => {
    cancelled = true;
    if (timerId !== null) clearTimeout(timerId);
    if (idleId !== null && typeof (window as any).cancelIdleCallback === 'function') {
      (window as any).cancelIdleCallback(idleId);
    }
  };
}

const JSON_KEYS_TO_VERIFY = [
  'ucore_active_user',
  'ucore_admin_schools',
  'ucore_admin_teachers',
  'ucore_admin_students',
  'ucore_admin_directors',
  'ucore_pending_applications',
  'ucore_registered_users',
  'sigre_quick_services_local_cache',
  'sigre_deleted_entities_tombstones_v1',
  'ucore_teacher_students',
  'ucore_teacher_profile',
  'ucore_chat_channels_v3',
  'ucore_chat_messages',
];

function verifySingleJsonStorageKey(key: string): void {
  try {
    const raw = localStorage.getItem(key);
    if (raw !== null && raw.trim() !== '' && raw.length <= MAX_SAFE_LOCAL_STORAGE_CHARS) {
      JSON.parse(raw);
    }
  } catch {
    try {
      localStorage.removeItem(key);
    } catch {}
  }
}

/**
 * Verifica e remove apenas entradas de localStorage cujo JSON esteja truncado/corrompido,
 * preservando todos os dados válidos do utilizador.
 */
export function sanitizeCorruptedLocalStorageKeys(): void {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return;

  pruneOversizedLocalStorageKeys();
  for (const key of JSON_KEYS_TO_VERIFY) {
    verifySingleJsonStorageKey(key);
  }
}

/**
 * Versão fatiada em idle slices (2 chaves por fatia) executada uma única vez por sessão,
 * evitando travamentos de 150–400ms na thread principal logo após o carregamento.
 */
function runIdleSlicedStorageHygieneOnce(): void {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return;
  try {
    if (sessionStorage.getItem(LS_HYGIENE_DONE_KEY) === '1') return;
    sessionStorage.setItem(LS_HYGIENE_DONE_KEY, '1');
  } catch {}

  pruneOversizedLocalStorageKeys();
  let idx = 0;
  const ric = (window as any).requestIdleCallback as
    | ((cb: () => void, opts?: { timeout?: number }) => number)
    | undefined;

  const step = () => {
    const end = Math.min(idx + 2, JSON_KEYS_TO_VERIFY.length);
    for (; idx < end; idx += 1) {
      verifySingleJsonStorageKey(JSON_KEYS_TO_VERIFY[idx]);
    }
    if (idx < JSON_KEYS_TO_VERIFY.length) {
      if (typeof ric === 'function') {
        ric(step, { timeout: 1500 });
      } else {
        setTimeout(step, 32);
      }
    }
  };

  if (typeof ric === 'function') {
    ric(step, { timeout: 2000 });
  } else {
    setTimeout(step, 40);
  }
}

/**
 * Executa uma recarga controlada com cache-busting (evita loops infinitos através de cooldown em sessionStorage).
 */
export async function triggerControlledCacheBustingReload(reason: string): Promise<boolean> {
  if (typeof window === 'undefined') return false;

  try {
    const now = Date.now();
    const lastReloadRaw = sessionStorage.getItem(CHUNK_RELOAD_GUARD_KEY);
    const lastReloadTs = lastReloadRaw ? Number(lastReloadRaw) : 0;

    if (lastReloadTs > 0 && now - lastReloadTs < CHUNK_RELOAD_COOLDOWN_MS) {
      console.warn(
        `[SIGRE Recovery] Recarga automática ignorada (já executada há ${Math.round((now - lastReloadTs) / 1000)}s). Motivo: ${reason}`
      );
      return false;
    }

    sessionStorage.setItem(CHUNK_RELOAD_GUARD_KEY, String(now));
  } catch {
    // Se sessionStorage estiver indisponível, prosseguir com cautela
  }

  console.info(`[SIGRE Recovery] A atualizar recursos após novo deploy (${reason})...`);
  await cleanupStaleServiceWorkersAndCaches(true);

  try {
    const url = new URL(window.location.href);
    url.searchParams.set('_v', String(Date.now()));
    window.location.replace(url.toString());
  } catch {
    window.location.reload();
  }
  return true;
}

/**
 * Ação manual acionada pelo botão "Limpar Cache e Recarregar" no ErrorBoundary.
 * Limpa Service Workers, Cache Storage, flags transitórias de sessão e chaves corrompidas,
 * e força um carregamento limpo da aplicação.
 */
export async function performHardCacheResetAndReload(): Promise<void> {
  if (typeof window === 'undefined') return;

  try {
    await cleanupStaleServiceWorkersAndCaches(true);
    sanitizeCorruptedLocalStorageKeys();

    // Limpar estado transitório de visualização que possa estar preso numa rota com erro
    try {
      sessionStorage.removeItem('ucore_session_view');
      sessionStorage.removeItem(CHUNK_RELOAD_GUARD_KEY);
      sessionStorage.removeItem(SW_CLEANUP_DONE_KEY);
    } catch {}
  } catch {}

  try {
    const url = new URL(window.location.origin + window.location.pathname);
    url.searchParams.set('_reset', String(Date.now()));
    window.location.replace(url.toString());
  } catch {
    window.location.reload();
  }
}

/**
 * Instala os listeners globais para intercetação de ChunkLoadError, vite:preloadError
 * e falhas de carregamento de scripts/estilos no domínio personalizado.
 */
export function installChunkLoadErrorRecovery(): void {
  if (recoveryInstalled || typeof window === 'undefined') return;
  recoveryInstalled = true;

  // Limpar parâmetro temporário de cache-busting (_v ou _reset) da barra de endereço sem recarregar
  try {
    const currentUrl = new URL(window.location.href);
    if (currentUrl.searchParams.has('_v') || currentUrl.searchParams.has('_reset')) {
      currentUrl.searchParams.delete('_v');
      currentUrl.searchParams.delete('_reset');
      window.history.replaceState({}, document.title, currentUrl.pathname + currentUrl.search + currentUrl.hash);
    }
  } catch {}

  // 0. Em modo dev, vigia alterações de hash de pré-bundle do Vite (.vite/deps/react?v=...)
  // para evitar que abas abertas carreguem módulos lazy com uma segunda instância do React
  try {
    if ((import.meta as any).env?.DEV) {
      checkViteDevReactHashMismatch();
      if (typeof PerformanceObserver === 'function') {
        const obs = new PerformanceObserver((list) => {
          const entries = list.getEntries();
          for (let i = 0; i < entries.length; i++) {
            inspectViteDepsResourceUrl(entries[i].name);
          }
        });
        obs.observe({ type: 'resource', buffered: true });
      }
    }
  } catch {}

  // 1. Defer localStorage hygiene & SW cache cleanup until idle (once per session, sliced to never drop frames)
  const runDeferredRecoveryHygiene = () => {
    runIdleSlicedStorageHygieneOnce();
    cleanupStaleServiceWorkersAndCaches(false).catch(() => {});
  };
  const ric = (window as any).requestIdleCallback;
  if (typeof ric === 'function') {
    setTimeout(() => ric(runDeferredRecoveryHygiene, { timeout: 3500 }), 1800);
  } else {
    setTimeout(runDeferredRecoveryHygiene, 2200);
  }

  // 2. Listener oficial do Vite para erros de preload de chunks (vite:preloadError)
  window.addEventListener('vite:preloadError', (event: Event) => {
    try {
      event.preventDefault();
    } catch {}
    const payload = (event as CustomEvent)?.detail || 'vite:preloadError';
    triggerControlledCacheBustingReload(String(payload?.message || payload));
  });

  // 3. Listener global para falhas de <script> ou <link rel="modulepreload"> (ex.: 404 em /assets/*.js)
  window.addEventListener(
    'error',
    (event: ErrorEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === 'SCRIPT' || target.tagName === 'LINK')) {
        const src =
          (target as HTMLScriptElement).src ||
          (target as HTMLLinkElement).href ||
          '';
        if (src.includes('/assets/')) {
          triggerControlledCacheBustingReload(`Asset load failed: ${src}`);
          return;
        }
      }
      if (isChunkOrModuleLoadError(event.error || event.message)) {
        triggerControlledCacheBustingReload(event.message || 'Module script error');
      }
    },
    true
  );

  // 4. Listener global para Promises rejeitadas em import() dinâmicos (React.lazy) e falhas transitórias de rede do iframe interno do Firebase Auth
  window.addEventListener(
    'unhandledrejection',
    (event: PromiseRejectionEvent) => {
      const reason = event.reason;
      const reasonCode = String((reason as any)?.code || '');
      const reasonMsg =
        reason instanceof Error ? reason.message : typeof reason === 'string' ? reason : String(reason || '');

      if (
        reasonCode === 'auth/network-request-failed' ||
        reasonMsg.includes('auth/network-request-failed')
      ) {
        try {
          event.preventDefault();
          event.stopImmediatePropagation();
        } catch {}
        return;
      }

      if (isChunkOrModuleLoadError(reason)) {
        try {
          event.preventDefault();
        } catch {}
        triggerControlledCacheBustingReload(reasonMsg);
      }
    },
    true
  );
}

/**
 * Wrapper para React.lazy() que interceta falhas de carregamento de chunks dinâmicos
 * (ChunkLoadError / Failed to fetch dynamically imported module após novo deploy na Cloudflare Workers),
 * limpa Service Workers/Cache Storage e força um único reload controlado via sessionStorage
 * antes que o React exiba uma tela em branco.
 */
export function lazyWithChunkRetry<T extends ComponentType<any>>(
  importer: () => Promise<{ default: T }>
): React.LazyExoticComponent<T> {
  return lazy(async () => {
    const retryDelays = [300, 900];
    let lastError: unknown;

    for (let attempt = 0; attempt <= retryDelays.length; attempt++) {
      try {
        const mod = await importer();
        if (checkViteDevReactHashMismatch()) {
          const reloaded = await triggerControlledCacheBustingReload('Vite dev React deps hash mismatch');
          if (reloaded) {
            return new Promise<{ default: T }>(() => {});
          }
        }
        return mod;
      } catch (error) {
        lastError = error;
        if (attempt < retryDelays.length && isChunkOrModuleLoadError(error)) {
          await new Promise((resolve) => setTimeout(resolve, retryDelays[attempt]));
          continue;
        }
        break;
      }
    }

    console.warn('[SIGRE lazyWithChunkRetry] Falha ao importar chunk dinâmico após tentativas:', lastError);
    if (isChunkOrModuleLoadError(lastError)) {
      const reloaded = await triggerControlledCacheBustingReload(
        lastError instanceof Error ? lastError.message : 'Dynamic import chunk load error'
      );
      if (reloaded) {
        // Suspende a árvore enquanto o navegador recarrega a página limpa
        return new Promise<{ default: T }>(() => {});
      }
    }
    throw lastError;
  });
}

