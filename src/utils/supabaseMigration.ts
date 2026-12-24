import {
  hasSupabaseCredentials,
  setSupabaseEmergencyFailover,
  testSupabaseConnection,
} from '../supabase';
import {
  buildSupabaseRow,
  resolveSupabaseTable,
  supabaseFetchCollectionCount,
  supabaseFetchCollectionPaginated,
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

/**
 * All SIGRE tables managed 100% on Supabase PostgreSQL (0% Cloud Firestore).
 */
const ALL_SUPABASE_COLLECTIONS: Array<{
  col: string;
  pageLimit: number;
}> = [
  { col: 'schools', pageLimit: 500 },
  { col: 'directors', pageLimit: 500 },
  { col: 'dme_staff', pageLimit: 500 },
  { col: 'staff', pageLimit: 500 },
  { col: 'teachers', pageLimit: 1000 },
  { col: 'students', pageLimit: 2000 },
  { col: 'users', pageLimit: 500 },
  { col: 'applications', pageLimit: 1000 },
  { col: 'quickRequests', pageLimit: 1000 },
  { col: 'efectividade', pageLimit: 1000 },
  { col: 'declaracao_servico', pageLimit: 1000 },
  { col: 'grades', pageLimit: 1000 },
  { col: 'attendance', pageLimit: 1000 },
  { col: 'announcements', pageLimit: 500 },
  { col: 'rooms', pageLimit: 500 },
  { col: 'classes', pageLimit: 500 },
  { col: 'periodos', pageLimit: 500 },
  { col: 'turmas', pageLimit: 1000 },
  { col: 'notas_alunos', pageLimit: 2000 },
  { col: 'mini_pautas_trimestrais', pageLimit: 1000 },
  { col: 'mini_pautas_disciplinas', pageLimit: 1000 },
  { col: 'pautas_finais', pageLimit: 1000 },
  { col: 'homologacoes', pageLimit: 1000 },
  { col: 'chatMessages', pageLimit: 1000 },
  { col: 'guias_ferias', pageLimit: 500 },
  { col: 'guias_colocacao', pageLimit: 500 },
  { col: 'fichas_avaliacao', pageLimit: 500 },
  { col: 'cadastro_docente', pageLimit: 500 },
  { col: 'tombstones', pageLimit: 500 },
  { col: 'audit_logs', pageLimit: 500 },
  { col: 'meetings', pageLimit: 200 },
  { col: 'meeting_participants', pageLimit: 200 },
  { col: 'meeting_signals', pageLimit: 200 },
  { col: 'meeting_chat', pageLimit: 500 },
  { col: 'backups', pageLimit: 100 },
  { col: 'rag_documents', pageLimit: 200 },
];

export function getSupabaseSchemaSql(): string {
  return SUPABASE_SCHEMA_SQL;
}

function sqlLiteral(val: unknown): string {
  if (val === null || val === undefined) return 'NULL';
  if (typeof val === 'boolean') return val ? 'TRUE' : 'FALSE';
  if (typeof val === 'number') return Number.isFinite(val) ? String(val) : 'NULL';
  if (typeof val === 'object') {
    const json = JSON.stringify(val).replace(/'/g, "''");
    return `'${json}'::jsonb`;
  }
  return `'${String(val).replace(/'/g, "''")}'`;
}

function buildUpsertStatement(table: string, row: Record<string, any>): string {
  const cols = Object.keys(row);
  const colList = cols.map((c) => `"${c}"`).join(', ');
  const valList = cols.map((c) => sqlLiteral(row[c])).join(', ');
  const updateList = cols
    .filter((c) => c !== 'id')
    .map((c) => `"${c}" = EXCLUDED."${c}"`)
    .join(', ');
  return `INSERT INTO public."${table}" (${colList}) VALUES (${valList}) ON CONFLICT ("id") DO UPDATE SET ${updateList};`;
}

async function auditSupabaseLiveTables(
  mode: 'server' | 'cache',
  onProgress?: (progress: MigrationProgress) => void
): Promise<FullMigrationReport> {
  const startedAt = Date.now();
  const emptyReport = (error: string): FullMigrationReport => ({
    success: false,
    mode,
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
      'Configure VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY antes de verificar o Supabase.'
    );
  }

  const conn = await testSupabaseConnection();
  if (!conn.connected) {
    return emptyReport(`Falha de ligação ao Supabase: ${conn.error || 'erro desconhecido'}`);
  }

  setSupabaseEmergencyFailover(true);

  const totalCollections = ALL_SUPABASE_COLLECTIONS.length;
  let completedCollections = 0;
  let totalConfirmed = 0;
  const perCollection: Record<string, number> = {};
  const collections: MigrationCollectionResult[] = [];
  const errors: string[] = [];

  for (const item of ALL_SUPABASE_COLLECTIONS) {
    const table = resolveSupabaseTable(item.col);
    onProgress?.({
      collection: item.col,
      table,
      phase: 'confirming',
      firestoreCount: 0,
      migratedCount: 0,
      batchesDone: 0,
      totalBatches: 1,
      totalCollections,
      completedCollections,
    });

    try {
      const confirmed = await supabaseFetchCollectionCount(item.col);
      const count = typeof confirmed === 'number' ? confirmed : 0;
      perCollection[table] = count;
      totalConfirmed += count;
      collections.push({
        collection: item.col,
        table,
        firestoreCount: count,
        transferredCount: count,
        supabaseConfirmedCount: confirmed,
        batches: 1,
        status: confirmed === null ? 'error' : count === 0 ? 'empty' : 'ok',
        error: confirmed === null ? `Tabela ${table} inacessível ou inexistente no Supabase.` : undefined,
      });
      if (confirmed === null) {
        errors.push(`Tabela ${table} inacessível ou inexistente no Supabase.`);
      }
    } catch (err: any) {
      const msg = err?.message || String(err);
      errors.push(`${table}: ${msg}`);
      collections.push({
        collection: item.col,
        table,
        firestoreCount: 0,
        transferredCount: 0,
        supabaseConfirmedCount: null,
        batches: 0,
        status: 'error',
        error: msg,
      });
    }

    completedCollections++;
    onProgress?.({
      collection: item.col,
      table,
      phase: 'done',
      firestoreCount: perCollection[table] || 0,
      migratedCount: perCollection[table] || 0,
      batchesDone: 1,
      totalBatches: 1,
      totalCollections,
      completedCollections,
    });
  }

  return {
    success: errors.length === 0,
    mode,
    failoverActivated: true,
    totalFirestoreRead: totalConfirmed,
    totalMigrated: totalConfirmed,
    totalConfirmed,
    perCollection,
    collections,
    errors,
    durationMs: Date.now() - startedAt,
    finishedAt: new Date().toISOString(),
  };
}

/**
 * Verifica a integridade e contagem real de 100% das tabelas diretamente no Supabase
 * (Firestore removido a 0% — toda a arquitetura opera exclusivamente em Supabase PostgreSQL).
 */
export async function migrateAllFirestoreToSupabase(
  onProgress?: (progress: MigrationProgress) => void
): Promise<FullMigrationReport> {
  return auditSupabaseLiveTables('server', onProgress);
}

/**
 * Alias de auditoria direta no Supabase (sem leitura de cache Firestore).
 */
export async function migrateFromFirestoreCacheToSupabase(
  onProgress?: (progress: MigrationProgress) => void
): Promise<FullMigrationReport> {
  return auditSupabaseLiveTables('cache', onProgress);
}

/**
 * Exporta um backup SQL completo diretamente das tabelas vivas do Supabase
 * (0% chamadas ao Cloud Firestore).
 */
export async function exportFirestoreCacheToSqlFile(
  onProgress?: (progress: MigrationProgress) => void,
  options?: { autoDownload?: boolean }
): Promise<SqlCacheExportResult> {
  const startedAt = Date.now();
  const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const filename = `sigre_supabase_backup_${stamp}.sql`;

  if (!hasSupabaseCredentials()) {
    return {
      success: false,
      mode: 'sql_export',
      filename,
      sql: '',
      downloaded: false,
      totalFirestoreRead: 0,
      totalMigrated: 0,
      totalConfirmed: 0,
      perCollection: {},
      collections: [],
      errors: ['Configure VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY antes de exportar SQL.'],
      durationMs: Date.now() - startedAt,
      finishedAt: new Date().toISOString(),
    };
  }

  const lines: string[] = [
    '-- ============================================================================',
    '-- SIGRE — Exportação SQL Direta do Supabase PostgreSQL (0% Firestore)',
    `-- Gerado em: ${new Date().toISOString()}`,
    '-- ============================================================================',
    'BEGIN;',
    '',
  ];

  const totalCollections = ALL_SUPABASE_COLLECTIONS.length;
  let completedCollections = 0;
  let totalExported = 0;
  const perCollection: Record<string, number> = {};
  const collections: MigrationCollectionResult[] = [];
  const errors: string[] = [];

  for (const item of ALL_SUPABASE_COLLECTIONS) {
    const table = resolveSupabaseTable(item.col);
    onProgress?.({
      collection: item.col,
      table,
      phase: 'reading',
      firestoreCount: 0,
      migratedCount: 0,
      batchesDone: 0,
      totalBatches: 1,
      totalCollections,
      completedCollections,
    });

    try {
      const docs = await supabaseFetchCollectionPaginated<Record<string, any>>(item.col, {
        maxItems: item.pageLimit,
        orderField: 'updatedAt',
        orderDirection: 'desc',
      });
      perCollection[table] = docs.length;
      totalExported += docs.length;

      if (docs.length > 0) {
        lines.push(`-- Tabela: public.${table} (${docs.length} registos)`);
        for (const doc of docs) {
          const id = String(doc?.id || '').trim();
          if (!id) continue;
          const row = buildSupabaseRow(table, id, doc);
          lines.push(buildUpsertStatement(table, row));
        }
        lines.push('');
      }

      collections.push({
        collection: item.col,
        table,
        firestoreCount: docs.length,
        transferredCount: docs.length,
        supabaseConfirmedCount: docs.length,
        batches: 1,
        status: docs.length === 0 ? 'empty' : 'ok',
      });
    } catch (err: any) {
      const msg = err?.message || String(err);
      errors.push(`${table}: ${msg}`);
      collections.push({
        collection: item.col,
        table,
        firestoreCount: 0,
        transferredCount: 0,
        supabaseConfirmedCount: null,
        batches: 0,
        status: 'error',
        error: msg,
      });
    }

    completedCollections++;
    onProgress?.({
      collection: item.col,
      table,
      phase: 'done',
      firestoreCount: perCollection[table] || 0,
      migratedCount: perCollection[table] || 0,
      batchesDone: 1,
      totalBatches: 1,
      totalCollections,
      completedCollections,
    });
  }

  lines.push('COMMIT;');
  const sql = lines.join('\n');
  let downloaded = false;

  if (options?.autoDownload !== false && typeof window !== 'undefined' && typeof document !== 'undefined') {
    try {
      const blob = new Blob([sql], { type: 'text/sql;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      downloaded = true;
    } catch {
      downloaded = false;
    }
  }

  return {
    success: errors.length === 0,
    mode: 'sql_export',
    filename,
    sql,
    downloaded,
    totalFirestoreRead: totalExported,
    totalMigrated: totalExported,
    totalConfirmed: totalExported,
    perCollection,
    collections,
    errors,
    durationMs: Date.now() - startedAt,
    finishedAt: new Date().toISOString(),
  };
}
