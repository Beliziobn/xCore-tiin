import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  validateBankAccount,
  validateBiNumber,
  validateDeclarationForm,
  validateEmail,
  validateFullName,
  validateIsoDate,
  validatePhone,
  validateSalary,
} from '../utils/formValidation';
import { filterDemandsForRole } from '../../server/demandsAndPortalRoutes';
import { buildCommuniqueParagraphs, resolveOfficialSignatory } from '../components/admin/adminUi';
import type { DemandEditalItem } from '../types/admin';

test('QuickServicesView excludes all Selo Digital / QR / Autenticidade code', () => {
  const viewPath = path.resolve(process.cwd(), 'src/components/QuickServicesView.tsx');
  const content = fs.readFileSync(viewPath, 'utf-8');
  assert.doesNotMatch(content, /generateSigreBrandedQrDataUrl/);
  assert.doesNotMatch(content, /SELO-VER-03/);
  assert.doesNotMatch(content, /onOpenVerifier/);
  assert.doesNotMatch(content, /verify-document/);
  assert.doesNotMatch(content, /verificationCode/);
  assert.doesNotMatch(content, /verifyPath/);
  assert.doesNotMatch(content, /Validar Selo/);
  assert.doesNotMatch(content, /'autenticidade'/);
  assert.match(content, /4 etapas, Comprovativo PDF/);
  assert.match(content, /sigre_quick_services_favorites_v1/);
  assert.match(content, /sigre_quick_services_draft_v1/);
  assert.match(content, /\/api\/public\/portal-config/);
  assert.match(content, /\/api\/public\/declarations/);
});

test('demandsAndPortalRoutes excludes Selo Digital / verify routes', () => {
  const routePath = path.resolve(process.cwd(), 'server/demandsAndPortalRoutes.ts');
  const content = fs.readFileSync(routePath, 'utf-8');
  assert.doesNotMatch(content, /verify-document/);
  assert.doesNotMatch(content, /verify-stats/);
  assert.doesNotMatch(content, /registerVerifiedDocument/);
  assert.doesNotMatch(content, /verificationCode/);
});

test('formValidation checks phone, email, BI, dates, salary and bank account', () => {
  assert.equal(validateFullName('António José'), null);
  assert.ok(validateFullName('António'));
  assert.equal(validatePhone('+244 923 456 789'), null);
  assert.ok(validatePhone('1234'));
  assert.equal(validateEmail('prof@quessua.ao'), null);
  assert.ok(validateEmail('invalido'));
  assert.equal(validateBiNumber('004521893LA042'), null);
  assert.ok(validateBiNumber('12'));
  assert.equal(validateIsoDate('2026-12-20', { label: 'data' }), null);
  assert.ok(validateIsoDate('2026-02-31', { label: 'data' }));
  assert.equal(validateSalary('250000', true), null);
  assert.ok(validateSalary('0', true));
  assert.equal(validateBankAccount('AO06004000001234567890123', true), null);
  assert.ok(validateBankAccount('123', true));

  const effErrors = validateDeclarationForm(
    {
      fullName: 'Maria da Silva',
      phone: '+244 923 111 222',
      biNumber: '004521893LA042',
      placementSchool: 'Escola Primária N.º 166',
      purpose: 'Candidatura interna',
      issuePlace: 'Quêssua, Malanje',
      issueDate: '2026-12-28',
    },
    'efectividade'
  );
  assert.deepEqual(effErrors, {});

  const servErrors = validateDeclarationForm(
    {
      fullName: 'Maria da Silva',
      phone: '+244 923 111 222',
      biNumber: '004521893LA042',
      placementSchool: 'Escola Primária N.º 166',
      purpose: 'Crédito bancário',
      issuePlace: 'Quêssua, Malanje',
      issueDate: '2026-12-28',
    },
    'servico'
  );
  assert.ok(servErrors.bank);
  assert.ok(servErrors.bankAccount);
  assert.ok(servErrors.netSalary);
});

