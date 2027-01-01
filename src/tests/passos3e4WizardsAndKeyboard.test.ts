import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(process.cwd());
const readSrc = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('CSS: Transições laterais de wizard (.sigre-step-enter / .sigre-step-enter-back) com reduced-motion', () => {
  const css = readSrc('src/index.css');
  assert.match(css, /@keyframes sigre-step-enter/);
  assert.match(css, /@keyframes sigre-step-enter-back/);
  assert.match(css, /\.sigre-step-enter\s*\{[\s\S]*320ms cubic-bezier\(0\.22, 1, 0\.36, 1\)/);
  assert.match(css, /\.sigre-step-enter-back\s*\{[\s\S]*320ms cubic-bezier\(0\.22, 1, 0\.36, 1\)/);
  assert.match(
    css,
    /@media \(prefers-reduced-motion: reduce\)[\s\S]*\.sigre-step-enter[\s\S]*animation:\s*none/
  );
});

test('Passo 3 (Objectivo 1): PublicLandingPage e AuthPage unificados ao sistema visual SIGRE e sem blocos isolados legados', () => {
  const landing = readSrc('src/components/pages/PublicLandingPage.tsx');
  assert.doesNotMatch(landing, /from ['"]lucide-react['"]/);
  assert.doesNotMatch(landing, /#1F1F1F|#5F6368|#C4C7C5|#F2F2F7/);
  assert.match(landing, /SigreIcon/);
  assert.match(landing, /triggerHaptic/);
  assert.match(landing, /bg-\[#F3F5F8\]/);
  assert.match(landing, /rounded-\[24px\]/);
  assert.match(landing, /sigre-step-enter/);

  const auth = readSrc('src/components/pages/AuthPage.tsx');
  assert.doesNotMatch(auth, /from ['"]lucide-react['"]/);
  assert.doesNotMatch(auth, /sigre-register-scope/);
  assert.doesNotMatch(auth, /#1F1F1F|#5F6368|#C4C7C5|#F2F2F7|#E1E3E8|#232529/);
  assert.match(auth, /SigreIcon/);
  assert.match(auth, /triggerHaptic/);
  assert.match(auth, /useVisualViewportKeyboard/);
});

test('Passo 3 (Objectivo 1): AuthPage usa wizard atómico de 5 passos com auto-avanço, scaleX e CTA acima do teclado', () => {
  const auth = readSrc('src/components/pages/AuthPage.tsx');
  assert.match(auth, /useState<1 \| 2 \| 3 \| 4 \| 5>\(1\)/);
  assert.match(auth, /Passo <strong id="currentStep"[^>]*>\{regStep\}<\/strong> de 5/);
  assert.match(auth, /scaleX\(\$\{regStep \/ 5\}\)/);
  assert.match(auth, /scheduleAutoAdvance/);
  assert.match(auth, /180/);
  assert.match(auth, /window\.clearTimeout\(autoAdvanceTimerRef\.current\)/);
  assert.match(auth, /sigre-step-enter-back/);
  assert.match(auth, /bottom:\s*`\$\{keyboardInset\}px`/);
  assert.match(auth, /onFocusCapture/);
});

test('Passo 3 (Objectivo 2): TeacherCompleteProfileCard, RoomRegistrationModal e QuickServicesPage divididos em wizards progressivos', () => {
  const teacherCard = readSrc('src/components/profile/TeacherCompleteProfileCard.tsx');
  assert.doesNotMatch(teacherCard, /from ['"]lucide-react['"]/);
  assert.match(teacherCard, /SigreIcon/);
  assert.match(teacherCard, /triggerHaptic/);
  assert.match(teacherCard, /scaleX\(\$\{wizardStep \/ 3\}\)/);
  assert.match(teacherCard, /hasPendingEditsRef/);
  assert.match(teacherCard, /saveTeacher\([\s\S]*skipRemoteSync:\s*true/);

  const roomModal = readSrc('src/components/modals/RoomRegistrationModal.tsx');
  assert.match(roomModal, /SigreIcon/);
  assert.match(roomModal, /triggerHaptic/);
  assert.match(roomModal, /scaleX\(\$\{turmaStep \/ 3\}\)/);
  assert.match(roomModal, /initializedTargetKeyRef/);
  assert.match(roomModal, /Espaço & Turno/);
  assert.match(roomModal, /Classe & Currículo/);
  assert.match(roomModal, /Identidade da Turma/);
  assert.match(roomModal, /room_only/);

  const quick = readSrc('src/components/pages/QuickServicesPage.tsx');
  assert.match(quick, /useState<1 \| 2 \| 3 \| 4>\(1\)/);
  assert.match(quick, /scaleX\(\$\{modalStep \/ 4\}\)/);
  assert.match(quick, /Requerente & Contacto/);
  assert.match(quick, /Filiação & Identificação/);
  assert.match(quick, /Dados do Documento/);
  assert.match(quick, /Revisão & Submissão/);
  assert.match(quick, /if \(!values\.localEscola\)/);
  assert.match(quick, /if \(!values\.anoFerias \|\| !values\.diasFerias\)/);
  assert.match(quick, /rounded-\[14px\][^"']*border-\[#E8E8ED\][^"']*text-\[#1E2024\]/);
  assert.match(quick, /triggerHaptic/);
});

test('Passo 4 (Objectivo 3): Caderneta mobile em TeacherClassPage adapta-se ao teclado virtual com Accessory Bar h-12', () => {
  const teacher = readSrc('src/components/pages/TeacherClassPage.tsx');
  assert.match(teacher, /useVisualViewportKeyboard/);
  assert.match(teacher, /data-grade-student-index=\{idx\}/);
  assert.match(teacher, /handleFocusNextGradeStudent/);
  assert.match(teacher, /isAtLastGradeStudent/);
  assert.match(teacher, /!nextInput\.disabled/);
  assert.match(teacher, /handleSaveConsolidatedGrades/);
  assert.match(teacher, /id="btn-mobile-next-student-grade"/);
  assert.match(teacher, /isAtLastGradeStudent \? 'Concluir' : 'Próximo aluno ↵'/);
  assert.match(teacher, /disabled=\{safeConsolidatedStudents\.length === 0 \|\| !canEditCurrentMiniPauta\}/);
  assert.match(teacher, /id="btn-mobile-save-grades-accessory"/);
  assert.match(teacher, /Guardar notas/);
  assert.match(teacher, /md:hidden fixed left-0 right-0 z-40 h-12/);
  assert.match(teacher, /style=\{\{\s*bottom:\s*`\$\{keyboardInset\}px`\s*\}\}/);
  assert.match(teacher, /isKeyboardOpen \? 'max-md:hidden' : ''/);
  assert.match(teacher, /scrollIntoView\(\{\s*block:\s*'center',\s*behavior:\s*'smooth'\s*\}\)/);
});
