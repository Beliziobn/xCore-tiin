import {
  collection,
  documentId,
  getDocsFromCache,
  getDocsFromServer,
  limit,
  orderBy,
  query,
  startAfter,
  QueryDocumentSnapshot,
  DocumentData,
} from 'firebase/firestore';
import { db } from '../firebase';
import {
  hasSupabaseCredentials,
  setSupabaseEmergencyFailover,
  testSupabaseConnection,
} from '../supabase';
import {
  buildSupabaseRow,
  resolveSupabaseTable,
  supabaseBatchUpsertDetailed,
  supabaseFetchCollectionCount,
  supabaseMarkFirestoreQuotaExceeded,
} from './supabaseSync';
import { SUPABASE_SCHEMA_SQL } from './supabaseSchemaSql';

export interface MigrationProgress {
  collection: string;
  table: string;
  phase: 'reading' | 'uploading' | 'confirming' | 'done';
  firestoreCount: number;
  migratedCount: number;
  batchesDone: number;
  totalBatches: number;
  totalCollections: number;
  completedCollections: number;
}

export interface MigrationCollectionResult {
  collection: string;
  table: string;
  firestoreCount: number;
  transferredCount: number;
  supabaseConfirmedCount: number | null;
  batches: number;
  status: 'ok' | 'empty' | 'partial' | 'error';
  error?: string;
}

export interface FullMigrationReport {
  success: boolean;
  mode?: 'server' | 'cache' | 'sql_export';
  failoverActivated?: boolean;
  filename?: string;
  totalFirestoreRead: number;
  totalMigrated: number;
  totalConfirmed: number;
  perCollection: Record<string, number>;
  collections: MigrationCollectionResult[];
  errors: string[];
  durationMs: number;
  finishedAt: string;
}

export interface SqlCacheExportResult extends FullMigrationReport {
  sql: string;
  filename: string;
  downloaded: boolean;
}

const MIGRATION_BATCH_SIZE = 100;

/**
 * Every Firestore collection matched to the exact `hasBoundedQueryLimit()` ceiling
 * declared in `firestore.rules`, so server-side pagination never hits permission-denied
 * and never stops early before exhausting 100% of server documents.
 */
const ALL_MIGRATION_COLLECTIONS: Array<{
  col: string;
  pageLimit: number;
}> = [
  { col: 'schools', pageLimit: 250 },
  { col: 'directors', pageLimit: 250 },
  { col: 'dme_staff', pageLimit: 250 },
  { col: 'staff', pageLimit: 250 },
  { col: 'teachers', pageLimit: 250 },
  { col: 'students', pageLimit: 250 },
  { col: 'users', pageLimit: 250 },
  { col: 'applications', pageLimit: 250 },
  { col: 'quickRequests', pageLimit: 250 },
  { col: 'efectividade', pageLimit: 250 },
  { col: 'declaracao_servico', pageLimit: 250 },
  { col: 'grades', pageLimit: 250 },
  { col: 'attendance', pageLimit: 250 },
  { col: 'announcements', pageLimit: 100 },
  { col: 'rooms', pageLimit: 250 },
  { col: 'classes', pageLimit: 250 },
  { col: 'chatMessages', pageLimit: 250 },
  { col: 'guias_ferias', pageLimit: 250 },
  { col: 'guias_colocacao', pageLimit: 250 },
  { col: 'fichas_avaliacao', pageLimit: 250 },
  { col: 'cadastro_docente', pageLimit: 250 },
  { col: 'tombstones', pageLimit: 250 },
  { col: 'audit_logs', pageLimit: 200 },
  { col: 'meetings', pageLimit: 30 },
  { col: 'backups', pageLimit: 25 },
  { col: 'rag_documents', pageLimit: 50 },
];

const MEETING_SUBCOLLECTIONS: Array<{
  subcol: 'participants' | 'signals' | 'chat';
  targetTable: 'meeting_participants' | 'meeting_signals' | 'meeting_chat';
  pageLimit: number;
}> = [
  { subcol: 'participants', targetTable: 'meeting_participants', pageLimit: 50 },
  { subcol: 'signals', targetTable: 'meeting_signals', pageLimit: 50 },
  { subcol: 'chat', targetTable: 'meeting_chat', pageLimit: 50 },
];

export function getSupabaseSchemaSql(): string {
  return SUPABASE_SCHEMA_SQL;
}

/**
 * Reads 100% of documents directly from the live Cloud Firestore server using
 * getDocsFromServer() ordered deterministically by documentId().
 * Strictly bypasses IndexedDB cache and localStorage, with NO artificial page cutoff.
 */
async function readAllDocsFromFirestoreServer(
  pathSegments: string[],
  pageLimit: number
): Promise<Array<{ id: string; data: Record<string, any> }>> {
  const collected: Array<{ id: string; data: Record<string, any> }> = [];
  const seenIds = new Set<string>();
  let cursor: QueryDocumentSnapshot<DocumentData> | null = null;
  let lastCursorId: string | null = null;
  const label = pathSegments.join('/');
  const colRef =
    pathSegments.length === 1
      ? collection(db, pathSegments[0])
      : collection(db, pathSegments[0], ...pathSegments.slice(1));

  while (true) {
    const q = cursor
      ? query(colRef, orderBy(documentId()), startAfter(cursor), limit(pageLimit))
      : query(colRef, orderBy(documentId()), limit(pageLimit));

    const snap = await Promise.race([
      getDocsFromServer(q),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error(`Tempo limite ao ler ${label} do servidor Firestore`)), 30000)
      ),
    ]);

    if (!snap || snap.empty) break;

    for (const d of snap.docs) {
      if (!seenIds.has(d.id)) {
        seenIds.add(d.id);
        collected.push({ id: d.id, data: d.data() as Record<string, any> });
      }
    }

    if (snap.docs.length < pageLimit) break;

    const nextCursor = snap.docs[snap.docs.length - 1];
    if (!nextCursor || nextCursor.id === lastCursorId) break;
    lastCursorId = nextCursor.id;
    cursor = nextCursor;
  }

  return collected;
}

