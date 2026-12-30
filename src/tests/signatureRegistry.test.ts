import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  resolveMunicipalDirectorSignature,
  resolveSchoolDirectorSignature,
  resolveSchoolSecretarySignature,
  resolveSchoolSubdirectorSignature,
  resolveSignatureForUser,
  resolveSignatureProfileScope,
  resolveTeacherSignature,
  savePersonalSignatureRecord,
  SIGNATURE_REFLECTION_MAP,
  SIGNATURE_VAULT_STORAGE_KEY,
  type SignatureProfileScope,
} from '../utils/signatureRegistry';
import type { UserAccount } from '../types';

// In-memory localStorage mock for Node tests
const store = new Map<string, string>();
const mockLocalStorage = {
  getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
  setItem: (k: string, v: string) => {
    store.set(k, String(v));
  },
  removeItem: (k: string) => {
    store.delete(k);
  },
  clear: () => {
    store.clear();
  },
  key: (i: number) => Array.from(store.keys())[i] ?? null,
  get length() {
    return store.size;
  },
};
Object.defineProperty(globalThis, 'localStorage', {
  value: mockLocalStorage,
  configurable: true,
  writable: true,
});

const SAMPLE_PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const UNSAFE_SVG = 'data:image/svg+xml;base64,PHN2Zy8+';

let passed = 0;
function test(name: string, fn: () => void) {
  store.clear();
  fn();
  passed++;
  console.log(`  PASS: ${name}`);
}

console.log('Running signatureRegistry tests...');

test('SIGNATURE_REFLECTION_MAP covers all 5 scopes with non-empty targets', () => {
  const scopes: SignatureProfileScope[] = [
    'admin',
    'diretor',
    'subdiretor',
    'secretario',
    'professor',
  ];
  for (const scope of scopes) {
    const entries = SIGNATURE_REFLECTION_MAP[scope];
    assert.ok(Array.isArray(entries) && entries.length > 0, `Missing targets for ${scope}`);
    for (const entry of entries) {
      assert.ok(entry.id && entry.label && entry.roleNote);
      assert.ok(entry.format === 'PDF' || entry.format === 'A4 + PDF');
    }
  }
});

test('resolveSignatureProfileScope maps roles and schoolRoles accurately', () => {
  assert.equal(resolveSignatureProfileScope({ role: 'admin' }), 'admin');
  assert.equal(resolveSignatureProfileScope({ role: 'diretor' }), 'diretor');
  assert.equal(
    resolveSignatureProfileScope({ role: 'diretor', schoolRole: 'diretor_geral' }),
    'diretor'
  );
  assert.equal(
    resolveSignatureProfileScope({ role: 'diretor', schoolRole: 'subdiretor_pedagogico' }),
    'subdiretor'
  );
  assert.equal(
    resolveSignatureProfileScope({ role: 'diretor', schoolRole: 'secretario_escolar' }),
    'secretario'
  );
  assert.equal(resolveSignatureProfileScope({ role: 'professor' }), 'professor');
  assert.equal(resolveSignatureProfileScope(null), 'professor');
});

test('savePersonalSignatureRecord persists safely and resolveSignatureForUser reads back', () => {
  const user: Partial<UserAccount> = {
    id: 'u-admin-1',
    email: 'dmedoquessua@gmail.com',
    firstName: 'Belízio',
    lastName: 'António',
    role: 'admin',
    adminRole: 'diretor_municipal',
  };
  savePersonalSignatureRecord(user, {
    signatureDataUrl: SAMPLE_PNG,
    autoApplySignatureOnPdf: true,
  });
  assert.ok(store.has(SIGNATURE_VAULT_STORAGE_KEY));
  const resolved = resolveSignatureForUser(user);
  assert.equal(resolved.shouldRender, true);
  assert.equal(resolved.autoApply, true);
  assert.equal(resolved.dataUrl, SAMPLE_PNG);
  assert.equal(resolved.source, 'vault');
});

test('autoApplySignatureOnPdf = false prevents rendering across resolvers', () => {
  const admin: Partial<UserAccount> = {
    id: 'u-admin-2',
    email: 'dmedoquessua@gmail.com',
    firstName: 'Belízio',
    lastName: 'António',
    role: 'admin',
    adminRole: 'diretor_municipal',
  };
  savePersonalSignatureRecord(admin, {
    signatureDataUrl: SAMPLE_PNG,
    autoApplySignatureOnPdf: false,
  });
  const mun = resolveMunicipalDirectorSignature();
  assert.equal(mun.dataUrl, SAMPLE_PNG);
  assert.equal(mun.autoApply, false);
  assert.equal(mun.shouldRender, false);
});

