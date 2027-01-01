import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { triggerHaptic, HAPTIC_PATTERNS } from '../utils/haptics';
import {
  isTextInputElement,
  readViewportMetrics,
} from '../hooks/useVisualViewportKeyboard';

const ROOT = path.resolve(process.cwd());
const readSrc = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

function withMockGlobals(
  overrides: { window?: unknown; navigator?: unknown },
  fn: () => void
) {
  const prevWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const prevNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  try {
    if ('window' in overrides) {
      Object.defineProperty(globalThis, 'window', {
        value: overrides.window,
        configurable: true,
        writable: true,
      });
    }
    if ('navigator' in overrides) {
      Object.defineProperty(globalThis, 'navigator', {
        value: overrides.navigator,
        configurable: true,
        writable: true,
      });
    }
    fn();
  } finally {
    if (prevWindow) {
      Object.defineProperty(globalThis, 'window', prevWindow);
    } else {
      delete (globalThis as Record<string, unknown>).window;
    }
    if (prevNavigator) {
      Object.defineProperty(globalThis, 'navigator', prevNavigator);
    } else {
      delete (globalThis as Record<string, unknown>).navigator;
    }
  }
}

test('haptics.ts dispara os 4 padrões calibrados e respeita prefers-reduced-motion', () => {
  const calls: Array<number | number[]> = [];
  const vibrate = (pattern: number | number[]) => {
    calls.push(pattern);
    return true;
  };

  withMockGlobals(
    {
      window: { matchMedia: () => ({ matches: false }) },
      navigator: { vibrate },
    },
    () => {
      assert.equal(triggerHaptic('selection'), true);
      assert.equal(triggerHaptic('success'), true);
      assert.equal(triggerHaptic('warning'), true);
      assert.equal(triggerHaptic('seal'), true);
    }
  );

  assert.deepEqual(calls, [
    HAPTIC_PATTERNS.selection,
    HAPTIC_PATTERNS.success,
    HAPTIC_PATTERNS.warning,
    HAPTIC_PATTERNS.seal,
  ]);
  assert.equal(HAPTIC_PATTERNS.selection, 8);
  assert.deepEqual(HAPTIC_PATTERNS.success, [12, 30, 18]);
  assert.deepEqual(HAPTIC_PATTERNS.warning, [20, 40, 20]);
  assert.deepEqual(HAPTIC_PATTERNS.seal, [15, 25, 30]);

  const reducedCalls: Array<number | number[]> = [];
  withMockGlobals(
    {
      window: { matchMedia: () => ({ matches: true }) },
      navigator: {
        vibrate: (p: number | number[]) => {
          reducedCalls.push(p);
          return true;
        },
      },
    },
    () => {
      assert.equal(triggerHaptic('selection'), false);
      assert.equal(triggerHaptic('seal'), false);
    }
  );
  assert.equal(reducedCalls.length, 0);

  withMockGlobals(
    {
      window: { matchMedia: () => ({ matches: false }) },
      navigator: {},
    },
    () => {
      assert.equal(triggerHaptic('success'), false);
    }
  );
});

