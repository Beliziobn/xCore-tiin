import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  SIGRE_APK_NEW_REG_BIOMETRIC_LIMIT,
  getAvailableBiometricTypes,
  parseNativeBiometricCapabilities,
  resolveBiometricMode,
  shouldPromptBiometricOnboarding,
  type BiometricCapabilities,
} from '../utils/biometricAuth.ts';

test('resolveBiometricMode detects both, fingerprint-only, face-only, and none accurately', () => {
  assert.equal(resolveBiometricMode({ hasFingerprint: true, hasFace: true, isEnrolled: true, status: 'ready' }), 'both');
  assert.equal(resolveBiometricMode({ hasFingerprint: true, hasFace: false, isEnrolled: true, status: 'ready' }), 'fingerprint');
  assert.equal(resolveBiometricMode({ hasFingerprint: false, hasFace: true, isEnrolled: true, status: 'ready' }), 'face');
  assert.equal(resolveBiometricMode({ hasFingerprint: false, hasFace: false, isEnrolled: true, status: 'ready' }), 'platform');
  assert.equal(resolveBiometricMode({ hasFingerprint: false, hasFace: false, isEnrolled: false, status: 'no_hardware' }), 'none');
  assert.equal(resolveBiometricMode({ hasFingerprint: true, hasFace: true, isEnrolled: false, status: 'no_hardware' }), 'none');
});

test('getAvailableBiometricTypes never offers fingerprint on face-only phones or anything on unsupported phones', () => {
  const faceOnly: BiometricCapabilities = {
    supported: true,
    hasFingerprint: false,
    hasFace: true,
    mode: 'face',
    isEnrolled: true,
    strongAvailable: false,
    status: 'ready',
    source: 'android_native',
  };
  assert.deepEqual(getAvailableBiometricTypes(faceOnly), ['face']);

  const both: BiometricCapabilities = {
    ...faceOnly,
    hasFingerprint: true,
    mode: 'both',
    strongAvailable: true,
  };
  assert.deepEqual(getAvailableBiometricTypes(both), ['fingerprint', 'face']);

  const none: BiometricCapabilities = {
    supported: false,
    hasFingerprint: false,
    hasFace: false,
    mode: 'none',
    isEnrolled: false,
    strongAvailable: false,
    status: 'no_hardware',
    source: 'android_native',
  };
  assert.deepEqual(getAvailableBiometricTypes(none), []);
});

test('parseNativeBiometricCapabilities handles valid JSON and rejects malformed input', () => {
  const parsed = parseNativeBiometricCapabilities(
    JSON.stringify({
      supported: true,
      hasFingerprint: false,
      hasFace: true,
      mode: 'face',
      isEnrolled: true,
      strongAvailable: false,
      status: 'ready',
    })
  );
  assert.ok(parsed);
  assert.equal(parsed.mode, 'face');
  assert.equal(parsed.hasFingerprint, false);
  assert.equal(parsed.hasFace, true);
  assert.equal(parsed.supported, true);
  assert.equal(parseNativeBiometricCapabilities('{bad-json'), null);
  assert.equal(parseNativeBiometricCapabilities(null), null);
});

test('shouldPromptBiometricOnboarding enforces existing 2nd-open/first-login and 1..15 new APK user rules', () => {
  assert.equal(SIGRE_APK_NEW_REG_BIOMETRIC_LIMIT, 15);
  const supportedCaps: BiometricCapabilities = {
    supported: true,
    hasFingerprint: true,
    hasFace: false,
    mode: 'fingerprint',
    isEnrolled: true,
    strongAvailable: true,
    status: 'ready',
    source: 'android_native',
  };
  const unsupportedCaps: BiometricCapabilities = {
    supported: false,
    hasFingerprint: false,
    hasFace: false,
    mode: 'none',
    isEnrolled: false,
    strongAvailable: false,
    status: 'no_hardware',
    source: 'android_native',
  };

  // Unsupported phone: never prompt
  assert.equal(
    shouldPromptBiometricOnboarding({
      isApkMode: true,
      email: 'user@dme.ao',
      capabilities: unsupportedCaps,
      hasBinding: false,
      isDismissed: false,
      apkOpenCount: 2,
      apkNewRegistrationCount: 1,
    }),
    false
  );

  // Existing linked account on 2nd open -> prompt
  assert.equal(
    shouldPromptBiometricOnboarding({
      isApkMode: true,
      email: 'docente@sigre.ao',
      isNewApkRegistration: false,
      capabilities: supportedCaps,
      hasBinding: false,
      isDismissed: false,
      apkOpenCount: 2,
      apkNewRegistrationCount: 0,
    }),
    true
  );

  // Existing linked account on 1st APK login -> prompt
  assert.equal(
    shouldPromptBiometricOnboarding({
      isApkMode: true,
      email: 'docente@sigre.ao',
      isNewApkRegistration: false,
      capabilities: supportedCaps,
      hasBinding: false,
      isDismissed: false,
      apkOpenCount: 1,
      apkNewRegistrationCount: 0,
      isFirstApkLogin: true,
    }),
    true
  );

  // Existing linked account on 1st open without login flag -> no prompt
  assert.equal(
    shouldPromptBiometricOnboarding({
      isApkMode: true,
      email: 'docente@sigre.ao',
      isNewApkRegistration: false,
      capabilities: supportedCaps,
      hasBinding: false,
      isDismissed: false,
      apkOpenCount: 1,
      apkNewRegistrationCount: 0,
      isFirstApkLogin: false,
    }),
    false
  );

  // Already bound or dismissed -> no prompt
  assert.equal(
    shouldPromptBiometricOnboarding({
      isApkMode: true,
      email: 'docente@sigre.ao',
      capabilities: supportedCaps,
      hasBinding: true,
      isDismissed: false,
      apkOpenCount: 3,
      apkNewRegistrationCount: 1,
    }),
    false
  );

  // New APK registrations 1..15 -> prompt; 16 -> no auto-prompt
  for (const count of [1, 7, 15]) {
    assert.equal(
      shouldPromptBiometricOnboarding({
        isApkMode: true,
        email: `novo${count}@sigre.ao`,
        isNewApkRegistration: true,
        capabilities: supportedCaps,
        hasBinding: false,
        isDismissed: false,
        apkOpenCount: 1,
        apkNewRegistrationCount: count,
      }),
      true
    );
  }
  assert.equal(
    shouldPromptBiometricOnboarding({
      isApkMode: true,
      email: 'novo16@sigre.ao',
      isNewApkRegistration: true,
      capabilities: supportedCaps,
      hasBinding: false,
      isDismissed: false,
      apkOpenCount: 1,
      apkNewRegistrationCount: 16,
    }),
    false
  );

  // Non-APK mode (site web) -> never auto-prompt
  assert.equal(
    shouldPromptBiometricOnboarding({
      isApkMode: false,
      email: 'docente@sigre.ao',
      isNewApkRegistration: true,
      capabilities: supportedCaps,
      hasBinding: false,
      isDismissed: false,
      apkOpenCount: 5,
      apkNewRegistrationCount: 1,
    }),
    false
  );
});

