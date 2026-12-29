import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  CURRENT_APK_PERMISSIONS_PROMPT_VERSION,
  SIGRE_MOBILE_PERMISSIONS,
  computeAllGrantedFromPermissions,
  parseNativePermissionPayload,
  shouldShowApkPermissionsPrompt,
} from '../utils/mobilePermissions.ts';
import {
  formatNewStudentNotification,
  formatQuickServiceNotification,
} from '../utils/systemNotifications.ts';

test('SIGRE_MOBILE_PERMISSIONS covers all 5 real capabilities with desktop-optional camera/mic', () => {
  const keys = SIGRE_MOBILE_PERMISSIONS.map((p) => p.key);
  assert.deepEqual(keys, ['notifications', 'camera', 'microphone', 'location', 'storage']);
  for (const item of SIGRE_MOBILE_PERMISSIONS) {
    assert.ok(item.title.trim().length > 0);
    assert.ok(item.description.trim().length > 0);
    assert.ok(item.androidHint.includes('SIGRE Quêssua'));
    assert.ok(item.windowsHint.trim().length > 0);
  }
  const camera = SIGRE_MOBILE_PERMISSIONS.find((p) => p.key === 'camera');
  const mic = SIGRE_MOBILE_PERMISSIONS.find((p) => p.key === 'microphone');
  assert.equal(camera?.optionalOnDesktop, true);
  assert.equal(mic?.optionalOnDesktop, true);
});

test('computeAllGrantedFromPermissions ignores unavailable hardware on PCs without camera/mic', () => {
  assert.equal(
    computeAllGrantedFromPermissions({
      notifications: 'granted',
      camera: 'unavailable',
      microphone: 'unavailable',
      location: 'granted',
      storage: 'granted',
    }),
    true
  );
  assert.equal(
    computeAllGrantedFromPermissions({
      notifications: 'prompt',
      camera: 'unavailable',
      microphone: 'unavailable',
      location: 'granted',
      storage: 'granted',
    }),
    false
  );
});

test('parseNativePermissionPayload parses valid JSON strings and rejects malformed data', () => {
  const raw = JSON.stringify({
    hasNativePermissionPrompt: true,
    canOpenAppSettings: true,
    allGranted: false,
    androidSdk: 34,
    promptVersion: 2,
    permissions: {
      notifications: 'granted',
      camera: 'denied',
      microphone: 'granted',
      location: 'denied',
      storage: 'granted',
    },
  });
  const parsed = parseNativePermissionPayload(raw);
  assert.ok(parsed);
  assert.equal(parsed.hasNativePermissionPrompt, true);
  assert.equal(parsed.canOpenAppSettings, true);
  assert.equal(parsed.allGranted, false);
  assert.equal(parsed.androidSdk, 34);
  assert.equal(parsed.permissions.notifications, 'granted');
  assert.equal(parsed.permissions.camera, 'denied');
  assert.equal(parseNativePermissionPayload('{invalid'), null);
  assert.equal(parseNativePermissionPayload(null), null);
});

test('shouldShowApkPermissionsPrompt works for APK and EXE without nagging after completion', () => {
  const missingSnap = {
    hasNativePermissionPrompt: false,
    canOpenAppSettings: false,
    allGranted: false,
    promptVersion: CURRENT_APK_PERMISSIONS_PROMPT_VERSION,
    permissions: {
      notifications: 'prompt' as const,
      camera: 'unavailable' as const,
      microphone: 'unavailable' as const,
      location: 'prompt' as const,
      storage: 'granted' as const,
    },
  };
  const grantedSnap = {
    ...missingSnap,
    allGranted: true,
    permissions: {
      notifications: 'granted' as const,
      camera: 'unavailable' as const,
      microphone: 'unavailable' as const,
      location: 'granted' as const,
      storage: 'granted' as const,
    },
  };

  assert.equal(
    shouldShowApkPermissionsPrompt({
      isApkMode: false,
      isExeMode: false,
      savedVersion: 0,
      snapshot: missingSnap,
    }),
    false
  );
  assert.equal(
    shouldShowApkPermissionsPrompt({
      isApkMode: true,
      savedVersion: 0,
      snapshot: missingSnap,
    }),
    true
  );
  assert.equal(
    shouldShowApkPermissionsPrompt({
      isApkMode: false,
      isExeMode: true,
      savedVersion: 1,
      snapshot: missingSnap,
    }),
    true
  );
  assert.equal(
    shouldShowApkPermissionsPrompt({
      isApkMode: true,
      savedVersion: 0,
      snapshot: grantedSnap,
    }),
    false
  );
  assert.equal(
    shouldShowApkPermissionsPrompt({
      isApkMode: true,
      savedVersion: CURRENT_APK_PERMISSIONS_PROMPT_VERSION,
      snapshot: missingSnap,
    }),
    false
  );
});

