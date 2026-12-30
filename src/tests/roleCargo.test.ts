import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  ADMIN_CARGO_PROFILES,
  SCHOOL_CARGO_PROFILES,
  normalizeUserCargoFields,
  resolveEffectiveSessionConfig,
  hasCargoCapability,
  isMasterMunicipalAdmin,
  mapDirectorCargoToSchoolRole,
} from '../utils/roleCargoService';
import { canUserAccessView, getAdminSubRole, getSchoolSubRole } from '../utils/authGuard';
import { sessionsData } from '../data/sessionsData';
import type { AdminStaffRole, SchoolStaffRole, UserAccount } from '../types';

function installMemoryStorageAndWindow() {
  const store = new Map<string, string>();
  const dispatchedEvents: string[] = [];

  (globalThis as any).localStorage = {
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
  };

  (globalThis as any).window = {
    location: { origin: 'http://localhost:3000', pathname: '/', search: '' },
    dispatchEvent: (ev: { type?: string }) => {
      if (ev?.type) dispatchedEvents.push(ev.type);
      return true;
    },
    addEventListener: () => {},
    removeEventListener: () => {},
  };

  if (typeof (globalThis as any).CustomEvent === 'undefined') {
    (globalThis as any).CustomEvent = class CustomEvent {
      type: string;
      detail: any;
      constructor(type: string, init?: { detail?: any }) {
        this.type = type;
        this.detail = init?.detail;
      }
    };
  }

  return { store, dispatchedEvents };
}

