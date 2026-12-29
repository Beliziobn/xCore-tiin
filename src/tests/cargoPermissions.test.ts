import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ADMIN_CARGO_PROFILES,
  SCHOOL_CARGO_PROFILES,
  OFFICIAL_DME_ADMIN_EMAIL,
  canManageSchoolStructureAndPautas,
  hasCargoCapability,
  hasSchoolCargoCapability,
} from '../utils/roleCargoService';
import { canUserAccessView } from '../utils/authGuard';
import { canDirectorOrSubdirectorLaunchGrades } from '../utils/miniPautaStorage';
import { filterDemandsForRole } from '../../server/demandsAndPortalRoutes';
import type { UserAccount } from '../types';
import type { DemandEditalItem } from '../types/admin';

function makeAdmin(adminRole: UserAccount['adminRole'], email = 'quadro@dme.ao'): UserAccount {
  return {
    id: `usr-${adminRole}`,
    firstName: 'Teste',
    lastName: String(adminRole),
    email,
    phone: '923000000',
    role: 'admin',
    scope: 'administracao',
    adminRole,
    adminStaffRole: adminRole,
    cargoTitle: ADMIN_CARGO_PROFILES[adminRole!].label,
    createdAt: new Date().toISOString(),
  };
}

function makeSchoolUser(schoolRole: UserAccount['schoolRole'], cargoTitle?: string): UserAccount {
  return {
    id: `usr-${schoolRole}`,
    firstName: 'Escola',
    lastName: String(schoolRole),
    email: `${schoolRole}@escola.ao`,
    phone: '923000001',
    role: schoolRole === 'professor' ? 'professor' : 'diretor',
    scope: 'escola',
    schoolRole,
    schoolName: 'Escola Teste',
    cargoTitle: cargoTitle || SCHOOL_CARGO_PROFILES[schoolRole!].label,
    createdAt: new Date().toISOString(),
  };
}

test('tecnico_estatistica mantém acesso a RH/Serviços Rápidos mas não gere escolas, anúncios, homologações ou apagamento', () => {
  const tecnico = makeAdmin('tecnico_estatistica');
  assert.equal(hasCargoCapability(tecnico, 'canManageHrDocs'), true);
  assert.equal(hasCargoCapability(tecnico, 'canExportStats'), true);
  assert.equal(hasCargoCapability(tecnico, 'canManageSchools'), false);
  assert.equal(hasCargoCapability(tecnico, 'canDeleteData'), false);
  assert.equal(hasCargoCapability(tecnico, 'canApproveAccounts'), false);
  assert.equal(hasCargoCapability(tecnico, 'canManageNotices'), false);
  assert.equal(canUserAccessView(tecnico, 'declaracao-efectividade').allowed, true);
  assert.equal(canUserAccessView(tecnico, 'admin-servicos-rapidos').allowed, true);
  assert.equal(canUserAccessView(tecnico, 'admin-aprovacoes').allowed, false);
  assert.equal(canUserAccessView(tecnico, 'admin-anuncios').allowed, false);
});

test('inspetor_escolar audita e emite comunicados mas não cria/edita escolas, não apaga e não homologa', () => {
  const inspetor = makeAdmin('inspetor_escolar');
  assert.equal(hasCargoCapability(inspetor, 'canInspectNetwork'), true);
  assert.equal(hasCargoCapability(inspetor, 'canViewAuditLogs'), true);
  assert.equal(hasCargoCapability(inspetor, 'canEvaluatePerformance'), true);
  assert.equal(hasCargoCapability(inspetor, 'canManageNotices'), true);
  assert.equal(hasCargoCapability(inspetor, 'canManageSchools'), false);
  assert.equal(hasCargoCapability(inspetor, 'canDeleteData'), false);
  assert.equal(hasCargoCapability(inspetor, 'canApproveAccounts'), false);
  assert.equal(hasCargoCapability(inspetor, 'canManageHrDocs'), false);
  assert.equal(canUserAccessView(inspetor, 'admin-aprovacoes').allowed, false);
});

test('homologações são exclusivas do Director Municipal / Admin Geral para todos os perfis', () => {
  const masterDir = makeAdmin('diretor_municipal', OFFICIAL_DME_ADMIN_EMAIL);
  const masterSys = makeAdmin('admin_sistema', 'sysadmin@dme.ao');
  const chefe = makeAdmin('chefe_reparticao');
  const rh = makeAdmin('tecnico_recursos_humanos');

  assert.equal(hasCargoCapability(masterDir, 'canApproveAccounts'), true);
  assert.equal(canUserAccessView(masterDir, 'admin-aprovacoes').allowed, true);
  assert.equal(hasCargoCapability(masterSys, 'canApproveAccounts'), true);
  assert.equal(canUserAccessView(masterSys, 'admin-aprovacoes').allowed, true);

  assert.equal(hasCargoCapability(chefe, 'canApproveAccounts'), false);
  assert.equal(canUserAccessView(chefe, 'admin-aprovacoes').allowed, false);
  assert.equal(canUserAccessView(chefe, 'admin-inscricoes').allowed, false);
  assert.equal(hasCargoCapability(rh, 'canApproveAccounts'), false);
  assert.equal(canUserAccessView(rh, 'admin-aprovacoes').allowed, false);

  for (const sr of [
    'diretor_geral',
    'subdiretor_pedagogico',
    'subdiretor_administrativo',
    'secretario_escolar',
    'coordenador_pedagogico',
    'professor',
  ] as const) {
    const u = makeSchoolUser(sr);
    assert.equal(hasSchoolCargoCapability(u, 'canApproveRegistrations'), false, sr);
    assert.equal(canUserAccessView(u, 'diretor-aprovacoes').allowed, false, sr);
    assert.equal(canUserAccessView(u, 'diretor-inscricoes').allowed, false, sr);
  }
});

