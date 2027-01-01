import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const rootDir = process.cwd();
const readSource = (relPath: string) => fs.readFileSync(path.join(rootDir, relPath), 'utf8');

test('Phase 2 Gate 1: TeacherClassPage and DirectorTurmaGradeLaunchModal handle saveRes.offline || saveRes.queued with honest offline variant', () => {
  const teacherSrc = readSource('src/components/pages/TeacherClassPage.tsx');
  const directorModalSrc = readSource('src/components/modals/DirectorTurmaGradeLaunchModal.tsx');
  const firestoreSyncSrc = readSource('src/utils/firestoreSync.ts');

  // firestoreSync must propagate offline & queued from supabaseSetDocDetailed
  assert.match(firestoreSyncSrc, /offline:\s*Boolean\(writeRes\.offline\)/);
  assert.match(firestoreSyncSrc, /queued:\s*Boolean\(writeRes\.queued\)/);

  // TeacherClassPage checks offline/queued and uses variant: 'offline' + Guardado na Caderneta Offline
  assert.match(teacherSrc, /saveRes\.offline \|\| saveRes\.queued/);
  assert.match(teacherSrc, /variant:\s*'offline'/);
  assert.match(teacherSrc, /title:\s*'Guardado na Caderneta Offline'/);

  // DirectorTurmaGradeLaunchModal checks offline/queued and uses variant: 'offline' + Guardado na Caderneta Offline
  assert.match(directorModalSrc, /saveRes\.offline \|\| saveRes\.queued/);
  assert.match(directorModalSrc, /variant:\s*'offline'/);
  assert.match(directorModalSrc, /title:\s*'Guardado na Caderneta Offline'/);
});