/**
 * Transfere 100% dos registos diretamente do servidor Cloud Firestore
 * (sem cache local nem localStorage) em lotes de 100 com upsert por id,
 * confirmando a contagem real gravada em cada tabela do Supabase.
 */
export async function migrateAllFirestoreToSupabase(
  onProgress?: (progress: MigrationProgress) => void
): Promise<FullMigrationReport> {
  const startedAt = Date.now();
  const emptyReport = (error: string): FullMigrationReport => ({
    success: false,
    totalFirestoreRead: 0,
    totalMigrated: 0,
    totalConfirmed: 0,
    perCollection: {},
    collections: [],
    errors: [error],
    durationMs: Date.now() - startedAt,
    finishedAt: new Date().toISOString(),
  });

  if (!hasSupabaseCredentials()) {
    return emptyReport(
      'Configure VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY antes de iniciar a migração.'
    );
  }

  const conn = await testSupabaseConnection();
  if (!conn.schemaReady) {
    return emptyReport(
      conn.error || 'Execute primeiro o script supabase_migration.sql no SQL Editor do Supabase.'
    );
  }

  const perCollection: Record<string, number> = {};
  const collections: MigrationCollectionResult[] = [];
  const errors: string[] = [];
  let totalFirestoreRead = 0;
  let totalMigrated = 0;
  let totalConfirmed = 0;
  let meetingIds: string[] = [];

  // Total steps: base collections + 3 meeting subcollection groups + stats + system_health
  const totalCollections =
    ALL_MIGRATION_COLLECTIONS.length + MEETING_SUBCOLLECTIONS.length + 2;
  let completedCollections = 0;

  for (const entry of ALL_MIGRATION_COLLECTIONS) {
    const table = resolveSupabaseTable(entry.col);
    onProgress?.({
      collection: entry.col,
      table,
      phase: 'reading',
      firestoreCount: 0,
      migratedCount: 0,
      batchesDone: 0,
      totalBatches: 0,
      totalCollections,
      completedCollections,
    });

    try {
      const serverDocs = await readAllDocsFromFirestoreServer([entry.col], entry.pageLimit);
      if (entry.col === 'meetings') {
        meetingIds = serverDocs.map((d) => d.id).filter(Boolean);
      }

      const batchItems = serverDocs
        .filter((d) => Boolean(d.id))
        .map((d) => ({
          id: d.id,
          data: { ...d.data, id: d.data?.id || d.id },
        }));

      totalFirestoreRead += batchItems.length;

      if (batchItems.length === 0) {
        const confirmed = await supabaseFetchCollectionCount(entry.col);
        perCollection[entry.col] = 0;
        totalConfirmed += confirmed;
        collections.push({
          collection: entry.col,
          table,
          firestoreCount: 0,
          transferredCount: 0,
          supabaseConfirmedCount: confirmed,
          batches: 0,
          status: 'empty',
        });
      } else {
        onProgress?.({
          collection: entry.col,
          table,
          phase: 'uploading',
          firestoreCount: batchItems.length,
          migratedCount: 0,
          batchesDone: 0,
          totalBatches: Math.ceil(batchItems.length / MIGRATION_BATCH_SIZE),
          totalCollections,
          completedCollections,
        });

        const res = await supabaseBatchUpsertDetailed(entry.col, batchItems, {
          batchSize: MIGRATION_BATCH_SIZE,
          syncMeta: { syncSource: 'firestore', pendingFirestoreSync: false },
          confirmCount: true,
          onBatchProgress: (batchesDone, totalBatches, upsertedSoFar) => {
            onProgress?.({
              collection: entry.col,
              table,
              phase: 'uploading',
              firestoreCount: batchItems.length,
              migratedCount: upsertedSoFar,
              batchesDone,
              totalBatches,
              totalCollections,
              completedCollections,
            });
          },
        });

        perCollection[entry.col] = res.upsertedCount;
        totalMigrated += res.upsertedCount;
        if (typeof res.confirmedCount === 'number') {
          totalConfirmed += res.confirmedCount;
        }

        const status: MigrationCollectionResult['status'] =
          res.failedBatches === 0
            ? 'ok'
            : res.upsertedCount > 0
            ? 'partial'
            : 'error';

        if (res.errors.length > 0) {
          errors.push(...res.errors);
        }

        collections.push({
          collection: entry.col,
          table,
          firestoreCount: batchItems.length,
          transferredCount: res.upsertedCount,
          supabaseConfirmedCount: res.confirmedCount,
          batches: res.batches,
          status,
          error: res.errors[0],
        });
      }
    } catch (err: any) {
      const msg = err?.message || 'erro inesperado';
      errors.push(`${entry.col}: ${msg}`);
      perCollection[entry.col] = 0;
      collections.push({
        collection: entry.col,
        table,
        firestoreCount: 0,
        transferredCount: 0,
        supabaseConfirmedCount: null,
        batches: 0,
        status: 'error',
        error: msg,
      });
    }

    completedCollections += 1;
    const lastResult = collections[collections.length - 1];
    onProgress?.({
      collection: entry.col,
      table,
      phase: 'done',
      firestoreCount: lastResult?.firestoreCount || 0,
      migratedCount: lastResult?.transferredCount || 0,
      batchesDone: lastResult?.batches || 0,
      totalBatches: lastResult?.batches || 0,
      totalCollections,
      completedCollections,
    });
  }

  // Migrate meetings subcollections (participants, signals, chat) preserving composite unique IDs
  for (const sub of MEETING_SUBCOLLECTIONS) {
    const label = `meetings/*/${sub.subcol}`;
    const table = sub.targetTable;
    onProgress?.({
      collection: label,
      table,
      phase: 'reading',
      firestoreCount: 0,
      migratedCount: 0,
      batchesDone: 0,
      totalBatches: 0,
      totalCollections,
      completedCollections,
    });

    try {
      const collected: Array<{ id: string; data: Record<string, any> }> = [];
      for (const roomId of meetingIds) {
        const subDocs = await readAllDocsFromFirestoreServer(
          ['meetings', roomId, sub.subcol],
          sub.pageLimit
        );
        for (const d of subDocs) {
          const compositeId = d.id.includes('__') ? d.id : `${roomId}__${d.id}`;
          collected.push({
            id: compositeId,
            data: { ...d.data, id: compositeId, originalId: d.id, roomId },
          });
        }
      }

      totalFirestoreRead += collected.length;

      if (collected.length === 0) {
        const confirmed = await supabaseFetchCollectionCount(table);
        perCollection[table] = 0;
        totalConfirmed += confirmed;
        collections.push({
          collection: label,
          table,
          firestoreCount: 0,
          transferredCount: 0,
          supabaseConfirmedCount: confirmed,
          batches: 0,
          status: 'empty',
        });
      } else {
        const res = await supabaseBatchUpsertDetailed(table, collected, {
          batchSize: MIGRATION_BATCH_SIZE,
          syncMeta: { syncSource: 'firestore', pendingFirestoreSync: false },
          confirmCount: true,
        });
        perCollection[table] = res.upsertedCount;
        totalMigrated += res.upsertedCount;
        if (typeof res.confirmedCount === 'number') {
          totalConfirmed += res.confirmedCount;
        }
        if (res.errors.length > 0) errors.push(...res.errors);
        collections.push({
          collection: label,
          table,
          firestoreCount: collected.length,
          transferredCount: res.upsertedCount,
          supabaseConfirmedCount: res.confirmedCount,
          batches: res.batches,
          status: res.failedBatches === 0 ? 'ok' : res.upsertedCount > 0 ? 'partial' : 'error',
          error: res.errors[0],
        });
      }
    } catch (err: any) {
      const msg = err?.message || 'erro inesperado';
      errors.push(`${label}: ${msg}`);
      collections.push({
        collection: label,
        table,
        firestoreCount: 0,
        transferredCount: 0,
        supabaseConfirmedCount: null,
        batches: 0,
        status: 'error',
        error: msg,
      });
    }

    completedCollections += 1;
    const lastSubResult = collections[collections.length - 1];
    onProgress?.({
      collection: label,
      table,
      phase: 'done',
      firestoreCount: lastSubResult?.firestoreCount || 0,
      migratedCount: lastSubResult?.transferredCount || 0,
      batchesDone: lastSubResult?.batches || 0,
      totalBatches: lastSubResult?.batches || 0,
      totalCollections,
      completedCollections,
    });
  }

  // Recompute and save stats/dashboard in Supabase from the real migrated server totals
  try {
    const dashboardPayload = {
      id: 'dashboard',
      totalSchools: perCollection.schools || 0,
      totalTeachers: perCollection.teachers || 0,
      totalStudents: perCollection.students || 0,
      totalDirectors: perCollection.directors || 0,
      totalStaff: perCollection.staff || 0,
      totalUsers: perCollection.users || 0,
      totalApplications: perCollection.applications || 0,
      totalQuickRequests: perCollection.quickRequests || 0,
      totalEfectividade: perCollection.efectividade || 0,
      totalDeclaracaoServico: perCollection.declaracao_servico || 0,
      updatedAt: new Date().toISOString(),
    };
    const statsRes = await supabaseBatchUpsertDetailed(
      'stats',
      [{ id: 'dashboard', data: dashboardPayload }],
      {
        batchSize: MIGRATION_BATCH_SIZE,
        syncMeta: { syncSource: 'firestore', pendingFirestoreSync: false },
        confirmCount: true,
      }
    );
    perCollection.stats = statsRes.upsertedCount;
    totalFirestoreRead += 1;
    totalMigrated += statsRes.upsertedCount;
    if (typeof statsRes.confirmedCount === 'number') {
      totalConfirmed += statsRes.confirmedCount;
    }
    if (statsRes.errors.length > 0) errors.push(...statsRes.errors);
    collections.push({
      collection: 'stats',
      table: 'stats',
      firestoreCount: 1,
      transferredCount: statsRes.upsertedCount,
      supabaseConfirmedCount: statsRes.confirmedCount,
      batches: statsRes.batches,
      status: statsRes.failedBatches === 0 ? 'ok' : 'error',
      error: statsRes.errors[0],
    });
  } catch (err: any) {
    const msg = err?.message || 'erro ao gravar contadores';
    errors.push(`stats/dashboard: ${msg}`);
    collections.push({
      collection: 'stats',
      table: 'stats',
      firestoreCount: 1,
      transferredCount: 0,
      supabaseConfirmedCount: null,
      batches: 0,
      status: 'error',
      error: msg,
    });
  }
  completedCollections += 1;

  // Update system_health singleton to confirm failover readiness after migration
  try {
    const healthPayload = {
      id: 'primary',
      activeBackend: 'firestore',
      firestoreStatus: errors.length === 0 ? 'online' : 'degraded',
      supabaseStatus: 'online',
      failoverActive: false,
      pendingSyncCount: 0,
      lastError: errors[0] || null,
      lastMigrationAt: new Date().toISOString(),
      totalMigratedRecords: totalMigrated,
      updatedAt: new Date().toISOString(),
    };
    const healthRes = await supabaseBatchUpsertDetailed(
      'system_health',
      [{ id: 'primary', data: healthPayload }],
      {
        batchSize: MIGRATION_BATCH_SIZE,
        syncMeta: { syncSource: 'supabase', pendingFirestoreSync: false },
        confirmCount: true,
      }
    );
    perCollection.system_health = healthRes.upsertedCount;
    totalMigrated += healthRes.upsertedCount;
    if (typeof healthRes.confirmedCount === 'number') {
      totalConfirmed += healthRes.confirmedCount;
    }
    if (healthRes.errors.length > 0) errors.push(...healthRes.errors);
    collections.push({
      collection: 'system_health',
      table: 'system_health',
      firestoreCount: 0,
      transferredCount: healthRes.upsertedCount,
      supabaseConfirmedCount: healthRes.confirmedCount,
      batches: healthRes.batches,
      status: healthRes.failedBatches === 0 ? 'ok' : 'error',
      error: healthRes.errors[0],
    });
  } catch (err: any) {
    const msg = err?.message || 'erro ao atualizar saúde do sistema';
    errors.push(`system_health: ${msg}`);
    collections.push({
      collection: 'system_health',
      table: 'system_health',
      firestoreCount: 0,
      transferredCount: 0,
      supabaseConfirmedCount: null,
      batches: 0,
      status: 'error',
      error: msg,
    });
  }
  completedCollections += 1;

  onProgress?.({
    collection: 'system_health',
    table: 'system_health',
    phase: 'done',
    firestoreCount: 0,
    migratedCount: 1,
    batchesDone: 1,
    totalBatches: 1,
    totalCollections,
    completedCollections,
  });

  return {
    success: errors.length === 0,
    mode: 'server',
    failoverActivated: false,
    totalFirestoreRead,
    totalMigrated,
    totalConfirmed,
    perCollection,
    collections,
    errors,
    durationMs: Date.now() - startedAt,
    finishedAt: new Date().toISOString(),
  };
}

