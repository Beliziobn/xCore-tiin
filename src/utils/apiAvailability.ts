/**
 * Runtime detector & network guard for whether the Express Node.js backend (/api/*)
 * is active in the current deployment environment or via a pre-embedded native API origin.
 *
 * - On Express/Node.js hosts (localhost, *.run.app): same-origin /api/* and /socket.io/* run directly.
 * - On standalone native apps (.apk via appassets.androidplatform.net, .exe via sigre-app://app):
 *   Never prompt the user for a server URL! If VITE_API_ORIGIN / window.__SIGRE_API_ORIGIN__ is
 *   pre-embedded at build time, /api/* transparently routes there; otherwise cloud persistence runs
 *   directly against Supabase + Cloud Firestore without spurious local /api/* 404/HTML errors.
 * - On Cloudflare Static Assets (sigredmedoquessua.com, *.workers.dev, *.pages.dev):
 *   Blocks /api/* and /socket.io/* locally so Edge requests and 503 latency are eliminated.
 */

const SESSION_FLAG_KEY = 'sigre_static_cdn_api_disabled';

export function isStandaloneNativeHost(): boolean {
  if (typeof window === 'undefined' || !window.location) return false;
  try {
    if ((window as any).__SIGRE_STANDALONE_PLATFORM__) return true;
    if ((window as any).AndroidInterface || (window as any).sigreDesktop) return true;
    const protocol = (window.location.protocol || '').toLowerCase();
    const host = (window.location.hostname || '').toLowerCase();
    if (protocol === 'sigre-app:' || protocol === 'file:') return true;
    if (host === 'appassets.androidplatform.net') return true;
  } catch {}
  return false;
}

function isLocalExpressHost(): boolean {
  if (typeof window === 'undefined' || !window.location) return false;
  if (isStandaloneNativeHost()) return false;
  const host = (window.location.hostname || '').toLowerCase();
  const protocol = (window.location.protocol || '').toLowerCase();
  return (
    (!protocol || protocol === 'http:' || protocol === 'https:') &&
    (host === 'localhost' || host === '127.0.0.1' || host.endsWith('.run.app'))
  );
}

function isKnownStaticAssetsOrigin(origin: string): boolean {
  try {
    const parsed = new URL(origin);
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'sigredmedoquessua.com' ||
      host === 'www.sigredmedoquessua.com' ||
      host.endsWith('.pages.dev') ||
      host.endsWith('.workers.dev')
    ) {
      return true;
    }
    if (typeof window !== 'undefined' && window.location?.origin) {
      const currentOrigin = window.location.origin.replace(/\/+$/, '').toLowerCase();
      if (!isLocalExpressHost() && origin.replace(/\/+$/, '').toLowerCase() === currentOrigin) {
        return true;
      }
    }
  } catch {}
  return false;
}

export function getConfiguredApiOrigin(): string {
  try {
    // Hosts with a live same-origin Express server (localhost, 127.0.0.1, *.run.app)
    // must always call their own /api/* instead of being hijacked by a static VITE_API_ORIGIN.
    if (isLocalExpressHost()) {
      return '';
    }
    const injected =
      typeof window !== 'undefined'
        ? String((window as any).__SIGRE_API_ORIGIN__ || '').trim()
        : '';
    const envOrigin =
      typeof import.meta !== 'undefined' && (import.meta as any).env?.VITE_API_ORIGIN
        ? String((import.meta as any).env.VITE_API_ORIGIN).trim()
        : '';
    const candidate = (injected || envOrigin).replace(/\/+$/, '');
    if (!candidate) return '';
    if (isKnownStaticAssetsOrigin(candidate)) return '';
    return candidate;
  } catch {
    return '';
  }
}