test('coordenador_pedagogico fica estritamente em somente consulta em turmas, pautas, salas, docentes e alunos', () => {
  const coord = makeSchoolUser('coordenador_pedagogico');
  assert.equal(hasSchoolCargoCapability(coord, 'canViewStats'), true);
  assert.equal(hasSchoolCargoCapability(coord, 'canManageClasses'), false);
  assert.equal(hasSchoolCargoCapability(coord, 'canApprovePautas'), false);
  assert.equal(hasSchoolCargoCapability(coord, 'canManageRooms'), false);
  assert.equal(hasSchoolCargoCapability(coord, 'canManageTeachers'), false);
  assert.equal(hasSchoolCargoCapability(coord, 'canManageStudents'), false);
  assert.equal(hasSchoolCargoCapability(coord, 'canManageAttendance'), false);
  assert.equal(hasSchoolCargoCapability(coord, 'canDeleteSchoolRecords'), false);
  assert.equal(hasSchoolCargoCapability(coord, 'canApproveRegistrations'), false);
  assert.equal(canDirectorOrSubdirectorLaunchGrades(coord), false);
  assert.equal(canManageSchoolStructureAndPautas(coord), false);
});

test('cargos escolares distinguem competências entre Pedagógico, Administrativo, Secretário e Director Geral', () => {
  const dir = makeSchoolUser('diretor_geral');
  const ped = makeSchoolUser('subdiretor_pedagogico');
  const adm = makeSchoolUser('subdiretor_administrativo');
  const sec = makeSchoolUser('secretario_escolar');

  assert.equal(hasSchoolCargoCapability(dir, 'canManageRooms'), true);
  assert.equal(hasSchoolCargoCapability(dir, 'canManageClasses'), true);
  assert.equal(hasSchoolCargoCapability(dir, 'canApprovePautas'), true);
  assert.equal(hasSchoolCargoCapability(dir, 'canDeleteSchoolRecords'), true);
  assert.equal(canDirectorOrSubdirectorLaunchGrades(dir), true);

  assert.equal(hasSchoolCargoCapability(ped, 'canManageClasses'), true);
  assert.equal(hasSchoolCargoCapability(ped, 'canApprovePautas'), true);
  assert.equal(hasSchoolCargoCapability(ped, 'canManageRooms'), false);
  assert.equal(hasSchoolCargoCapability(ped, 'canDeleteSchoolRecords'), false);
  assert.equal(canDirectorOrSubdirectorLaunchGrades(ped), true);

  assert.equal(hasSchoolCargoCapability(adm, 'canManageRooms'), true);
  assert.equal(hasSchoolCargoCapability(adm, 'canManageTeachers'), true);
  assert.equal(hasSchoolCargoCapability(adm, 'canManageStudents'), true);
  assert.equal(hasSchoolCargoCapability(adm, 'canManageClasses'), false);
  assert.equal(hasSchoolCargoCapability(adm, 'canApprovePautas'), false);
  assert.equal(canDirectorOrSubdirectorLaunchGrades(adm), false);

  assert.equal(hasSchoolCargoCapability(sec, 'canManageStudents'), true);
  assert.equal(hasSchoolCargoCapability(sec, 'canManageQuickServices'), true);
  assert.equal(hasSchoolCargoCapability(sec, 'canManageClasses'), false);
  assert.equal(hasSchoolCargoCapability(sec, 'canApprovePautas'), false);
  assert.equal(hasSchoolCargoCapability(sec, 'canManageRooms'), false);
  assert.equal(canDirectorOrSubdirectorLaunchGrades(sec), false);
});

test('canManageSchoolStructureAndPautas não promove automaticamente utilizadores com texto director no cargo', () => {
  assert.equal(
    canManageSchoolStructureAndPautas({
      role: 'diretor',
      schoolRole: 'secretario_escolar',
      cargoTitle: 'Secretário da Direcção / Director de Arquivo',
    }),
    false
  );
  assert.equal(
    canManageSchoolStructureAndPautas({
      role: 'admin',
      adminRole: 'tecnico_estatistica',
    }),
    false
  );
  assert.equal(
    canManageSchoolStructureAndPautas({
      role: 'admin',
      adminRole: 'inspetor_escolar',
    }),
    false
  );
});

test('filterDemandsForRole entrega comunicados de directores a toda a direcção escolar', () => {
  const sample: DemandEditalItem[] = [
    {
      id: 'd1',
      referenceCode: 'EDITAL-2026-0001',
      kind: 'edital',
      title: 'Circular de Avaliação',
      description: 'Orientações para a direcção escolar.',
      status: 'aberto',
      priority: 'normal',
      targetSchoolIds: ['sch-1'],
      targetSchoolNames: ['Escola Teste'],
      targetAudiences: ['directores'],
      issuedBy: 'DME',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
  ];
  for (const role of [
    'diretor_geral',
    'subdiretor_pedagogico',
    'subdiretor_administrativo',
    'secretario_escolar',
    'coordenador_pedagogico',
  ]) {
    const visible = filterDemandsForRole(sample, {
      role,
      schoolId: 'sch-1',
      schoolName: 'Escola Teste',
    });
    assert.equal(visible.length, 1, role);
  }
});
