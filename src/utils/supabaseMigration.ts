import { collection, getDocs, limit, query, startAfter, QueryDocumentSnapshot, DocumentData } from 'firebase/firestore';
import { db } from '../firebase';
import { isSupabaseConfigured, testSupabaseConnection } from '../supabase';
import { supabaseBatchUpsert } from './supabaseSync';
import { SUPABASE_SCHEMA_SQL } from './supabaseSchemaSql';

export interface MigrationProgress {
  collection: string;
  migratedCount: number;
  totalCollections: number;
  completedCollections: number;
}

export interface FullMigrationReport {
  success: boolean;
  totalMigrated: number;
  perCollection: Record<string, number>;
  errors: string[];
}

const ALL_MIGRATION_COLLECTIONS: Array<{
  col: string;
  localKeys?: string[];
  pageLimit: number;
}> = [
  { col: 'schools', localKeys: ['ucore_admin_schools'], pageLimit: 100 },
  { col: 'directors', localKeys: ['ucore_admin_directors', 'ucore_registered_directors_v2'], pageLimit: 50 },
  { col: 'dme_staff', localKeys: ['ucore_dme_staff_list'], pageLimit: 50 },
  { col: 'staff', localKeys: ['ucore_registered_staff_v1'], pageLimit: 50 },
  { col: 'teachers', localKeys: ['ucore_admin_teachers', 'ucore_registered_teachers_v2', 'ucore_director_teachers_v1'], pageLimit: 50 },
  { col: 'students', localKeys: ['ucore_admin_students', 'ucore_student_registrations_v2', 'ucore_director_students'], pageLimit: 50 },
  { col: 'users', localKeys: ['ucore_registered_users'], pageLimit: 50 },
  { col: 'applications', localKeys: ['ucore_pending_applications'], pageLimit: 50 },
  { col: 'quickRequests', localKeys: ['sigre_quick_services_local_cache', 'ucore_quick_service_requests_v1'], pageLimit: 50 },
  { col: 'efectividade', localKeys: ['sigre_cadastramento_efectividade_v2'], pageLimit: 50 },
  { col: 'declaracao_servico', localKeys: ['sigre_declaracao_servico_v1'], pageLimit: 50 },
  { col: 'grades', localKeys: ['sigre_teacher_mini_pautas_v5_blank'], pageLimit: 50 },
  { col: 'attendance', pageLimit: 50 },
  { col: 'announcements', pageLimit: 30 },
  { col: 'rooms', localKeys: ['ucore_director_rooms'], pageLimit: 50 },
  { col: 'classes', localKeys: ['ucore_director_classes'], pageLimit: 50 },
  { col: 'chatMessages', pageLimit: 50 },
  { col: 'guias_ferias', localKeys: ['sigre_guias_ferias_records_v1'], pageLimit: 50 },
  { col: 'guias_colocacao', localKeys: ['sigre_guias_colocacao_records_v1'], pageLimit: 50 },
  { col: 'fichas_avaliacao', localKeys: ['sigre_fichas_avaliacao_records_v1'], pageLimit: 50 },
  { col: 'cadastro_docente', localKeys: ['cadastro-docente-registos'], pageLimit: 50 },
  { col: 'tombstones', pageLimit: 50 },
  { col: 'audit_logs', localKeys: ['ucore_audit_logs_v1'], pageLimit: 50 },
  { col: 'backups', pageLimit: 25 },
  { col: 'rag_documents', pageLimit: 50 },
];

export function getSupabaseSchemaSql(): string {
  return SUPABASE_SCHEMA_SQL;
}

