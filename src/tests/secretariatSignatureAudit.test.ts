import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  enrichAndFilterAuditEntries,
  formatAuditDuration,
  inferAuditPage,
  mapUiSectionToAuditPage,
} from '../utils/auditExtract';
import {
  buildAngolanDocumentContent,
  buildStudentSubjectRows,
  cleanTurmaAndShift,
  DOC_TYPE_META,
  formatAngolanNumericDate,
  numberToPortugueseGrade,
  resolveCycleLabel,
  resolvePreviousGradeLabel,
  type IssuedDocType,
} from '../components/secretaria/angolanSchoolDocuments';
import {
  measureTrackedTextWidth,
  splitTrackedTextToSize,
  truncateTrackedToFit,
} from '../utils/pdfTypography';
import { isSafeSignatureDataUrl } from '../utils/inkProcessing';

const ALL_DOC_TYPES: IssuedDocType[] = [
  'declaracao_matricula',
  'boletim_notas',
  'certificado_habilitacoes',
  'guia_transferencia',
  'historico_escolar',
  'convocatoria_encarregado',
];

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`  PASS: ${name}`);
}

console.log('Running secretariatSignatureAudit tests...');

// 1. Audit extract helpers
test('mapUiSectionToAuditPage maps known sections cleanly', () => {
  assert.equal(mapUiSectionToAuditPage('diretor-secretaria'), 'Secretaria Escolar');
  assert.equal(mapUiSectionToAuditPage('admin-auditoria'), 'Auditoria');
  assert.equal(mapUiSectionToAuditPage('diretor-pautas'), 'Mini-Pautas e Pautas');
  assert.equal(mapUiSectionToAuditPage('professor-presenca'), 'Chamada');
  assert.equal(mapUiSectionToAuditPage('diretor-presenca'), 'Livro de Ponto');
});

test('inferAuditPage detects domain pages from action/detail text', () => {
  assert.equal(inferAuditPage({ action: 'AUTH_LOGIN', detail: 'Sessão iniciada' }), 'Sessão');
  assert.equal(inferAuditPage({ action: 'STUDENT_CREATE', detail: 'Emitido Certificado SEC-2026-001' }), 'Secretaria Escolar');
  assert.equal(inferAuditPage({ action: 'GRADE_SUBMIT', detail: 'Lançamento de mini-pauta' }), 'Mini-Pautas e Pautas');
});

test('enrichAndFilterAuditEntries calculates duration and filters by date/page', () => {
  const result = enrichAndFilterAuditEntries(
    [
      {
        id: '1',
        timestamp: '2026-12-30T10:00:00.000Z',
        actor: 'dir@escola.ao',
        action: 'AUTH_LOGIN',
        target: 'session',
        detail: 'Sessão de Director iniciada',
      },
      {
        id: '2',
        timestamp: '2026-12-30T10:04:00.000Z',
        actor: 'dir@escola.ao',
        action: 'STUDENT_CREATE',
        target: 'sec',
        detail: 'Emitido Boletim Individual SEC-2026-001',
      },
      {
        id: '3',
        timestamp: '2026-12-20T09:00:00.000Z',
        actor: 'dir@escola.ao',
        action: 'AUTH_LOGIN',
        target: 'session',
        detail: 'Sessão anterior',
      },
    ],
    { fromDate: '2026-12-29', toDate: '2026-12-30', pageFilter: 'Secretaria Escolar' }
  );

  assert.equal(result.entries.length, 1);
  assert.equal(result.entries[0].id, '2');
  assert.equal(result.entries[0].durationLabel, '4 minutos');
  assert.ok(result.distinctPages.includes('Sessão'));
  assert.ok(result.distinctPages.includes('Secretaria Escolar'));
});

test('formatAuditDuration handles seconds, minutes, hours', () => {
  assert.equal(formatAuditDuration(undefined), '-');
  assert.equal(formatAuditDuration(0), '-');
  assert.equal(formatAuditDuration(1), '1 segundo');
  assert.equal(formatAuditDuration(60), '1 minuto');
  assert.equal(formatAuditDuration(240), '4 minutos');
});

// 2. Angolan school documents
test('formatAngolanNumericDate formats DD/MM/YYYY', () => {
  const out = formatAngolanNumericDate(new Date(2026, 11, 30));
  assert.equal(out, '30/12/2026');
});

test('numberToPortugueseGrade converts scores to words', () => {
  assert.equal(numberToPortugueseGrade(14), 'Catorze valores');
  assert.equal(numberToPortugueseGrade(1), 'Um valor');
  assert.equal(numberToPortugueseGrade(7.5), 'Sete vírgula cinco valores');
});

test('resolvePreviousGradeLabel & resolveCycleLabel handle Angolan grades', () => {
  assert.equal(resolvePreviousGradeLabel('1ª Classe'), 'Iniciação');
  assert.equal(resolvePreviousGradeLabel('6ª Classe'), '5.ª Classe');
  assert.equal(resolveCycleLabel('4ª Classe'), 'Ensino Primário');
  assert.equal(resolveCycleLabel('8ª Classe'), 'I Ciclo do Ensino Secundário');
  assert.equal(resolveCycleLabel('11ª Classe'), 'II Ciclo do Ensino Secundário');
});

