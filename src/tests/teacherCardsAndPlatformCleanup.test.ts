import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { isAplicativosPageEnabled, type AppEnvironment } from '../utils/appEnvironment';
import { resolveTeacherContact, resolveTeacherPhoto } from '../utils/teacherMedia';

const ROOT = process.cwd();

function readSrc(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

test('Aplicativos page is enabled ONLY in web mode and disabled in APK/EXE environments', () => {
  const webEnv: AppEnvironment = {
    isApk: false,
    isExe: false,
    isPwa: false,
    isWeb: true,
    isNativeAppShell: false,
    platformType: 'web',
  };
  const apkEnv: AppEnvironment = {
    isApk: true,
    isExe: false,
    isPwa: false,
    isWeb: false,
    isNativeAppShell: true,
    platformType: 'apk',
  };
  const exeEnv: AppEnvironment = {
    isApk: false,
    isExe: true,
    isPwa: false,
    isWeb: false,
    isNativeAppShell: true,
    platformType: 'exe',
  };

  assert.equal(isAplicativosPageEnabled(webEnv), true);
  assert.equal(isAplicativosPageEnabled(apkEnv), false);
  assert.equal(isAplicativosPageEnabled(exeEnv), false);
});

test('DesktopAppShell no longer renders Aplicativos or Google Sheets sidebar entries', () => {
  const desktopShell = readSrc('src/components/layout/DesktopAppShell.tsx');
  assert.equal(desktopShell.includes('rail-admin-aplicativos'), false);
  assert.equal(desktopShell.includes('onOpenGoogleSheets'), false);
  assert.equal(desktopShell.includes('Google Sheets'), false);
});

test('Google Sheets page, modal, service, and scopes are completely removed from the system', () => {
  assert.equal(fs.existsSync(path.join(ROOT, 'src/components/modals/GoogleSheetsModal.tsx')), false);
  assert.equal(fs.existsSync(path.join(ROOT, 'src/components/modals/GoogleSheetsConfirmModal.tsx')), false);
  assert.equal(fs.existsSync(path.join(ROOT, 'src/services/googleSheetsService.ts')), false);

  const appSrc = readSrc('src/App.tsx');
  const prefetchSrc = readSrc('src/utils/routePrefetch.ts');
  const authSrc = readSrc('src/utils/googleAuth.ts');
  const excelModalSrc = readSrc('src/components/modals/ExcelExportModal.tsx');

  assert.equal(appSrc.includes('GoogleSheetsModal'), false);
  assert.equal(appSrc.includes('isGoogleSheetsModalOpen'), false);
  assert.equal(prefetchSrc.includes('loadGoogleSheetsModal'), false);
  assert.equal(authSrc.includes('auth/spreadsheets'), false);
  assert.equal(excelModalSrc.includes('Google Sheets'), false);
});

test('resolveTeacherPhoto resolves real attached photos from teacher, registrationData, user account, and avatar cache — never fake portraits', () => {
  const realDataUrl = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAA==';

  // 1. Direct avatar on teacher
  assert.equal(
    resolveTeacherPhoto({ id: 't1', name: 'Ana Silva', avatar: realDataUrl } as any),
    realDataUrl
  );

  // 2. Photo stored in registrationData.foto
  assert.equal(
    resolveTeacherPhoto({
      id: 't2',
      name: 'Carlos Domingos',
      registrationData: { foto: 'https://cdn.example.com/carlos.jpg' },
    } as any),
    'https://cdn.example.com/carlos.jpg'
  );

  // 3. Photo stored in matched registered user account
  assert.equal(
    resolveTeacherPhoto(
      { id: 'prof-10', name: 'Joana Manuel', email: 'joana@escola.ao', schoolName: 'Escola 1' } as any,
      {
        users: [
          {
            id: 'usr-10',
            firstName: 'Joana',
            lastName: 'Manuel',
            email: 'joana@escola.ao',
            role: 'professor',
            avatar: realDataUrl,
          } as any,
        ],
      }
    ),
    realDataUrl
  );

  // 4. Photo stored in TeacherProfilePage localStorage cache
  assert.equal(
    resolveTeacherPhoto(
      { id: 'prof-22', userId: 'usr-22', name: 'Pedro Mateus' } as any,
      {
        readLocalStorage: (k) => (k === 'ucore_teacher_avatar_usr-22' ? realDataUrl : null),
      }
    ),
    realDataUrl
  );

  // 5. No photo attached -> empty string (never fake Unsplash stock photo)
  assert.equal(
    resolveTeacherPhoto({ id: 't-none', name: 'Sem Foto' } as any, {
      readLocalStorage: () => null,
    }),
    ''
  );
});

test('resolveTeacherContact extracts real phone, secondary phone, and email without fabricating fake emails', () => {
  const contact = resolveTeacherContact(
    {
      id: 't1',
      name: 'Maria João',
      phone: '+244 923 111 222',
      registrationData: {
        telefoneAlternativo: '912 333 444',
        email: 'maria.joao@gmail.com',
      },
    } as any
  );

  assert.equal(contact.phone, '+244 923 111 222');
  assert.equal(contact.secondaryPhone, '912 333 444');
  assert.equal(contact.email, 'maria.joao@gmail.com');

  const noEmailContact = resolveTeacherContact({
    id: 't2',
    name: 'José António',
    phone: '923000111',
  } as any);
  assert.equal(noEmailContact.phone, '923000111');
  assert.equal(noEmailContact.email, undefined);
});

test('SchoolTeamSection renders reactive real photos and opens ContactActionSheet on Contactar Docente', () => {
  const teamSrc = readSrc('src/components/ui/school-team-section.tsx');
  const appSrc = readSrc('src/App.tsx');

  assert.equal(appSrc.includes('TEACHER_PORTRAITS'), false);
  assert.equal(appSrc.includes('resolveTeacherPhoto'), true);
  assert.equal(teamSrc.includes('useState<string>(src'), false);
  assert.equal(teamSrc.includes('ContactActionSheet'), true);
  assert.equal(teamSrc.includes('setContactMember(selected)'), true);
});