test('filterDemandsForRole enforces role and school scoping', () => {
  const sample: DemandEditalItem[] = [
    {
      id: 'd1',
      referenceCode: 'EDITAL-2026-1001',
      kind: 'edital',
      title: 'Edital Geral',
      description: 'Para todos.',
      status: 'aberto',
      priority: 'urgente',
      targetSchoolIds: [],
      targetSchoolNames: [],
      targetAudiences: ['directores', 'professores', 'encarregados'],
      issuedBy: 'DMEQ',
      createdAt: '2026-12-01T10:00:00Z',
      updatedAt: '2026-12-01T10:00:00Z',
    },
    {
      id: 'd2',
      referenceCode: 'DEM-2026-1002',
      kind: 'demanda',
      title: 'Mapa exclusivo Escola 166',
      description: 'Enviar mapa.',
      status: 'aberto',
      priority: 'alta',
      targetSchoolIds: ['sch-166'],
      targetSchoolNames: ['Escola Primária N.º 166'],
      targetAudiences: ['directores'],
      issuedBy: 'DMEQ',
      createdAt: '2026-12-02T10:00:00Z',
      updatedAt: '2026-12-02T10:00:00Z',
    },
    {
      id: 'd3',
      referenceCode: 'EDITAL-2026-1003',
      kind: 'edital',
      title: 'Arquivado para encarregados',
      description: 'Histórico.',
      status: 'arquivado',
      priority: 'normal',
      targetSchoolIds: [],
      targetSchoolNames: [],
      targetAudiences: ['encarregados'],
      issuedBy: 'DMEQ',
      createdAt: '2026-12-03T10:00:00Z',
      updatedAt: '2026-12-03T10:00:00Z',
    },
  ];

  assert.equal(filterDemandsForRole(sample, { role: 'admin' }).length, 3);
  assert.deepEqual(
    filterDemandsForRole(sample, { role: 'diretor', schoolId: 'sch-166' }).map((d) => d.id),
    ['d1', 'd2']
  );
  assert.deepEqual(
    filterDemandsForRole(sample, { role: 'diretor', schoolId: 'sch-999' }).map((d) => d.id),
    ['d1']
  );
  assert.deepEqual(
    filterDemandsForRole(sample, { role: 'professor', schoolId: 'sch-166' }).map((d) => d.id),
    ['d1']
  );
  assert.deepEqual(
    filterDemandsForRole(sample, { role: 'encarregado' }).map((d) => d.id),
    ['d1']
  );
});

test('adminUi builds official communique paragraphs and signatory safely', () => {
  const result = buildCommuniqueParagraphs({
    kind: 'edital',
    title: 'Entrega das Pautas',
    description: 'Primeiro parágrafo.\nSegundo parágrafo.',
    dueDate: '2026-12-20',
    priority: 'urgente',
  });
  assert.match(result.opening, /Entrega das Pautas/);
  assert.match(result.opening, /20\/12\/2026/);
  assert.equal(result.bodyParagraphs.length, 2);
  assert.match(result.closing, /urgente/i);

  const sig = resolveOfficialSignatory({ issuedBy: 'admin@exemplo.ao' });
  assert.equal(sig.roleLine, 'Director Municipal da Educação do Quêssua');
  assert.ok(!sig.nameLine.includes('@'));
});

test('INIDE folder CSS is compact, balanced and removes skew distortion', () => {
  const cssPath = path.resolve(process.cwd(), 'src/index.css');
  const css = fs.readFileSync(cssPath, 'utf-8');
  const startIdx = css.indexOf('.sigre-folder-card');
  assert.ok(startIdx > -1);
  const block = css.slice(startIdx);
  assert.match(block, /max-width:\s*196px/);
  assert.match(block, /max-width:\s*174px/);
  assert.doesNotMatch(block, /skewX\(/);
});