test('cleanTurmaAndShift strips redundant shift labels', () => {
  assert.deepEqual(cleanTurmaAndShift('Turma A - Manhã', ''), { turma: 'A', shift: 'Manhã' });
  assert.deepEqual(cleanTurmaAndShift('B Tarde', ''), { turma: 'B', shift: 'Tarde' });
});

test('buildAngolanDocumentContent supports all 6 official documents with signature only', () => {
  const validPng = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  const student = {
    id: 'ALU-10',
    name: 'Maria João Manuel',
    gradeClass: '4.ª Classe',
    turma: 'A',
    shift: 'Manhã',
    gender: 'F',
    schoolName: 'Escola Primária do Quêssua',
  };

  for (const docType of ALL_DOC_TYPES) {
    assert.ok(DOC_TYPE_META[docType], `DOC_TYPE_META missing ${docType}`);
    const content = buildAngolanDocumentContent({
      type: docType,
      student,
      schoolName: student.schoolName,
      directorName: 'Dr. António Manuel',
      directorSignatureUrl: validPng,
      directorAutoApplySignature: true,
      destinationSchool: 'Escola Primária n.º 12',
      meetingDate: '15/01/2027',
      meetingTime: '09:30',
    });
    assert.equal(content.rightSignatureUrl, validPng);
    assert.equal('ownerStampUrl' in (content as unknown as Record<string, unknown>), false);
    assert.equal('leftStampUrl' in (content as unknown as Record<string, unknown>), false);
    assert.equal('rightStampUrl' in (content as unknown as Record<string, unknown>), false);
    assert.ok(content.bodyParagraphs.length >= 1);
  }

  // Respect autoApplySignatureOnPdf = false
  const noSig = buildAngolanDocumentContent({
    type: 'declaracao_matricula',
    student,
    schoolName: student.schoolName,
    directorSignatureUrl: validPng,
    directorAutoApplySignature: false,
  });
  assert.equal(noSig.rightSignatureUrl, undefined);

  const rows = buildStudentSubjectRows(student, { t1: 8, t2: 7, t3: 8 });
  assert.ok(rows.length >= 5);
});

// 3. PDF typography tracking
test('pdfTypography helpers measure, wrap, and truncate cleanly', () => {
  const fakeDoc = {
    getTextWidth: (t: string) => t.length * 2,
    text: () => undefined,
  };
  assert.equal(measureTrackedTextWidth(fakeDoc, 'ABC', 0.5), 7);
  const lines = splitTrackedTextToSize(fakeDoc, 'Republica de Angola Ministerio da Educacao', 28, 0.1);
  assert.ok(lines.length >= 2);
  const truncated = truncateTrackedToFit(fakeDoc, 'Texto muito longo para a coluna', 16, 0);
  assert.ok(truncated.endsWith('…'));
});

// 4. Signature URL safety validation
test('isSafeSignatureDataUrl validates strict raster base64 data URLs', () => {
  const okPng = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==';
  const okJpg = 'data:image/jpeg;base64,/9j/4AAQSkZJRg==';
  const badSvg = 'data:image/svg+xml;base64,PHN2Zz4=';
  const badJs = 'javascript:alert(1)';
  assert.equal(isSafeSignatureDataUrl(okPng), true);
  assert.equal(isSafeSignatureDataUrl(okJpg), true);
  assert.equal(isSafeSignatureDataUrl(badSvg), false);
  assert.equal(isSafeSignatureDataUrl(badJs), false);
  assert.equal(isSafeSignatureDataUrl('data:image/png;base64,' + 'A'.repeat(450_005)), false);
});

// 5. Strict No-Stamps & Server Security checks
test('No stamp fields or stamp helpers exist in types or new signature/secretariat modules', () => {
  const root = path.resolve(process.cwd());
  const filesToCheck = [
    'src/types.ts',
    'src/utils/inkProcessing.ts',
    'src/components/shared/PersonalSignatureCard.tsx',
    'src/components/secretaria/angolanSchoolDocuments.ts',
    'src/components/secretaria/AngolanDocumentPreview.tsx',
    'src/components/secretaria/SchoolSecretariatHub.tsx',
  ];
  const forbidden = /\b(stampDataUrl|stampTone|processStampImage|generateOfficialStampPng|drawCurvedArcText|ownerStampUrl|leftStampUrl|rightStampUrl)\b/;
  for (const rel of filesToCheck) {
    const content = fs.readFileSync(path.join(root, rel), 'utf8');
    assert.equal(forbidden.test(content), false, `Forbidden stamp identifier found in ${rel}`);
  }
});

test('server.ts exposes scoped audit routes, PDF extract, AsyncLocalStorage, and signature hardening', () => {
  const serverCode = fs.readFileSync(path.resolve(process.cwd(), 'server.ts'), 'utf8');
  assert.ok(serverCode.includes('AsyncLocalStorage'));
  assert.ok(serverCode.includes('sanitizeImageDataUrl'));
  assert.ok(serverCode.includes('app.get("/api/admin/audit-logs"'));
  assert.ok(serverCode.includes('app.get("/api/guardian/audit-logs"'));
  assert.ok(serverCode.includes('app.get("/api/admin/audit-logs/extract-pdf"'));
  assert.ok(serverCode.includes('signatureDataUrl: ""'));
});

console.log(`All ${passed} secretariatSignatureAudit tests passed!`);