export function resolveApiUrl(pathOrUrl: string): string {
  const raw = String(pathOrUrl || '').trim();
  if (!raw) return raw;
  if (/^https?:\/\//i.test(raw)) return raw;
  const origin = getConfiguredApiOrigin();
  if (origin && raw.startsWith('/')) {
    return `${origin}${raw}`;
  }
  return raw;
}

function isStaticCloudflareAssetsHost(): boolean {
  if (typeof window === 'undefined' || !window.location) return false;

  // Express backend (server.ts) runs on localhost/127.0.0.1 and AI Studio / Cloud Run (*.run.app)
  if (isLocalExpressHost()) {
    return false;
  }

  // Standalone native apps without a valid Express VITE_API_ORIGIN do not run a local Express server
  if (isStandaloneNativeHost()) {
    return !getConfiguredApiOrigin();
  }

  // If a real non-static API origin was configured for this build, allow /api/* via that origin
  if (getConfiguredApiOrigin()) {
    return false;
  }

  return true;
}

let expressApiState: 'unknown' | 'available' | 'static-only' = (() => {
  try {
    if (isStaticCloudflareAssetsHost()) {
      return 'static-only';
    }
    if (typeof sessionStorage !== 'undefined' && sessionStorage.getItem(SESSION_FLAG_KEY) === '1') {
      sessionStorage.removeItem(SESSION_FLAG_KEY);
    }
  } catch {}
  return 'unknown';
})();

let guardInstalled = false;

export function isExpressApiAvailable(): boolean {
  return expressApiState !== 'static-only';
}

export function isExpressApiConfirmed(): boolean {
  return expressApiState === 'available';
}

let probePromise: Promise<boolean> | null = null;
export async function probeExpressApiAvailability(): Promise<boolean> {
  if (expressApiState === 'static-only') return false;
  if (expressApiState === 'available') return true;
  if (probePromise) return probePromise;
  probePromise = (async () => {
    try {
      const res = await fetch(resolveApiUrl('/api/health'), { method: 'GET', cache: 'no-store' });
      return checkExpressApiResponse(res);
    } catch {
      markExpressApiStaticOnly();
      return false;
    } finally {
      probePromise = null;
    }
  })();
  return probePromise;
}

export function markExpressApiStaticOnly(): void {
  if (isLocalExpressHost()) {
    return;
  }
  expressApiState = 'static-only';
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.setItem(SESSION_FLAG_KEY, '1');
    }
  } catch {}
}

export function checkExpressApiResponse(res: Response | null | undefined): boolean {
  if (!res) return false;
  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  const isJson = contentType.includes('application/json');

  // If the server returned an HTML page (SPA fallback) on a static/standalone host, disable Express API calls
  if (res.ok && !isJson && contentType.includes('text/html')) {
    if (!isLocalExpressHost()) {
      markExpressApiStaticOnly();
    }
    return false;
  }

  if (res.status === 404 || res.status === 405 || res.status === 503) {
    if (!isLocalExpressHost()) {
      markExpressApiStaticOnly();
    }
    return false;
  }

  if (res.ok || res.status === 304) {
    expressApiState = 'available';
    return true;
  }

  return false;
}

export function resetExpressApiAvailability(): void {
  expressApiState = isStaticCloudflareAssetsHost() ? 'static-only' : 'unknown';
  try {
    if (typeof sessionStorage !== 'undefined' && expressApiState !== 'static-only') {
      sessionStorage.removeItem(SESSION_FLAG_KEY);
    }
  } catch {}
}

