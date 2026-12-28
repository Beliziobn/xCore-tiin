import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

describe('Edit & Update Persistence Flow (Express + Cloud)', () => {
  test('firestoreSync persists edits via Express API when Supabase is not configured', async () => {
    const prevWindow = (globalThis as any).window;
    const prevFetch = globalThis.fetch;
    const prevLocalStorage = (globalThis as any).localStorage;
    const prevCustomEvent = (globalThis as any).CustomEvent;

    const storageMap = new Map<string, string>();
    const mockLocalStorage = {
      getItem: (k: string) => (storageMap.has(k) ? storageMap.get(k)! : null),
      setItem: (k: string, v: string) => storageMap.set(k, String(v)),
      removeItem: (k: string) => storageMap.delete(k),
      clear: () => storageMap.clear(),
    };

    const requests: Array<{ url: string; method: string; body: any }> = [];
    let shouldFailServer = false;

    try {
      (globalThis as any).localStorage = mockLocalStorage;
      (globalThis as any).CustomEvent = class MockCustomEvent {
        type: string;
        detail: any;
        constructor(type: string, init?: { detail?: any }) {
          this.type = type;
          this.detail = init?.detail;
        }
      };
      (globalThis as any).window = {
        location: { hostname: 'localhost' },
        dispatchEvent: () => true,
        addEventListener: () => {},
        removeEventListener: () => {},
        localStorage: mockLocalStorage,
      };
      globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = String(init?.method || 'GET').toUpperCase();
        const body = init?.body ? JSON.parse(String(init.body)) : null;
        requests.push({ url, method, body });
        if (shouldFailServer) {
          return new Response(JSON.stringify({ error: 'Database write failed' }), {
            status: 500,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response(JSON.stringify({ ok: true, id: body?.school?.id || 'mock-id' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }) as typeof fetch;

      const syncMod = await import('../utils/firestoreSync');

      const schoolRes = await syncMod.saveSchoolToFirestore({
        id: 'sch-test-1',
        name: 'Escola Primária Teste Editada',
        directorName: 'Maria Editada',
        location: 'Quêssua',
        category: 'Ensino Primário',
        teachersCount: 12,
        classesCount: 6,
        roomsCount: 4,
        turmasCount: 6,
        studentsWithDocs: 100,
        studentsWithoutDocs: 5,
        performanceRate: 90,
        attendanceRate: 95,
        phone: '923000111',
        email: 'teste@sigre.ao',
      });
      assert.equal(schoolRes.ok, true);

      const dirRes = await syncMod.saveDirectorToFirestore({
        id: 'dir-test-1',
        name: 'Director Editado',
        schoolName: 'Escola Primária Teste Editada',
        phone: '923111222',
        email: 'dir@sigre.ao',
        appointmentYear: 2024,
        status: 'Ativo',
        performanceRating: 92,
        teachersCount: 12,
        studentsCount: 105,
        location: 'Quêssua',
      });
      assert.equal(dirRes.ok, true);

      const teacherRes = await syncMod.saveTeacherToFirestore({
        id: 'prof-test-1',
        name: 'Docente Editado',
        phone: '923222333',
        gradeClass: '1.ª Classe',
        room: 'Sala 01',
        turma: 'Turma A',
        category: 'Docente',
        location: 'Quêssua',
        schoolName: 'Escola Primária Teste Editada',
        presenceRate: 98,
        subject: 'Matemática',
      } as any);
      assert.equal(teacherRes.ok, true);

      const studentRes = await syncMod.saveStudentToFirestore({
        id: 'std-test-1',
        name: 'Aluno Editado',
        gender: 'M',
        gradeClass: '1.ª Classe',
        room: 'Sala 01',
        turma: 'Turma A',
        guardianName: 'Encarregado Editado',
        location: 'Quêssua',
        presenceRate: 97,
        hasDocuments: true,
        performanceScore: 80,
        schoolName: 'Escola Primária Teste Editada',
      });
      assert.equal(studentRes.ok, true);

      const annRes = await syncMod.saveAnnouncementToFirestore({
        id: 'ann-test-1',
        title: 'Comunicado Editado',
        demandType: 'geral',
        headline: 'Comunicado Editado',
        description: 'Conteúdo actualizado',
        displayUrl: 'https://sigre.ao/comunicado',
        targetSchools: 'Todas as Escolas',
        expirationDate: '2026-12-31T23:59:59Z',
        createdAt: '2026-01-01T08:00:00Z',
        createdBy: 'Admin',
        coverImage: '',
      });
      assert.equal(annRes.ok, true);

      const clsRes = await syncMod.saveClassToFirestore({
        id: 'cls-test-1',
        name: '2ª Classe',
        period: 'Manhã',
        room: 'Sala 02',
        studentCount: 30,
        teachers: [],
        turmas: ['Turma A'],
      });
      assert.equal(clsRes.ok, true);

      const pautaRes = await syncMod.saveMiniPautaToFirestore({
        id: 'pauta-test-1',
        schoolName: 'Escola Primária Teste Editada',
        classe: '1.ª Classe',
        turma: 'Turma A',
        disciplina: 'Matemática',
        trimestre: 'I Trimestre',
        rows: [],
      } as any);
      assert.equal(pautaRes.ok, true);

      const efecRes = await syncMod.saveEfectividadeToFirestore({
        id: 'efec-test-1',
        nome: 'Agente Editado',
        bi: '001122334LA041',
      } as any);
      assert.equal(efecRes.ok, true);

      const cadRes = await syncMod.saveCadastroDocenteToFirestore({
        id: 'cad-test-1',
        nome: 'Candidato Editado',
        parecer: 'Favorável',
      } as any);
      assert.equal(cadRes.ok, true);

      assert.ok(requests.some((r) => r.url === '/api/network/schools' && r.body?.school?.id === 'sch-test-1'));
      assert.ok(requests.some((r) => r.url === '/api/network/sync' && r.body?.directors?.[0]?.id === 'dir-test-1' && r.body?.preferIncoming === true));
      assert.ok(requests.some((r) => r.url === '/api/network/sync' && r.body?.teachers?.[0]?.id === 'prof-test-1' && r.body?.preferIncoming === true));
      assert.ok(requests.some((r) => r.url === '/api/network/sync' && r.body?.students?.[0]?.id === 'std-test-1' && r.body?.preferIncoming === true));
      assert.ok(requests.some((r) => r.url === '/api/network/sync' && r.body?.announcements?.[0]?.id === 'ann-test-1' && r.body?.preferIncoming === true));
      assert.ok(requests.some((r) => r.url === '/api/network/sync' && r.body?.classes?.[0]?.id === 'cls-test-1' && r.body?.preferIncoming === true));
      assert.ok(requests.some((r) => r.url === '/api/network/sync' && r.body?.miniPautas?.[0]?.id === 'pauta-test-1' && r.body?.preferIncoming === true));
      assert.ok(requests.some((r) => r.url === '/api/efectividade' && r.body?.record?.id === 'efec-test-1'));
      assert.ok(requests.some((r) => r.url === '/api/network/sync' && r.body?.cadastroDocente?.[0]?.id === 'cad-test-1' && r.body?.preferIncoming === true));

      // Failing Express write must surface { ok: false } and NOT fake success
      shouldFailServer = true;
      const failStudentRes = await syncMod.saveStudentToFirestore({
        id: 'std-fail-1',
        name: 'Aluno Falhou',
        gender: 'F',
        gradeClass: '1.ª Classe',
        room: 'Sala 01',
        turma: 'Turma A',
        guardianName: 'Encarregado',
        location: 'Quêssua',
        presenceRate: 90,
        hasDocuments: false,
        performanceScore: 0,
        schoolName: 'Escola Teste',
      });
      assert.equal(failStudentRes.ok, false);
    } finally {
      (globalThis as any).window = prevWindow;
      globalThis.fetch = prevFetch;
      (globalThis as any).localStorage = prevLocalStorage;
      (globalThis as any).CustomEvent = prevCustomEvent;
    }
  });

  test('studentStorage.saveStudent stamps _updatedAt and updatedAt across all local mirrors', async () => {
    const prevWindow = (globalThis as any).window;
    const prevLocalStorage = (globalThis as any).localStorage;
    const prevCustomEvent = (globalThis as any).CustomEvent;
    const storageMap = new Map<string, string>();
    const mockLocalStorage = {
      getItem: (k: string) => (storageMap.has(k) ? storageMap.get(k)! : null),
      setItem: (k: string, v: string) => storageMap.set(k, String(v)),
      removeItem: (k: string) => storageMap.delete(k),
      clear: () => storageMap.clear(),
    };

    try {
      (globalThis as any).localStorage = mockLocalStorage;
      (globalThis as any).CustomEvent = class MockCustomEvent {
        type: string;
        constructor(type: string) {
          this.type = type;
        }
      };
      (globalThis as any).window = {
        location: { hostname: 'example.com' },
        dispatchEvent: () => true,
        addEventListener: () => {},
        removeEventListener: () => {},
        localStorage: mockLocalStorage,
      };

      const { saveStudent } = await import('../utils/studentStorage');
      const saved = saveStudent(
        {
          id: 'std-stamp-1',
          name: 'Manuel Editado',
          nomeCompleto: 'Manuel Editado',
          genero: 'M',
          dataNascimento: '2015-04-12',
          idade: 11,
          tipoDocumento: 'BI',
          numeroDocumento: '005566778ME041',
          naturezaEscola: 'Pública',
          tipoEscolaModalidade: 'primario_regular',
          classeEtapaModulo: '4.ª Classe',
          classe: '4.ª Classe',
          turma: 'Turma B',
          sala: 'Sala 03',
          escola: 'Escola Primária Teste',
          condicaoMatricula: 'primeira_vez',
          encarregado: 'João Editado',
          telefone: '923444555',
          endereco: 'Quêssua',
        } as any,
        { skipRemoteSync: true }
      );

      assert.ok(typeof (saved as any)._updatedAt === 'number' && (saved as any)._updatedAt > 0);
      assert.ok(typeof (saved as any).updatedAt === 'string' && (saved as any).updatedAt.length > 0);

      for (const mirrorKey of ['ucore_admin_students', 'ucore_director_students', 'ucore_teacher_students']) {
        const list = JSON.parse(storageMap.get(mirrorKey) || '[]');
        const entry = list.find((s: any) => s.id === 'std-stamp-1');
        assert.ok(entry, `Missing mirror entry in ${mirrorKey}`);
        assert.ok(typeof entry._updatedAt === 'number' && entry._updatedAt > 0, `Missing _updatedAt in ${mirrorKey}`);
        assert.ok(typeof entry.updatedAt === 'string' && entry.updatedAt.length > 0, `Missing updatedAt in ${mirrorKey}`);
      }
    } finally {
      (globalThis as any).window = prevWindow;
      (globalThis as any).localStorage = prevLocalStorage;
      (globalThis as any).CustomEvent = prevCustomEvent;
    }
  });

  test('Static guards: unconditional class persistence, safe partial updates, and synchronous localStorage sync', () => {
    const classesPageSrc = fs.readFileSync(path.resolve('src/components/pages/director/DirectorClassesPage.tsx'), 'utf8');
    assert.match(classesPageSrc, /void saveClassToFirestore\(savedClassRecord\)/);
    assert.doesNotMatch(
      classesPageSrc,
      /if\s*\(\s*isSupabaseConfigured\(\)\s*\)\s*\{\s*void saveClassToFirestore/
    );

    const supabaseSyncSrc = fs.readFileSync(path.resolve('src/utils/supabaseSync.ts'), 'utf8');
    assert.match(supabaseSyncSrc, /supabaseGetDocDetailed/);
    assert.match(supabaseSyncSrc, /Falha ao ler registo existente antes de atualizar/);

    const appSrc = fs.readFileSync(path.resolve('src/App.tsx'), 'utf8');
    assert.match(appSrc, /const saveRes = await saveStudentToFirestore\(mergedForCloud\)/);
    assert.match(appSrc, /lastRawSyncRef\.current\.students = nextJson/);

    const serverSrc = fs.readFileSync(path.resolve('server.ts'), 'utf8');
    assert.match(serverSrc, /preferIncoming:\s*boolean\s*=\s*false/);
    assert.match(serverSrc, /preferIncoming\s*=\s*Boolean\(req\.body\?\.preferIncoming\)/);
  });

  test('Regression guards: no premature dirty clear, no bulk preferIncoming, no save suppression, and synchronous teacher saves', () => {
    const schoolStorageSrc = fs.readFileSync(path.resolve('src/utils/schoolStorage.ts'), 'utf8');
    // Bulk sync must NOT send preferIncoming: true
    assert.match(schoolStorageSrc, /preferIncoming\s*=\s*false/);
    assert.doesNotMatch(schoolStorageSrc, /payload\.preferIncoming\s*=\s*true/);
    // Dirty queue snapshots must be cleared only after POST succeeds
    assert.match(schoolStorageSrc, /flushedCollections/);
    assert.match(schoolStorageSrc, /flushedStorageKeyEntries/);
    assert.match(schoolStorageSrc, /flushedKvEntries/);
    // Must not resurrect fake Monday slot when schedule is empty
    assert.doesNotMatch(schoolStorageSrc, /day:\s*'Segunda',\s*startTime:\s*'08:00'/);
    assert.match(schoolStorageSrc, /_scheduleUpdatedAt/);

    const serverSrc = fs.readFileSync(path.resolve('server.ts'), 'utf8');
    assert.match(serverSrc, /resolveServerSchedule/);
    assert.match(serverSrc, /actualizadoEm/);
    assert.match(serverSrc, /persistNetworkStore\(isExplicitRoomEdit\)/);
    assert.match(serverSrc, /persistNetworkStore\(isExplicitTurmaEdit\)/);
    assert.match(serverSrc, /persistNetworkStore\(Boolean\(school && !Array\.isArray\(schools\)\)\)/);
    assert.match(serverSrc, /persistNetworkStore\(Boolean\(record\)\)/);
    assert.match(serverSrc, /persistNetworkStore\(preferIncoming \|\| Boolean\(req\.body\?\.syncImmediate\)/);

    const teacherStorageSrc = fs.readFileSync(path.resolve('src/utils/teacherStorage.ts'), 'utf8');
    assert.match(teacherStorageSrc, /changedUsersPayload/);
    assert.match(teacherStorageSrc, /changedAppsPayload/);
    assert.doesNotMatch(teacherStorageSrc, /syncedUsersPayload/);
    assert.doesNotMatch(teacherStorageSrc, /syncedAppsPayload/);
    assert.match(teacherStorageSrc, /syncImmediate:\s*true/);

    const firestoreSyncSrc = fs.readFileSync(path.resolve('src/utils/firestoreSync.ts'), 'utf8');
    assert.match(firestoreSyncSrc, /schedCandidates/);
    assert.match(firestoreSyncSrc, /incomingTs > existingTs/);

    const appSrc = fs.readFileSync(path.resolve('src/App.tsx'), 'utf8');
    // Explicit user save handlers must never be suppressed by the 12s realtime self-echo guard
    assert.doesNotMatch(appSrc, /if\s*\(\s*wasEntityRecentlyCloudSynced\(/);
    assert.doesNotMatch(appSrc, /!wasEntityRecentlyCloudSynced\('teachers'/);
    // Teacher handlers must compute mergedForSync synchronously before setAdminTeachers
    assert.doesNotMatch(appSrc, /let\s+mergedForSync\s*:\s*any\s*=\s*null/);
    assert.match(appSrc, /const\s+mergedForSync\s*:\s*any\s*=\s*\{/);
  });

  test('Fast-sync & native APK/EXE guards: 120ms flush, lifecycle/page-open hooks, syncImmediate, keepalive, retry, and configured API origin for Socket.IO', () => {
    const schoolStorageSrc = fs.readFileSync(path.resolve('src/utils/schoolStorage.ts'), 'utf8');
    assert.match(schoolStorageSrc, /export function flushPendingSyncNow/);
    const scheduleDirtyFlushMatch = schoolStorageSrc.match(/function scheduleDirtyFlush\(\): void \{[\s\S]*?\n\}/);
    assert.ok(scheduleDirtyFlushMatch, 'scheduleDirtyFlush function must exist');
    assert.match(scheduleDirtyFlushMatch[0], /\}, 120\);/);
    assert.doesNotMatch(scheduleDirtyFlushMatch[0], /requestIdleCallback/);
    assert.match(schoolStorageSrc, /function scheduleDirtyRetry\(\): void \{[\s\S]*?\}, 2500\);/);
    assert.match(schoolStorageSrc, /window\.addEventListener\('pagehide', flushOnLeave\)/);
    assert.match(schoolStorageSrc, /window\.addEventListener\('beforeunload', flushOnLeave\)/);
    assert.match(schoolStorageSrc, /window\.addEventListener\('online', syncOnWake\)/);
    assert.match(schoolStorageSrc, /document\.addEventListener\('visibilitychange'/);
    assert.match(schoolStorageSrc, /Date\.now\(\) - lastSyncCompletedAt < 8_000/);
    assert.match(schoolStorageSrc, /payload\.syncImmediate = true;/);
    assert.match(schoolStorageSrc, /options\?\.keepalive && serializedBody\.length < 60_000/);
    assert.match(schoolStorageSrc, /scheduleDirtyRetry\(\);/);
    assert.match(schoolStorageSrc, /const apiOrigin = getConfiguredApiOrigin\(\);/);
    assert.match(schoolStorageSrc, /apiOrigin \? io\(apiOrigin, socketOpts\) : io\(socketOpts\)/);
    assert.match(schoolStorageSrc, /reconnectionAttempts: Infinity/);

    const realtimeChatSrc = fs.readFileSync(path.resolve('src/utils/realtimeChat.ts'), 'utf8');
    assert.match(realtimeChatSrc, /const apiOrigin = getConfiguredApiOrigin\(\);/);
    assert.match(realtimeChatSrc, /apiOrigin \? io\(apiOrigin, socketOpts\) : io\(socketOpts\)/);
    assert.match(realtimeChatSrc, /reconnectionAttempts: Infinity/);

    const appSrc = fs.readFileSync(path.resolve('src/App.tsx'), 'utf8');
    assert.match(appSrc, /syncSchoolsFromServer\(\{ force: true \}\)/);
    assert.match(appSrc, /void flushPendingSyncNow\(\);/);
  });

  test('Strict permanence guards: no dropped student writes, _updatedAt on all user/profile mirrors, server alias dedup, preserved teacher status, and active user sync on reload', () => {
    const firestoreSyncSrc = fs.readFileSync(path.resolve('src/utils/firestoreSync.ts'), 'utf8');
    assert.match(firestoreSyncSrc, /PENDING_STUDENT_WRITES/);
    assert.match(firestoreSyncSrc, /syncImmediate:\s*true/);

    const authSrc = fs.readFileSync(path.resolve('src/utils/authApprovalStorage.ts'), 'utf8');
    const syncFnMatch = authSrc.match(/export function syncUpdatedUserProfileAcrossSystem[\s\S]*?\n\}/);
    assert.ok(syncFnMatch, 'syncUpdatedUserProfileAcrossSystem must exist');
    const updatedAtStamps = syncFnMatch[0].match(/_updatedAt:\s*nowTs/g) || [];
    assert.ok(updatedAtStamps.length >= 6, `Expected _updatedAt: nowTs on all profile mirrors, found ${updatedAtStamps.length}`);
    assert.match(syncFnMatch[0], /'X-Sigre-Client-Request':\s*'sigre-quessua-2026'/);

    const directorStorageSrc = fs.readFileSync(path.resolve('src/utils/directorStorage.ts'), 'utf8');
    assert.match(directorStorageSrc, /'X-Sigre-Client-Request':\s*'sigre-quessua-2026'/);
    assert.match(directorStorageSrc, /syncImmediate:\s*true/);
    assert.match(directorStorageSrc, /localStorage\.setItem\('ucore_registered_users'/);
    assert.match(directorStorageSrc, /localStorage\.setItem\('ucore_active_user'/);

    const schoolStorageSrc = fs.readFileSync(path.resolve('src/utils/schoolStorage.ts'), 'utf8');
    assert.match(schoolStorageSrc, /localTeacherStudents\.forEach\(addAuthoritativeStudent\)/);
    assert.match(schoolStorageSrc, /localDirStudents\.forEach\(addAuthoritativeStudent\)/);
    assert.match(schoolStorageSrc, /const primary = nextTs >= prevTs \? st : prev;/);
    assert.match(schoolStorageSrc, /if \(serverUTs > activeUTs\)/);
    assert.match(schoolStorageSrc, /tProfileTs > uProfileTs/);

    const serverSrc = fs.readFileSync(path.resolve('server.ts'), 'utf8');
    assert.match(serverSrc, /getAliases\?:\s*\(item:\s*any\)\s*=>\s*string\[\]/);
    assert.match(serverSrc, /aliasToKey/);
    assert.match(serverSrc, /const normalizedStatus =/);
    assert.match(serverSrc, /\.\.\.\(normalizedStatus \? \{ status: normalizedStatus \} : \{\}\)/);
    assert.doesNotMatch(serverSrc, /status: String\(t\.status \|\| ""\)\.trim\(\)\.toLowerCase\(\) === "inativo" \? "Inativo" : "Ativo"/);
    assert.match(serverSrc, /isNonGenericEmail\(u\.email\)/);
    assert.match(serverSrc, /normBiAlias\(u\.biNumber \|\| u\.biNif\)/);
  });

  test('Icon integrity: Material Symbols subset is sorted, complete for all compat & live icons, and static PWA/favicon files exist', () => {
    const html = fs.readFileSync(path.resolve('index.html'), 'utf8');
    const urlMatch = html.match(/https:\/\/fonts\.googleapis\.com\/css2\?family=Material\+Symbols\+Rounded[^"']+/);
    assert.ok(urlMatch, 'Material Symbols Rounded stylesheet link must exist in index.html');
    const rawUrl = urlMatch[0].replace(/&amp;/g, '&');
    const iconNames = (new URL(rawUrl).searchParams.get('icon_names') || '').split(',').filter(Boolean);
    assert.ok(iconNames.length >= 250, `Expected at least 250 icon_names, got ${iconNames.length}`);

    const sorted = [...iconNames].sort();
    assert.deepEqual(iconNames, sorted, 'Google Fonts icon_names must be strictly alphabetically sorted');
    assert.equal(new Set(iconNames).size, iconNames.length, 'Google Fonts icon_names must not contain duplicates');

    const iconSet = new Set(iconNames);
    const compatSrc = fs.readFileSync(path.resolve('src/components/ui/googleIconsCompat.tsx'), 'utf8');
    const compatIcons = [...compatSrc.matchAll(/createGoogleIcon\(['"]([a-z0-9_]+)['"]/g)].map((m) => m[1]);
    assert.ok(compatIcons.length > 100, 'Expected compat icons in googleIconsCompat.tsx');
    const missingCompat = [...new Set(compatIcons)].filter((name) => !iconSet.has(name));
    assert.deepEqual(missingCompat, [], `Missing compat icons in index.html: ${missingCompat.join(', ')}`);

    // Previously missing live icons must be present
    for (const required of ['account_tree', 'android', 'edit_document', 'play_arrow', 'summarize', 'terminal']) {
      assert.ok(iconSet.has(required), `Required icon '${required}' missing from index.html subset`);
    }

    // Static favicon & PWA icons in public/
    for (const rel of [
      'public/favicon.webp',
      'public/apple-touch-icon.png',
      'public/pwa-192x192.png',
      'public/pwa-512x512.png',
      'public/pwa-maskable-512x512.png',
    ]) {
      const fullPath = path.resolve(rel);
      assert.ok(fs.existsSync(fullPath) && fs.statSync(fullPath).size > 0, `Static icon missing or empty: ${rel}`);
    }
  });

  test('Low-latency DB sync guards: immediate view/boot sync, tight cache TTLs, fast focus/outbox/stats timers', () => {
    const appSrc = fs.readFileSync(path.resolve('src/App.tsx'), 'utf8');
    assert.match(appSrc, /runViewSync\(\);/);
    assert.match(appSrc, /startSupabaseKeepAlive\(45_000\);/);
    assert.match(appSrc, /attachWindowFocusRevalidation\(/);
    assert.match(appSrc, /8_000,\s*200\);/);

    const supabaseSyncSrc = fs.readFileSync(path.resolve('src/utils/supabaseSync.ts'), 'utf8');
    assert.match(supabaseSyncSrc, /SUPABASE_FALLBACK_POLL_MS\s*=\s*30_000/);
    assert.match(supabaseSyncSrc, /let outboxRetryDelayMs\s*=\s*1_000/);
    assert.match(supabaseSyncSrc, /Math\.max\(100,\s*debounceMs\)/);

    const firestoreSyncSrc = fs.readFileSync(path.resolve('src/utils/firestoreSync.ts'), 'utf8');
    assert.match(firestoreSyncSrc, /DEFAULT_COLLECTION_CACHE_TTL_MS\s*=\s*20_000/);
    assert.match(firestoreSyncSrc, /LONG_COLLECTION_CACHE_TTL_MS\s*=\s*30_000/);
    assert.match(firestoreSyncSrc, /COUNT_CACHE_TTL_MS\s*=\s*20_000/);
    assert.match(firestoreSyncSrc, /STATS_FLUSH_DEBOUNCE_MS\s*=\s*500/);
    assert.match(firestoreSyncSrc, /const effectiveTtlMs\s*=\s*Math\.min\(ttlMs,\s*20_000\)/);

    const schoolStorageSrc = fs.readFileSync(path.resolve('src/utils/schoolStorage.ts'), 'utf8');
    assert.match(schoolStorageSrc, /setTimeout\(\(\)\s*=>\s*initUniversalRealtimeSyncEngine\(\),\s*0\)/);
  });
});
