import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  INIDE_EDUCATION_CYCLES,
  INIDE_OFFICIAL_CATALOG,
  cleanMaterialTitle,
  mergeCatalogAndMaterials,
  normalizeGradeLevel,
} from '../data/inideOfficialCatalog';
import {
  buildContentDisposition,
  isPdfBuffer,
  isSafePublicHttpUrl,
  resolveConfinedPath,
  resolveIndirectPdfUrl,
} from '../../server/inideMaterialsRoutes';
import type { InideMaterialItem } from '../types';

test('INIDE catalog contains real official INADE and Xilonga PDFs across all 3 kinds', () => {
  const kinds = new Set(INIDE_OFFICIAL_CATALOG.map((c) => c.kind));
  assert.ok(kinds.has('programa'));
  assert.ok(kinds.has('manual'));
  assert.ok(kinds.has('guia_metodologico'));
  assert.ok(INIDE_OFFICIAL_CATALOG.length >= 80, `Expected >= 80 real official items, got ${INIDE_OFFICIAL_CATALOG.length}`);
  for (const entry of INIDE_OFFICIAL_CATALOG) {
    assert.ok(
      entry.sourcePdfUrl.startsWith('https://inade.gov.ao/') ||
        entry.sourcePdfUrl.startsWith('https://xilonga.med.gov.ao/'),
      `Non-official PDF URL in ${entry.id}: ${entry.sourcePdfUrl}`
    );
  }
});

test('mergeCatalogAndMaterials prioritizes dynamic items with PDF over catalog items', () => {
  const dynamicItem: InideMaterialItem = {
    id: 'inide-dyn1234',
    inideCode: 'INADE / MED',
    title: 'Matemática',
    kind: 'programa',
    subjectArea: 'Matemática',
    gradeLevel: '1ª classe',
    educationCycle: 'Ensino Primário',
    editionYear: '2025',
    publisher: 'INADE',
    curricularUnits: ['Números'],
    attachmentName: 'matematica-1.pdf',
    attachmentDataUrl: '/api/inide-materials/file/inide-dyn1234',
    suppliedBy: 'Administração',
    updatedAt: '2026-12-01T00:00:00.000Z',
  };

  const merged = mergeCatalogAndMaterials([dynamicItem]);
  const math1 = merged.filter(
    (m) =>
      m.kind === 'programa' &&
      normalizeGradeLevel(m.gradeLevel) === '1.ª Classe' &&
      m.subjectArea === 'Matemática'
  );
  assert.equal(math1.length, 1);
  assert.equal(math1[0].id, 'inide-dyn1234');
  assert.equal(math1[0].hasDownloadableFile, true);
  assert.equal(cleanMaterialTitle(math1[0].title), 'Matemática');
});

test('isSafePublicHttpUrl blocks SSRF targets and accepts public HTTPS URLs', () => {
  assert.equal(isSafePublicHttpUrl('https://archive.org/download/test/test.pdf').safe, true);
  assert.equal(isSafePublicHttpUrl('http://localhost:3000/secret').safe, false);
  assert.equal(isSafePublicHttpUrl('http://127.0.0.1/admin').safe, false);
  assert.equal(isSafePublicHttpUrl('http://169.254.169.254/latest/meta-data/').safe, false);
  assert.equal(isSafePublicHttpUrl('http://10.0.0.1/internal.pdf').safe, false);
  assert.equal(isSafePublicHttpUrl('http://192.168.1.5/doc.pdf').safe, false);
  assert.equal(isSafePublicHttpUrl('http://172.16.0.10/doc.pdf').safe, false);
  assert.equal(isSafePublicHttpUrl('http://[::1]/doc.pdf').safe, false);
  assert.equal(isSafePublicHttpUrl('file:///etc/passwd').safe, false);
  assert.equal(isSafePublicHttpUrl('https://user:pass@example.com/a.pdf').safe, false);
});

test('resolveConfinedPath prevents path traversal and null bytes', () => {
  const base = path.resolve(process.cwd(), 'data', 'inide-uploads');
  const ok = resolveConfinedPath(base, 'inide-abc123.pdf');
  assert.ok(ok.startsWith(base + path.sep));
  const stripped = resolveConfinedPath(base, '../../etc/passwd');
  assert.equal(path.basename(stripped), 'passwd');
  assert.ok(stripped.startsWith(base + path.sep));
  assert.throws(() => resolveConfinedPath(base, ''));
  assert.throws(() => resolveConfinedPath(base, 'a\0b.pdf'));
});

test('isPdfBuffer checks exact %PDF- magic signature', () => {
  assert.equal(isPdfBuffer(Buffer.from('%PDF-1.7\n...')), true);
  assert.equal(isPdfBuffer(Buffer.from('<html>not pdf</html>')), false);
  assert.equal(isPdfBuffer(Buffer.from('%PD')), false);
});

test('resolveIndirectPdfUrl resolves Google Drive and Dropbox links', () => {
  assert.equal(
    resolveIndirectPdfUrl('https://drive.google.com/file/d/1AbCdEfGh_123/view?usp=sharing'),
    'https://drive.google.com/uc?export=download&id=1AbCdEfGh_123'
  );
  assert.equal(
    resolveIndirectPdfUrl('https://www.dropbox.com/s/xyz/doc.pdf?dl=0'),
    'https://www.dropbox.com/s/xyz/doc.pdf?dl=1'
  );
});

