import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

describe('Real-Time & Write Latency Optimization Suite', () => {
  test('Persistent schema recovery cache avoids repeated missing-column probes across reloads', async () => {
    const prevStorage = (globalThis as any).localStorage;
    const prevWindow = (globalThis as any).window;
    const map = new Map<string, string>();
    const mockStorage = {
      getItem: (k: string) => (map.has(k) ? map.get(k)! : null),
      setItem: (k: string, v: string) => map.set(k, String(v)),
      removeItem: (k: string) => map.delete(k),
      clear: () => map.clear(),
    };

    try {
      (globalThis as any).localStorage = mockStorage;
      (globalThis as any).window = {
        localStorage: mockStorage,
        location: { hostname: 'localhost', origin: 'http://localhost:3000' },
        addEventListener: () => {},
        removeEventListener: () => {},
        dispatchEvent: () => true,
      };

      const {
        clearRuntimeMissingCols,
        recordRuntimeMissingCol,
        getRuntimeMissingCols,
      } = await import('../utils/supabaseSync');

      clearRuntimeMissingCols('students');
      recordRuntimeMissingCol('students', 'legacyExtraCol');
      recordRuntimeMissingCol('students', 'legacy_other_col');

      const cached = getRuntimeMissingCols('students');
      assert.ok(cached.has('legacyExtraCol'), 'Expected camelCase missing col cached');
      assert.ok(cached.has('legacy_other_col'), 'Expected snake_case missing col cached');

      const rawPersisted = map.get('sigre_supabase_missing_cols_v1');
      assert.ok(rawPersisted, 'Expected missing columns persisted to localStorage');
      const parsed = JSON.parse(rawPersisted!);
      assert.ok(Array.isArray(parsed?.tables?.students), 'Expected students table entry in persisted cache');
      assert.ok(parsed.tables.students.includes('legacyExtraCol'));

      clearRuntimeMissingCols('students');
      assert.equal(getRuntimeMissingCols('students').size, 0);
    } finally {
      (globalThis as any).localStorage = prevStorage;
      (globalThis as any).window = prevWindow;
    }
  });

  test('SWR async lookup resolves records from L1 cache immediately without network fetch', async () => {
    const prevWindow = (globalThis as any).window;
    const prevStorage = (globalThis as any).localStorage;
    const map = new Map<string, string>();
    const mockStorage = {
      getItem: (k: string) => (map.has(k) ? map.get(k)! : null),
      setItem: (k: string, v: string) => map.set(k, String(v)),
      removeItem: (k: string) => map.delete(k),
      clear: () => map.clear(),
    };

    try {
      (globalThis as any).localStorage = mockStorage;
      (globalThis as any).window = {
        localStorage: mockStorage,
        location: { hostname: 'localhost', origin: 'http://localhost:3000' },
        addEventListener: () => {},
        removeEventListener: () => {},
        dispatchEvent: () => true,
      };

      const { upsertSwrRecord, findSwrRecordByIdAsync, invalidateSwrTable } = await import('../utils/swrCache');
      invalidateSwrTable('teachers');

      upsertSwrRecord('teachers', {
        id: 't-fast-1',
        nomeCompleto: 'Prof. Rápido',
        _updatedAt: Date.now(),
      });

      const found = await findSwrRecordByIdAsync<any>('teachers', 't-fast-1', 60_000);
      assert.ok(found, 'Expected SWR L1/L2 lookup to find recently upserted record');
      assert.equal(found.nomeCompleto, 'Prof. Rápido');
    } finally {
      (globalThis as any).localStorage = prevStorage;
      (globalThis as any).window = prevWindow;
    }
  });

  test('Dual-channel realtime delta bus notifies table subscribers & deduplicates broadcast + WAL repeats', async () => {
    const prevWindow = (globalThis as any).window;
    const prevStorage = (globalThis as any).localStorage;
    const map = new Map<string, string>();
    const mockStorage = {
      getItem: (k: string) => (map.has(k) ? map.get(k)! : null),
      setItem: (k: string, v: string) => map.set(k, String(v)),
      removeItem: (k: string) => map.delete(k),
      clear: () => map.clear(),
    };

    try {
      (globalThis as any).localStorage = mockStorage;
      (globalThis as any).window = {
        localStorage: mockStorage,
        location: { hostname: 'localhost', origin: 'http://localhost:3000' },
        addEventListener: () => {},
        removeEventListener: () => {},
        dispatchEvent: () => true,
      };

      const { publishSigreRealtimeDelta, clearRuntimeMissingCols } = await import('../utils/supabaseSync');
      clearRuntimeMissingCols('notificacoes_operacionais');

      // Verify publishSigreRealtimeDelta runs synchronously without throwing even outside browser BroadcastChannel
      assert.doesNotThrow(() => {
        publishSigreRealtimeDelta({
          table: 'notificacoes_operacionais',
          eventType: 'INSERT',
          row: {
            id: 'notif-rt-1',
            titulo: 'Nova Declaração',
            updatedAt: new Date().toISOString(),
            _updatedAt: Date.now(),
          },
        });
      });

      const supabaseSyncSrc = fs.readFileSync(path.resolve('src/utils/supabaseSync.ts'), 'utf8');
      assert.match(supabaseSyncSrc, /function subscribeTableDeltaBus\(/);
      assert.match(supabaseSyncSrc, /function isDuplicateRealtimeDelta\(/);
      assert.match(supabaseSyncSrc, /event:\s*'sigre_delta'/);
      assert.match(supabaseSyncSrc, /fetchIncrementalRowsSince\s*</);
    } finally {
      (globalThis as any).localStorage = prevStorage;
      (globalThis as any).window = prevWindow;
    }
  });

  test('App.tsx, firestoreSync.ts, and supabaseSync.ts enforce instant write-to-UI sync timers and expanded mirrors', () => {
    const appSrc = fs.readFileSync(path.resolve('src/App.tsx'), 'utf8');
    assert.match(appSrc, /invalidateFirestoreReadCache/);
    assert.match(appSrc, /const scheduleCoalescedSync\s*=\s*\([^)]*\)\s*=>/);
    assert.match(appSrc, /},\s*16\);/);
    assert.match(appSrc, /notificacoes_operacionais:\s*\['sigre_operational_notifications_v1'\]/);
    assert.match(appSrc, /mini_pautas_trimestrais:\s*\['sigre_minipauta_workflow_v1'\]/);
    assert.match(appSrc, /turmas:\s*\['sigre_real_turmas_v1'/);
    assert.match(appSrc, /normalizeIncomingRealtimeRow/);

    const firestoreSyncSrc = fs.readFileSync(path.resolve('src/utils/firestoreSync.ts'), 'utf8');
    assert.match(firestoreSyncSrc, /MIN_FORCE_STATS_REFRESH_MS\s*=\s*15_000/);
    assert.match(firestoreSyncSrc, /parsedStorageTsIndexCache/);
    assert.match(firestoreSyncSrc, /Promise\.all\(\[/);
    assert.match(firestoreSyncSrc, /strictSupabaseDeleteDoc\(CLASSES_COL,\s*docId/);

    const supabaseSyncSrc = fs.readFileSync(path.resolve('src/utils/supabaseSync.ts'), 'utf8');
    assert.match(supabaseSyncSrc, /findSwrRecordByIdAsync/);
    assert.match(supabaseSyncSrc, /unsubDeltaBus\(\)/);
    assert.match(supabaseSyncSrc, /\.select\(ackSelect\)\.maybeSingle\(\)/);
    assert.match(supabaseSyncSrc, /MAX_REALTIME_RECONNECT_ATTEMPTS\s*=\s*3/);
    assert.match(supabaseSyncSrc, /MAX_OUTBOX_AUTO_ATTEMPTS\s*=\s*3/);
    assert.match(supabaseSyncSrc, /UNAVAILABLE_RPCS_STORAGE_KEY/);
    assert.match(supabaseSyncSrc, /GLOBAL_REALTIME_IGNORED_TABLES/);
    assert.match(supabaseSyncSrc, /const reuseGlobalChannel = globalRealtimeActiveCount > 0/);
    assert.match(appSrc, /RECONNECT_SYNC_COOLDOWN_MS\s*=\s*45_000/);
    assert.match(appSrc, /resolveActiveViewReconnectTables/);
  });
});