/**
 * Critical collections prioritized first during emergency IndexedDB cache migration
 * (0 Firestore server read units consumed).
 */
const CACHE_PRIORITY_COLLECTIONS: string[] = [
  'schools',
  'students',
  'applications',
  'efectividade',
  'users',
  'audit_logs',
  'directors',
  'dme_staff',
  'staff',
  'teachers',
  'quickRequests',
  'declaracao_servico',
  'grades',
  'attendance',
  'announcements',
  'rooms',
  'classes',
  'chatMessages',
  'guias_ferias',
  'guias_colocacao',
  'fichas_avaliacao',
  'cadastro_docente',
  'tombstones',
  'meetings',
  'backups',
  'rag_documents',
  'stats',
];

/**
 * Migração de emergência sem consumir cota do servidor Firestore:
 * lê todos os documentos disponíveis no cache local IndexedDB via getDocsFromCache(),
 * isola falhas por coleção (continua mesmo se alguma não estiver em cache),
 * envia em lotes de 100 usando upsert({ onConflict: 'id' }) para permitir execução
 * em múltiplos dispositivos (A e B) sem duplicatas, e atualiza system_health no Supabase
 * com firestore_quota_exceeded = true para ativar o failover imediatamente.
 */
export async function migrateFromFirestoreCacheToSupabase(
  onProgress?: (progress: MigrationProgress) => void
): Promise<FullMigrationReport> {
  const startedAt = Date.now();
  const emptyReport = (error: string): FullMigrationReport => ({
    success: false,
    mode: 'cache',
    failoverActivated: false,
    totalFirestoreRead: 0,
    totalMigrated: 0,
    totalConfirmed: 0,
    perCollection: {},
    collections: [],
    errors: [error],
    durationMs: Date.now() - startedAt,
    finishedAt: new Date().toISOString(),
  });

  if (!hasSupabaseCredentials()) {
    return emptyReport(
      'Configure VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY antes de iniciar a migração por cache.'
    );
  }

  const conn = await testSupabaseConnection();
  if (!conn.schemaReady) {
    return emptyReport(
      conn.error || 'Execute primeiro o script supabase_migration.sql no SQL Editor do Supabase.'
    );
  }

  const perCollection: Record<string, number> = {};
  const collections: MigrationCollectionResult[] = [];
  const errors: string[] = [];
  let totalFirestoreRead = 0;
  let totalMigrated = 0;
  let totalConfirmed = 0;
  let meetingIds: string[] = [];

  const totalCollections = CACHE_PRIORITY_COLLECTIONS.length + MEETING_SUBCOLLECTIONS.length + 1;
  let completedCollections = 0;

  for (const colName of CACHE_PRIORITY_COLLECTIONS) {
    const table = resolveSupabaseTable(colName);
    onProgress?.({
      collection: colName,
      table,
      phase: 'reading',
      firestoreCount: 0,
      migratedCount: 0,
      batchesDone: 0,
      totalBatches: 0,
      totalCollections,
      completedCollections,
    });

    let cachedDocs: Array<{ id: string; data: Record<string, any> }> = [];
    let cacheReadNote: string | undefined;

    try {
      const snap = await getDocsFromCache(collection(db, colName));
      const seen = new Set<string>();
      snap.forEach((docSnap) => {
        if (!docSnap.id || seen.has(docSnap.id)) return;
        seen.add(docSnap.id);
        const raw = docSnap.data() as Record<string, any>;
        cachedDocs.push({
          id: docSnap.id,
          data: { ...raw, id: raw?.id || docSnap.id },
        });
      });
      if (colName === 'meetings') {
        meetingIds = cachedDocs.map((d) => d.id);
      }
    } catch (err: any) {
      // Cache miss or offline IndexedDB error for this specific collection — keep going
      cacheReadNote = err?.message || 'Sem cópia no cache local';
      cachedDocs = [];
    }

    totalFirestoreRead += cachedDocs.length;

    if (cachedDocs.length === 0) {
      const confirmed = await supabaseFetchCollectionCount(colName);
      perCollection[colName] = 0;
      totalConfirmed += confirmed;
      collections.push({
        collection: colName,
        table,
        firestoreCount: 0,
        transferredCount: 0,
        supabaseConfirmedCount: confirmed,
        batches: 0,
        status: 'empty',
        error: cacheReadNote,
      });
    } else {
      try {
        const res = await supabaseBatchUpsertDetailed(colName, cachedDocs, {
          batchSize: MIGRATION_BATCH_SIZE,
          syncMeta: { syncSource: 'firestore', pendingFirestoreSync: false },
          confirmCount: true,
          onBatchProgress: (batchesDone, totalBatches, upsertedSoFar) => {
            onProgress?.({
              collection: colName,
              table,
              phase: 'uploading',
              firestoreCount: cachedDocs.length,
              migratedCount: upsertedSoFar,
              batchesDone,
              totalBatches,
              totalCollections,
              completedCollections,
            });
          },
        });

        perCollection[colName] = res.upsertedCount;
        totalMigrated += res.upsertedCount;
        if (typeof res.confirmedCount === 'number') {
          totalConfirmed += res.confirmedCount;
        }
        if (res.errors.length > 0) {
          errors.push(...res.errors);
        }

        collections.push({
          collection: colName,
          table,
          firestoreCount: cachedDocs.length,
          transferredCount: res.upsertedCount,
          supabaseConfirmedCount: res.confirmedCount,
          batches: res.batches,
          status:
            res.failedBatches === 0
              ? 'ok'
              : res.upsertedCount > 0
              ? 'partial'
              : 'error',
          error: res.errors[0],
        });
      } catch (err: any) {
        const msg = err?.message || 'erro ao enviar lote para Supabase';
        errors.push(`${colName}: ${msg}`);
        perCollection[colName] = 0;
        collections.push({
          collection: colName,
          table,
          firestoreCount: cachedDocs.length,
          transferredCount: 0,
          supabaseConfirmedCount: null,
          batches: 0,
          status: 'error',
          error: msg,
        });
      }
    }

    completedCollections += 1;
    const lastRes = collections[collections.length - 1];
    onProgress?.({
      collection: colName,
      table,
      phase: 'done',
      firestoreCount: lastRes?.firestoreCount || 0,
      migratedCount: lastRes?.transferredCount || 0,
      batchesDone: lastRes?.batches || 0,
      totalBatches: lastRes?.batches || 0,
      totalCollections,
      completedCollections,
    });
  }

  // Also sweep any cached meetings subcollections without hitting the Firestore server
  for (const sub of MEETING_SUBCOLLECTIONS) {
    const label = `meetings/*/${sub.subcol}`;
    const table = sub.targetTable;
    const collected: Array<{ id: string; data: Record<string, any> }> = [];

    for (const roomId of meetingIds) {
      try {
        const snap = await getDocsFromCache(collection(db, 'meetings', roomId, sub.subcol));
        snap.forEach((docSnap) => {
          const compositeId = docSnap.id.includes('__') ? docSnap.id : `${roomId}__${docSnap.id}`;
          const raw = docSnap.data() as Record<string, any>;
          collected.push({
            id: compositeId,
            data: { ...raw, id: compositeId, originalId: docSnap.id, roomId },
          });
        });
      } catch {
        // Ignore uncached subcollection
      }
    }

    totalFirestoreRead += collected.length;

    if (collected.length === 0) {
      const confirmed = await supabaseFetchCollectionCount(table);
      perCollection[table] = 0;
      totalConfirmed += confirmed;
      collections.push({
        collection: label,
        table,
        firestoreCount: 0,
        transferredCount: 0,
        supabaseConfirmedCount: confirmed,
        batches: 0,
        status: 'empty',
      });
    } else {
      const res = await supabaseBatchUpsertDetailed(table, collected, {
        batchSize: MIGRATION_BATCH_SIZE,
        syncMeta: { syncSource: 'firestore', pendingFirestoreSync: false },
        confirmCount: true,
      });
      perCollection[table] = res.upsertedCount;
      totalMigrated += res.upsertedCount;
      if (typeof res.confirmedCount === 'number') totalConfirmed += res.confirmedCount;
      if (res.errors.length > 0) errors.push(...res.errors);
      collections.push({
        collection: label,
        table,
        firestoreCount: collected.length,
        transferredCount: res.upsertedCount,
        supabaseConfirmedCount: res.confirmedCount,
        batches: res.batches,
        status: res.failedBatches === 0 ? 'ok' : res.upsertedCount > 0 ? 'partial' : 'error',
        error: res.errors[0],
      });
    }

    completedCollections += 1;
  }

  // Activate emergency failover in Supabase system_health (firestore_quota_exceeded = true)
  let failoverActivated = false;
  try {
    const healthRes = await supabaseMarkFirestoreQuotaExceeded({
      reason: 'Cota diária de leituras do servidor Firestore esgotada; migração realizada via cache local IndexedDB.',
      totalMigratedRecords: totalMigrated,
      source: 'indexeddb_cache',
    });
    const confirmedHealth = await supabaseFetchCollectionCount('system_health');
    if (healthRes.ok) {
      failoverActivated = true;
      setSupabaseEmergencyFailover(true);
      perCollection.system_health = 1;
      totalConfirmed += confirmedHealth;
      collections.push({
        collection: 'system_health',
        table: 'system_health',
        firestoreCount: 0,
        transferredCount: 1,
        supabaseConfirmedCount: confirmedHealth,
        batches: 1,
        status: 'ok',
      });
    } else {
      errors.push(`system_health: ${healthRes.error || 'falha ao marcar firestore_quota_exceeded'}`);
      collections.push({
        collection: 'system_health',
        table: 'system_health',
        firestoreCount: 0,
        transferredCount: 0,
        supabaseConfirmedCount: confirmedHealth,
        batches: 1,
        status: 'error',
        error: healthRes.error,
      });
    }
  } catch (err: any) {
    const msg = err?.message || 'erro ao ativar failover em system_health';
    errors.push(`system_health: ${msg}`);
    collections.push({
      collection: 'system_health',
      table: 'system_health',
      firestoreCount: 0,
      transferredCount: 0,
      supabaseConfirmedCount: null,
      batches: 0,
      status: 'error',
      error: msg,
    });
  }
  completedCollections += 1;

  onProgress?.({
    collection: 'system_health',
    table: 'system_health',
    phase: 'done',
    firestoreCount: 0,
    migratedCount: failoverActivated ? 1 : 0,
    batchesDone: 1,
    totalBatches: 1,
    totalCollections,
    completedCollections,
  });

  return {
    success: errors.length === 0 && failoverActivated,
    mode: 'cache',
    failoverActivated,
    totalFirestoreRead,
    totalMigrated,
    totalConfirmed,
    perCollection,
    collections,
    errors,
    durationMs: Date.now() - startedAt,
    finishedAt: new Date().toISOString(),
  };
}