test('Android manifests and both native activities implement Keystore biometrics + SIGRE notification icon/accent', () => {
  const manifests = [
    'apps/android-apk/app/src/main/AndroidManifest.xml',
    'apps/android-apk/direct-build/AndroidManifest.xml',
  ];
  for (const rel of manifests) {
    const content = fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');
    assert.ok(content.includes('android.permission.USE_BIOMETRIC'), `${rel} missing USE_BIOMETRIC`);
    assert.match(content, /android\.hardware\.fingerprint" android:required="false"/);
    assert.match(content, /android\.hardware\.biometrics\.face" android:required="false"/);
  }

  const gradle = fs.readFileSync(path.resolve(process.cwd(), 'apps/android-apk/app/build.gradle.kts'), 'utf8');
  assert.ok(gradle.includes('androidx.biometric:biometric:1.1.0'));

  const activities = [
    'apps/android-apk/app/src/main/java/com/sigre/quessua/MainActivity.kt',
    'apps/android-apk/direct-build/src/com/sigre/quessua/MainActivity.java',
  ];
  const required = [
    'BiometricPrompt',
    'KeyGenParameterSpec',
    'setInvalidatedByBiometricEnrollment(true)',
    'KeyPermanentlyInvalidatedException',
    'getBiometricCapabilities',
    'enrollBiometric',
    'authenticateBiometric',
    'removeBiometric',
    'setLargeIcon',
    '0xFFE05A4F',
    'ic_flame',
  ];
  for (const rel of activities) {
    const src = fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');
    for (const token of required) {
      assert.ok(src.includes(token), `${rel} missing ${token}`);
    }
  }
});

test('Windows EXE context menu, native app CSS feel, Profile security modes, and AuthPage biometric login are wired', () => {
  const mainJs = fs.readFileSync(path.resolve(process.cwd(), 'apps/windows-exe/main.js'), 'utf8');
  assert.match(mainJs, /context-menu/);
  assert.match(mainJs, /params\.isEditable/);
  assert.match(mainJs, /setAppUserModelId\('com\.sigre\.quessua\.desktop'\)/);

  const css = fs.readFileSync(path.resolve(process.cwd(), 'src/index.css'), 'utf8');
  assert.match(css, /html\.sigre-native-app[\s\S]*overscroll-behavior-y:\s*contain/);
  assert.match(css, /-webkit-tap-highlight-color:\s*transparent/);
  assert.match(css, /-webkit-touch-callout:\s*none/);
  assert.match(css, /user-select:\s*text/);

  const profile = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/profile/ProfileOptionsSection.tsx'),
    'utf8'
  );
  assert.match(profile, /btn-modos-seguranca/);
  assert.match(profile, /Modos de segurança/);
  assert.match(profile, /triggerOpenSecurityModesModal/);

  const authPage = fs.readFileSync(path.resolve(process.cwd(), 'src/components/pages/AuthPage.tsx'), 'utf8');
  assert.match(authPage, /biometric-login-btn/);
  assert.match(authPage, /authenticateBiometric/);
  assert.match(authPage, /recordApkNewAccountRegistration/);
  assert.match(authPage, /onboarding_new_15/);

  const appSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf8');
  assert.match(appSrc, /<SecurityModesModal/);
  assert.match(appSrc, /incrementApkOpenCount/);
});