function readLocalArray(key: string): any[] {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function readAllDocsFromFirestoreBounded(
  colName: string,
  pageLimit: number,
  maxPages: number = 30
): Promise<Array<{ id: string; data: Record<string, any> }>> {
  const collected: Array<{ id: string; data: Record<string, any> }> = [];
  let cursor: QueryDocumentSnapshot<DocumentData> | null = null;

  for (let i = 0; i < maxPages; i++) {
    const q = cursor
      ? query(collection(db, colName), startAfter(cursor), limit(pageLimit))
      : query(collection(db, colName), limit(pageLimit));
    const snap = await Promise.race([
      getDocs(q),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 6000)),
    ]);
    if (!snap || snap.empty) break;
    snap.forEach((d) => {
      collected.push({ id: d.id, data: d.data() as Record<string, any> });
    });
    if (snap.docs.length < pageLimit) break;
    cursor = snap.docs[snap.docs.length - 1];
  }

  return collected;
}

/**
 * Transfere todos os registos do Cloud Firestore (e cache local validada)
 * para as respetivas tabelas no Supabase em lotes seguros.
 */
export async function migrateAllFirestoreToSupabase(
  onProgress?: (progress: MigrationProgress) => void
): Promise<FullMigrationReport> {
  if (!isSupabaseConfigured()) {
    return {
      success: false,
      totalMigrated: 0,
      perCollection: {},
      errors: [
        'As variáveis VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY ainda não foram configuradas.',
      ],
    };
  }

  const conn = await testSupabaseConnection();
  if (!conn.schemaReady) {
    return {
      success: false,
      totalMigrated: 0,
      perCollection: {},
      errors: [conn.error || 'Execute primeiro o script supabase/schema.sql no Supabase SQL Editor.'],
    };
  }

  const perCollection: Record<string, number> = {};
  const errors: string[] = [];
  let totalMigrated = 0;
  const totalCollections = ALL_MIGRATION_COLLECTIONS.length + 1;

  for (let idx = 0; idx < ALL_MIGRATION_COLLECTIONS.length; idx++) {
    const entry = ALL_MIGRATION_COLLECTIONS[idx];
    try {
      const merged = new Map<string, Record<string, any>>();

      // 1. Ler registos da cache local primeiro (se houver)
      if (entry.localKeys) {
        for (const k of entry.localKeys) {
          for (const item of readLocalArray(k)) {
            if (!item || typeof item !== 'object') continue;
            const id = String(
              item.id ||
                item.userId ||
                item.email ||
                item.bi ||
                item.biNif ||
                item.protocol ||
                item.name ||
                ''
            )
              .trim()
              .replace(/[\/\\.#$[\]]/g, '_')
              .slice(0, 120);
            if (id && !merged.has(id)) {
              merged.set(id, { ...item, id: item.id || id });
            }
          }
        }
      }

      // 2. Ler registos do Firestore (prevalece a versão mais recente da nuvem)
      try {
        const fsDocs = await readAllDocsFromFirestoreBounded(entry.col, entry.pageLimit);
        for (const d of fsDocs) {
          if (d.id) {
            merged.set(d.id, { ...d.data, id: d.data?.id || d.id });
          }
        }
      } catch (err: any) {
        errors.push(`Leitura Firestore (${entry.col}): ${err?.message || 'erro'}`);
      }

      const batchItems = Array.from(merged.entries()).map(([id, data]) => ({ id, data }));
      const count = batchItems.length > 0 ? await supabaseBatchUpsert(entry.col, batchItems) : 0;

      perCollection[entry.col] = count;
      totalMigrated += count;

      onProgress?.({
        collection: entry.col,
        migratedCount: count,
        totalCollections,
        completedCollections: idx + 1,
      });
    } catch (err: any) {
      errors.push(`${entry.col}: ${err?.message || 'erro inesperado'}`);
    }
  }

  // Recomputar e gravar o documento stats/dashboard no Supabase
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
    await supabaseBatchUpsert('stats', [{ id: 'dashboard', data: dashboardPayload }]);
    perCollection.stats = 1;
    totalMigrated += 1;
  } catch {}

  onProgress?.({
    collection: 'stats',
    migratedCount: 1,
    totalCollections,
    completedCollections: totalCollections,
  });

  return {
    success: errors.length === 0,
    totalMigrated,
    perCollection,
    errors,
  };
}