test('public pdf.worker.min.mjs exists and is non-empty', () => {
  const workerPath = path.resolve(process.cwd(), 'public', 'pdf.worker.min.mjs');
  assert.ok(fs.existsSync(workerPath));
  const stat = fs.statSync(workerPath);
  assert.ok(stat.size > 100_000);
});

test('Pedido de Vaga moved inside Serviços SIGRE and renamed cleanly', () => {
  const cadastroSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/pages/CadastroDocenteVagaSection.tsx'),
    'utf-8'
  );
  assert.equal(cadastroSrc.includes('Registo Docente — Pedido de Vaga'), false);
  assert.equal(cadastroSrc.includes('Pedido de Vaga'), true);

  const declSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/pages/DeclaracaoEfectividadePage.tsx'),
    'utf-8'
  );
  assert.equal(declSrc.includes('Registo Docente — Pedido de Vaga'), false);
  assert.equal(declSrc.includes("label: 'Pedido de Vaga'"), true);

  const shellSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/layout/DesktopAppShell.tsx'),
    'utf-8'
  );
  assert.equal(shellSrc.includes("id: 'rail-cadastro-docente'"), false);
  assert.equal(shellSrc.includes("label: 'Materiais e Programas'"), true);

  const navSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/Navbar.tsx'),
    'utf-8'
  );
  assert.equal(navSrc.includes('dropdown-pedido-vaga-docente-btn'), false);
  assert.equal(navSrc.includes("id: 'm-cadastro-docente'"), false);
  assert.equal(navSrc.includes('Materiais e Programas'), true);
});

test('INIDE UI uses strictly SIGRE palette and removes redundant route subtitles', () => {
  const catalogSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/data/inideOfficialCatalog.ts'),
    'utf-8'
  );
  assert.equal(/#2563eb|#3b82f6|#1d4ed8|#0f766e|#14b8a6/i.test(catalogSrc), false);

  const panelSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/inide/InideMaterialsPanel.tsx'),
    'utf-8'
  );
  assert.equal(/\b(emerald|amber|green|blue|teal|yellow|purple|violet|indigo|sky|brown)-/.test(panelSrc), false);
  assert.equal(panelSrc.includes('selectedMaterial.educationCycle} · ${selectedMaterial.gradeLevel}'), false);
  assert.equal(panelSrc.includes('PDF pronto'), false);
  assert.equal(panelSrc.includes('fallbackPdfItem'), false);

  const readerSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/inide/PdfCanvasReader.tsx'),
    'utf-8'
  );
  assert.equal(readerSrc.includes('generateInideCurriculumPdfBytes'), false);
  assert.ok(INIDE_EDUCATION_CYCLES.length === 6);
});

test('App.tsx routes Materiais e Programas in URL parse, titles, and handleSelectPageImpl', () => {
  const appSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf-8');
  assert.ok(appSrc.includes("pageParam === 'materiais-programas'"), 'Missing URL parse route for materiais-programas');
  assert.ok(appSrc.includes("navigateInstant('materiais-programas')"), 'Missing click handler route for materiais-programas');
  assert.ok(appSrc.includes("'materiais-programas': 'Materiais e Programas"), 'Missing title for materiais-programas');
});

test('buildContentDisposition generates safe ASCII fallback and UTF-8 filename*', () => {
  const disp = buildContentDisposition('Programa de Língua Portuguesa — 6.ª Classe.pdf', true);
  assert.ok(disp.startsWith('attachment; filename="'));
  assert.ok(disp.includes('filename*=UTF-8\'\''));
  assert.ok(disp.includes('Programa%20de%20L%C3%ADngua%20Portuguesa'));
});

test('PDF proxy and reader include HEAD fallback, retry, and magic-byte download validation', () => {
  const routesSrc = fs.readFileSync(path.resolve(process.cwd(), 'server/inideMaterialsRoutes.ts'), 'utf-8');
  assert.ok(routesSrc.includes('fetchSafeWithRetry'));
  assert.ok(routesSrc.includes("res.setHeader('Accept-Ranges', 'none')"));
  assert.ok(routesSrc.includes("Range: 'bytes=0-0'"));

  const readerSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/inide/PdfCanvasReader.tsx'), 'utf-8');
  assert.ok(readerSrc.includes('loadViaDirectFetch'));
  assert.ok(readerSrc.includes('hasPdfMagicBytes'));
  assert.ok(readerSrc.includes('setDownloadError'));
});

test('Acervo Curricular INIDE is strictly read-only (no add/import/delete)', () => {
  const pageSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/pages/InideMaterialsPage.tsx'), 'utf-8');
  assert.ok(pageSrc.includes('const canSupply = false;'));

  const panelSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/inide/InideMaterialsPanel.tsx'), 'utf-8');
  assert.equal(panelSrc.includes('Adicionar PDF'), false);
  assert.equal(panelSrc.includes('Adicionar documento'), false);
  assert.ok(panelSrc.includes('canSupply={false}'));

  const routesSrc = fs.readFileSync(path.resolve(process.cwd(), 'server/inideMaterialsRoutes.ts'), 'utf-8');
  assert.ok(routesSrc.includes('readOnlyCatalogGuard'));
  assert.ok(routesSrc.includes("app.post('/api/admin/inide-materials/upload', readOnlyCatalogGuard)"));
  assert.ok(routesSrc.includes("app.delete('/api/admin/inide-materials/:id', readOnlyCatalogGuard)"));
});

