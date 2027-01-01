import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { getStoredTeachers } from '../utils/teacherStorage';

const readText = (relPath: string) => fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');

function createMemoryLocalStorage(): Storage {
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

describe('Cross-platform color unification (Web, EXE, APK)', () => {
  it('src/index.css uses unified --sigre-bg (#F3F5F8) and --sigre-accent (#E05A4F) tokens across Web, EXE, and APK without forced :is() color overrides', () => {
    const css = readText('src/index.css');
    assert.match(css, /--sigre-bg:\s*#F3F5F8;/);
    assert.match(css, /--sigre-accent:\s*#E05A4F;/);
    assert.match(css, /--surface-page:\s*var\(--sigre-bg\);/);
    assert.match(css, /--brand-accent:\s*var\(--sigre-accent\);/);
    assert.match(css, /html\.sigre-web-site,\s*html\.sigre-native-app\s*\{/);
    assert.doesNotMatch(
      css,
      /\.bg-\\\[#E05A4F\\\]\s*\{\s*background-color:\s*#f75142/i,
      'Forced :is(...) color overrides must not exist in src/index.css'
    );
    assert.doesNotMatch(
      css,
      /html\.sigre-native-app\s*\{\s*--surface-page:\s*#FFFFFF;/i,
      'Native app shell must not override --surface-page back to #FFFFFF'
    );
    assert.doesNotMatch(
      css,
      /html\.sigre-native-app\s+#main-content\s*\{\s*background-color:\s*#FFFFFF;/i,
      'Native app shell #main-content must not force #FFFFFF'
    );
    assert.match(css, /#mobile-floating-bottom-bar\s*\{\s*max-width:\s*100vw;/);
    assert.match(css, /#main-content\s*\{\s*padding-bottom:\s*calc\(88px \+ env\(safe-area-inset-bottom, 0px\)\);/);
  });

  it('index.html, manifest.json, Android APK XML, and Electron EXE use #F2F2F7 and #f75142', () => {
    const html = readText('index.html');
    assert.match(html, /name="theme-color"\s+content="#F2F2F7"/);

    const manifest = JSON.parse(readText('public/manifest.json'));
    assert.equal(manifest.background_color, '#F2F2F7');
    assert.equal(manifest.theme_color, '#F2F2F7');

    const colorsXml = readText('apps/android-apk/app/src/main/res/values/colors.xml');
    assert.match(colorsXml, /<color name="sigre_page_bg">#F2F2F7<\/color>/);
    assert.match(colorsXml, /<color name="sigre_coral">#F75142<\/color>/i);

    const stylesXml = readText('apps/android-apk/app/src/main/res/values/styles.xml');
    assert.match(stylesXml, /android:windowBackground">@color\/sigre_page_bg/);
    assert.match(stylesXml, /android:statusBarColor">@color\/sigre_page_bg/);

    const directStylesXml = readText('apps/android-apk/direct-build/styles.xml');
    assert.match(directStylesXml, /android:windowBackground">@color\/sigre_page_bg/);

    const activityMain = readText('apps/android-apk/app/src/main/res/layout/activity_main.xml');
    assert.match(activityMain, /android:id="@\+id\/rootContainer"[\s\S]*?@color\/sigre_page_bg/);

    const apkOffline = readText('apps/android-apk/direct-build/offline.html');
    assert.match(apkOffline, /background:\s*#F2F2F7/i);
    assert.match(apkOffline, /background:\s*#f75142/i);

    const electronMain = readText('apps/windows-exe/main.js');
    assert.match(electronMain, /backgroundColor:\s*'#F2F2F7'/);
    assert.doesNotMatch(electronMain, /backgroundColor:\s*'#FFFFFF'/i);

    const electronSplash = readText('apps/windows-exe/splash.html');
    assert.match(electronSplash, /background:\s*#F2F2F7/i);

    const electronOffline = readText('apps/windows-exe/offline.html');
    assert.match(electronOffline, /background:\s*#F2F2F7/i);

    const goMain = readText('apps/windows-go/main.go');
    assert.match(goMain, /\/\/go:embed all:app/);
    assert.match(goMain, /FFE05A4F/);
  });

  it('Navbar mobile top app bar uses unified institutional accent var(--sigre-accent) across Web, EXE, and APK', () => {
    const navbar = readText('src/components/Navbar.tsx');
    assert.match(navbar, /id="mobile-top-app-bar"[\s\S]*?bg-\[var\(--sigre-accent\)\] text-white/);
    assert.doesNotMatch(navbar, /id="mobile-top-app-bar"[\s\S]{0,260}isNativeMobileBar/);
  });
});

describe('Cross-device unified data & counts', () => {
  it('firestoreSync removes 100/120/150/200/250 truncation caps on canonical collections', () => {
    const fsSync = readText('src/utils/firestoreSync.ts');
    assert.match(fsSync, /fetchDirectorsFromFirestore[\s\S]{0,220}Math\.min\(Math\.max\(limitCount,\s*20\),\s*2000\)/);
    assert.match(fsSync, /subscribeToDirectors[\s\S]{0,220}fetchAll:\s*true/);
    assert.match(fsSync, /subscribeToUsers[\s\S]{0,240}fetchAll:\s*true/);
    assert.match(fsSync, /subscribeToApplications[\s\S]{0,260}fetchAll:\s*true/);
    assert.match(fsSync, /subscribeToTeachers[\s\S]{0,560}fetchAll:\s*!hasExplicitLimit/);
    assert.match(fsSync, /subscribeToStudents[\s\S]{0,560}fetchAll:\s*!hasExplicitLimit/);
  });

  it('supabaseSync does not emit truncated 80-item first chunks in subscribe', () => {
    const supaSync = readText('src/utils/supabaseSync.ts');
    assert.match(supaSync, /const shouldFetchAll = Boolean\(options\?\.fetchAll\) \|\| !options\?\.limitCount;/);
    assert.doesNotMatch(supaSync, /firstChunkSize:\s*80/);
  });

  it('localStorageQuotaGuard preserves canonical teacher/director/student v2 mirrors', () => {
    const guard = readText('src/utils/localStorageQuotaGuard.ts');
    assert.doesNotMatch(guard, /duplicate:\s*'ucore_registered_teachers_v2'/);
    assert.doesNotMatch(guard, /duplicate:\s*'ucore_registered_directors_v2'/);
    assert.doesNotMatch(guard, /duplicate:\s*'ucore_registered_students_v2'/);
  });

  it('App.tsx enables unifiedDataset on all management and dashboard views', () => {
    const appTsx = readText('src/App.tsx');
    for (const viewId of [
      'admin-dashboard',
      'admin-professores',
      'admin-directores',
      'admin-alunos',
      'diretor-dashboard',
      'diretor-professores',
      'diretor-alunos',
    ]) {
      assert.match(appTsx, new RegExp(`currentView === '${viewId}'`), `Missing ${viewId} in needsUnifiedDataset`);
    }
  });

  it('getStoredTeachers reads ucore_admin_teachers cleanly when ucore_registered_teachers_v2 is missing', () => {
    const prevWindow = (globalThis as any).window;
    const prevLocalStorage = (globalThis as any).localStorage;
    const mem = createMemoryLocalStorage();
    (globalThis as any).window = { localStorage: mem, dispatchEvent: () => true };
    (globalThis as any).localStorage = mem;

    try {
      mem.setItem(
        'ucore_admin_teachers',
        JSON.stringify([
          {
            id: 'prof-test-1',
            name: 'Docente Unificado Teste',
            schoolId: 'esc-1',
            schoolName: 'Escola Municipal Teste',
            subject: 'Matemática',
            status: 'Ativo',
            category: 'Docente / Professor',
          },
        ])
      );
      const list = getStoredTeachers();
      assert.equal(list.length, 1);
      assert.equal(list[0].nomeCompleto, 'Docente Unificado Teste');
    } finally {
      (globalThis as any).window = prevWindow;
      (globalThis as any).localStorage = prevLocalStorage;
    }
  });
});