test('unsafe signature data URLs (SVG/JS/oversized) are rejected', () => {
  const user: Partial<UserAccount> = {
    id: 'u-sec-1',
    email: 'sec@escola.ao',
    role: 'diretor',
    schoolRole: 'secretario_escolar',
    schoolName: 'Liceu Municipal do Quêssua',
  };
  const savedSvg = savePersonalSignatureRecord(user, {
    signatureDataUrl: UNSAFE_SVG,
    autoApplySignatureOnPdf: true,
  });
  assert.equal(savedSvg.signatureDataUrl, '');
  const resolvedSvg = resolveSchoolSecretarySignature('Liceu Municipal do Quêssua');
  assert.equal(resolvedSvg.shouldRender, false);
  assert.equal(resolvedSvg.dataUrl, undefined);

  const huge = 'data:image/png;base64,' + 'A'.repeat(2_000_000);
  const savedHuge = savePersonalSignatureRecord(user, {
    signatureDataUrl: huge,
    autoApplySignatureOnPdf: true,
  });
  assert.equal(savedHuge.signatureDataUrl, '');
});

test('role resolvers return exact signature per school and teacher', () => {
  savePersonalSignatureRecord(
    {
      id: 'dir-1',
      email: 'dir@quessua.ao',
      firstName: 'António',
      lastName: 'Francisco',
      role: 'diretor',
      schoolRole: 'diretor_geral',
      schoolName: 'Liceu Municipal do Quêssua',
    },
    { signatureDataUrl: SAMPLE_PNG, autoApplySignatureOnPdf: true }
  );
  savePersonalSignatureRecord(
    {
      id: 'sub-1',
      email: 'sub@quessua.ao',
      firstName: 'Helena',
      lastName: 'Cazenga',
      role: 'diretor',
      schoolRole: 'subdiretor_pedagogico',
      schoolName: 'Liceu Municipal do Quêssua',
    },
    { signatureDataUrl: SAMPLE_PNG, autoApplySignatureOnPdf: true }
  );
  savePersonalSignatureRecord(
    {
      id: 'sec-1',
      email: 'sec@quessua.ao',
      firstName: 'Pedro',
      lastName: 'Manuel',
      role: 'diretor',
      schoolRole: 'secretario_escolar',
      schoolName: 'Liceu Municipal do Quêssua',
    },
    { signatureDataUrl: SAMPLE_PNG, autoApplySignatureOnPdf: true }
  );
  savePersonalSignatureRecord(
    {
      id: 'prof-1',
      email: 'maria@quessua.ao',
      firstName: 'Maria',
      lastName: 'Silva',
      role: 'professor',
      schoolName: 'Liceu Municipal do Quêssua',
    },
    { signatureDataUrl: SAMPLE_PNG, autoApplySignatureOnPdf: true }
  );

  assert.equal(resolveSchoolDirectorSignature('Liceu Municipal do Quêssua').shouldRender, true);
  assert.equal(resolveSchoolDirectorSignature('Escola Diferente').shouldRender, false);
  assert.equal(resolveSchoolSubdirectorSignature('Liceu Municipal do Quêssua').shouldRender, true);
  assert.equal(resolveSchoolSecretarySignature('Liceu Municipal do Quêssua').shouldRender, true);
  assert.equal(resolveTeacherSignature({ name: 'Maria Silva' }).shouldRender, true);
  assert.equal(resolveTeacherSignature({ email: 'maria@quessua.ao' }).shouldRender, true);
  assert.equal(resolveTeacherSignature({ name: 'Outro Professor' }).shouldRender, false);
});

test('signatureRegistry and PersonalSignatureCard contain zero forbidden stamp identifiers', () => {
  const forbidden = [
    'stampDataUrl',
    'stampTone',
    'processStampImage',
    'generateOfficialStampPng',
    'drawCurvedArcText',
    'ownerStampUrl',
    'leftStampUrl',
    'rightStampUrl',
  ];
  const filesToCheck = [
    'src/utils/signatureRegistry.ts',
    'src/components/shared/PersonalSignatureCard.tsx',
  ];
  for (const rel of filesToCheck) {
    const content = fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');
    for (const token of forbidden) {
      assert.equal(
        content.includes(token),
        false,
        `Forbidden stamp identifier "${token}" found in ${rel}`
      );
    }
  }
});

console.log(`All ${passed} signatureRegistry tests passed!`);