test('useVisualViewportKeyboard detecta abertura de teclado virtual, inset e campos de texto', () => {
  assert.equal(isTextInputElement({ tagName: 'INPUT', type: 'text' } as unknown as Element), true);
  assert.equal(isTextInputElement({ tagName: 'INPUT', type: 'number' } as unknown as Element), true);
  assert.equal(isTextInputElement({ tagName: 'TEXTAREA' } as unknown as Element), true);
  assert.equal(isTextInputElement({ tagName: 'SELECT' } as unknown as Element), true);
  assert.equal(isTextInputElement({ tagName: 'INPUT', type: 'checkbox' } as unknown as Element), false);
  assert.equal(isTextInputElement({ tagName: 'BUTTON' } as unknown as Element), false);
  assert.equal(isTextInputElement(null), false);

  withMockGlobals(
    {
      window: {
        innerWidth: 390,
        innerHeight: 844,
        visualViewport: { height: 844, offsetTop: 0 },
      },
    },
    () => {
      const closed = readViewportMetrics(false);
      assert.equal(closed.isKeyboardOpen, false);
      assert.equal(closed.keyboardInset, 0);
      assert.equal(closed.viewportHeight, 844);
    }
  );

  withMockGlobals(
    {
      window: {
        innerWidth: 390,
        innerHeight: 844,
        visualViewport: { height: 544, offsetTop: 0 },
      },
    },
    () => {
      const open = readViewportMetrics(true);
      assert.equal(open.isKeyboardOpen, true);
      assert.equal(open.keyboardInset, 300);
      assert.equal(open.viewportHeight, 544);
    }
  );

  const hookSrc = readSrc('src/hooks/useVisualViewportKeyboard.ts');
  assert.match(hookSrc, /--sigre-vv-height/);
  assert.match(hookSrc, /addEventListener\('focusin'/);
  assert.match(hookSrc, /addEventListener\('focusout'/);
});

test('Passos 1 & 2: Pontos cegos de teclado corrigidos em ModalShell, MobileFloatingNav, SaveFeedbackProvider e ChatRoomView', () => {
  const primitives = readSrc('src/components/ui/SigrePrimitives.tsx');
  assert.match(
    primitives,
    /max-md:h-\[var\(--modal-sheet-max-h,100dvh\)\] max-md:max-h-\[var\(--modal-sheet-max-h,100dvh\)\]/
  );
  assert.match(primitives, /max-md:items-end/);
  assert.match(primitives, /onFocusCapture=\{handleModalFocusCapture\}/);
  assert.match(primitives, /scrollIntoView\(\{ block: 'nearest', behavior: 'smooth' \}\)/);

  const mobileNav = readSrc('src/components/MobileFloatingNav.tsx');
  assert.match(mobileNav, /useVisualViewportKeyboard/);
  assert.match(mobileNav, /opacity-0 translate-y-4 pointer-events-none/);

  const toast = readSrc('src/components/ui/SaveFeedbackProvider.tsx');
  assert.match(toast, /useVisualViewportKeyboard/);
  assert.match(toast, /top-\[calc\(64px\+env\(safe-area-inset-top,0px\)\)\]/);
  assert.match(toast, /triggerHaptic\(isUndoActionLabel\(toast\.actionLabel\) \? 'warning' : 'selection'\)/);

  const chat = readSrc('src/components/chat/ChatRoomView.tsx');
  assert.doesNotMatch(chat, /navigator\.vibrate\(/, 'ChatRoomView deve usar triggerHaptic em vez de navigator.vibrate directo');
  assert.match(chat, /triggerHaptic\('selection'\)/);
  assert.match(chat, /height:\s*'var\(--sigre-chat-viewport-h, 100dvh\)'/);
  assert.match(chat, /max-h-\[28dvh\]/);
});

test('Passos 1 & 2: Física tátil global, sombras corrigidas e raios concêntricos aplicados', () => {
  const primitives = readSrc('src/components/ui/SigrePrimitives.tsx');
  assert.match(primitives, /secondary:\s*'[^']*active:scale-\[0\.97\]/);
  assert.match(primitives, /ghost:\s*'[^']*active:scale-\[0\.97\]/);
  assert.match(primitives, /danger:\s*'[^']*active:scale-\[0\.97\]/);

  const teacher = readSrc('src/components/pages/TeacherClassPage.tsx');
  assert.match(teacher, /triggerHaptic\('selection'\)/);
  assert.match(teacher, /Ver Lista de Alunos/);

  const cockpit = readSrc('src/components/common/RoleMissionCockpit.tsx');
  assert.match(cockpit, /rounded-\[26px\]/);
  assert.match(cockpit, /rounded-\[12px\][\s\S]*?active:scale-\[0\.98\]/);
  assert.match(cockpit, /triggerHaptic\('selection'\)/);

  const seal = readSrc('src/components/common/InstitutionalSealCard.tsx');
  assert.match(seal, /triggerHaptic\('seal'\)/);
  assert.match(seal, /triggerHaptic\('success'\)/);
  assert.match(seal, /rounded-\[24px\][\s\S]*?rounded-\[18px\][\s\S]*?rounded-\[12px\]/);

  const landing = readSrc('src/components/pages/PublicLandingPage.tsx');
  assert.doesNotMatch(landing, /shadow-\[[^\]]*rgba\(224,\s+90,\s+79/);
  assert.match(landing, /shadow-\[0_10px_24px_-6px_rgba\(224,90,79,0\.38\)\]/);

  const auth = readSrc('src/components/pages/AuthPage.tsx');
  assert.doesNotMatch(auth, /shadow-\[[^\]]*rgba\(224,\s+90,\s+79/);
  assert.match(auth, /shadow-\[0_6px_20px_rgba\(224,90,79,0\.25\)\]/);

  const profileCard = readSrc('src/components/profile/TeacherCompleteProfileCard.tsx');
  assert.match(profileCard, /shadow-\[var\(--shadow-soft-card\)\]/);

  const roomModal = readSrc('src/components/modals/RoomRegistrationModal.tsx');
  assert.doesNotMatch(roomModal, /rounded-\[20px\]/, 'RoomRegistrationModal não deve usar rounded-[20px] apertado dentro do modal');
  assert.match(roomModal, /rounded-\[14px\]/);
});