function isSameOriginBackendPath(rawUrl: string): boolean {
  if (!rawUrl) return false;
  if (rawUrl.startsWith('/api/') || rawUrl === '/api' || rawUrl.startsWith('/socket.io/') || rawUrl.startsWith('/socket.io?')) {
    return true;
  }
  if (typeof window !== 'undefined' && window.location?.origin) {
    const origin = window.location.origin;
    if (
      rawUrl.startsWith(`${origin}/api/`) ||
      rawUrl === `${origin}/api` ||
      rawUrl.startsWith(`${origin}/socket.io/`) ||
      rawUrl.startsWith(`${origin}/socket.io?`)
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Installs a transparent `/api/*` and `/socket.io/*` interceptor across
 * `window.fetch`, `XMLHttpRequest`, and `navigator.sendBeacon`.
 */
export function installStaticCdnApiGuard(): void {
  if (guardInstalled || typeof window === 'undefined') {
    return;
  }
  guardInstalled = true;

  // 1. Guard window.fetch
  try {
    if (typeof window.fetch === 'function') {
      const nativeFetch = window.fetch.bind(window);
      const guardedFetch: typeof window.fetch = async (
        input: RequestInfo | URL,
        init?: RequestInit
      ): Promise<Response> => {
        const rawUrl =
          typeof input === 'string'
            ? input
            : input instanceof URL
            ? input.toString()
            : input?.url || '';

        if (!isSameOriginBackendPath(rawUrl)) {
          return nativeFetch(input, init);
        }

        if (expressApiState === 'static-only') {
          return new Response(JSON.stringify({ success: false, staticCdnMode: true }), {
            status: 503,
            statusText: 'Static CDN Mode',
            headers: { 'Content-Type': 'application/json' },
          });
        }

        // If standalone native app or remote static host has a pre-embedded API origin, rewrite relative /api/* URLs
        let targetInput: RequestInfo | URL = input;
        const apiOrigin = getConfiguredApiOrigin();
        if (apiOrigin && rawUrl.startsWith('/')) {
          targetInput = `${apiOrigin}${rawUrl}`;
        }

        const nextHeaders = new Headers(init?.headers || (input instanceof Request ? input.headers : undefined));
        if (!nextHeaders.has('X-SIGRE-Client-Request')) {
          nextHeaders.set('X-SIGRE-Client-Request', 'sigre-quessua-2026');
        }
        const res = await nativeFetch(targetInput, { ...init, headers: nextHeaders });
        if (!checkExpressApiResponse(res)) {
          const contentType = (res.headers.get('content-type') || '').toLowerCase();
          if (!contentType.includes('application/json')) {
            return new Response(JSON.stringify({ success: false, staticCdnMode: true }), {
              status: 503,
              statusText: 'Static CDN Mode',
              headers: { 'Content-Type': 'application/json' },
            });
          }
        }
        return res;
      };

      const descriptor = Object.getOwnPropertyDescriptor(window, 'fetch');
      if (descriptor && descriptor.writable) {
        window.fetch = guardedFetch;
      } else if (!descriptor || descriptor.configurable) {
        Object.defineProperty(window, 'fetch', {
          value: guardedFetch,
          writable: true,
          configurable: true,
        });
      }
    }
  } catch {}

  // 2. Guard XMLHttpRequest (used by socket.io-client polling)
  try {
    if (typeof XMLHttpRequest !== 'undefined') {
      const rawOpen = XMLHttpRequest.prototype.open;
      const rawSend = XMLHttpRequest.prototype.send;

      XMLHttpRequest.prototype.open = function (
        method: string,
        url: string | URL,
        async?: boolean,
        username?: string | null,
        password?: string | null
      ) {
        const urlStr = typeof url === 'string' ? url : url?.toString() || '';
        const isBackend = isSameOriginBackendPath(urlStr);
        (this as any).__sigreBlockedStaticApi = expressApiState === 'static-only' && isBackend;
        const apiOrigin = getConfiguredApiOrigin();
        const rewrittenUrl =
          !(this as any).__sigreBlockedStaticApi && apiOrigin && isBackend && urlStr.startsWith('/')
            ? `${apiOrigin}${urlStr}`
            : url;
        return rawOpen.call(
          this,
          method,
          rewrittenUrl,
          async !== undefined ? async : true,
          username,
          password
        );
      };

      XMLHttpRequest.prototype.send = function (body?: Document | XMLHttpRequestBodyInit | null) {
        if ((this as any).__sigreBlockedStaticApi) {
          setTimeout(() => {
            try {
              this.dispatchEvent(new Event('error'));
            } catch {}
          }, 0);
          return;
        }
        return rawSend.call(this, body);
      };
    }
  } catch {}

  // 3. Guard navigator.sendBeacon
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
      const rawBeacon = navigator.sendBeacon.bind(navigator);
      navigator.sendBeacon = (url: string | URL, data?: BodyInit | null): boolean => {
        const urlStr = typeof url === 'string' ? url : url?.toString() || '';
        if (expressApiState === 'static-only' && isSameOriginBackendPath(urlStr)) {
          return true;
        }
        const apiOrigin = getConfiguredApiOrigin();
        const rewritten = apiOrigin && isSameOriginBackendPath(urlStr) && urlStr.startsWith('/') ? `${apiOrigin}${urlStr}` : url;
        return rawBeacon(rewritten, data);
      };
    }
  } catch {}
}

// Auto-install immediately when module is imported so it is active before any other module's top-level code runs
if (typeof window !== 'undefined') {
  installStaticCdnApiGuard();
}


