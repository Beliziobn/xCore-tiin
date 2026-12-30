import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  applyInstitutionalArticleFixes,
  detectInstitutionalArticleIssues,
  detectInstitutionalGrammar,
  formatAudienceWithPreposition,
  formatEntityWithPreposition,
  resolveTargetSchoolsAddress,
} from '../utils/institutionalGrammar';
import { buildCommuniqueParagraphs } from '../components/admin/adminUi';
import {
  clearDatabasePingCooldown,
  fetchDemandsWithShield,
  filterChangedBatchEntries,
  getCachedDocRead,
  getDbShieldStats,
  invalidateCachedDocRead,
  invalidateDemandsCache,
  resetDbShieldState,
  runWithConcurrencyLimit,
  setCachedDocRead,
  shouldAllowDatabasePing,
} from '../utils/dbCommunicationShield';
import { clearConfirmedDocHash, recordConfirmedDocHash } from '../utils/writeNoOpGuard';

test('institutionalGrammar resolves Portuguese articles and contractions accurately for Angolan school entities', () => {
  // 1. "Todas as Escolas" — SEM crase!
  const allSchools = resolveTargetSchoolsAddress([]);
  assert.equal(allSchools.headingPreposition, 'A');
  assert.equal(allSchools.headingTarget, 'Todas as Escolas do Município');
  assert.equal(allSchools.inlineAddressee, 'a todas as escolas do município');
  assert.equal(allSchools.displayPhrase, 'A Todas as Escolas do Município');
  assert.ok(!allSchools.inlineAddressee.startsWith('à '), 'Nunca usar crase antes de "todas"');

  // 2. Complexo Escolar (masculino singular -> AO / do / no)
  const complexo = resolveTargetSchoolsAddress(['Complexo Escolar N.º 166']);
  assert.equal(complexo.headingPreposition, 'AO');
  assert.equal(complexo.inlineAddressee, 'ao Complexo Escolar N.º 166');
  assert.equal(complexo.displayPhrase, 'Ao Complexo Escolar N.º 166');
  assert.equal(formatEntityWithPreposition('Complexo Escolar N.º 166', 'de'), 'do Complexo Escolar N.º 166');
  assert.equal(formatEntityWithPreposition('Complexo Escolar N.º 166', 'em'), 'no Complexo Escolar N.º 166');

  // 3. Escola Primária (feminino singular -> À / da / na)
  const primaria = resolveTargetSchoolsAddress(['Escola Primária N.º 314']);
  assert.equal(primaria.headingPreposition, 'À');
  assert.equal(primaria.inlineAddressee, 'à Escola Primária N.º 314');
  assert.equal(primaria.displayPhrase, 'À Escola Primária N.º 314');
  assert.equal(formatEntityWithPreposition('Escola Primária N.º 314', 'de'), 'da Escola Primária N.º 314');
  assert.equal(formatEntityWithPreposition('Escola Primária N.º 314', 'em'), 'na Escola Primária N.º 314');

  // 4. Outros órgãos e níveis de ensino
  assert.equal(detectInstitutionalGrammar('Liceu do Quêssua').prepAHeading, 'AO');
  assert.equal(detectInstitutionalGrammar('Magistério do Quêssua').prepAHeading, 'AO');
  assert.equal(detectInstitutionalGrammar('Instituto Politécnico de Malanje').prepAHeading, 'AO');
  assert.equal(detectInstitutionalGrammar('Colégio Municipal').prepAHeading, 'AO');
  assert.equal(detectInstitutionalGrammar('Centro Escolar do Quêssua').prepAHeading, 'AO');
  assert.equal(detectInstitutionalGrammar('Jardim de Infância N.º 12').prepAHeading, 'AO');
  assert.equal(detectInstitutionalGrammar('Escola Secundária do Quêssua').prepAHeading, 'À');
  assert.equal(detectInstitutionalGrammar('Unidade Escolar N.º 40').prepAHeading, 'À');
  assert.equal(detectInstitutionalGrammar('Direcção Municipal de Educação').prepAHeading, 'À');
  assert.equal(detectInstitutionalGrammar('Escolas Primárias do Quêssua').prepAHeading, 'ÀS');
  assert.equal(detectInstitutionalGrammar('Complexos Escolares do Município').prepAHeading, 'AOS');

  // 5. Múltiplas instituições (mistas e homogéneas)
  const mixedTwo = resolveTargetSchoolsAddress(['Escola Primária N.º 101', 'Complexo Escolar N.º 166']);
  assert.equal(mixedTwo.headingPreposition, 'ÀS DIRECÇÕES DAS UNIDADES ESCOLARES');
  assert.equal(mixedTwo.inlineAddressee, 'à Escola Primária N.º 101 e ao Complexo Escolar N.º 166');

  const twoComplexos = resolveTargetSchoolsAddress(['Complexo Escolar N.º 166', 'Complexo Escolar N.º 210']);
  assert.equal(twoComplexos.headingPreposition, 'ÀS DIRECÇÕES DOS COMPLEXOS ESCOLARES');

  const twoEscolas = resolveTargetSchoolsAddress(['Escola Primária N.º 101', 'Escola Primária N.º 314']);
  assert.equal(twoEscolas.headingPreposition, 'ÀS DIRECÇÕES DAS ESCOLAS');

  // 6. Públicos-alvo com preposição
  assert.equal(formatAudienceWithPreposition(['directores', 'professores']), 'aos Directores e Professores');
});

