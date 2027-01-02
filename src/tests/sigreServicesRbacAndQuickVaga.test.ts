import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { UserAccount } from '../types';
import { canUserAccessView } from '../utils/authGuard';
import { enforceSupabaseRelayAccess, type SigreServerActor } from '../../server/supabaseRelay';

const makeUser = (overrides: Partial<UserAccount>): UserAccount => ({
  id: 'u-1',
  firstName: 'João',
  lastName: 'Silva',
  email: 'joao@escola.ao',
  role: 'professor',
  schoolName: 'Escola Primária N.º 166 – Comuna Sede do Quêssua',
  status: 'ativo',
  ...overrides,
});

describe('SIGRE Services DME-only RBAC & Serviços Rápidos Pedido de Vaga', () => {
  test('non-DME roles cannot access SIGRE services views but can all access Serviços Rápidos', () => {
    const nonDmeUsers: UserAccount[] = [
      makeUser({ role: 'professor' }),
      makeUser({ role: 'diretor', schoolRole: 'diretor_geral' }),
      makeUser({ role: 'diretor', schoolRole: 'subdiretor_pedagogico' }),
      makeUser({ role: 'diretor', schoolRole: 'subdiretor_administrativo' }),
      makeUser({ role: 'diretor', schoolRole: 'secretario_escolar' }),
      makeUser({ role: 'diretor', schoolRole: 'coordenador_pedagogico' }),
    ];

    const dmeOnlyViews = [
      'declaracao-efectividade',
      'declaracao-servico',
      'guia-ferias',
      'guia-colocacao',
      'servicos-sigre',
      'cadastro-docente',
      'pedido-vaga',
      'pedidos-vaga',
    ];

    for (const user of nonDmeUsers) {
      for (const view of dmeOnlyViews) {
        assert.equal(
          canUserAccessView(user, view).allowed,
          false,
          `${user.role}/${user.schoolRole || 'default'} must NOT access ${view}`
        );
      }
      assert.equal(
        canUserAccessView(user, 'servicos-rapidos').allowed,
        true,
        `${user.role}/${user.schoolRole || 'default'} MUST be able to access servicos-rapidos`
      );
    }

    const dmeAdmin = makeUser({
      role: 'admin',
      email: 'dmedoquessua@gmail.com',
      adminRole: 'diretor_municipal',
    });
    for (const view of dmeOnlyViews) {
      assert.equal(
        canUserAccessView(dmeAdmin, view).allowed,
        true,
        `DME admin must access ${view}`
      );
    }
  });

  test('server relay enforces DME-only read/delete on SIGRE HR and Pedido de Vaga collections', () => {
    const professorAuth: SigreServerActor = {
      uid: 'p1',
      email: 'prof@escola.ao',
      role: 'professor',
      scope: 'escola',
      schoolId: 'escola-166',
      schoolName: 'Escola 166',
      status: 'ativo',
      isDme: false,
      isMasterAdmin: false,
      hasProfile: true,
      authMethod: 'firebase_jwt',
    };
    const directorAuth: SigreServerActor = {
      uid: 'd1',
      email: 'dir@escola.ao',
      role: 'diretor',
      scope: 'escola',
      schoolRole: 'diretor_geral',
      schoolId: 'escola-166',
      schoolName: 'Escola 166',
      status: 'ativo',
      isDme: false,
      isMasterAdmin: false,
      hasProfile: true,
      authMethod: 'firebase_jwt',
    };
    const dmeAuth: SigreServerActor = {
      uid: 'a1',
      email: 'dmedoquessua@gmail.com',
      role: 'admin',
      scope: 'administracao',
      adminRole: 'diretor_municipal',
      schoolName: '',
      status: 'ativo',
      isDme: true,
      isMasterAdmin: true,
      hasProfile: true,
      authMethod: 'firebase_jwt',
    };

    for (const col of ['efectividade', 'declaracao_servico', 'guias_ferias', 'guias_colocacao']) {
      assert.equal(enforceSupabaseRelayAccess(professorAuth, 'read', col).allowed, false);
      assert.equal(enforceSupabaseRelayAccess(professorAuth, 'write', col).allowed, false);
      assert.equal(enforceSupabaseRelayAccess(directorAuth, 'read', col).allowed, false);
      assert.equal(enforceSupabaseRelayAccess(directorAuth, 'delete', col).allowed, false);
      assert.equal(enforceSupabaseRelayAccess(dmeAuth, 'read', col).allowed, true);
      assert.equal(enforceSupabaseRelayAccess(dmeAuth, 'write', col).allowed, true);
    }

    // cadastro_docente (Pedido de Vaga): non-DME can ONLY write (submit), NEVER read or delete
    assert.equal(enforceSupabaseRelayAccess(professorAuth, 'write', 'cadastro_docente').allowed, true);
    assert.equal(enforceSupabaseRelayAccess(professorAuth, 'read', 'cadastro_docente').allowed, false);
    assert.equal(enforceSupabaseRelayAccess(professorAuth, 'delete', 'cadastro_docente').allowed, false);
    assert.equal(enforceSupabaseRelayAccess(directorAuth, 'write', 'cadastro_docente').allowed, true);
    assert.equal(enforceSupabaseRelayAccess(directorAuth, 'read', 'cadastro_docente').allowed, false);
    assert.equal(enforceSupabaseRelayAccess(dmeAuth, 'read', 'cadastro_docente').allowed, true);
    assert.equal(enforceSupabaseRelayAccess(dmeAuth, 'delete', 'cadastro_docente').allowed, true);

    // fichas_avaliacao: director can write (submit), NEVER read or delete; DME can read/write/delete
    assert.equal(enforceSupabaseRelayAccess(directorAuth, 'write', 'fichas_avaliacao').allowed, true);
    assert.equal(enforceSupabaseRelayAccess(directorAuth, 'read', 'fichas_avaliacao').allowed, false);
    assert.equal(enforceSupabaseRelayAccess(professorAuth, 'write', 'fichas_avaliacao').allowed, false);
    assert.equal(enforceSupabaseRelayAccess(dmeAuth, 'read', 'fichas_avaliacao').allowed, true);
  });

  test('UI modules gate SIGRE PDF downloads/previews behind DME and expose PEDIDO_VAGA in Serviços Rápidos', () => {
    const cadastroSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/pages/CadastroDocenteVagaSection.tsx'),
      'utf-8'
    );
    assert.equal(cadastroSrc.includes('const isDmeAdmin ='), true);
    assert.equal(cadastroSrc.includes('isAdminOrDirector'), false);

    const fichaSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/pages/FichaAvaliacaoSection.tsx'),
      'utf-8'
    );
    assert.equal(fichaSrc.includes('const isDmeAdmin ='), true);
    assert.equal(fichaSrc.includes('isAdminOrDirector'), false);

    const quickPageSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/pages/QuickServicesPage.tsx'),
      'utf-8'
    );
    assert.equal(quickPageSrc.includes("type: 'PEDIDO_VAGA'"), true);
    assert.equal(quickPageSrc.includes('DME_SIGRE_SERVICE_TYPES'), true);
    assert.equal(quickPageSrc.includes('canPreviewAndDownloadReceipt'), true);
    assert.equal(quickPageSrc.includes('saveCadastroDocenteToFirestore'), true);

    const quickViewSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/QuickServicesView.tsx'),
      'utf-8'
    );
    assert.equal(quickViewSrc.includes("id: 'pedido-vaga'"), true);
    assert.equal(quickViewSrc.includes("legacyType: 'PEDIDO_VAGA'"), true);
    assert.equal(quickViewSrc.includes('if (!submittedItem || !isDmeAdmin) return;'), true);

    const officialModalSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/quick-services/OfficialDocumentModal.tsx'),
      'utf-8'
    );
    assert.equal(officialModalSrc.includes('isNonDmeSigreBlocked'), true);

    const appSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf-8');
    assert.equal(appSrc.includes('initialServiceType="PEDIDO_VAGA"'), true);
  });
});
