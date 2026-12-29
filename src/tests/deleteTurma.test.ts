import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

describe('Eliminação segura de turmas e dependências', () => {
  const root = process.cwd();

  test('server.ts expõe DELETE /api/structure/turmas/:id com auth, tombstone e limpeza de dependências', () => {
    const serverSrc = fs.readFileSync(path.join(root, 'server.ts'), 'utf8');
    assert.ok(serverSrc.includes('app.delete("/api/structure/turmas/:id"'));
    assert.ok(serverSrc.includes('requirePrivilegedAdminAction'));
    assert.ok(serverSrc.includes('addServerTombstone(`turmas:${targetId}`'));
    assert.ok(serverSrc.includes('unlinkStudents'));
    assert.ok(serverSrc.includes('affectedTeachers'));
    assert.ok(serverSrc.includes('affectedStudents'));
    assert.ok(serverSrc.includes('Sem turma'));
  });

  test('schoolStructureService exporta getTurmaDeletionDependencies e deleteRealTurmaConfirmed', () => {
    const svcSrc = fs.readFileSync(path.join(root, 'src/services/schoolStructureService.ts'), 'utf8');
    assert.ok(svcSrc.includes('export function getTurmaDeletionDependencies'));
    assert.ok(svcSrc.includes('export async function deleteRealTurmaConfirmed'));
    assert.ok(svcSrc.includes('supabaseDeleteConfirmed'));
    assert.ok(svcSrc.includes('idbDeleteRecord'));
    assert.ok(svcSrc.includes('deleteSwrRecord'));
    assert.ok(svcSrc.includes('buildSigreAuthHeaders'));
    assert.ok(svcSrc.includes("type: 'TURMA_DELETED'"));
  });

  test('DirectorClassesPage e DirectorRoomsPage integram DeleteTurmaConfirmModal sem window.confirm', () => {
    const classesSrc = fs.readFileSync(
      path.join(root, 'src/components/pages/director/DirectorClassesPage.tsx'),
      'utf8'
    );
    const roomsSrc = fs.readFileSync(
      path.join(root, 'src/components/pages/director/DirectorRoomsPage.tsx'),
      'utf8'
    );
    const modalSrc = fs.readFileSync(
      path.join(root, 'src/components/modals/DeleteTurmaConfirmModal.tsx'),
      'utf8'
    );

    assert.ok(classesSrc.includes('DeleteTurmaConfirmModal'));
    assert.ok(classesSrc.includes('openDeleteTurmaModal'));
    assert.ok(!classesSrc.includes('window.confirm'));

    assert.ok(roomsSrc.includes('DeleteTurmaConfirmModal'));
    assert.ok(roomsSrc.includes('setDeleteTurmaTarget'));
    assert.ok(!roomsSrc.includes('window.confirm'));

    assert.ok(modalSrc.includes('getTurmaDeletionDependencies'));
    assert.ok(modalSrc.includes('deleteRealTurmaConfirmed'));
    assert.ok(modalSrc.includes('não serão apagados'));
    assert.ok(!modalSrc.includes('window.confirm'));
    assert.ok(!modalSrc.includes('window.alert'));
  });
});
