import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  applyLocalWriteShieldToList,
  clearOptimisticLocalWrite,
  clearRecentLocalWritesForTests,
  isRecentlyLocallyDeleted,
  registerOptimisticLocalWrite,
} from '../utils/supabaseSync';
import { setActiveCacheUid, onCacheUidChange } from '../utils/cacheScope';
import { setSigreInMemorySession, clearSigreInMemorySession } from '../utils/sigreSession';
import { pruneOversizedLocalStorageKeys } from '../utils/runtimeRecovery';
import {
  mergeDeclaracaoServicoCloudSnapshot,
  saveDeclaracaoServicoRecord,
} from '../utils/declaracaoServicoStorage';
import {
  mergeGuiaFeriasCloudSnapshot,
  saveGuiaFeriasRecord,
} from '../utils/guiaFeriasStorage';

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
}

function installBrowserMocks() {
  const listeners = new Map<string, Set<(ev: any) => void>>();
  const dispatched: Array<{ type: string; detail: any }> = [];
  const ls = createMemoryStorage();
  const ss = createMemoryStorage();

  const mockWindow: any = {
    localStorage: ls,
    sessionStorage: ss,
    location: { origin: 'http://localhost:3000', href: 'http://localhost:3000/', pathname: '/', search: '', hash: '' },
    addEventListener(type: string, cb: (ev: any) => void) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)!.add(cb);
    },
    removeEventListener(type: string, cb: (ev: any) => void) {
      listeners.get(type)?.delete(cb);
    },
    dispatchEvent(ev: any) {
      const type = String(ev?.type || '');
      dispatched.push({ type, detail: ev?.detail });
      listeners.get(type)?.forEach((cb) => cb(ev));
      return true;
    },
  };

  class MockCustomEvent {
    type: string;
    detail: any;
    constructor(type: string, init?: { detail?: any }) {
      this.type = type;
      this.detail = init?.detail;
    }
  }

  const prevWindow = (globalThis as any).window;
  const prevLocalStorage = (globalThis as any).localStorage;
  const prevSessionStorage = (globalThis as any).sessionStorage;
  const prevCustomEvent = (globalThis as any).CustomEvent;

  (globalThis as any).window = mockWindow;
  (globalThis as any).localStorage = ls;
  (globalThis as any).sessionStorage = ss;
  (globalThis as any).CustomEvent = MockCustomEvent;

  return {
    ls,
    ss,
    dispatched,
    restore() {
      (globalThis as any).window = prevWindow;
      (globalThis as any).localStorage = prevLocalStorage;
      (globalThis as any).sessionStorage = prevSessionStorage;
      (globalThis as any).CustomEvent = prevCustomEvent;
    },
  };
}

