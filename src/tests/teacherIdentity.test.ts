import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeBiKey,
  normalizeAgentNumberKey,
  normalizeEmailKey,
  hasLinkedLoginAccount,
  computeTeacherProfileCompleteness,
  findMatchingTeacherRecord,
  mergeTeacherRecords,
  deduplicateTeacherRecords,
  findDuplicateTeacherGroups,
} from '../utils/teacherIdentity';
import { checkDuplicateRegistration } from '../utils/authApprovalStorage';

function installMemoryStorage() {
  const store = new Map<string, string>();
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
  return store;
}

describe('Fase 1 — Identidade Canónica e Fusão Segura de Fichas Docentes', () => {
  beforeEach(() => {
    installMemoryStorage();
  });

  test('normalizadores limpam BI, nº de agente e ignoram e-mails/tokens placeholder', () => {
    assert.equal(normalizeBiKey(' 0045-12345 LA 042 '), '004512345LA042');
    assert.equal(normalizeBiKey('Sem Documento'), '');
    assert.equal(normalizeBiKey('N/A'), '');

    assert.equal(normalizeAgentNumberKey('ag-90.214'), 'AG90214');
    assert.equal(normalizeAgentNumberKey('00'), '');
    assert.equal(normalizeAgentNumberKey('S/N'), '');

    assert.equal(normalizeEmailKey('  Prof.Maria@Gmail.com '), 'prof.maria@gmail.com');
    assert.equal(normalizeEmailKey('escola123@ucore.edu.ao'), '');
    assert.equal(normalizeEmailKey('sem-email@example.com'), '');
  });

  test('findMatchingTeacherRecord usa apenas chaves fortes (NUNCA apenas o nome)', () => {
    const teachers = [
      {
        id: 'tch-100',
        nomeCompleto: 'Maria Joaquina Santos',
        biNif: '001122334ME041',
        numeroAgente: 'AG12345',
        email: '',
        hasAccount: false,
      },
    ];

    // Mesma pessoa pelo nome mas sem chaves fortes -> NÃO pode dar match!
    assert.equal(
      findMatchingTeacherRecord(teachers, { nomeCompleto: 'Maria Joaquina Santos' }),
      null
    );

    // Match por BI formatado diferente
    const byBi = findMatchingTeacherRecord(teachers, { biNif: '00112-2334 ME 041' });
    assert.equal(byBi?.matchedBy, 'bi');
    assert.equal(byBi?.index, 0);

    // Match por nº de agente
    const byAgent = findMatchingTeacherRecord(teachers, { numeroAgente: 'ag 12345' });
    assert.equal(byAgent?.matchedBy, 'numeroAgente');

    // Match por linkedTeacherId
    const byId = findMatchingTeacherRecord(teachers, { linkedTeacherId: 'tch-100' });
    assert.equal(byId?.matchedBy, 'id');
  });

  test('computeTeacherProfileCompleteness diferencia ficha parcial de ficha completa', () => {
    const parcial = computeTeacherProfileCompleteness({
      id: 'usr_123',
      nomeCompleto: 'Carlos Manuel',
      biNif: '009988776ME042',
      email: 'carlos@gmail.com',
      telefone: '923000111',
      nomeEscola: 'Escola N.º 10',
    });
    assert.equal(parcial.status, 'parcial');
    assert.ok(parcial.percent < 100);
    assert.ok(parcial.missingFields.some((f) => f.key === 'numeroAgente'));

    const completaRecord = {
      id: 'tch-1',
      nomeCompleto: 'Carlos Manuel',
      biNif: '009988776ME042',
      sexo: 'Masculino',
      dataNascimento: '1990-02-10',
      telefone: '923000111',
      email: 'carlos@gmail.com',
      nomeEscola: 'Escola N.º 10',
      nivelAcademico: 'Licenciado',
      regimeTrabalho: 'Efectivo',
      disciplinas: 'Matemática',
      anosServico: 6,
      numeroAgente: 'AG77881',
    };
    const completa = computeTeacherProfileCompleteness(completaRecord);
    assert.equal(completa.status, 'completa');
    assert.equal(completa.percent, 100);
    assert.equal(completa.missingFields.length, 0);

    // Contratado sem nº de agente ainda pode ter ficha completa
    const contratado = computeTeacherProfileCompleteness({
      ...completaRecord,
      regimeTrabalho: 'Contratado',
      numeroAgente: '',
    });
    assert.equal(contratado.status, 'completa');
  });

  test('mergeTeacherRecords em modo account_link preserva 100% dos dados preenchidos pelo Director', () => {
    const directorRecord = {
      id: 'tch-director-1',
      nomeCompleto: 'Ana Paula Ferreira',
      biNif: '005544332LA045',
      sexo: 'Feminino',
      dataNascimento: '1986-09-12',
      telefone: '924111222',
      email: '',
      nomeEscola: 'Liceu do Quêssua',
      escolaId: 'sch-1',
      nivelAcademico: 'Licenciado',
      regimeTrabalho: 'Efectivo',
      disciplinas: 'Língua Portuguesa',
      anosServico: 11,
      numeroAgente: 'AG55443',
      hasAccount: false,
      assignedTurmas: [{ id: 't1', gradeClass: '9ª Classe', turma: 'A', room: 'Sala 02', shift: 'Manhã' }],
      historicoAlteracoes: [{ id: 'h1', data: '2026-01-10', autor: 'Director', acao: 'Criação', detalhes: 'Registo inicial' }],
    };

    const incomingAccount = {
      id: 'usr_999',
      userId: 'usr_999',
      hasAccount: true,
      nomeCompleto: 'Ana Paula',
      biNif: '005544332LA045',
      email: 'anapaula.prof@gmail.com',
      telefone: '929999888',
      nomeEscola: 'Outra Escola Errada',
      nivelAcademico: 'Médio',
      regimeTrabalho: 'Colaborador',
      disciplinas: 'Educação Física',
      historicoAlteracoes: [{ id: 'h2', data: '2026-12-25', autor: 'Sistema', acao: 'Vínculo de Conta', detalhes: 'Conta vinculada' }],
    };

    const merged = mergeTeacherRecords<any>(directorRecord, incomingAccount, { mode: 'account_link' });
    // Mantém ID da ficha e dados oficiais do Director
    assert.equal(merged.id, 'tch-director-1');
    assert.equal(merged.nomeCompleto, 'Ana Paula Ferreira');
    assert.equal(merged.nomeEscola, 'Liceu do Quêssua');
    assert.equal(merged.nivelAcademico, 'Licenciado');
    assert.equal(merged.regimeTrabalho, 'Efectivo');
    assert.equal(merged.disciplinas, 'Língua Portuguesa');
    assert.equal(merged.numeroAgente, 'AG55443');
    assert.equal(merged.assignedTurmas.length, 1);
    // Liga a nova conta correctamente
    assert.equal(merged.userId, 'usr_999');
    assert.equal(merged.hasAccount, true);
    assert.equal(merged.email, 'anapaula.prof@gmail.com');
    assert.equal(merged.profileStatus, 'completa');
    assert.equal(merged.historicoAlteracoes.length, 2);
  });

  test('deduplicateTeacherRecords e findDuplicateTeacherGroups unem duplicados sem perda', () => {
    const rawList: any[] = [
      {
        id: 'tch-1',
        nomeCompleto: 'Pedro Domingos',
        biNif: '003344556ME040',
        numeroAgente: 'AG2001',
        disciplinas: 'Física',
        regimeTrabalho: 'Efectivo',
        hasAccount: false,
        assignedTurmas: [{ id: 'turma-1', gradeClass: '10ª Classe', turma: 'B', room: 'Sala 4', shift: 'Tarde' }],
      },
      {
        id: 'usr_pedro',
        userId: 'usr_pedro',
        hasAccount: true,
        nomeCompleto: 'Pedro Domingos',
        biNif: '003344556 ME 040',
        email: 'pedro.domingos@gmail.com',
        telefone: '922333444',
      },
    ];

    const groups = findDuplicateTeacherGroups(rawList);
    assert.equal(groups.length, 1);
    assert.equal(groups[0].keyType, 'bi');

    const deduped = deduplicateTeacherRecords(rawList);
    assert.equal(deduped.length, 1);
    assert.equal(deduped[0].hasAccount, true);
    assert.equal(deduped[0].userId, 'usr_pedro');
    assert.equal(deduped[0].email, 'pedro.domingos@gmail.com');
    assert.equal(deduped[0].numeroAgente, 'AG2001');
    assert.equal(deduped[0].assignedTurmas.length, 1);
  });

  test('checkDuplicateRegistration distingue ficha sem conta (vinculável) de conta já activa (bloqueada)', () => {
    localStorage.setItem(
      'ucore_registered_teachers_v2',
      JSON.stringify([
        {
          id: 'tch-sem-conta',
          nomeCompleto: 'Rosa Kiala',
          biNif: '007766554ME049',
          numeroAgente: 'AG7766',
          nomeEscola: 'Escola Primária N.º 12',
          escolaId: 'sch-12',
          email: '',
          hasAccount: false,
        },
        {
          id: 'usr_com_conta',
          userId: 'usr_com_conta',
          nomeCompleto: 'João Baptista',
          biNif: '008877665ME049',
          nomeEscola: 'Escola Primária N.º 12',
          email: 'joao.baptista@gmail.com',
          hasAccount: true,
        },
      ])
    );

    assert.equal(hasLinkedLoginAccount({ id: 'tch-sem-conta', hasAccount: false }), false);
    assert.equal(hasLinkedLoginAccount({ id: 'usr_com_conta', userId: 'usr_com_conta', hasAccount: true }), true);

    const resUnlinked = checkDuplicateRegistration('rosa.nova@gmail.com', '007766554ME049');
    assert.equal(resUnlinked.duplicate, true);
    assert.equal(resUnlinked.canLinkExistingTeacher, true);
    assert.equal(resUnlinked.matchedTeacher?.id, 'tch-sem-conta');

    const resLinked = checkDuplicateRegistration('outro.email@gmail.com', '008877665ME049');
    assert.equal(resLinked.duplicate, true);
    assert.equal(resLinked.canLinkExistingTeacher, false);
  });
});
