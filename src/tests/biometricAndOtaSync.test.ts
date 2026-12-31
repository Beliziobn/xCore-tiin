import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  configureSupabaseRuntime,
  getSupabaseAnonKey,
  getSupabaseClient,
  getSupabaseUrl,
  isSupabaseConfigured,
} from '../supabase';
import {
  canTriggerOtaReload,
  checkForLivePortalUpdate,
  markOtaReloadTriggered,
  OTA_ACTIVE_BUILD_ID_KEY,
} from '../utils/nativeLiveUpdater';
import {
  getAvailableBiometricTypes,
  getBiometricCapabilities,
  parseNativeBiometricCapabilities,
} from '../utils/biometricAuth';

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.has(key) ? map.get(key)! : null;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, String(value));
    },
  };
}

describe('Dynamic Supabase Hydration, Live Portal OTA Sync, and Android Face ID Fix', () => {
  test('configureSupabaseRuntime connects Supabase dynamically without build-time env vars', () => {
    const origWindow = (globalThis as any).window;
    const origStorage = (globalThis as any).localStorage;
    const ls = createMemoryStorage();
    const dispatched: string[] = [];

    (globalThis as any).localStorage = ls;
    (globalThis as any).window = {
      localStorage: ls,
      dispatchEvent: (ev: Event) => {
        dispatched.push(ev.type);
        return true;
      },
    };

    try {
      const configured = configureSupabaseRuntime({
        url: 'https://demo-project-quessua.supabase.co/',
        anonKey: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.demo.anon',
      });
      assert.equal(configured, true);
      assert.equal(getSupabaseUrl(), 'https://demo-project-quessua.supabase.co');
      assert.equal(getSupabaseAnonKey(), 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.demo.anon');
      assert.equal(isSupabaseConfigured(), true);
      assert.ok(getSupabaseClient());
      assert.equal(dispatched.includes('sigre-supabase-ready'), true);
    } finally {
      if (origWindow === undefined) {
        delete (globalThis as any).window;
      } else {
        (globalThis as any).window = origWindow;
      }
      if (origStorage === undefined) {
        delete (globalThis as any).localStorage;
      } else {
        (globalThis as any).localStorage = origStorage;
      }
    }
  });

  test('supabase.ts module evaluation does not throw TDZ ReferenceError when credentials are present at load time', async () => {
    const origWindow = (globalThis as any).window;
    const origStorage = (globalThis as any).localStorage;
    const ls = createMemoryStorage();
    (globalThis as any).localStorage = ls;
    (globalThis as any).window = {
      localStorage: ls,
      __SIGRE_SUPABASE_URL__: 'https://preloaded-tdz-check.supabase.co',
      __SIGRE_SUPABASE_ANON_KEY__: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.tdz.anon',
    };

    try {
      const mod = await import(`../supabase.ts?tdzCheck=${Date.now()}`);
      assert.ok(mod.supabase);
      assert.ok(mod.getSupabaseClient());
    } finally {
      if (origWindow === undefined) {
        delete (globalThis as any).window;
      } else {
        (globalThis as any).window = origWindow;
      }
      if (origStorage === undefined) {
        delete (globalThis as any).localStorage;
      } else {
        (globalThis as any).localStorage = origStorage;
      }
    }
  });

  test('checkForLivePortalUpdate detects build changes, hydrates Supabase, and respects reload cooldown', async () => {
    const origWindow = (globalThis as any).window;
    const origFetch = globalThis.fetch;
    const ls = createMemoryStorage();
    const ss = createMemoryStorage();
    ls.setItem(OTA_ACTIVE_BUILD_ID_KEY, 'build-old-001');

    let reloadCount = 0;
    const events: string[] = [];

    (globalThis as any).window = {
      localStorage: ls,
      sessionStorage: ss,
      location: {
        origin: 'https://sigredmedoquessua.com',
        hostname: 'sigredmedoquessua.com',
        protocol: 'https:',
        reload: () => {
          reloadCount += 1;
        },
      },
      dispatchEvent: (ev: Event) => {
        events.push(ev.type);
        return true;
      },
    };

    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({
          ok: true,
          version: '2.4.1',
          buildId: 'build-new-002',
          supabaseUrl: 'https://ota-hydrated.supabase.co',
          supabaseAnonKey: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.ota.anon',
        }),
        {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }
      )) as typeof fetch;

    try {
      assert.equal(canTriggerOtaReload(100_000), true);
      markOtaReloadTriggered(100_000);
      assert.equal(canTriggerOtaReload(105_000), false);
      assert.equal(canTriggerOtaReload(125_000), true);

      // Clear cooldown so checkForLivePortalUpdate can test reload path once
      ss.clear();

      const result = await checkForLivePortalUpdate({ reloadIfChanged: false });
      assert.equal(result.updated, true);
      assert.equal(result.manifest?.buildId, 'build-new-002');
      assert.equal(events.includes('sigre-ota-update-detected'), true);
      assert.equal(getSupabaseUrl(), 'https://ota-hydrated.supabase.co');
      assert.equal(reloadCount, 0);
    } finally {
      globalThis.fetch = origFetch;
      if (origWindow === undefined) {
        delete (globalThis as any).window;
      } else {
        (globalThis as any).window = origWindow;
      }
    }
  });

  test('biometricAuth separates Face ID weak/WebAuthn support and handles legacy APK Face ID fallback', async () => {
    const newApkCaps = parseNativeBiometricCapabilities(
      JSON.stringify({
        supported: true,
        hasFingerprint: true,
        hasFace: true,
        mode: 'both',
        isEnrolled: true,
        strongAvailable: true,
        weakAvailable: true,
        status: 'ready',
      })
    );
    assert.ok(newApkCaps);
    assert.equal(newApkCaps.legacyNativeFaceFallback, false);
    assert.equal(newApkCaps.weakAvailable, true);
    assert.deepEqual(getAvailableBiometricTypes(newApkCaps), ['fingerprint', 'face']);

    // Simulate an already-installed legacy APK bridge (missing weakAvailable & reporting hasFace: false)
    // alongside WebAuthn platform authenticator availability via OTA.
    const origWindow = (globalThis as any).window;
    (globalThis as any).window = {
      SigreNative: {
        getBiometricCapabilities: () =>
          JSON.stringify({
            supported: true,
            hasFingerprint: true,
            hasFace: false,
            mode: 'fingerprint',
            isEnrolled: true,
            strongAvailable: true,
            status: 'ready',
          }),
        enrollBiometric: () => {},
        authenticateBiometric: () => {},
      },
      PublicKeyCredential: {
        isUserVerifyingPlatformAuthenticatorAvailable: async () => true,
      },
    };

    try {
      const resolved = await getBiometricCapabilities();
      assert.equal(resolved.legacyNativeFaceFallback, true);
      assert.equal(resolved.hasFingerprint, true);
      assert.equal(resolved.hasFace, true);
      assert.equal(resolved.mode, 'both');
    } finally {
      if (origWindow === undefined) {
        delete (globalThis as any).window;
      } else {
        (globalThis as any).window = origWindow;
      }
    }
  });

  test('Native Android, Windows Electron, and Windows Go wrappers wire live portal OTA and Android BIOMETRIC_WEAK Face ID', () => {
    const serverSrc = fs.readFileSync(path.resolve('server.ts'), 'utf8');
    assert.match(serverSrc, /app\.get\("\/version\.json"/);
    assert.match(serverSrc, /app\.get\("\/api\/runtime-config"/);
    assert.match(serverSrc, /service_role/);

    const winMain = fs.readFileSync(path.resolve('apps/windows-exe/main.js'), 'utf8');
    assert.match(winMain, /https:\/\/sigredmedoquessua\.com/);
    assert.match(winMain, /loadBestAvailableEntry/);

    const winGo = fs.readFileSync(path.resolve('apps/windows-go/main.go'), 'utf8');
    assert.match(winGo, /https:\/\/sigredmedoquessua\.com/);
    assert.match(winGo, /resolveStartupPortalURL/);

    const ktSrc = fs.readFileSync(
      path.resolve('apps/android-apk/app/src/main/java/com/sigre/quessua/MainActivity.kt'),
      'utf8'
    );
    assert.match(ktSrc, /https:\/\/sigredmedoquessua\.com/);
    assert.match(ktSrc, /probeLivePortalAndLoad/);
    assert.match(ktSrc, /BIOMETRIC_WEAK/);
    assert.match(ktSrc, /weakAvailable/);

    const javaSrc = fs.readFileSync(
      path.resolve('apps/android-apk/direct-build/src/com/sigre/quessua/MainActivity.java'),
      'utf8'
    );
    assert.match(javaSrc, /sigredmedoquessua\.com/);
    assert.match(javaSrc, /probeLivePortalAndLoad/);
    assert.match(javaSrc, /BIOMETRIC_WEAK/);
    assert.match(javaSrc, /weakAvailable/);
    assert.match(javaSrc, /isLivePortalHost/);
    assert.match(javaSrc, /promoteToLivePortal/);

    assert.match(winMain, /sigre:promote-live/);
    assert.match(winMain, /3500/);
    assert.match(winGo, /promoteLivePortal/);
    assert.match(winGo, /3500 \* time\.Millisecond/);
    assert.match(ktSrc, /promoteToLivePortal/);
    assert.match(ktSrc, /3500/);
  });

  test('Standalone offline bundle promotes back to live portal once online and only when outbox is clean', async () => {
    const origWindow = (globalThis as any).window;
    const origFetch = globalThis.fetch;
    const ls = createMemoryStorage();
    const ss = createMemoryStorage();
    let promotedCalls = 0;

    (globalThis as any).window = {
      localStorage: ls,
      sessionStorage: ss,
      __SIGRE_NATIVE__: 'android',
      __SIGRE_STANDALONE_PLATFORM__: 'apk',
      SigreNative: {
        promoteToLivePortal: () => {
          promotedCalls += 1;
        },
      },
      location: {
        origin: 'https://appassets.androidplatform.net',
        hostname: 'appassets.androidplatform.net',
        protocol: 'https:',
        reload: () => {},
        replace: () => {},
      },
      dispatchEvent: () => true,
    };

    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({
          ok: true,
          version: '2.4.1',
          buildId: 'build-live-003',
          liveOrigin: 'https://sigredmedoquessua.com',
          supabaseUrl: 'https://ota-hydrated.supabase.co',
          supabaseAnonKey: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.ota.anon',
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )) as typeof fetch;

    try {
      // 1. With pending outbox items, promotion must wait so local edits flush before switching origin
      ls.setItem('sigre_pending_outbox', JSON.stringify([{ id: 'op1', failed: false }]));
      const blocked = await checkForLivePortalUpdate({ reloadIfChanged: true });
      assert.equal(blocked.updated, false);
      assert.equal(promotedCalls, 0);

      // 2. Once outbox is clean, promotion invokes native bridge
      ls.removeItem('sigre_pending_outbox');
      ss.clear();
      const promoted = await checkForLivePortalUpdate({ reloadIfChanged: true });
      assert.equal(promoted.updated, true);
      await new Promise((r) => setTimeout(r, 240));
      assert.equal(promotedCalls, 1);
    } finally {
      globalThis.fetch = origFetch;
      if (origWindow === undefined) {
        delete (globalThis as any).window;
      } else {
        (globalThis as any).window = origWindow;
      }
    }
  });

  test('Supabase runtime hydration, outbox, dirty buffer, and realtime sync all wire sigre-network-reconnected and sigre-supabase-ready', () => {
    const supaSrc = fs.readFileSync(path.resolve('src/supabase.ts'), 'utf8');
    assert.match(supaSrc, /attachSupabaseNetworkHydration/);
    assert.match(supaSrc, /sigre-network-reconnected/);

    const dirtySrc = fs.readFileSync(path.resolve('src/services/localWriteBehindStore.ts'), 'utf8');
    assert.match(dirtySrc, /sigre-network-reconnected/);
    assert.match(dirtySrc, /sigre-supabase-ready/);
    assert.match(dirtySrc, /getPendingDirtyCount/);

    const syncSrc = fs.readFileSync(path.resolve('src/utils/supabaseSync.ts'), 'utf8');
    assert.match(syncSrc, /sigre-network-reconnected/);
    assert.match(syncSrc, /sigre-supabase-ready/);

    const updaterSrc = fs.readFileSync(path.resolve('src/utils/nativeLiveUpdater.ts'), 'utf8');
    assert.match(updaterSrc, /sigre-network-reconnected/);
    assert.match(updaterSrc, /hydrateSupabaseRuntimeConfig/);
  });
});