test('Phase 2 Gate 1B: OfflineVaultBanner exists, uses SigreIcon cloud_off/sync, and is mounted in App.tsx', () => {
  const bannerSrc = readSource('src/components/common/OfflineVaultBanner.tsx');
  const appSrc = readSource('src/App.tsx');
  const supabaseSyncSrc = readSource('src/utils/supabaseSync.ts');

  assert.match(bannerSrc, /Modo offline · Guardado localmente/);
  assert.match(bannerSrc, /sigre-offline-dot/);
  assert.match(bannerSrc, /A sincronizar\.\.\./);
  assert.match(appSrc, /import \{ OfflineVaultBanner \} from '\.\/components\/common\/OfflineVaultBanner'/);
  assert.match(appSrc, /<OfflineVaultBanner[\s\S]*?\/>/);
  assert.match(supabaseSyncSrc, /Caderneta 100% sincronizada com a escola às/);
  assert.match(supabaseSyncSrc, /startActionProgress\(/);
});

test('Phase 2 Gate 2: Zero raw Supabase, VITE_SUPABASE_, trigger_updated_at_ms_pending_sql or [42501] in primary UI alerts', () => {
  const filesToCheck = [
    'src/components/pages/TeacherClassPage.tsx',
    'src/components/modals/DirectorTurmaGradeLaunchModal.tsx',
    'src/components/pages/StudentProfilePage.tsx',
    'src/components/modals/RoomRegistrationModal.tsx',
    'src/components/pages/director/DirectorPautasPage.tsx',
    'src/components/pages/admin/AdminAnnouncementsPage.tsx',
    'src/components/pages/SchoolAnnouncementsPage.tsx',
    'src/components/common/GlobalErrorBoundary.tsx',
    'src/components/pages/NotFoundPage.tsx',
    'src/components/common/AccessDeniedGuard.tsx',
  ];

  for (const relPath of filesToCheck) {
    const src = readSource(relPath);
    assert.doesNotMatch(src, /VITE_SUPABASE_/, `${relPath} must not expose VITE_SUPABASE_`);
    assert.doesNotMatch(src, /trigger_updated_at_ms_pending_sql/, `${relPath} must not expose trigger_updated_at_ms_pending_sql`);
    assert.doesNotMatch(src, /\[42501\]/, `${relPath} must not expose [42501]`);
    assert.doesNotMatch(src, /no Supabase/i, `${relPath} must not mention "no Supabase" in UI text`);
  }

  const supabaseSyncSrc = readSource('src/utils/supabaseSync.ts');
  assert.doesNotMatch(
    supabaseSyncSrc,
    /error:\s*'Cliente Supabase não inicializado/,
    'supabaseSync.ts must not return raw Cliente Supabase error string'
  );
  assert.doesNotMatch(
    supabaseSyncSrc,
    /error:\s*'trigger_updated_at_ms_pending_sql'/,
    'supabaseSync.ts must not return raw trigger_updated_at_ms_pending_sql error string'
  );
});

test('Phase 2 Gate 3: GlobalErrorBoundary, NotFoundPage, AccessDeniedGuard, and SchoolAnnouncementsPage use empathetic institutional copy', () => {
  const boundarySrc = readSource('src/components/common/GlobalErrorBoundary.tsx');
  const notFoundSrc = readSource('src/components/pages/NotFoundPage.tsx');
  const accessDeniedSrc = readSource('src/components/common/AccessDeniedGuard.tsx');
  const announcementsSrc = readSource('src/components/pages/SchoolAnnouncementsPage.tsx');

  // GlobalErrorBoundary: minimalist calm card with zero technical stack in UI
  assert.match(boundarySrc, /Ocorreu um erro inesperado/);
  assert.match(boundarySrc, /Os seus dados estão seguros\./);
  assert.match(boundarySrc, /Recarregar/);
  assert.match(boundarySrc, /Limpar cache/);
  assert.doesNotMatch(boundarySrc, /<details/);

  // NotFoundPage: minimalist 404 card with zero shortcut grid
  assert.doesNotMatch(notFoundSrc, /Erro 404/);
  assert.match(notFoundSrc, /Página não encontrada/);
  assert.match(notFoundSrc, /Voltar ao início/);

  // AccessDeniedGuard: calm minimalist white card without punitive "Área bloqueada"
  assert.doesNotMatch(accessDeniedSrc, /Área bloqueada/);
  assert.match(accessDeniedSrc, /Acesso restrito/);
  assert.match(accessDeniedSrc, /Exclusivo para Direcção Escolar\./);

  // SchoolAnnouncementsPage: clear teacher reading guidance instead of "Perfil apenas de leitura."
  assert.doesNotMatch(announcementsSrc, /Perfil apenas de leitura\./);
  assert.match(announcementsSrc, /Como docente, este comunicado serve para leitura e consulta; apenas a Direcção assina a confirmação de cumprimento\./);
});

test('Phase 2 Gate 4: Real 8-second Undo works for grades and attendance (storage + UI hooks)', async () => {
  // Mock localStorage & window for storage-level Undo verification
  const store = new Map<string, string>();
  const prevLocalStorage = (globalThis as any).localStorage;
  const prevWindow = (globalThis as any).window;
  (globalThis as any).localStorage = {
    getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
    setItem: (k: string, v: string) => {
      store.set(k, String(v));
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
    clear: () => store.clear(),
  };
  (globalThis as any).window = {
    dispatchEvent: () => true,
    addEventListener: () => {},
    removeEventListener: () => {},
  };

  try {
    const attMod = await import('../utils/attendanceStorage');
    const savedStu = attMod.saveStudentAttendanceRecord({
      id: 'att-stu-s1-2027-01-01',
      studentId: 's1',
      studentName: 'Maria Manuel',
      turma: '8ª B',
      date: '2027-01-01',
      status: 'falta',
      recordedAt: new Date().toISOString(),
      recordedBy: 'Prof. Teste',
      isLocked: true,
    });
    assert.equal(savedStu.length, 1);

    const revertedStu = attMod.revertStudentAttendanceRecords(['s1'], '2027-01-01');
    assert.equal(revertedStu.length, 0);

    const savedTch = attMod.saveTeacherAttendanceRecord({
      id: 'att-tch-t1-2027-01-01',
      teacherId: 't1',
      teacherName: 'Prof. João',
      schoolName: 'Escola Teste',
      shift: 'Manhã',
      date: '2027-01-01',
      status: 'falta',
      recordedAt: new Date().toISOString(),
      recordedBy: 'Director Teste',
      isLocked: true,
    });
    assert.equal(savedTch.length, 1);

    const revertedTch = attMod.revertTeacherAttendanceRecords(['t1'], '2027-01-01');
    assert.equal(revertedTch.length, 0);
  } finally {
    (globalThis as any).localStorage = prevLocalStorage;
    (globalThis as any).window = prevWindow;
  }

  // Verify Undo wiring in TeacherClassPage, TeacherAttendancePage, DirectorAttendancePage
  const teacherClassSrc = readSource('src/components/pages/TeacherClassPage.tsx');
  const teacherAttSrc = readSource('src/components/pages/TeacherAttendancePage.tsx');
  const directorAttSrc = readSource('src/components/pages/director/DirectorAttendancePage.tsx');

  assert.match(teacherClassSrc, /actionLabel:\s*'Desfazer'/);
  assert.match(teacherClassSrc, /restoreMiniPautaSnapshotAsync/);
  assert.match(teacherClassSrc, /Alteração desfeita — notas anteriores restauradas\./);

  assert.match(teacherAttSrc, /actionLabel:\s*'Desfazer'/);
  assert.match(teacherAttSrc, /revertStudentAttendanceRecords/);

  assert.match(directorAttSrc, /actionLabel:\s*'Desfazer'/);
  assert.match(directorAttSrc, /revertTeacherAttendanceRecords/);
});