// Safe column allowlist per table matching supabase_migration.sql (prevents unknown column SQL errors)
const SAFE_SQL_IDENTIFIER_RE = /^[a-z_][a-z0-9_]*$/;

function normalizeFirestoreValueForSql(val: any): any {
  if (val === undefined) return null;
  if (val === null || typeof val === 'boolean' || typeof val === 'number' || typeof val === 'string') {
    return val;
  }
  if (val instanceof Date) {
    return Number.isNaN(val.getTime()) ? null : val.toISOString();
  }
  // Firestore Timestamp compatibility (toDate() or { seconds, nanoseconds })
  if (typeof val === 'object') {
    if (typeof val.toDate === 'function') {
      try {
        const dt = val.toDate();
        if (dt instanceof Date && !Number.isNaN(dt.getTime())) {
          return dt.toISOString();
        }
      } catch {}
    }
    if (typeof val.seconds === 'number' && typeof val.nanoseconds === 'number') {
      const ms = val.seconds * 1000 + Math.floor(val.nanoseconds / 1_000_000);
      const dt = new Date(ms);
      if (!Number.isNaN(dt.getTime())) return dt.toISOString();
    }
    if (Array.isArray(val)) {
      return val.filter((item) => item !== undefined).map(normalizeFirestoreValueForSql);
    }
    const clean: Record<string, any> = {};
    for (const [k, v] of Object.entries(val)) {
      if (v !== undefined) {
        clean[k] = normalizeFirestoreValueForSql(v);
      }
    }
    return clean;
  }
  return String(val);
}