describe('TDD: Cargos Administrativos e Escolares Funcionais nas Sessões', () => {
  beforeEach(() => {
    installMemoryStorageAndWindow();
  });

  test('normalizeUserCargoFields sincroniza adminRole/adminStaffRole e prefixos DME', () => {
    const raw: UserAccount = {
      id: 'usr-dme-1',
      firstName: 'Helena',
      lastName: 'Manuel',
      email: 'helena.estatistica@quessua.ao',
      role: 'admin',
      scope: 'administracao',
      adminStaffRole: 'tecnico_estatistica',
      status: 'ativo',
    };

    const normalized = normalizeUserCargoFields(raw);
    assert.equal(normalized.role, 'admin');
    assert.equal(normalized.scope, 'administracao');
    assert.equal(normalized.adminRole, 'tecnico_estatistica');
    assert.equal(normalized.adminStaffRole, 'tecnico_estatistica');
    assert.equal(normalized.schoolRole, undefined);
    assert.equal(normalized.cargoTitle, ADMIN_CARGO_PROFILES.tecnico_estatistica.label);
    assert.match(normalized.greeting || '', /Helena/);
  });

  test('normalizeUserCargoFields sincroniza cargos escolares incluindo coordenador_pedagogico', () => {
    const raw: UserAccount = {
      id: 'usr-coord-1',
      firstName: 'Mateus',
      lastName: 'Kiala',
      email: 'mateus.coord@escola.ao',
      role: 'diretor',
      scope: 'escola',
      schoolRole: 'coordenador_pedagogico',
      schoolName: 'Liceu Nº 314 MJE',
      status: 'ativo',
    };

    const normalized = normalizeUserCargoFields(raw);
    assert.equal(normalized.role, 'diretor');
    assert.equal(normalized.scope, 'escola');
    assert.equal(normalized.schoolRole, 'coordenador_pedagogico');
    assert.equal(normalized.adminRole, undefined);
    assert.equal(normalized.cargoTitle, SCHOOL_CARGO_PROFILES.coordenador_pedagogico.label);
    assert.equal(getSchoolSubRole(normalized), 'coordenador_pedagogico');
  });

  test('canUserAccessView diferencia permissões entre todos os 6 cargos DME e isenta Master Admin', () => {
    const baseUser = {
      id: 'usr-admin-test',
      firstName: 'Quadro',
      lastName: 'DME',
      email: 'quadro.dme@quessua.ao',
      role: 'admin' as const,
      scope: 'administracao' as const,
      status: 'ativo' as const,
    };

    const tecnicoEst = normalizeUserCargoFields({
      ...baseUser,
      adminRole: 'tecnico_estatistica',
    });
    assert.equal(getAdminSubRole(tecnicoEst), 'tecnico_estatistica');
    assert.equal(canUserAccessView(tecnicoEst, 'admin-estatisticas').allowed, true);
    assert.equal(canUserAccessView(tecnicoEst, 'admin-escolas').allowed, true);
    assert.equal(canUserAccessView(tecnicoEst, 'admin-aprovacoes').allowed, false);
    assert.equal(canUserAccessView(tecnicoEst, 'declaracao-efectividade').allowed, true);
    assert.equal(canUserAccessView(tecnicoEst, 'declaracao-servico').allowed, true);
    assert.equal(canUserAccessView(tecnicoEst, 'guia-ferias').allowed, true);
    assert.equal(canUserAccessView(tecnicoEst, 'guia-colocacao').allowed, true);
    assert.equal(canUserAccessView(tecnicoEst, 'ficha-avaliacao').allowed, true);
    assert.equal(canUserAccessView(tecnicoEst, 'cadastro-docente').allowed, true);
    assert.equal(canUserAccessView(tecnicoEst, 'admin-servicos-rapidos').allowed, true);
    assert.equal(hasCargoCapability(tecnicoEst, 'canExportStats'), true);
    assert.equal(hasCargoCapability(tecnicoEst, 'canManageHrDocs'), true);
    assert.equal(hasCargoCapability(tecnicoEst, 'canEvaluatePerformance'), true);

    const tecnicoRh = normalizeUserCargoFields({
      ...baseUser,
      adminRole: 'tecnico_recursos_humanos',
    });
    assert.equal(canUserAccessView(tecnicoRh, 'declaracao-efectividade').allowed, true);
    assert.equal(canUserAccessView(tecnicoRh, 'guia-ferias').allowed, true);
    assert.equal(canUserAccessView(tecnicoRh, 'admin-servicos-rapidos').allowed, true);
    assert.equal(canUserAccessView(tecnicoRh, 'admin-estatisticas').allowed, false);
    assert.equal(canUserAccessView(tecnicoRh, 'admin-aprovacoes').allowed, false);

    const inspetor = normalizeUserCargoFields({
      ...baseUser,
      adminRole: 'inspetor_escolar',
    });
    assert.equal(canUserAccessView(inspetor, 'admin-escolas').allowed, true);
    assert.equal(canUserAccessView(inspetor, 'ficha-avaliacao').allowed, true);
    assert.equal(canUserAccessView(inspetor, 'declaracao-efectividade').allowed, false);
    assert.equal(hasCargoCapability(inspetor, 'canViewAuditLogs'), true);

    const chefe = normalizeUserCargoFields({
      ...baseUser,
      adminRole: 'chefe_reparticao',
    });
    assert.equal(canUserAccessView(chefe, 'admin-aprovacoes').allowed, false);
    assert.equal(canUserAccessView(chefe, 'admin-escolas').allowed, true);
    assert.equal(canUserAccessView(chefe, 'cadastro-docente').allowed, true);
    assert.equal(canUserAccessView(chefe, 'declaracao-efectividade').allowed, false);

    const master = normalizeUserCargoFields({
      ...baseUser,
      email: 'dmedoquessua@gmail.com',
      adminRole: 'diretor_municipal',
    });
    assert.equal(isMasterMunicipalAdmin(master), true);
    assert.equal(canUserAccessView(master, 'declaracao-efectividade').allowed, true);
    assert.equal(canUserAccessView(master, 'admin-aprovacoes').allowed, true);
    assert.equal(canUserAccessView(master, 'admin-estatisticas').allowed, true);
  });

  test('canUserAccessView diferencia permissões entre todos os cargos escolares', () => {
    const roles: SchoolStaffRole[] = [
      'diretor_geral',
      'subdiretor_pedagogico',
      'subdiretor_administrativo',
      'secretario_escolar',
      'coordenador_pedagogico',
    ];

    const byRole = Object.fromEntries(
      roles.map((sr) => [
        sr,
        normalizeUserCargoFields({
          id: `usr-${sr}`,
          firstName: 'Gestor',
          lastName: sr,
          email: `${sr}@escola.ao`,
          role: 'diretor',
          scope: 'escola',
          schoolRole: sr,
          schoolName: 'Escola Teste',
          status: 'ativo',
        }),
      ])
    ) as Record<SchoolStaffRole, UserAccount>;

    assert.equal(canUserAccessView(byRole.diretor_geral, 'diretor-aprovacoes').allowed, false);
    assert.equal(canUserAccessView(byRole.diretor_geral, 'diretor-salas').allowed, true);
    assert.equal(canUserAccessView(byRole.diretor_geral, 'diretor-pautas').allowed, true);
    assert.equal(canUserAccessView(byRole.subdiretor_pedagogico, 'diretor-pautas').allowed, true);
    assert.equal(canUserAccessView(byRole.subdiretor_pedagogico, 'diretor-salas').allowed, false);
    assert.equal(canUserAccessView(byRole.subdiretor_administrativo, 'diretor-salas').allowed, true);
    assert.equal(canUserAccessView(byRole.subdiretor_administrativo, 'diretor-pautas').allowed, false);
    assert.equal(canUserAccessView(byRole.secretario_escolar, 'diretor-alunos').allowed, true);
    assert.equal(canUserAccessView(byRole.secretario_escolar, 'diretor-presenca').allowed, false);
    assert.equal(canUserAccessView(byRole.coordenador_pedagogico, 'diretor-classes').allowed, true);
    assert.equal(canUserAccessView(byRole.coordenador_pedagogico, 'diretor-salas').allowed, false);
  });

  test('resolveEffectiveSessionConfig reflete título, unidade, escopo, ações e cards do cargo atribuído', () => {
    const baseAdmin = sessionsData.admin;
    const rhUser = normalizeUserCargoFields({
      id: 'usr-rh',
      firstName: 'Teresa',
      lastName: 'Sebastião',
      email: 'teresa.rh@quessua.ao',
      role: 'admin',
      scope: 'administracao',
      adminRole: 'tecnico_recursos_humanos',
      status: 'ativo',
    });

    const session = resolveEffectiveSessionConfig(baseAdmin, rhUser, 'admin');
    assert.equal(session.name, 'Teresa Sebastião');
    assert.equal(session.title, ADMIN_CARGO_PROFILES.tecnico_recursos_humanos.label);
    assert.equal(session.settings.accessScope, ADMIN_CARGO_PROFILES.tecnico_recursos_humanos.accessScope);
    assert.deepEqual(session.settings.allowedActions, ADMIN_CARGO_PROFILES.tecnico_recursos_humanos.allowedActions);
    assert.deepEqual(session.pages, ADMIN_CARGO_PROFILES.tecnico_recursos_humanos.pages);
    assert.ok(session.cards.every((c) => ADMIN_CARGO_PROFILES.tecnico_recursos_humanos.relevantCardIds.includes(c.id)));
  });

  test('mapDirectorCargoToSchoolRole mapeia subdiretores, secretário e coordenador correctamente', () => {
    assert.equal(mapDirectorCargoToSchoolRole('Subdirector Pedagógico'), 'subdiretor_pedagogico');
    assert.equal(mapDirectorCargoToSchoolRole('Director Administrativo'), 'subdiretor_administrativo');
    assert.equal(mapDirectorCargoToSchoolRole('Secretário Escolar'), 'secretario_escolar');
    assert.equal(mapDirectorCargoToSchoolRole('Coordenador Pedagógico'), 'coordenador_pedagogico');
    assert.equal(mapDirectorCargoToSchoolRole('Director Geral'), 'diretor_geral');
  });

  test('assignUserCargoAsync atualiza utilizadores registados, candidaturas, quadro DME e sessão activa', async () => {
    const { store, dispatchedEvents } = installMemoryStorageAndWindow();

    const initialUser: UserAccount = {
      id: 'usr-live-cargo',
      firstName: 'Carlos',
      lastName: 'Mendes',
      email: 'carlos.mendes@quessua.ao',
      role: 'diretor',
      scope: 'escola',
      schoolRole: 'subdiretor_pedagogico',
      cargoTitle: 'Subdirector Pedagógico',
      schoolName: 'Liceu Nº 314 MJE',
      schoolId: 'sch-314',
      status: 'ativo',
    };

    store.set('ucore_registered_users', JSON.stringify([initialUser]));
    store.set('ucore_active_user', JSON.stringify(initialUser));
    store.set('ucore_active_role', 'diretor');
    store.set(
      'ucore_pending_applications',
      JSON.stringify([
        {
          id: 'app-carlos',
          userId: initialUser.id,
          type: 'funcionario',
          scope: 'escola',
          schoolRole: 'subdiretor_pedagogico',
          fullName: 'Carlos Mendes',
          email: initialUser.email,
          biNumber: '001234567ME010',
          phone: '+244 923 111 222',
          schoolName: 'Liceu Nº 314 MJE',
          schoolId: 'sch-314',
          roleRequested: 'Subdirector Pedagógico',
          municipality: 'Quêssua',
          status: 'aprovado',
          submittedAt: '2026-01-10',
        },
      ])
    );

    const { assignUserCargoAsync } = await import('../utils/authApprovalStorage');

    const result = await assignUserCargoAsync({
      userId: initialUser.id,
      email: initialUser.email,
      fullName: 'Carlos Mendes',
      scope: 'administracao',
      adminRole: 'tecnico_estatistica' as AdminStaffRole,
      assignedBy: 'Director Municipal (dmedoquessua@gmail.com)',
    });

    assert.equal(result.success, true);
    assert.ok(result.updatedUser);
    assert.equal(result.updatedUser.role, 'admin');
    assert.equal(result.updatedUser.scope, 'administracao');
    assert.equal(result.updatedUser.adminRole, 'tecnico_estatistica');
    assert.equal(result.updatedUser.adminStaffRole, 'tecnico_estatistica');
    assert.equal(result.updatedUser.schoolRole, undefined);

    const updatedActive = JSON.parse(store.get('ucore_active_user') || '{}');
    assert.equal(updatedActive.role, 'admin');
    assert.equal(updatedActive.adminRole, 'tecnico_estatistica');
    assert.equal(store.get('ucore_active_role'), 'admin');

    const dmeStaff = JSON.parse(store.get('ucore_dme_staff_list') || '[]');
    assert.equal(dmeStaff.length, 1);
    assert.equal(dmeStaff[0].role, 'tecnico_estatistica');
    assert.equal(dmeStaff[0].email, initialUser.email);

    const updatedApps = JSON.parse(store.get('ucore_pending_applications') || '[]');
    assert.equal(updatedApps[0].scope, 'administracao');
    assert.equal(updatedApps[0].adminRole, 'tecnico_estatistica');
    assert.equal(updatedApps[0].type, 'membro_dme');

    assert.ok(dispatchedEvents.includes('sigre-user-cargo-updated'));
    assert.ok(dispatchedEvents.includes('sigre-data-synced'));
  });

  test('permanência: reatribuição de cargo e invalidação de conta canónica nunca revertem após deduplicação com seeds estáticos', async () => {
    const { store } = installMemoryStorageAndWindow();
    const {
      assignUserCargoAsync,
      getPendingApplications,
      deduplicateApplicationsList,
      SEED_PENDING_APPLICATIONS,
      hydrateAuthApprovalSeed,
      rejectApplication,
    } = await import('../utils/authApprovalStorage');
    const { CANONICAL_USERS, CANONICAL_APPLICATIONS } = await import('../data/canonicalNetworkSeed');
    hydrateAuthApprovalSeed({ CANONICAL_APPLICATIONS });

    store.set('ucore_registered_users', JSON.stringify(CANONICAL_USERS));
    store.set('ucore_pending_applications', JSON.stringify(SEED_PENDING_APPLICATIONS));

    const seedCandidate = SEED_PENDING_APPLICATIONS[0];
    assert.ok(seedCandidate, 'Deve existir pelo menos uma candidatura canónica');

    // 1. Reatribuir cargo de um utilizador canónico para Coordenador Pedagógico na escola
    const cargoRes = await assignUserCargoAsync({
      userId: seedCandidate.userId || seedCandidate.id,
      email: seedCandidate.email,
      biNumber: seedCandidate.biNumber,
      fullName: seedCandidate.fullName,
      scope: 'escola',
      schoolRole: 'coordenador_pedagogico',
      schoolName: 'Liceu Nº 314 MJE - Quêssua',
      schoolId: 'sch-1790000001001',
      assignedBy: 'Director Municipal (dmedoquessua@gmail.com)',
    });
    assert.equal(cargoRes.success, true);

    // Simular múltiplos ciclos de leitura e deduplicação onde os seeds estáticos (SEED_PENDING_APPLICATIONS) vêm primeiro ou depois
    const afterGetPending = getPendingApplications();
    const matchedAfterGet = afterGetPending.find(
      (a) => a.id === seedCandidate.id || a.biNumber === seedCandidate.biNumber
    );
    assert.ok(matchedAfterGet);
    assert.equal(matchedAfterGet.scope, 'escola');
    assert.equal(matchedAfterGet.schoolRole, 'coordenador_pedagogico');
    assert.equal(matchedAfterGet.adminRole, undefined);
    assert.equal(matchedAfterGet.roleRequested, SCHOOL_CARGO_PROFILES.coordenador_pedagogico.label);

    // Mesmo quando SEED_PENDING_APPLICATIONS vem depois na lista combinada (como em sync ou reload)
    const afterReverseDedup = deduplicateApplicationsList([
      ...afterGetPending,
      ...SEED_PENDING_APPLICATIONS,
    ]);
    const matchedAfterReverse = afterReverseDedup.find(
      (a) => a.id === seedCandidate.id || a.biNumber === seedCandidate.biNumber
    );
    assert.ok(matchedAfterReverse);
    assert.equal(matchedAfterReverse.schoolRole, 'coordenador_pedagogico');
    assert.equal(matchedAfterReverse.roleRequested, SCHOOL_CARGO_PROFILES.coordenador_pedagogico.label);

    // 2. Invalidar (rejeitar) a conta e garantir que nunca volta para 'aprovado' por causa do seed estático
    const rejOk = rejectApplication(
      matchedAfterReverse.id,
      'Invalidado em teste de permanência',
      'Director Municipal (dmedoquessua@gmail.com)'
    );
    assert.equal(rejOk.success, true);

    const afterReject = deduplicateApplicationsList([
      ...SEED_PENDING_APPLICATIONS,
      ...getPendingApplications(),
      ...SEED_PENDING_APPLICATIONS,
    ]);
    const matchedRejected = afterReject.find(
      (a) => a.id === seedCandidate.id || a.biNumber === seedCandidate.biNumber
    );
    assert.ok(matchedRejected);
    assert.equal(matchedRejected.status, 'rejeitado');
  });
});

