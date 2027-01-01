import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(process.cwd());
const readSrc = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('Hotfix B #1: Navbar e MobileFloatingNav eliminam #f75142 e usam exclusivamente var(--sigre-accent) / #E05A4F', () => {
  const navbar = readSrc('src/components/Navbar.tsx');
  const mobileNav = readSrc('src/components/MobileFloatingNav.tsx');

  assert.doesNotMatch(navbar, /#f75142/i, 'Navbar.tsx não pode manter o vermelho legado #f75142');
  assert.doesNotMatch(mobileNav, /#f75142/i, 'MobileFloatingNav.tsx não pode manter o vermelho legado #f75142');

  assert.match(navbar, /bg-\[var\(--sigre-accent\)\]/);
  assert.match(mobileNav, /bg-\[var\(--sigre-accent\)\] hover:bg-\[var\(--sigre-accent-hover\)\]/);
});

test('Hotfix B #2: SaveFeedbackProvider posiciona toast + Desfazer acima do FAB mobile (bottom 156px) sem quebrar desktop', () => {
  const src = readSrc('src/components/ui/SaveFeedbackProvider.tsx');
  assert.match(
    src,
    /bottom-\[calc\(156px\+env\(safe-area-inset-bottom,0px\)\)\]\s+left-3\s+right-3\s+md:left-auto\s+md:bottom-6\s+md:right-6/
  );
  assert.match(src, /md:w-\[400px\]/);
});

test('Hotfix B #3: TeacherClassPage expõe Quick Switcher mobile-first deslizável sem muro vertical md:hidden', () => {
  const src = readSrc('src/components/pages/TeacherClassPage.tsx');
  assert.match(src, /id="teacher-grade-quick-switcher"/);
  assert.doesNotMatch(
    src,
    /id="teacher-grade-quick-switcher"\s+className="hidden md:flex/,
    'Quick Switcher não pode estar oculto em mobile com hidden md:flex'
  );
  assert.match(src, /id="teacher-grade-quick-switcher"[\s\S]{0,600}overflow-x-auto no-scrollbar/);
  assert.match(src, /id="teacher-grade-quick-switcher"[\s\S]*?<span>Notas<\/span>[\s\S]*?<span>Faltas<\/span>[\s\S]*?<span>Histórico<\/span>/);
});

test('Hotfix B #4: RoleMissionCockpit adapta CTAs longos, Integridade das Cadernetas e rodapé de Fecho Trimestral a 360px', () => {
  const src = readSrc('src/components/common/RoleMissionCockpit.tsx');
  assert.match(
    src,
    /label=\{`Lançar notas:[\s\S]{0,220}w-full sm:w-auto[\s\S]{0,80}whitespace-normal sm:whitespace-nowrap text-center leading-snug/
  );
  assert.match(
    src,
    /flex flex-col items-start gap-1\.5 sm:flex-row sm:items-center sm:justify-between/
  );
  assert.match(
    src,
    /flex flex-wrap items-center justify-between gap-3 pt-1[\s\S]{0,420}label="Revisar pautas"/
  );
});

test('Hotfix B #5: InstitutionalSealCard remove truncate da assinatura, index.css calibra stamp mobile/desktop e OfflineVaultBanner usa transição suave + z-40', () => {
  const seal = readSrc('src/components/common/InstitutionalSealCard.tsx');
  assert.match(seal, /break-words leading-snug">\s*\{signerName/);
  assert.match(seal, /break-words leading-snug">\s*\{signerRole\} · \{schoolName/);

  const css = readSrc('src/index.css');
  assert.match(css, /\.no-scrollbar\s*\{/);
  assert.match(css, /@keyframes sigre-seal-stamp[\s\S]{0,120}scale\(1\.14\) rotate\(-4deg\)/);
  assert.match(css, /@keyframes sigre-seal-stamp-desktop[\s\S]{0,120}scale\(1\.24\) rotate\(-6deg\)/);

  const banner = readSrc('src/components/common/OfflineVaultBanner.tsx');
  assert.match(banner, /sticky \$\{stickyOffsetClass\} z-40/);
  assert.match(banner, /transition-\[grid-template-rows,opacity\]/);
  assert.match(banner, /grid-rows-\[1fr\] opacity-100/);
  assert.match(banner, /grid-rows-\[0fr\] opacity-0 pointer-events-none/);
});
