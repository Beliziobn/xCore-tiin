import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

function walkSourceFiles(dir: string, files: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'tests' || entry.name === '__tests__' || entry.name === 'node_modules') {
        continue;
      }
      walkSourceFiles(fullPath, files);
    } else if (/\.(ts|tsx|css|svg)$/.test(entry.name)) {
      files.push(fullPath);
    }
  }
  return files;
}

test('Passo 1: Zero referências a tokens/hexes proibidos em src/ (--sigre-success, --sigre-warning, verde, âmbar, azul, #f75142)', () => {
  const forbiddenPattern =
    /--sigre-success|--sigre-warning|#15803D|#B45309|#DCFCE7|#FEF3C7|#0052CC|#4F81BD|#f75142|rgba\(\s*247\s*,\s*81\s*,\s*66|#B91C1C|#FEE2E2/i;

  const offenders: string[] = [];
  for (const file of walkSourceFiles(path.resolve('src'))) {
    const content = fs.readFileSync(file, 'utf8');
    const match = content.match(forbiddenPattern);
    if (match) {
      offenders.push(`${path.relative(process.cwd(), file)} -> ${match[0]}`);
    }
  }

  assert.deepEqual(offenders, [], `Encontradas cores/tokens proibidos: ${offenders.join(', ')}`);
});

test('Passo 1: src/index.css remapeia --sigre-danger para #C94237 e --sigre-danger-soft para #FDECEB', () => {
  const css = fs.readFileSync(path.resolve('src/index.css'), 'utf8');
  assert.match(css, /--sigre-danger:\s*#C94237;/);
  assert.match(css, /--sigre-danger-soft:\s*#FDECEB;/);
  assert.match(css, /@keyframes\s+sigre-offline-pulse/);
  assert.doesNotMatch(css, /--sigre-success|--sigre-warning/);
});

test('Passo 1: OfflineVaultBanner usa barra monocromática #1E2024 com ponto #E05A4F e copy concisa', () => {
  const banner = fs.readFileSync(path.resolve('src/components/common/OfflineVaultBanner.tsx'), 'utf8');
  assert.match(banner, /bg-\[#1E2024\]/);
  assert.match(banner, /bg-\[#E05A4F\]\s+sigre-offline-dot/);
  assert.match(banner, /Modo offline · Guardado localmente/);
  assert.match(banner, /por enviar/);
});

test('Passo 1: SaveFeedbackProvider e StatusPill seguem estritamente a paleta monocromática pura + #E05A4F', () => {
  const toastSrc = fs.readFileSync(path.resolve('src/components/ui/SaveFeedbackProvider.tsx'), 'utf8');
  const primSrc = fs.readFileSync(path.resolve('src/components/ui/SigrePrimitives.tsx'), 'utf8');

  assert.match(toastSrc, /cardClass:\s*'bg-\[#FFFFFF\] border-\[#E8E8ED\] text-\[#1E2024\]'/);
  assert.match(toastSrc, /cardClass:\s*'bg-\[#1E2024\] border-\[#383B42\] text-\[#FFFFFF\]'/);
  assert.match(toastSrc, /cardClass:\s*'bg-\[#FFFFFF\] border-\[#E05A4F\]\/40 text-\[#1E2024\]'/);
  assert.match(primSrc, /success:\s*'bg-\[var\(--sigre-ink\)\] text-white'/);
});
