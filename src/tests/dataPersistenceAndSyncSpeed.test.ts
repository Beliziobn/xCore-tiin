import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  clearShortLivedReadCaches,
  getCachedDocRead,
  getCachedEmailLookup,
  resetDbShieldState,
  setCachedDocRead,
  setCachedEmailLookup,
} from '../utils/dbCommunicationShield';
import {
  buildSwrKey,
  findSwrRecordById,
  invalidateSwrTable,
  setSwrCache,
  upsertSwrRecord,
} from '../utils/swrCache';

const readSrc = (relPath: string): string =>
  fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');

describe('Blindagem de persistência L1/L2 e velocidade de comunicação', () => {
  it('dbCommunicationShield: mantém cache L1 de docs/emails e limpa apenas caches de leitura em clearShortLivedReadCaches', () => {
    resetDbShieldState();
    setCachedDocRead('students', 'stu_1', { id: 'stu_1', name: 'Ana' });
    setCachedEmailLookup('users', 'ana@sigre.ao', [{ id: 'u_1', email: 'ana@sigre.ao' }]);

    assert.equal(getCachedDocRead('students', 'stu_1').hit, true);
    assert.equal(getCachedEmailLookup('users', 'ana@sigre.ao')?.length, 1);

    clearShortLivedReadCaches();

    assert.equal(getCachedDocRead('students', 'stu_1').hit, false);
    assert.equal(getCachedEmailLookup('users', 'ana@sigre.ao'), null);
  });

  it('swrCache: trackTableKey normaliza chaves com scope de UID e invalida correctamente por tabela', async () => {
    const key = buildSwrKey('teachers', { fetchAll: true });
    await setSwrCache('teachers', key, [{ id: 't_10', name: 'João' }]);
    assert.equal(findSwrRecordById<any>('teachers', 't_10')?.name, 'João');

    upsertSwrRecord('teachers', { id: 't_10', name: 'João Actualizado' });
    assert.equal(findSwrRecordById<any>('teachers', 't_10')?.name, 'João Actualizado');

    invalidateSwrTable('teachers');
    assert.equal(findSwrRecordById<any>('teachers', 't_10'), null);
  });

  it('supabaseSync.ts: timeouts móveis ampliados, backoff de auth limpo na chegada do UID e curto sem sessão', () => {
    const src = readSrc('src/utils/supabaseSync.ts');
    assert.match(src, /SUPABASE_READ_TIMEOUT_MS\s*=\s*20_000/);
    assert.match(src, /SUPABASE_WRITE_TIMEOUT_MS\s*=\s*20_000/);
    assert.match(src, /SUPABASE_BATCH_TIMEOUT_MS\s*=\s*28_000/);
    assert.match(src, /export function clearReadErrorBackoff\(\): void/);
    assert.match(src, /clearReadErrorBackoff\(\);\s*clearShortLivedReadCaches\(\);/);
    assert.match(src, /hasActiveSupabaseAuthSession\(\)\s*\?\s*5\s*\*\s*60_000\s*:\s*2_000/);
    assert.match(src, /code === 'PGRST301'/);
  });

  it('supabaseSync.ts: batch upsert concorrente (3 lotes), sem sujar recibo logo após gravar', () => {
    const src = readSrc('src/utils/supabaseSync.ts');
    const batchStart = src.indexOf('export async function supabaseBatchUpsertDetailed');
    assert.ok(batchStart > 0);
    const batchEnd = src.indexOf('export async function supabaseBatchUpsert(', batchStart);
    const batchBody = src.slice(batchStart, batchEnd);

    assert.match(batchBody, /runWithConcurrencyLimit\(chunks,\s*3,/);
    assert.match(batchBody, /if \(BADGE_COUNT_TABLES\.has\(table\)\) \{\s*invalidateBadgeCountsCache\(\);/);
    assert.doesNotMatch(batchBody, /notifySyncReceiptRealtimeEvent\(table,\s*\{\s*appliedLocally:\s*false\s*\}\)/);
  });

  it('supabaseSync.ts: reutiliza L1 em getDoc, honra tabela vazia fresca e persiste single-doc em SWR+recibo', () => {
    const src = readSrc('src/utils/supabaseSync.ts');

    const getDocStart = src.indexOf('export async function supabaseGetDocDetailed');
    const getDocBody = src.slice(getDocStart, getDocStart + 1100);
    assert.match(getDocBody, /findSwrRecordById<Record<string,\s*any>>\(table,\s*docId,\s*120_000\)/);

    assert.match(
      src,
      /currentItems\.length === 0 && initialReceipt\?\.count === 0 && isSyncReceiptFresh\(table,\s*receiptScopeId\)/
    );

    const subDocStart = src.indexOf('export function supabaseSubscribeSingleDoc');
    const subDocEnd = src.indexOf('const UNAVAILABLE_RPCS_STORAGE_KEY', subDocStart);
    const subDocBody = src.slice(subDocStart, subDocEnd > subDocStart ? subDocEnd : subDocStart + 6000);
    assert.match(subDocBody, /const docSwrKey = buildSwrKey\(table,\s*\{\s*doc:\s*docId\s*\}\)/);
    assert.match(subDocBody, /if \(hasLocalDoc && isSyncReceiptFresh\(table,\s*docId\)\)/);
    assert.match(subDocBody, /void bootstrapSingleDoc\(\);/);
  });

  it('supabaseSync.ts: badge counts com TTL de 5 min e invalidação restrita às tabelas de contagem', () => {
    const src = readSrc('src/utils/supabaseSync.ts');
    assert.match(src, /const BADGE_COUNT_TABLES = new Set\(\[/);
    assert.match(src, /cachedBadgeCounts = \{ value: counts, expiresAt: Date\.now\(\) \+ 300_000 \};/);

    const rtStart = src.indexOf('const dispatchIncomingDelta =');
    const rtBody = src.slice(rtStart, rtStart + 1100);
    assert.match(rtBody, /if \(BADGE_COUNT_TABLES\.has\(table\)\) \{\s*invalidateBadgeCountsCache\(\);/);
  });

  it('firestoreSync.ts: fetchSchoolsFromFirestore usa recibo + SWR L1/L2 antes de ir à rede e só grava fetchAll completo', () => {
    const src = readSrc('src/utils/firestoreSync.ts');
    assert.match(src, /const COUNT_CACHE_TTL_MS = 300_000;/);

    const fnStart = src.indexOf('export async function fetchSchoolsFromFirestore');
    const fnBody = src.slice(fnStart, fnStart + 1800);
    assert.match(fnBody, /!_options\?\.fromServer && isSyncReceiptFresh\(SCHOOLS_COL,\s*schoolsCacheKey\)/);
    assert.match(fnBody, /getSwrSync<AdminSchool\[\]>\(schoolsCacheKey\)/);
    assert.match(fnBody, /getSwrCache<AdminSchool\[\]>\(schoolsCacheKey\)/);
    assert.match(fnBody, /if \(cleaned\.length > 0 && rawList\.length < safeLimit\)/);
  });

  it('App.tsx: espelho localStorage não suja recibo quando o delta Realtime já traz ID válido', () => {
    const src = readSrc('src/App.tsx');
    assert.match(
      src,
      /if \(!wroteAny && !normalizedRow\?\.id && !oldRow\?\.id && \(eventType === 'INSERT' \|\| eventType === 'UPDATE' \|\| eventType === 'DELETE'\)\)/
    );
    assert.match(src, /const hasPatchableId = Boolean\(payload\.row\?\.id \|\| payload\.oldRow\?\.id\);/);
  });

  it('supabase.ts: deduplica waitForFirebaseAuthReady e user.getIdToken com single-flight', () => {
    const src = readSrc('src/supabase.ts');
    assert.match(src, /let inFlightAuthReadyPromise: Promise<void> \| null = null;/);
    assert.match(src, /let inFlightFirebaseTokenPromise:/);
    assert.match(src, /if \(inFlightAuthReadyPromise\) return inFlightAuthReadyPromise;/);
    assert.match(src, /if \(inFlightFirebaseTokenPromise && inFlightFirebaseTokenPromise\.uid === user\.uid\)/);
  });

  it('schoolStorage.ts: ignora prefixo real sigre_sync_rcpt_ e elimina tempestade Express/Socket.IO quando Supabase está activo', () => {
    const src = readSrc('src/utils/schoolStorage.ts');
    assert.match(src, /key\.startsWith\('sigre_sync_rcpt_'\)/);
    assert.match(src, /!isExpressApiAvailable\(\) \|\| \(isSupabaseConfigured\(\) && !options\?\.force\)/);
    assert.match(src, /if \(!realtimeSocket && isExpressApiAvailable\(\) && !isSupabaseConfigured\(\)\)/);
  });

  it('firestoreSync.ts: leitores principais usam cachedSupabaseCollectionRead e forceCloudFullSync usa concorrência limitada (4)', () => {
    const src = readSrc('src/utils/firestoreSync.ts');
    assert.match(src, /async function cachedSupabaseCollectionRead<T extends Record<string, any>>/);
    for (const fn of [
      'fetchApplicationsFromFirestoreWithStatus',
      'fetchApplicationsFromFirestore',
      'fetchTeachersFromFirestore',
      'fetchStudentsFromFirestore',
      'fetchDirectorsFromFirestore',
      'fetchDmeStaffFromFirestore',
      'fetchStaffFromFirestore',
      'fetchEfectividadeFromFirestore',
      'fetchDeclaracaoServicoFromFirestore',
      'fetchMiniPautasFromFirestore',
      'fetchAnnouncementsFromFirestore',
      'fetchRoomsFromFirestore',
      'fetchClassesFromFirestore',
    ]) {
      const start = src.indexOf(`export async function ${fn}`);
      assert.ok(start > 0, `Função esperada não encontrada: ${fn}`);
      const snippet = src.slice(start, start + 1400);
      assert.match(snippet, /cachedSupabaseCollectionRead</, `${fn} deve usar cachedSupabaseCollectionRead`);
    }

    const syncStart = src.indexOf('export async function forceCloudFullSync');
    const syncBody = src.slice(syncStart, syncStart + 8000);
    assert.doesNotMatch(syncBody, /clearFirestoreQuotaCaches\(\);/);
    assert.match(syncBody, /runWithConcurrencyLimit\(syncTasks,\s*4,/);
  });

  it('institutionalChatService.ts e supabaseSync.ts: queries iniciais de chat em paralelo e badge counts protegido em set/update', () => {
    const chatSrc = readSrc('src/services/institutionalChatService.ts');
    assert.match(
      chatSrc,
      /const \[myPartRes, broadcastRes, supportRes\] = await Promise\.all\(\[/
    );

    const sbSrc = readSrc('src/utils/supabaseSync.ts');
    const setStart = sbSrc.indexOf('export async function supabaseSetDocDetailed');
    const setEnd = sbSrc.indexOf('export async function supabaseSetDoc(', setStart);
    assert.match(
      sbSrc.slice(setStart, setEnd),
      /if \(BADGE_COUNT_TABLES\.has\(table\)\) \{\s*invalidateBadgeCountsCache\(\);/
    );

    const updStart = sbSrc.indexOf('export async function supabaseUpdateDoc');
    const updEnd = sbSrc.indexOf('export async function supabaseDeleteDoc', updStart);
    assert.match(
      sbSrc.slice(updStart, updEnd),
      /if \(BADGE_COUNT_TABLES\.has\(table\)\) \{\s*invalidateBadgeCountsCache\(\);/
    );
  });

  it('supabase.ts e syncReceiptStore.ts: timeout de auth não fixa modo anónimo e recibo de escrita não usa relógio futuro do cliente', () => {
    const sbClientSrc = readSrc('src/supabase.ts');
    assert.match(sbClientSrc, /export async function waitForFirebaseAuthReady\(timeoutMs:\s*number\s*=\s*2500\)/);
    assert.match(sbClientSrc, /if \(resolvedNormally \|\| Boolean\(auth\?\.currentUser\)\)/);
    assert.match(sbClientSrc, /cachedFirebaseJwt\.expMs > Date\.now\(\) \+ 5_000/);

    const rcptSrc = readSrc('src/utils/syncReceiptStore.ts');
    const markStart = rcptSrc.indexOf('export function markSyncReceiptAfterWrite');
    const markEnd = rcptSrc.indexOf('export function notifySyncReceiptRealtimeEvent', markStart);
    const markBody = rcptSrc.slice(markStart, markEnd);
    assert.match(markBody, /\.\.\.\(hasServerIso \? \{ cursorUpdatedAt: serverIso \} : \{\}\)/);
    assert.doesNotMatch(markBody, /new Date\(now\)\.toISOString\(\)/);
  });

  it('supabaseSync.ts e firestoreSync.ts: queued writes persistem em SWR/IDB, overlay da outbox protege pull, fetchAllRowsWithStatus rejeita erro parcial e forceCloudFullSync não apaga localStorage com []', () => {
    const sbSrc = readSrc('src/utils/supabaseSync.ts');
    assert.match(sbSrc, /function persistQueuedUpsertLocally\(/);
    assert.match(sbSrc, /function persistQueuedDeleteLocally\(/);
    assert.match(sbSrc, /function applyPendingOutboxOverlayToList<T = any>\(/);
    assert.match(sbSrc, /const ok = !hadError;/);
    assert.match(sbSrc, /export async function fetchAllRowsWithStatus<T = any>/);

    const setStart = sbSrc.indexOf('export async function supabaseSetDocDetailed');
    const setEnd = sbSrc.indexOf('export async function supabaseSetDoc(', setStart);
    const setBody = sbSrc.slice(setStart, setEnd);
    assert.equal((setBody.match(/persistQueuedUpsertLocally\(/g) || []).length, 2);

    const delStart = sbSrc.indexOf('export async function supabaseDeleteConfirmed');
    const delEnd = sbSrc.indexOf('export async function supabaseDeleteDoc(', delStart);
    const delBody = sbSrc.slice(delStart, delEnd);
    assert.equal((delBody.match(/persistQueuedDeleteLocally\(/g) || []).length, 2);

    const swrSrc = readSrc('src/utils/swrCache.ts');
    assert.match(swrSrc, /touchedKeys\.push\(docEntry\);/);

    const fsSrc = readSrc('src/utils/firestoreSync.ts');
    const invStart = fsSrc.indexOf('export function invalidateFirestoreReadCache');
    const invEnd = fsSrc.indexOf('export function clearFirestoreQuotaCaches', invStart);
    assert.doesNotMatch(fsSrc.slice(invStart, invEnd), /clearAllSwrCache\(\);/);

    const syncStart = fsSrc.indexOf('export async function forceCloudFullSync');
    const syncEnd = fsSrc.indexOf('export async function flushAllLocalDataToCloudAndServer', syncStart);
    const syncBody = fsSrc.slice(syncStart, syncEnd > syncStart ? syncEnd : syncStart + 20000);
    assert.match(syncBody, /fetchAllRowsWithStatus</);
    assert.match(syncBody, /writeMirrorIfOk\('schools'/);
    assert.match(syncBody, /if \(!taskOkMap\[taskKey\]\) continue;/);
    assert.match(syncBody, /\.\.\.\(taskOkMap\.schools \? \{ schools: cleanSchools \} : \{\}\)/);
  });
});
