import {
  collection,
  documentId,
  getDocsFromServer,
  limit,
  orderBy,
  query,
  startAfter,
  QueryDocumentSnapshot,
  DocumentData,
} from 'firebase/firestore';
import { db } from '../firebase';
import { hasSupabaseCredentials, testSupabaseConnection } from '../supabase';
import {
  resolveSupabaseTable,
  supabaseBatchUpsertDetailed,
  supabaseFetchCollectionCount,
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
  totalFirestoreRead: number;
  totalMigrated: number;
  totalConfirmed: number;
  perCollection: Record<string, number>;
  collections: MigrationCollectionResult[];
  errors: string[];
  durationMs: number;
  finishedAt: string;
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