test('institutionalGrammar detects and auto-fixes common Portuguese article mistakes', () => {
  const broken =
    'A DME informa à todas as escolas, à Complexo Escolar N.º 166 e ao Escola Primario N.º 314. Comunica a Escola Primária e comunica a Complexo Escolar.';
  const issues = detectInstitutionalArticleIssues(broken);
  assert.ok(issues.length >= 4, `Esperava >= 4 sugestões, recebeu ${issues.length}`);

  const fixed = applyInstitutionalArticleFixes(broken);
  assert.match(fixed, /informa a todas as escolas/i);
  assert.match(fixed, /ao Complexo Escolar N\.º 166/);
  assert.match(fixed, /à Escola Primária N\.º 314/i);
  assert.match(fixed, /Comunica à Escola Primária/);
  assert.match(fixed, /comunica ao Complexo Escolar/);

  // Texto já corrigido não deve gerar novos alertas
  assert.equal(detectInstitutionalArticleIssues(fixed).length, 0);
});

test('buildCommuniqueParagraphs uses exact grammatical addressee in official communique text', () => {
  const forComplexo = buildCommuniqueParagraphs({
    kind: 'edital',
    title: 'Entrega de Pautas',
    targetSchoolNames: ['Complexo Escolar N.º 166'],
    targetAudiences: ['directores'],
  });
  assert.match(forComplexo.opening, /comunica ao Complexo Escolar N\.º 166 \(aos Directores\)/);

  const forEscola = buildCommuniqueParagraphs({
    kind: 'demanda',
    title: 'Censo Escolar',
    targetSchoolNames: ['Escola Primária N.º 314'],
    targetAudiences: ['directores', 'professores', 'encarregados'],
  });
  assert.match(forEscola.opening, /comunica à Escola Primária N\.º 314 que/);

  const forAll = buildCommuniqueParagraphs({
    kind: 'edital',
    title: 'Abertura do Ano Lectivo',
    targetSchoolNames: [],
  });
  assert.match(forAll.opening, /comunica a todas as escolas do município que/);
});