test('notification message formatters describe school, student, and declaration clearly', () => {
  const studentNotif = formatNewStudentNotification({
    name: 'Carlos Domingos',
    schoolName: 'Escola 11 de Novembro',
    grade: '7ª Classe',
  });
  assert.match(studentNotif.title, /Escola 11 de Novembro/);
  assert.match(studentNotif.message, /Carlos Domingos/);
  assert.match(studentNotif.message, /7ª Classe/);

  const declNotif = formatQuickServiceNotification({
    serviceType: 'DECLARACAO_EFECTIVIDADE',
    requesterName: 'Prof. António Manuel',
    targetSchoolName: 'Escola Primária nº 4',
  });
  assert.match(declNotif.title, /Declaração de Efectividade/);
  assert.match(declNotif.message, /Prof\. António Manuel/);
});

test('Android manifests and both native activities support permissions + heads-up deep-link notifications', () => {
  const manifests = [
    'apps/android-apk/app/src/main/AndroidManifest.xml',
    'apps/android-apk/direct-build/AndroidManifest.xml',
  ];
  const requiredPerms = [
    'android.permission.POST_NOTIFICATIONS',
    'android.permission.CAMERA',
    'android.permission.RECORD_AUDIO',
    'android.permission.ACCESS_FINE_LOCATION',
    'android.permission.ACCESS_COARSE_LOCATION',
    'android.permission.READ_MEDIA_IMAGES',
    'android.permission.READ_EXTERNAL_STORAGE',
    'android.permission.WRITE_EXTERNAL_STORAGE',
  ];
  for (const rel of manifests) {
    const content = fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');
    for (const perm of requiredPerms) {
      assert.ok(content.includes(perm), `${rel} missing ${perm}`);
    }
    assert.match(content, /android\.hardware\.camera" android:required="false"/);
    assert.match(content, /android\.hardware\.microphone" android:required="false"/);
    assert.match(content, /android\.hardware\.location\.gps" android:required="false"/);
  }

  const activities = [
    'apps/android-apk/app/src/main/java/com/sigre/quessua/MainActivity.kt',
    'apps/android-apk/direct-build/src/com/sigre/quessua/MainActivity.java',
  ];
  const requiredSnippets = [
    'sigre_permissions_prefs',
    'permissions_prompt_version',
    'maybeRequestStartupPermissions',
    'onPermissionRequest',
    'onGeolocationPermissionsShowPrompt',
    'getPermissionStatus',
    'requestAllPermissions',
    'requestPermission',
    'openAppSettings',
    'showSystemNotification',
    'sigre_official_alerts',
    'sigre-notification-click',
    'onNewIntent',
    'ACTION_APPLICATION_DETAILS_SETTINGS',
    'sigre-permissions-updated',
    'setGeolocationEnabled(true)',
  ];
  for (const rel of activities) {
    const content = fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');
    for (const snippet of requiredSnippets) {
      assert.ok(content.includes(snippet), `${rel} missing ${snippet}`);
    }
  }
});

test('Windows EXE Electron shell and Service Worker support native OS notifications and deep links', () => {
  const mainJs = fs.readFileSync(path.resolve(process.cwd(), 'apps/windows-exe/main.js'), 'utf8');
  assert.match(mainJs, /sigre:show-notification/);
  assert.match(mainJs, /sigre:get-permission-status/);
  assert.match(mainJs, /sigre:open-settings/);
  assert.match(mainJs, /sigre:notification-click/);
  assert.match(mainJs, /'media'/);
  assert.match(mainJs, /'geolocation'/);
  assert.match(mainJs, /'notifications'/);

  const preloadJs = fs.readFileSync(path.resolve(process.cwd(), 'apps/windows-exe/preload.js'), 'utf8');
  assert.match(preloadJs, /showSystemNotification/);
  assert.match(preloadJs, /getPermissionStatus/);
  assert.match(preloadJs, /openAppSettings/);
  assert.match(preloadJs, /onNotificationClick/);

  const swJs = fs.readFileSync(path.resolve(process.cwd(), 'public/sw.js'), 'utf8');
  assert.match(swJs, /notificationclick/);
  assert.match(swJs, /sigre-notification-click/);
  assert.match(swJs, /notifRoute=/);
});

test('App.tsx and ProfileOptionsSection.tsx wire SystemNotificationBridge and permissions modal across APK, EXE, and Web', () => {
  const appSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf8');
  assert.match(appSrc, /<SystemNotificationBridge/);
  assert.match(appSrc, /<ApkPermissionsModal/);
  assert.match(appSrc, /isExeMode=\{isExeMode\}/);

  const profileSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/profile/ProfileOptionsSection.tsx'),
    'utf8'
  );
  assert.match(profileSrc, /btn-permissoes-dispositivo/);
  assert.match(profileSrc, /triggerOpenApkPermissionsModal/);
});
