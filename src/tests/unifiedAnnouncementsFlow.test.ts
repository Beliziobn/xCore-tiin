import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAnnouncementSchoolKey,
  canActorConfirmSchoolAnnouncement,
  canActorManageDmeAnnouncements,
  demandToSchoolAnnouncement,
  filterUnifiedDemandsForActor,
  normalizeUnifiedAnnouncement,
  resolveEffectiveStatusForSchool,
} from '../services/announcementsUnifiedService';
import { evaluateConversationReplyPermission, BROADCAST_CONVERSATION_ID } from '../utils/chatHierarchy';
import { normalizeOperationalNotification } from '../utils/gradeDataSanitizer';
import { getDemandStatus } from '../utils/announcementStorage';
import { getOperationalNotificationsForUser } from '../services/miniPautaWorkflowService';

function createMemoryStorage() {
  const store = new Map<string, string>();
  return {
    getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
    setItem: (k: string, v: string) => {
      store.set(k, String(v));
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
    clear: () => store.clear(),
  };
}

test('RBAC hierarchy restricts DME sending, Director confirmation, and Teacher reading', () => {
  // DME authorised roles
  assert.equal(
    canActorManageDmeAnnouncements({ role: 'admin', adminRole: 'diretor_municipal', email: 'dmedoquessua@gmail.com' }),
    true
  );
  assert.equal(
    canActorManageDmeAnnouncements({ role: 'admin', adminRole: 'chefe_reparticao', email: 'chefe@quessua.ao' }),
    true
  );
  // Statistician is read-only for notices
  assert.equal(
    canActorManageDmeAnnouncements({ role: 'admin', adminRole: 'tecnico_estatistica', email: 'estat@quessua.ao' }),
    false
  );
  // Director and Teacher cannot publish DME notices
  assert.equal(canActorManageDmeAnnouncements({ role: 'diretor', schoolRole: 'diretor_geral' }), false);
  assert.equal(canActorManageDmeAnnouncements({ role: 'professor', schoolRole: 'professor' }), false);

  // Director school compliance confirmation
  assert.equal(canActorConfirmSchoolAnnouncement({ role: 'diretor', schoolRole: 'diretor_geral' }), true);
  assert.equal(canActorConfirmSchoolAnnouncement({ role: 'diretor', schoolRole: 'subdiretor_pedagogico' }), true);
  assert.equal(canActorConfirmSchoolAnnouncement({ role: 'diretor', schoolRole: 'coordenador_pedagogico' }), false);
  assert.equal(canActorConfirmSchoolAnnouncement({ role: 'professor', schoolRole: 'professor' }), false);
});

test('Broadcast chat channel allows only DME to post while schools are read-only', () => {
  const convCtx = {
    id: BROADCAST_CONVERSATION_ID,
    type: 'broadcast' as const,
    initiatedByDme: true,
    status: 'open' as const,
  };

  assert.equal(
    evaluateConversationReplyPermission({ id: 'dme-1', role: 'admin', scope: 'administracao' }, convCtx).allowed,
    true
  );
  assert.equal(
    evaluateConversationReplyPermission({ id: 'dir-1', role: 'diretor', schoolRole: 'diretor_geral' }, convCtx).allowed,
    false
  );
  assert.equal(
    evaluateConversationReplyPermission({ id: 'prof-1', role: 'professor', schoolRole: 'professor' }, convCtx).allowed,
    false
  );
});

test('Per-school receipts stay isolated between schools and filterUnifiedDemandsForActor enforces targeting', () => {
  const item = normalizeUnifiedAnnouncement({
    id: 'ann-101',
    kind: 'edital',
    demandType: 'notas',
    title: 'Entrega de Pautas II Trimestre',
    description: 'Submeter mini-pautas até sexta.',
    status: 'aberto',
    priority: 'urgente',
    targetSchoolIds: ['sch-1', 'sch-2'],
    targetSchoolNames: ['Escola Primária N.º 166', 'Complexo Escolar do Quêssua'],
    targetAudiences: ['directores'],
    dueDate: '2026-12-30',
    schoolReceipts: {
      [buildAnnouncementSchoolKey('sch-1', 'Escola Primária N.º 166')]: {
        schoolKey: 'sch-1',
        schoolId: 'sch-1',
        schoolName: 'Escola Primária N.º 166',
        status: 'concluido',
        updatedByName: 'Director 166',
        updatedAt: '2026-12-28T10:00:00.000Z',
      },
    },
  })!;

  assert.equal(resolveEffectiveStatusForSchool(item, 'sch-1', 'Escola Primária N.º 166'), 'concluido');
  assert.equal(resolveEffectiveStatusForSchool(item, 'sch-2', 'Complexo Escolar do Quêssua'), 'aberto');

  // Professors should NOT see directores-only demand; sch-3 should not see sch-1/sch-2 demand
  assert.equal(filterUnifiedDemandsForActor([item], { role: 'diretor', schoolId: 'sch-1' }).length, 1);
  assert.equal(filterUnifiedDemandsForActor([item], { role: 'diretor', schoolId: 'sch-3' }).length, 0);
  assert.equal(filterUnifiedDemandsForActor([item], { role: 'professor', schoolId: 'sch-1' }).length, 0);
});

test('Sanitizer and operational notifications preserve comunicado_dme and comunicado_cumprido', () => {
  const prevStorage = (globalThis as any).localStorage;
  const mockStorage = createMemoryStorage();
  (globalThis as any).localStorage = mockStorage;

  try {
    const dirNotif = normalizeOperationalNotification({
      id: 'notif_dme_1',
      roleDestino: 'diretor',
      schoolName: 'Todas as Escolas',
      tipo: 'comunicado_dme',
      entidadeId: 'ann-200',
      titulo: 'Edital DME: Pautas',
      mensagem: 'Prazo aberto até sexta.',
    });
    const adminNotif = normalizeOperationalNotification({
      id: 'notif_dme_2',
      roleDestino: 'admin',
      schoolId: 'sch-166',
      schoolName: 'Escola Primária N.º 166',
      tipo: 'comunicado_cumprido',
      entidadeId: 'ann-200',
      titulo: 'Cumprimento Confirmado',
      mensagem: 'Escola 166 concluiu.',
    });

    assert.ok(dirNotif);
    assert.equal(dirNotif.tipo, 'comunicado_dme');
    assert.equal(dirNotif.roleDestino, 'diretor');

    assert.ok(adminNotif);
    assert.equal(adminNotif.tipo, 'comunicado_cumprido');
    assert.equal(adminNotif.roleDestino, 'admin');

    mockStorage.setItem('sigre_operational_notifications_v1', JSON.stringify([dirNotif, adminNotif]));

    const forDirector = getOperationalNotificationsForUser({
      id: 'u-dir',
      role: 'diretor',
      schoolId: 'sch-999',
      schoolName: 'Escola Primária N.º 210',
      schoolRole: 'diretor_geral',
    } as any);
    assert.deepEqual(forDirector.map((n) => n.id), ['notif_dme_1']);

    const forAdmin = getOperationalNotificationsForUser({
      id: 'u-adm',
      role: 'admin',
      email: 'dmedoquessua@gmail.com',
      schoolName: 'Direcção Municipal da Educação de Quêssua',
    } as any);
    assert.deepEqual(forAdmin.map((n) => n.id), ['notif_dme_2']);
  } finally {
    (globalThis as any).localStorage = prevStorage;
  }
});

test('getDemandStatus isolates general circulars from notas/matriculas locks and ignores archived notices', () => {
  const prevStorage = (globalThis as any).localStorage;
  const mockStorage = createMemoryStorage();
  (globalThis as any).localStorage = mockStorage;

  try {
    const expiredGeral = demandToSchoolAnnouncement(
      normalizeUnifiedAnnouncement({
        id: 'ann-geral-old',
        kind: 'edital',
        demandType: 'geral',
        title: 'Reunião Municipal',
        description: 'Reunião geral.',
        status: 'aberto',
        priority: 'normal',
        dueDate: '2020-01-10',
      })!
    );
    const archivedNotas = demandToSchoolAnnouncement(
      normalizeUnifiedAnnouncement({
        id: 'ann-notas-arch',
        kind: 'demanda',
        demandType: 'notas',
        title: 'Notas Antigas Arquivadas',
        description: 'Arquivo.',
        status: 'arquivado',
        priority: 'normal',
        dueDate: '2020-01-10',
      })!
    );

    mockStorage.setItem('ucore_school_announcements_v1', JSON.stringify([expiredGeral, archivedNotas]));

    // Neither general expired circular nor archived notas notice should block launching grades
    assert.equal(getDemandStatus('notas').isAllowed, true);
    assert.equal(getDemandStatus('matriculas').isAllowed, true);

    // Adding an expired active 'notas' demand locks grades launching
    const expiredNotas = demandToSchoolAnnouncement(
      normalizeUnifiedAnnouncement({
        id: 'ann-notas-exp',
        kind: 'demanda',
        demandType: 'notas',
        title: 'Encerramento do I Trimestre',
        description: 'Prazo encerrado.',
        status: 'aberto',
        priority: 'urgente',
        dueDate: '2020-02-15',
      })!
    );
    mockStorage.setItem('ucore_school_announcements_v1', JSON.stringify([expiredGeral, archivedNotas, expiredNotas]));

    const status = getDemandStatus('notas');
    assert.equal(status.isAllowed, false);
    assert.ok(status.message?.includes('Encerramento do I Trimestre'));
  } finally {
    (globalThis as any).localStorage = prevStorage;
  }
});