test('dbCommunicationShield prevents redundant DB reads/writes and accelerates parallel flushes', async () => {
  resetDbShieldState();

  // 1. Short-TTL L1 doc cache + invalidation
  setCachedDocRead('schools', 'sch-1', { id: 'sch-1', name: 'Escola Primária N.º 314' }, 5_000);
  const hit = getCachedDocRead('schools', 'sch-1');
  assert.equal(hit.hit, true);
  assert.equal(hit.data.name, 'Escola Primária N.º 314');
  assert.equal(getDbShieldStats().docReadsSaved, 1);

  invalidateCachedDocRead('schools', 'sch-1');
  assert.equal(getCachedDocRead('schools', 'sch-1').hit, false);

  // 2. Batch No-Op pruning (skips unchanged records, NEVER skips official acts)
  clearConfirmedDocHash('teachers', 't-1');
  clearConfirmedDocHash('teachers', 't-2');
  recordConfirmedDocHash('teachers', 't-1', { id: 't-1', name: 'Ana', status: 'activo' });
  const batchRes = filterChangedBatchEntries('teachers', [
    { id: 't-1', data: { name: 'Ana', status: 'activo' } }, // unchanged -> skip!
    { id: 't-2', data: { name: 'João', status: 'activo' } }, // changed -> send!
  ]);
  assert.equal(batchRes.skippedCount, 1);
  assert.deepEqual(
    batchRes.changed.map((e) => e.id),
    ['t-2']
  );

  // Official acts always pass even if previously hashed
  recordConfirmedDocHash('applications', 'app-1', { id: 'app-1', status: 'aprovado' });
  const officialRes = filterChangedBatchEntries('applications', [
    { id: 'app-1', data: { status: 'aprovado' } },
  ]);
  assert.equal(officialRes.skippedCount, 0);
  assert.equal(officialRes.changed.length, 1);

  // 3. Ping cooldown gate
  clearDatabasePingCooldown('ping-test');
  assert.equal(shouldAllowDatabasePing('ping-test', 5_000), true);
  assert.equal(shouldAllowDatabasePing('ping-test', 5_000), false);

  // 4. Bounded concurrency flush (actually executes concurrently, preserving index order)
  let inFlight = 0;
  let maxObservedConcurrency = 0;
  const results = await runWithConcurrencyLimit([1, 2, 3, 4, 5, 6], 4, async (n) => {
    inFlight += 1;
    maxObservedConcurrency = Math.max(maxObservedConcurrency, inFlight);
    await new Promise((r) => setTimeout(r, 10));
    inFlight -= 1;
    return n * 10;
  });
  assert.deepEqual(results, [10, 20, 30, 40, 50, 60]);
  assert.ok(maxObservedConcurrency >= 2 && maxObservedConcurrency <= 4);

  // 5. Demands API shield: coalesces simultaneous requests & serves fresh cache with 0 network calls
  invalidateDemandsCache();
  let networkCalls = 0;
  const fetcher = async () => {
    networkCalls += 1;
    await new Promise((r) => setTimeout(r, 15));
    return [{ id: 'd1', title: 'Edital 1' }];
  };
  const [r1, r2] = await Promise.all([
    fetchDemandsWithShield('admin:test', fetcher),
    fetchDemandsWithShield('admin:test', fetcher),
  ]);
  assert.equal(networkCalls, 1, 'Pedidos simultâneos devem fundir-se em 1 único pedido');
  assert.equal(r1?.length, 1);
  assert.equal(r2?.length, 1);

  const r3 = await fetchDemandsWithShield('admin:test', fetcher);
  assert.equal(networkCalls, 1, 'Leitura dentro do TTL não deve incomodar a BD novamente');
  assert.equal(r3?.length, 1);
});

test('supabaseSync and announcements UI integrate grammar & DB shield while keeping src/firebase.ts untouched', () => {
  const supaSyncSrc = fs.readFileSync(path.resolve('src/utils/supabaseSync.ts'), 'utf8');
  assert.match(supaSyncSrc, /filterChangedBatchEntries/);
  assert.match(supaSyncSrc, /getCachedDocRead/);
  assert.match(supaSyncSrc, /runWithConcurrencyLimit/);
  assert.match(supaSyncSrc, /`doc::\$\{table\}::\$\{docId\}`/);
  assert.match(supaSyncSrc, /`delta::\$\{buildSwrKey/);

  const studioSrc = fs.readFileSync(path.resolve('src/components/admin/AdminAnnouncementsStudio.tsx'), 'utf8');
  assert.match(studioSrc, /resolveTargetSchoolsAddress/);
  assert.match(studioSrc, /detectInstitutionalArticleIssues/);
  assert.match(studioSrc, /applyInstitutionalArticleFixes/);
  assert.doesNotMatch(studioSrc, /<p className="font-bold">A<\/p>/);

  const firebaseSrc = fs.readFileSync(path.resolve('src/firebase.ts'), 'utf8');
  assert.doesNotMatch(firebaseSrc, /dbCommunicationShield|institutionalGrammar/);
});