function escapeSqlString(raw: string): string {
  // Strip NUL bytes (rejected by PostgreSQL text/jsonb) and double single quotes
  return `'${raw.replace(/\u0000/g, '').replace(/'/g, "''")}'`;
}

function formatSqlValue(value: any, isJsonbColumn: boolean = false): string {
  if (value === null || value === undefined) {
    return isJsonbColumn ? `'{}'::jsonb` : 'NULL';
  }
  if (isJsonbColumn) {
    const normalized = normalizeFirestoreValueForSql(value);
    const jsonStr = JSON.stringify(normalized ?? {});
    return `${escapeSqlString(jsonStr)}::jsonb`;
  }
  if (typeof value === 'boolean') {
    return value ? 'TRUE' : 'FALSE';
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? String(value) : 'NULL';
  }
  if (typeof value === 'string') {
    return escapeSqlString(value);
  }
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? 'NULL' : escapeSqlString(value.toISOString());
  }
  // Any object/array stored outside `data` column is serialized safely as JSONB literal
  const normalized = normalizeFirestoreValueForSql(value);
  return `${escapeSqlString(JSON.stringify(normalized))}::jsonb`;
}

function buildIdempotentInsertSql(table: string, row: Record<string, any>): string {
  if (!SAFE_SQL_IDENTIFIER_RE.test(table)) {
    throw new Error(`Nome de tabela SQL inválido: ${table}`);
  }
  const orderedCols = Object.keys(row).filter(
    (col) => col !== 'id' && SAFE_SQL_IDENTIFIER_RE.test(col)
  );
  // Guarantee id first and sync columns at the end for clean, predictable SQL output
  const syncTail = ['sync_source', 'pending_firestore_sync', 'updated_at'];
  const middleCols = orderedCols.filter((c) => !syncTail.includes(c));
  const finalCols = ['id', ...middleCols, ...syncTail.filter((c) => c in row)];

  const valuesSql = finalCols.map((col) => formatSqlValue(row[col], col === 'data')).join(', ');
  const updateCols = finalCols.filter((c) => c !== 'id');
  const updateSql = updateCols.map((col) => `${col} = EXCLUDED.${col}`).join(', ');

  return `INSERT INTO public.${table} (${finalCols.join(', ')}) VALUES (${valuesSql}) ON CONFLICT (id) DO UPDATE SET ${updateSql};`;
}