describe('Anti-Oscillation & Persistence Stability', () => {
  let env: ReturnType<typeof installBrowserMocks>;

  beforeEach(() => {
    env = installBrowserMocks();
    clearRecentLocalWritesForTests();
    setActiveCacheUid('user-director-1');
  });

  afterEach(() => {
    clearRecentLocalWritesForTests();
    env.restore();
  });

  it('Optimistic local-write shield preserves freshly registered records against stale pulls', () => {
    const now = Date.now();
    const freshStudent = {
      id: 'stu-new-01',
      name: 'Ana Paula Manuel',
      updated_at: new Date(now).toISOString(),
      _updatedAt: now,
    };

    registerOptimisticLocalWrite('students', freshStudent);

    // Stale pull returns only older records without stu-new-01
    const staleCloud = [
      { id: 'stu-old-01', name: 'Carlos Bento', updated_at: new Date(now - 60_000).toISOString() },
    ];
    const shielded = applyLocalWriteShieldToList('students', staleCloud);

    assert.equal(shielded.length, 2);
    assert.equal(shielded[0].id, 'stu-new-01');
    assert.equal(shielded[0].name, 'Ana Paula Manuel');
  });

  it('Optimistic local-write shield prevents stale cloud snapshots from reverting newer local edits, but accepts newer remote updates', () => {
    const now = Date.now();
    registerOptimisticLocalWrite('teachers', {
      id: 'prof-77',
      name: 'Mateus Lima (Editado)',
      updated_at: new Date(now).toISOString(),
      _updatedAt: now,
    });

    // Older cloud snapshot should NOT revert the local edit
    const olderPull = [
      {
        id: 'prof-77',
        name: 'Mateus Lima (Antigo)',
        updated_at: new Date(now - 30_000).toISOString(),
      },
    ];
    const afterOlderPull = applyLocalWriteShieldToList('teachers', olderPull);
    assert.equal(afterOlderPull.length, 1);
    assert.equal(afterOlderPull[0].name, 'Mateus Lima (Editado)');

    // Genuinely newer remote update SHOULD win
    const newerPull = [
      {
        id: 'prof-77',
        name: 'Mateus Lima (Remoto Mais Recente)',
        updated_at: new Date(now + 10_000).toISOString(),
      },
    ];
    const afterNewerPull = applyLocalWriteShieldToList('teachers', newerPull);
    assert.equal(afterNewerPull.length, 1);
    assert.equal(afterNewerPull[0].name, 'Mateus Lima (Remoto Mais Recente)');
  });

  it('clearOptimisticLocalWrite suppresses deleted records even if stale pulls still include them', () => {
    registerOptimisticLocalWrite('students', { id: 'stu-del-1', name: 'Registo Temporário' });
    clearOptimisticLocalWrite('students', 'stu-del-1');

    assert.equal(isRecentlyLocallyDeleted('students', 'stu-del-1'), true);
    const shielded = applyLocalWriteShieldToList('students', [
      { id: 'stu-del-1', name: 'Registo Temporário' },
      { id: 'stu-keep-2', name: 'Registo Válido' },
    ]);
    assert.deepEqual(
      shielded.map((r) => r.id),
      ['stu-keep-2']
    );
  });

  it('Optimistic local-write shield is strictly isolated per user UID', () => {
    setActiveCacheUid('uid-alpha');
    registerOptimisticLocalWrite('students', { id: 'stu-alpha', name: 'Aluno Alpha' });

    setActiveCacheUid('uid-beta');
    const betaList = applyLocalWriteShieldToList('students', []);
    assert.equal(betaList.length, 0);
  });

  it('setActiveCacheUid does not trigger redundant cache wipes when called with the same UID', () => {
    setActiveCacheUid('uid-stable-1');
    let changeCount = 0;
    const unsub = onCacheUidChange(() => {
      changeCount += 1;
    });
    try {
      setActiveCacheUid('uid-stable-1');
      setActiveCacheUid('uid-stable-1');
      assert.equal(changeCount, 0);

      setActiveCacheUid('uid-stable-2');
      assert.equal(changeCount, 1);
    } finally {
      unsub();
    }
  });

  it('setSigreInMemorySession suppresses duplicate sigre-auth-session-ready events on silent token renewal for the same user', () => {
    clearSigreInMemorySession();
    env.dispatched.length = 0;

    // 1. Initial login -> MUST dispatch
    setSigreInMemorySession('tok-1', {
      uid: 'u-100',
      email: 'dir@sigre.ao',
      role: 'diretor',
      status: 'ativo',
      isDme: false,
      isMasterAdmin: false,
      hasProfile: true,
    });
    const firstReadyCount = env.dispatched.filter((e) => e.type === 'sigre-auth-session-ready').length;
    assert.equal(firstReadyCount, 1);

    // 2. Silent renewal for same UID -> MUST NOT re-dispatch (prevents tearing down live subscriptions)
    setSigreInMemorySession('tok-2-renewed', {
      uid: 'u-100',
      email: 'dir@sigre.ao',
      role: 'diretor',
      status: 'ativo',
      isDme: false,
      isMasterAdmin: false,
      hasProfile: true,
    });
    const afterRenewalCount = env.dispatched.filter((e) => e.type === 'sigre-auth-session-ready').length;
    assert.equal(afterRenewalCount, 1);

    // 3. Account switch to a different UID -> MUST dispatch
    setSigreInMemorySession('tok-3-other', {
      uid: 'u-200',
      email: 'admin@sigre.ao',
      role: 'admin',
      status: 'ativo',
      isDme: true,
      isMasterAdmin: true,
      hasProfile: true,
    });
    const afterSwitchCount = env.dispatched.filter((e) => e.type === 'sigre-auth-session-ready').length;
    assert.equal(afterSwitchCount, 2);
  });

  it('pruneOversizedLocalStorageKeys protects critical SIGRE collections while removing oversized non-protected junk', () => {
    const hugePayload = 'x'.repeat(2_600_000);
    env.ls.setItem('ucore_registered_students_v2', hugePayload);
    env.ls.setItem('ucore_director_students', hugePayload);
    env.ls.setItem('sigre_cadastramento_efectividade_v2', hugePayload);
    env.ls.setItem('sigre_declaracao_servico_v1', hugePayload);
    env.ls.setItem('sigre_temp_unprotected_blob', hugePayload);

    pruneOversizedLocalStorageKeys();

    assert.ok(env.ls.getItem('ucore_registered_students_v2') !== null);
    assert.ok(env.ls.getItem('ucore_director_students') !== null);
    assert.ok(env.ls.getItem('sigre_cadastramento_efectividade_v2') !== null);
    assert.ok(env.ls.getItem('sigre_declaracao_servico_v1') !== null);
    assert.equal(env.ls.getItem('sigre_temp_unprotected_blob'), null);
  });

  it('mergeDeclaracaoServicoCloudSnapshot & mergeGuiaFeriasCloudSnapshot preserve newer local edits over older snapshots', () => {
    const savedDecl = saveDeclaracaoServicoRecord({
      tratamento: 'Senhor',
      nome: 'João Pedro Editado',
      nascimento: '1988-05-10',
      naturalidade: 'Quêssua',
      provNat: 'Malanje',
      pai: 'Pedro',
      mae: 'Maria',
      bi: '004123456MA041',
      biData: '2020-01-10',
      profissao: 'Docente',
      grau: '10.º Grau',
      categoria: 'P.E.P.E.S.',
      agente: '123456',
      municipio: 'Quêssua',
      escola: 'Escola Primária n.º 203',
      banco: 'BAI',
      bancoOutro: '',
      bancoNome: 'BAI',
      conta: '000123456789',
      salario: '250.000,00',
      salarioKz: 250000,
      extenso: 'Duzentos e cinquenta mil kwanzas',
      finalidade: 'Crédito',
      provEmissao: 'Malanje',
      municipioAdm: 'Quêssua',
      direccao: 'Educação',
      localEmissao: 'Quêssua',
      dataEmissao: '2026-09-01',
      director: 'Director Municipal',
    });
    assert.equal(savedDecl.success, true);
    assert.ok(savedDecl.record);

    const staleDeclSnap = [
      {
        ...savedDecl.record!,
        nome: 'João Pedro Versão Antiga',
        updatedAt: new Date(Date.now() - 120_000).toISOString(),
        _updatedAt: Date.now() - 120_000,
      },
    ];
    const mergedDecl = mergeDeclaracaoServicoCloudSnapshot(staleDeclSnap);
    assert.equal(mergedDecl.length, 1);
    assert.equal(mergedDecl[0].nome, 'João Pedro Editado');

    const savedGuia = saveGuiaFeriasRecord({
      ng: '045',
      ang: '2026',
      trat: 'o Senhor',
      agente: '998877',
      nome: 'Manuel Correia Editado',
      cat: 'P.E.P.E.S.',
      grau: '11º Grau',
      funcao: 'Docente',
      tipoesc: 'Escola Primária',
      nesc: '203',
      local: 'Quêssua',
      tipolic: 'Licença Disciplinar (férias)',
      ano: '2026',
      dias: 30,
      ini: '2026-10-01',
      fim: '2026-11-12',
      lemi: 'Quêssua',
      demi: '2026-09-20',
      dir: 'Director Municipal',
      prov: 'Malanje',
      mun: 'Quêssua',
    });
    const staleGuiaSnap = [
      {
        ...savedGuia.record,
        nome: 'Manuel Correia Antigo',
        updatedAt: new Date(Date.now() - 120_000).toISOString(),
        _updatedAt: Date.now() - 120_000,
      },
    ];
    const mergedGuia = mergeGuiaFeriasCloudSnapshot(staleGuiaSnap);
    assert.equal(mergedGuia.length, 1);
    assert.equal(mergedGuia[0].nome, 'Manuel Correia Editado');
  });

  it('Structural guards remain intact across App.tsx, supabaseSync.ts, and firestoreSync.ts', () => {
    const root = path.resolve(process.cwd());
    const appTsx = fs.readFileSync(path.join(root, 'src/App.tsx'), 'utf8');
    const supabaseSyncTs = fs.readFileSync(path.join(root, 'src/utils/supabaseSync.ts'), 'utf8');
    const firestoreSyncTs = fs.readFileSync(path.join(root, 'src/utils/firestoreSync.ts'), 'utf8');

    assert.ok(appTsx.includes('startSigreSessionKeepAlive()'));
    assert.ok(appTsx.includes('lastAuthReinitUidRef'));
    assert.ok(appTsx.includes('setAdminStudents((prev) => (prev.length === 0 ? parsed : prev))'));

    assert.ok(supabaseSyncTs.includes('export function registerOptimisticLocalWrite'));
    assert.ok(supabaseSyncTs.includes('export function applyLocalWriteShieldToList'));
    assert.ok(supabaseSyncTs.includes('ZERO-WIPE GUARD'));

    assert.ok(firestoreSyncTs.includes('Nunca gravar recibo de 0 registos'));
    assert.equal(
      firestoreSyncTs.includes('(!isSupabaseConfigured() || isRecentlySyncedLocally)'),
      false
    );
  });
});
