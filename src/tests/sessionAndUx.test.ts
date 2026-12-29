import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  SESSION_IDLE_LIMIT_MS,
  SESSION_LAST_ACTIVE_KEY,
  SESSION_PERSISTENT_FLAG_KEY,
  SESSION_VIEW_KEY,
  clearPersistentSession,
  isPersistentSessionValid,
  isSessionExpiredByIdle,
  persistLoginSession,
  persistSessionView,
  readRestoredSessionView,
  touchPersistentSession,
} from '../utils/sessionMemory.js';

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

test('session memory keeps login active within 2 hours and expires at 2 hours or more', () => {
  const origLocal = globalThis.localStorage;
  const origSession = globalThis.sessionStorage;

  const ls = createMemoryStorage();
  const ss = createMemoryStorage();
  Object.defineProperty(globalThis, 'localStorage', { value: ls, configurable: true });
  Object.defineProperty(globalThis, 'sessionStorage', { value: ss, configurable: true });

  try {
    assert.equal(SESSION_IDLE_LIMIT_MS, 2 * 60 * 60 * 1000);

    const t0 = 1_700_000_000_000;
    const serializedUser = JSON.stringify({ id: 'u-1', role: 'diretor', email: 'd@sigre.ao' });
    persistLoginSession(serializedUser, 'diretor', t0);
    persistSessionView('director-classes');

    // Simula fecho e reabertura do APK/EXE/browser (sessionStorage limpo)
    ss.clear();

    // 3 minutos depois: deve manter sessão sem pedir login
    const t3min = t0 + 3 * 60 * 1000;
    assert.equal(isPersistentSessionValid(t3min), true);
    assert.equal(isSessionExpiredByIdle(t3min), false);
    assert.equal(ss.getItem('ucore_session_active'), 'true');
    assert.equal(readRestoredSessionView(), 'director-classes');

    // 1h59m59s depois: ainda válido
    ss.clear();
    const tAlmost2h = t0 + SESSION_IDLE_LIMIT_MS - 1000;
    assert.equal(isPersistentSessionValid(tAlmost2h), true);
    assert.equal(isSessionExpiredByIdle(tAlmost2h), false);

    // Renova actividade
    touchPersistentSession(tAlmost2h);
    assert.equal(isPersistentSessionValid(tAlmost2h + 5 * 60 * 1000), true);

    // Exactamente 2 horas de inactividade após o último registo: deve expirar
    const tExact2h = tAlmost2h + SESSION_IDLE_LIMIT_MS;
    ss.clear();
    assert.equal(isPersistentSessionValid(tExact2h), false);
    assert.equal(isSessionExpiredByIdle(tExact2h), true);

    // 3 horas depois: também expirado
    assert.equal(isPersistentSessionValid(tAlmost2h + 3 * 60 * 60 * 1000), false);

    // Limpeza total ao terminar sessão
    clearPersistentSession();
    assert.equal(ls.getItem('ucore_active_user'), null);
    assert.equal(ls.getItem(SESSION_PERSISTENT_FLAG_KEY), null);
    assert.equal(ls.getItem(SESSION_LAST_ACTIVE_KEY), null);
    assert.equal(ls.getItem(SESSION_VIEW_KEY), null);
    assert.equal(ss.getItem('ucore_session_active'), null);
    assert.equal(isPersistentSessionValid(t0 + 1000), false);
  } finally {
    Object.defineProperty(globalThis, 'localStorage', { value: origLocal, configurable: true });
    Object.defineProperty(globalThis, 'sessionStorage', { value: origSession, configurable: true });
  }
});

test('PullToRefresh supports desktop drag-to-refresh in EXE mode and App wires session memory', () => {
  const ptr = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/mobile-native/PullToRefresh.tsx'),
    'utf-8'
  );
  assert.match(ptr, /allowDesktopDrag/);
  assert.match(ptr, /mousedown/);
  assert.match(ptr, /mousemove/);
  assert.match(ptr, /mouseup/);
  assert.match(ptr, /isScrollableAncestorScrolled/);
  assert.match(ptr, /\$\{allowDesktopDrag \? '' : 'md:hidden '\}/);

  const app = fs.readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf-8');
  assert.match(app, /from '\.\/utils\/sessionMemory'/);
  assert.match(app, /isPersistentSessionValid\(\)/);
  assert.match(app, /isSessionExpiredByIdle\(\)/);
  assert.match(app, /persistLoginSession\(/);
  assert.match(app, /clearPersistentSession\(\)/);
  assert.match(app, /allowDesktopDrag=\{appEnv\.platformType === 'exe' \|\| appEnv\.isNativeAppShell\}/);
});

test('INIDE folder redesign uses calm neutral SIGRE palette without loud red back wall', () => {
  const css = fs.readFileSync(path.resolve(process.cwd(), 'src/index.css'), 'utf-8');
  const startIdx = css.indexOf('.sigre-folder-card');
  assert.ok(startIdx > -1);
  const block = css.slice(startIdx);
  assert.match(block, /max-width:\s*196px/);
  assert.match(block, /max-width:\s*174px/);
  assert.doesNotMatch(block, /skewX\(/);
  assert.match(block, /#EAEAEF/);
  assert.match(block, /#F2F2F7/);
  assert.match(block, /\.sigre-folder-flap::before/);
  assert.doesNotMatch(block, /#df3e30/);
});
