import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  A4_LANDSCAPE_WIDTH_PX,
  A4_PORTRAIT_WIDTH_PX,
  computeA4FitScale,
} from '../components/documents/A4ScaledPreviewShell.tsx';
import {
  OFFLINE_EXPORT_ENGINE_MESSAGE,
  OfflineExportError,
  getUserFriendlyExportError,
  isOfflineOrChunkError,
  safeDynamicImport,
} from '../utils/safeDynamicImport.ts';

const ROOT = path.resolve(process.cwd());

function readRel(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

describe('Passo 2 — A4ScaledPreviewShell scale math', () => {
  it('scales A4 portrait (794px) cleanly for 360px mobile viewports', () => {
    const scale = computeA4FitScale(340, A4_PORTRAIT_WIDTH_PX);
    assert.ok(scale > 0.4 && scale < 0.45, `Expected ~0.428, got ${scale}`);
  });

  it('scales A4 landscape (1123px) cleanly for 360px mobile viewports', () => {
    const scale = computeA4FitScale(340, A4_LANDSCAPE_WIDTH_PX);
    assert.ok(scale >= 0.28 && scale < 0.35, `Expected ~0.303, got ${scale}`);
  });

  it('clamps scale to 1.0 on desktop widths wider than A4', () => {
    assert.equal(computeA4FitScale(1280, A4_PORTRAIT_WIDTH_PX), 1);
    assert.equal(computeA4FitScale(1440, A4_LANDSCAPE_WIDTH_PX), 1);
  });

  it('handles zero or non-finite inputs safely', () => {
    assert.equal(computeA4FitScale(0, A4_PORTRAIT_WIDTH_PX), 1);
    assert.equal(computeA4FitScale(NaN, A4_PORTRAIT_WIDTH_PX), 1);
    assert.equal(computeA4FitScale(360, 0), 1);
  });
});

describe('Passo 2 — safeDynamicImport offline resilience', () => {
  it('detects dynamic chunk / network errors', () => {
    assert.equal(
      isOfflineOrChunkError(new Error('Failed to fetch dynamically imported module: https://x/chunk.js')),
      true
    );
    assert.equal(isOfflineOrChunkError({ name: 'ChunkLoadError', message: 'Loading chunk 12 failed.' }), true);
    assert.equal(isOfflineOrChunkError(new Error('Syntax error in unrelated code')), false);
  });

  it('throws OfflineExportError with PT-AO message on offline chunk error', async () => {
    await assert.rejects(
      () =>
        safeDynamicImport('exceljs', async () => {
          throw new Error('Failed to fetch dynamically imported module: /assets/exceljs.js');
        }),
      (err: unknown) => {
        assert.ok(err instanceof OfflineExportError);
        assert.equal(err.message, OFFLINE_EXPORT_ENGINE_MESSAGE);
        assert.equal(err.engine, 'exceljs');
        return true;
      }
    );
  });

  it('never leaks raw error messages via getUserFriendlyExportError', () => {
    const raw = new Error('INTERNAL_STACK_SECRET_XYZ');
    const friendly = getUserFriendlyExportError(raw, 'Erro amigável.');
    assert.equal(friendly, 'Erro amigável.');
    assert.ok(!friendly.includes('INTERNAL_STACK_SECRET_XYZ'));

    const offline = new OfflineExportError('jspdf', raw);
    assert.equal(getUserFriendlyExportError(offline, 'Erro amigável.'), OFFLINE_EXPORT_ENGINE_MESSAGE);
  });
});

describe('Passo 2 — Structural guarantees across A4 & export modules', () => {
  const sixSections = [
    'src/components/pages/DeclaracaoEfectividadePage.tsx',
    'src/components/pages/DeclaracaoServicoSection.tsx',
    'src/components/pages/FichaAvaliacaoSection.tsx',
    'src/components/pages/GuiaFeriasSection.tsx',
    'src/components/pages/GuiaColocacaoSection.tsx',
    'src/components/pages/CadastroDocenteVagaSection.tsx',
  ];

  it('removes min-w-[640px] and uses A4ScaledPreviewShell + useVisualViewportKeyboard in all 6 sections', () => {
    for (const file of sixSections) {
      const content = readRel(file);
      assert.ok(!content.includes('min-w-[640px]'), `${file} still contains min-w-[640px]`);
      assert.ok(content.includes('A4ScaledPreviewShell'), `${file} missing A4ScaledPreviewShell`);
      assert.ok(content.includes('useVisualViewportKeyboard'), `${file} missing useVisualViewportKeyboard`);
      assert.ok(!/setTimeout\([^)]*,\s*(60|65)\s*\)/.test(content), `${file} still has setTimeout(60/65) race`);
    }
  });

  it('removes artificial 120ms delays and uses A4ScaledPreviewShell landscape + seal in PautaPdfExportModal', () => {
    const content = readRel('src/components/modals/PautaPdfExportModal.tsx');
    assert.ok(!/setTimeout\([^)]*,\s*120\s*\)/.test(content), 'PautaPdfExportModal still has 120ms delay');
    assert.ok(content.includes('runWithActionProgress'), 'PautaPdfExportModal missing runWithActionProgress');
    assert.ok(content.includes('orientation="landscape"'), 'PautaPdfExportModal missing landscape A4ScaledPreviewShell');
    assert.ok(content.includes('InstitutionalSealCard'), 'PautaPdfExportModal missing InstitutionalSealCard');
  });

  it('wires InstitutionalSealCard in BoletimMatriculaModal, OfficialDocumentModal, and SchoolSecretariatHub', () => {
    for (const file of [
      'src/components/modals/BoletimMatriculaModal.tsx',
      'src/components/quick-services/OfficialDocumentModal.tsx',
      'src/components/secretaria/SchoolSecretariatHub.tsx',
    ]) {
      const content = readRel(file);
      assert.ok(content.includes('InstitutionalSealCard'), `${file} missing InstitutionalSealCard`);
      assert.ok(content.includes('getUserFriendlyExportError'), `${file} missing getUserFriendlyExportError`);
    }
  });

  it('freezes first data column across wide tables in SigeOfficialViewerModal', () => {
    const content = readRel('src/components/sige/SigeOfficialViewerModal.tsx');
    const stickyMatches = content.match(/sticky left-\[40px\]/g) || [];
    assert.ok(stickyMatches.length >= 16, `Expected frozen columns across all tabs, got ${stickyMatches.length}`);
    assert.ok(content.includes('getUserFriendlyExportError'), 'SigeOfficialViewerModal missing safe export errors');
  });

  it('prevents multi-page truncation for FichaAvaliacaoSection in src/index.css and DeclaracaoEfectividadePage.tsx', () => {
    const css = readRel('src/index.css');
    assert.ok(css.includes('#ficha-avaliacao-a4-sheet'), 'index.css missing multi-page print override for #ficha-avaliacao-a4-sheet');
    assert.ok(css.includes('max-height: none !important'), 'index.css missing max-height: none !important');

    const page = readRel('src/components/pages/DeclaracaoEfectividadePage.tsx');
    assert.ok(
      page.includes('html:has(#ficha-avaliacao-a4-sheet) #declaracao-efectividade-page > main > div > div'),
      'DeclaracaoEfectividadePage.tsx missing inline ancestor override for #ficha-avaliacao-a4-sheet'
    );
    assert.ok(
      page.includes('body:has(#ficha-avaliacao-a4-sheet)'),
      'DeclaracaoEfectividadePage.tsx missing body:has(#ficha-avaliacao-a4-sheet) override'
    );
  });

  it('uses runWithActionProgress in angolanSchoolDocuments.ts', () => {
    const content = readRel('src/components/secretaria/angolanSchoolDocuments.ts');
    assert.ok(content.includes('runWithActionProgress'), 'angolanSchoolDocuments missing runWithActionProgress');
    assert.ok(content.includes('loadJsPdfSafe'), 'angolanSchoolDocuments missing loadJsPdfSafe');
  });
});