function triggerSqlDownload(filename: string, sql: string): boolean {
  if (typeof document === 'undefined' || typeof URL === 'undefined' || typeof Blob === 'undefined') {
    return false;
  }
  try {
    const blob = new Blob([sql], { type: 'application/sql;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return true;
  } catch {
    return false;
  }
}

/**
 * Exporta todos os registos reais do cache local IndexedDB (getDocsFromCache — ZERO pedidos
 * ao servidor Firestore e ZERO consumo de cota) para um ficheiro SQL idempotente
 * (`migracao_sigre_real.sql`) pronto a colar diretamente no SQL Editor do Supabase.
 */
export async function exportFirestoreCacheToSqlFile(
  onProgress?: (progress: MigrationProgress) => void,
  options?: { autoDownload?: boolean }
): Promise<SqlCacheExportResult> {
  const startedAt = Date.now();
  const finishedAt = new Date().toISOString();
  const filename = 'migracao_sigre_real.sql';

  const perCollection: Record<string, number> = {};
  const collections: MigrationCollectionResult[] = [];
  const errors: string[] = [];
  let totalFirestoreRead = 0;
  let totalExported = 0;
  let meetingIds: string[] = [];

  const totalCollections = CACHE_PRIORITY_COLLECTIONS.length + MEETING_SUBCOLLECTIONS.length;
  let completedCollections = 0;

  const sqlSections: string[] = [
    '-- ============================================================================',
    '-- SIGRE Angola — Exportação SQL Real do Cache Local (IndexedDB → Supabase)',
    `-- Gerado em: ${finishedAt}`,
    '-- Origem: getDocsFromCache() — zero pedidos ao servidor Firestore',
    '-- Modo: Idempotente (INSERT ... ON CONFLICT (id) DO UPDATE)',
    '-- Pode executar o ficheiro do Dispositivo A e depois o do Dispositivo B.',
    '-- ============================================================================',
    '',
    'BEGIN;',
    '',
  ];

  for (const colName of CACHE_PRIORITY_COLLECTIONS) {
    const table = resolveSupabaseTable(colName);
    onProgress?.({
      collection: colName,
      table,
      phase: 'reading',
      firestoreCount: 0,
      migratedCount: 0,
      batchesDone: 0,
      totalBatches: 1,
      totalCollections,
      completedCollections,
    });

    const cachedDocs: Array<{ id: string; data: Record<string, any> }> = [];
    let cacheReadNote: string | undefined;

    try {
      const snap = await getDocsFromCache(collection(db, colName));
      const seen = new Set<string>();
      snap.forEach((docSnap) => {
        const cleanId = typeof docSnap.id === 'string' ? docSnap.id.trim() : '';
        if (!cleanId || seen.has(cleanId)) return;
        seen.add(cleanId);
        const normalizedData = normalizeFirestoreValueForSql(docSnap.data() || {});
        cachedDocs.push({
          id: cleanId,
          data: { ...(normalizedData && typeof normalizedData === 'object' ? normalizedData : {}), id: normalizedData?.id || cleanId },
        });
      });
      if (colName === 'meetings') {
        meetingIds = cachedDocs.map((d) => d.id);
      }
    } catch (err: any) {
      cacheReadNote = err?.message || 'Sem cópia no cache local';
    }

    totalFirestoreRead += cachedDocs.length;

    if (cachedDocs.length === 0) {
      perCollection[colName] = 0;
      collections.push({
        collection: colName,
        table,
        firestoreCount: 0,
        transferredCount: 0,
        supabaseConfirmedCount: 0,
        batches: 0,
        status: 'empty',
        error: cacheReadNote,
      });
    } else {
      sqlSections.push(`-- Tabela: public.${table} (${cachedDocs.length} registo(s))`);
      let exportedForTable = 0;
      let firstTableError: string | undefined;

      for (const item of cachedDocs) {
        try {
          const row = buildSupabaseRow(table, item.id, item.data, {
            syncSource: 'firestore',
            pendingFirestoreSync: false,
          });
          // Keep updated_at valid ISO string
          row.updated_at = row.updated_at || finishedAt;
          sqlSections.push(buildIdempotentInsertSql(table, row));
          exportedForTable += 1;
        } catch (err: any) {
          const msg = err?.message || 'erro ao gerar SQL';
          if (!firstTableError) firstTableError = msg;
          errors.push(`${table}/${item.id}: ${msg}`);
        }
      }

      sqlSections.push('');
      perCollection[colName] = exportedForTable;
      totalExported += exportedForTable;
      collections.push({
        collection: colName,
        table,
        firestoreCount: cachedDocs.length,
        transferredCount: exportedForTable,
        supabaseConfirmedCount: exportedForTable,
        batches: 1,
        status: !firstTableError ? 'ok' : exportedForTable > 0 ? 'partial' : 'error',
        error: firstTableError,
      });
    }

    completedCollections += 1;
    const lastRes = collections[collections.length - 1];
    onProgress?.({
      collection: colName,
      table,
      phase: 'done',
      firestoreCount: lastRes?.firestoreCount || 0,
      migratedCount: lastRes?.transferredCount || 0,
      batchesDone: 1,
      totalBatches: 1,
      totalCollections,
      completedCollections,
    });
  }

  // Also include cached meetings subcollections
  for (const sub of MEETING_SUBCOLLECTIONS) {
    const label = `meetings/*/${sub.subcol}`;
    const table = sub.targetTable;
    const collected: Array<{ id: string; data: Record<string, any> }> = [];

    for (const roomId of meetingIds) {
      try {
        const snap = await getDocsFromCache(collection(db, 'meetings', roomId, sub.subcol));
        snap.forEach((docSnap) => {
          const compositeId = docSnap.id.includes('__') ? docSnap.id : `${roomId}__${docSnap.id}`;
          const normalized = normalizeFirestoreValueForSql(docSnap.data() || {});
          collected.push({
            id: compositeId,
            data: {
              ...(normalized && typeof normalized === 'object' ? normalized : {}),
              id: compositeId,
              originalId: docSnap.id,
              roomId,
            },
          });
        });
      } catch {
        // Ignore uncached subcollection
      }
    }

    totalFirestoreRead += collected.length;
    if (collected.length === 0) {
      perCollection[table] = 0;
      collections.push({
        collection: label,
        table,
        firestoreCount: 0,
        transferredCount: 0,
        supabaseConfirmedCount: 0,
        batches: 0,
        status: 'empty',
      });
    } else {
      sqlSections.push(`-- Tabela: public.${table} (${collected.length} registo(s))`);
      let exportedCount = 0;
      let firstErr: string | undefined;
      for (const item of collected) {
        try {
          const row = buildSupabaseRow(table, item.id, item.data, {
            syncSource: 'firestore',
            pendingFirestoreSync: false,
          });
          sqlSections.push(buildIdempotentInsertSql(table, row));
          exportedCount += 1;
        } catch (err: any) {
          if (!firstErr) firstErr = err?.message || 'erro ao gerar SQL';
          errors.push(`${table}/${item.id}: ${firstErr}`);
        }
      }
      sqlSections.push('');
      perCollection[table] = exportedCount;
      totalExported += exportedCount;
      collections.push({
        collection: label,
        table,
        firestoreCount: collected.length,
        transferredCount: exportedCount,
        supabaseConfirmedCount: exportedCount,
        batches: 1,
        status: !firstErr ? 'ok' : exportedCount > 0 ? 'partial' : 'error',
        error: firstErr,
      });
    }

    completedCollections += 1;
  }

  // Ensure firestore_quota_exceeded column exists and append exact requested state update
  sqlSections.push(
    '-- Estado de failover automático (cota do Firestore esgotada hoje)',
    'ALTER TABLE public.system_health ADD COLUMN IF NOT EXISTS firestore_quota_exceeded boolean NOT NULL DEFAULT false;',
    "INSERT INTO public.system_health (id, firestore_quota_exceeded) VALUES ('primary_db', true) ON CONFLICT (id) DO UPDATE SET firestore_quota_exceeded = true;",
    '',
    'COMMIT;',
    `-- Total de registos exportados: ${totalExported}`,
    ''
  );

  const sql = sqlSections.join('\n');
  const downloaded = options?.autoDownload !== false ? triggerSqlDownload(filename, sql) : false;

  return {
    success: errors.length === 0,
    mode: 'sql_export',
    failoverActivated: false,
    filename,
    sql,
    downloaded,
    totalFirestoreRead,
    totalMigrated: totalExported,
    totalConfirmed: totalExported,
    perCollection,
    collections,
    errors,
    durationMs: Date.now() - startedAt,
    finishedAt: new Date().toISOString(),
  };
}
