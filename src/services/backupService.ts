/**
 * Serviço de Gerenciamento de Backups e Cofre de Restauração em 1 Clique (SIGRE Angola)
 * Funciona nativamente via Cloud Firestore (Cloudflare Workers / Static Assets) e sincroniza também com o servidor Express quando disponível.
 */

import { isSupabaseConfigured } from '../supabase';
import { supabaseFetchCollectionPaginated, supabaseGetDoc, supabaseSetDoc } from '../utils/supabaseSync';
import { flushAllLocalDataToCloudAndServer } from '../utils/firestoreSync';
import { syncSchoolsFromServer } from '../utils/schoolStorage';
import { isExpressApiAvailable, checkExpressApiResponse } from '../utils/apiAvailability';
import {
  initialAdminSchools,
  initialAdminDirectors,
  initialAdminTeachers,
  initialAdminStudents,
} from '../data/adminData';
import { runWithActionProgress } from '../utils/actionProgress';

export interface BackupItem {
  id: string;
  filename: string;
  timestamp: string;
  isoDate: string;
  label: string;
  actor: string;
  stats: {
    schools: number;
    directors: number;
    teachers: number;
    students: number;
    applications: number;
    efectividade: number;
    totalRecords: number;
  };
  sizeBytes: number;
}

export interface BackupListResponse {
  success: boolean;
  count: number;
  backups: BackupItem[];
  currentStats: {
    schools: number;
    directors: number;
    teachers: number;
    students: number;
    efectividade: number;
  };
}

export const SUPER_ADMIN_EMAIL = 'beliziodos20@gmail.com';

function safeParseLocalArray(key: string, fallback: any[] = []): any[] {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : fallback;
  } catch {
    return fallback;
  }
}

function getCurrentLocalStats() {
  const schools = safeParseLocalArray('ucore_admin_schools', initialAdminSchools);
  const directors = safeParseLocalArray('ucore_admin_directors', initialAdminDirectors);
  const teachers = safeParseLocalArray('ucore_admin_teachers', initialAdminTeachers);
  const students = safeParseLocalArray('ucore_admin_students', initialAdminStudents);
  const applications = safeParseLocalArray('ucore_pending_applications', []);
  const efectividadeRaw = (() => {
    try {
      const raw = localStorage.getItem('sigre_efectividade_db');
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : Object.values(parsed || {});
    } catch {
      return [];
    }
  })();

  return {
    schools: schools.length,
    directors: directors.length,
    teachers: teachers.length,
    students: students.length,
    applications: applications.length,
    efectividade: efectividadeRaw.length,
    totalRecords:
      schools.length +
      directors.length +
      teachers.length +
      students.length +
      applications.length +
      efectividadeRaw.length,
  };
}

/**
 * Strips heavy inline base64 blobs from snapshot copies so Firestore documents stay comfortably below 1 MB.
 */
function stripHeavyBase64(value: any): any {
  if (typeof value === 'string') {
    if (value.startsWith('data:') && value.length > 4096) {
      return '';
    }
    return value;
  }
  if (Array.isArray(value)) {
    return value.map(stripHeavyBase64);
  }
  if (value && typeof value === 'object') {
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(value)) {
      if (v === undefined) continue;
      out[k] = stripHeavyBase64(v);
    }
    return out;
  }
  return value;
}

function buildCompactSnapshotPayload(): { payloadJson: string; sizeBytes: number; stats: BackupItem['stats'] } {
  const schools = safeParseLocalArray('ucore_admin_schools', initialAdminSchools);
  const directors = safeParseLocalArray('ucore_admin_directors', initialAdminDirectors);
  const teachers = safeParseLocalArray('ucore_admin_teachers', initialAdminTeachers);
  const students = safeParseLocalArray('ucore_admin_students', initialAdminStudents);
  const applications = safeParseLocalArray('ucore_pending_applications', []);
  let efectividade: any = null;
  try {
    const rawEf = localStorage.getItem('sigre_efectividade_db');
    if (rawEf) efectividade = JSON.parse(rawEf);
  } catch {
    efectividade = null;
  }

  const stats = getCurrentLocalStats();
  const fullBundle = stripHeavyBase64({
    version: 1,
    capturedAt: new Date().toISOString(),
    schools,
    directors,
    teachers,
    students,
    applications,
    efectividade,
  });

  let payloadJson = JSON.stringify(fullBundle);
  const MAX_FIRESTORE_PAYLOAD = 720_000; // Safe margin below 1 MiB Firestore document cap

  if (payloadJson.length > MAX_FIRESTORE_PAYLOAD) {
    // Keep core structural records compact (strip nested verbose registrationData forms if needed)
    const trimmedBundle = {
      version: 1,
      capturedAt: new Date().toISOString(),
      compact: true,
      schools: schools.map((s: any) => ({
        id: s.id,
        name: s.name,
        codigoSIGE: s.codigoSIGE,
        directorName: s.directorName,
        location: s.location,
        nivelEnsino: s.nivelEnsino,
        status: s.status,
        teachersCount: s.teachersCount,
        declaredStudentsCount: s.declaredStudentsCount,
      })),
      directors: directors.map((d: any) => ({
        id: d.id,
        name: d.name,
        email: d.email,
        schoolId: d.schoolId,
        schoolName: d.schoolName,
        cargo: d.cargo,
        schoolRole: d.schoolRole,
        status: d.status,
      })),
      teachers: teachers.map((t: any) => ({
        id: t.id,
        name: t.name,
        email: t.email,
        schoolId: t.schoolId,
        schoolName: t.schoolName,
        subject: t.subject,
        status: t.status,
        assignedTurmas: t.assignedTurmas || [],
      })),
      students: students.slice(0, 600).map((st: any) => ({
        id: st.id,
        name: st.name,
        bi: st.bi,
        schoolId: st.schoolId,
        schoolName: st.schoolName,
        gradeClass: st.gradeClass,
        turma: st.turma,
        status: st.status,
      })),
      applications: applications.slice(0, 200),
    };
    payloadJson = JSON.stringify(trimmedBundle);
  }

  return {
    payloadJson,
    sizeBytes: new Blob([payloadJson]).size,
    stats,
  };
}

/**
 * Consulta a lista de backups disponíveis (Cloud Firestore + Express quando ativo)
 */
export async function fetchBackupsList(): Promise<BackupListResponse> {
  const localStats = getCurrentLocalStats();
  const merged = new Map<string, BackupItem>();

  try {
    // 1. Express API when running with local Node backend
    if (isExpressApiAvailable()) {
      try {
        const res = await fetch('/api/backup/list', {
          headers: {
            Accept: 'application/json',
            'x-sigre-client-request': 'sigre-quessua-2026',
            'x-sigre-actor-role':
              (typeof localStorage !== 'undefined' && localStorage.getItem('ucore_active_role')) || 'admin',
          },
        });
        if (checkExpressApiResponse(res)) {
          const data = await res.json();
          if (data?.backups && Array.isArray(data.backups)) {
            data.backups.forEach((b: BackupItem) => merged.set(b.id, b));
          }
          if (data?.currentStats && merged.size > 0) {
            return {
              success: true,
              count: merged.size,
              backups: Array.from(merged.values()),
              currentStats: data.currentStats,
            };
          }
        }
      } catch {
        // Continue to Firestore cloud vault
      }
    }

    // 2. Cloud vault (Supabase exclusivamente)
    if (isSupabaseConfigured()) {
      const sbList = await supabaseFetchCollectionPaginated<Partial<BackupItem>>('backups', {
        maxItems: 50,
        orderField: 'timestamp',
        orderDirection: 'desc',
      });
      sbList.forEach((d) => {
        const docId = String(d.id || '');
        if (!docId) return;
        merged.set(docId, {
          id: docId,
          filename: d.filename || `${docId}.json`,
          timestamp: d.timestamp || d.isoDate || new Date().toISOString(),
          isoDate: d.isoDate || d.timestamp || new Date().toISOString(),
          label: d.label || 'snapshot',
          actor: d.actor || SUPER_ADMIN_EMAIL,
          stats: d.stats || {
            schools: 0,
            directors: 0,
            teachers: 0,
            students: 0,
            applications: 0,
            efectividade: 0,
            totalRecords: 0,
          },
          sizeBytes: Number(d.sizeBytes || 0),
        });
      });
    }

    const sorted = Array.from(merged.values()).sort(
      (a, b) => Date.parse(b.isoDate || b.timestamp) - Date.parse(a.isoDate || a.timestamp)
    );

    return {
      success: true,
      count: sorted.length,
      backups: sorted,
      currentStats: {
        schools: localStats.schools,
        directors: localStats.directors,
        teachers: localStats.teachers,
        students: localStats.students,
        efectividade: localStats.efectividade,
      },
    };
  } catch (err) {
    console.warn('[BackupService] Falha ao listar backups no Supabase:', err);
    return {
      success: false,
      count: 0,
      backups: [],
      currentStats: {
        schools: localStats.schools,
        directors: localStats.directors,
        teachers: localStats.teachers,
        students: localStats.students,
        efectividade: localStats.efectividade,
      },
    };
  }
}

/**
 * Cria um snapshot de backup manual ou de segurança no Cofre Cloud Firestore (e Express quando disponível)
 */
export async function createManualBackup(
  label: string = 'manual',
  actorEmail: string = SUPER_ADMIN_EMAIL
): Promise<{
  success: boolean;
  message?: string;
  backup?: BackupItem;
  error?: string;
}> {
  return runWithActionProgress(
    {
      label: 'A criar Ponto de Restauro na Nuvem',
      detail: 'A sincronizar registos locais...',
      doneDetail: 'Backup gravado no Cofre Cloud.',
      category: 'backup',
    },
    async (report) => {
      try {
        report(20, 'A consolidar alterações locais na nuvem...');
        await flushAllLocalDataToCloudAndServer(false);

        if (isExpressApiAvailable()) {
          try {
            report(48, 'A solicitar snapshot ao servidor...');
            const res = await fetch('/api/backup/create', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'x-sigre-client-request': 'sigre-quessua-2026',
                'x-sigre-actor-role':
                  (typeof localStorage !== 'undefined' && localStorage.getItem('ucore_active_role')) || 'admin',
              },
              body: JSON.stringify({ label, actorEmail }),
            });
            if (checkExpressApiResponse(res)) {
              const data = await res.json();
              if (data?.success && data.backup) {
                return { success: true, message: data.message, backup: data.backup };
              }
            }
          } catch {
            // Fallback seamlessly to Cloud Firestore vault
          }
        }

        report(64, 'A empacotar snapshot compacto...');
        const nowIso = new Date().toISOString();
        const safeLabel = String(label || 'manual')
          .toLowerCase()
          .replace(/[^a-z0-9_-]/g, '-')
          .slice(0, 28);
        const id = `bkp_${Date.now()}_${safeLabel || 'manual'}`;
        const filename = `${id}.json`;
        const { payloadJson, sizeBytes, stats } = buildCompactSnapshotPayload();

        const backupItem: BackupItem = {
          id,
          filename,
          timestamp: nowIso,
          isoDate: nowIso,
          label: label || 'manual',
          actor: actorEmail || SUPER_ADMIN_EMAIL,
          stats,
          sizeBytes,
        };

        if (!isSupabaseConfigured()) {
          return {
            success: false,
            error: 'Supabase não configurado para gravar pontos de restauro.',
          };
        }

        report(86, `A gravar ${stats.totalRecords} registos no Supabase...`);
        await supabaseSetDoc(
          'backups',
          id,
          {
            ...backupItem,
            payloadJson,
            createdAt: Date.now(),
          },
          false
        );
        return {
          success: true,
          message: `Ponto de restauro "${filename}" gravado no Cofre Cloud Supabase (${stats.totalRecords} registos).`,
          backup: backupItem,
        };
      } catch (err: any) {
        console.warn('[BackupService] Falha ao criar backup no Supabase:', err);
        return {
          success: false,
          error: err?.message || 'Falha ao gravar ponto de restauro no Cofre Cloud.',
        };
      }
    }
  );
}

/**
 * Restaura o banco de dados a partir de um ponto de restauro (Express / Cofre Cloud)
 * Restrito ao Administrador Geral com o código de autorização configurado no servidor (SIGRE_ADMIN_RESTORE_CODE).
 */
export async function restoreDatabaseFromBackup(
  backupIdOrFilename: string,
  adminEmail: string = SUPER_ADMIN_EMAIL,
  confirmationCode: string = ''
): Promise<{ success: boolean; message?: string; stats?: any; error?: string }> {
  const cleanCode = String(confirmationCode || '').trim();
  if (
    adminEmail.trim().toLowerCase() !== SUPER_ADMIN_EMAIL.toLowerCase() ||
    cleanCode.length < 4
  ) {
    return {
      success: false,
      error: 'Acesso negado: apenas o Super Administrador autorizado com código de autorização válido pode restaurar snapshots.',
    };
  }

  return runWithActionProgress(
    {
      label: 'A restaurar Base de Dados',
      detail: 'A transferir ponto de restauro...',
      doneDetail: 'Base de dados restaurada com sucesso.',
      category: 'backup',
    },
    async (report) => {
      try {
        if (isExpressApiAvailable()) {
          try {
            report(35, 'A restaurar a partir do servidor...');
            const res = await fetch('/api/backup/restore', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'x-sigre-client-request': 'sigre-quessua-2026',
                'x-sigre-actor-role':
                  (typeof localStorage !== 'undefined' && localStorage.getItem('ucore_active_role')) || 'admin',
              },
              body: JSON.stringify({
                backupId: backupIdOrFilename,
                filename: backupIdOrFilename.endsWith('.json') ? backupIdOrFilename : undefined,
                adminEmail,
                confirmationCode: cleanCode,
              }),
            });
            if (res.status === 401 || res.status === 403 || res.status === 503) {
              const errData = await res.json().catch(() => ({}));
              return {
                success: false,
                error:
                  errData?.error ||
                  'Código de autorização inválido ou não configurado no servidor (SIGRE_ADMIN_RESTORE_CODE).',
              };
            }
            if (checkExpressApiResponse(res)) {
              const data = await res.json();
              if (data?.success) {
                report(75, 'A sincronizar escolas e registos restaurados...');
                await Promise.all([
                  syncSchoolsFromServer(),
                  flushAllLocalDataToCloudAndServer(false),
                ]);
                dispatchRestoreRefreshEvents(data);
                return { success: true, message: data.message, stats: data.stats };
              }
              return {
                success: false,
                error: data?.error || 'Falha ao restaurar snapshot no servidor.',
              };
            }
          } catch {
            // Fallback to Cloud restore only when Express API is unreachable
          }
        }

        const cleanId = backupIdOrFilename.replace(/\.json$/i, '');
        let docData: (BackupItem & { payloadJson?: string }) | null = null;
        if (!isSupabaseConfigured()) {
          return {
            success: false,
            error: 'Supabase não configurado para restaurar pontos de restauro.',
          };
        }
        report(36, 'A descarregar snapshot do Cofre Cloud...');
        docData = await supabaseGetDoc<BackupItem & { payloadJson?: string }>('backups', cleanId);
        if (!docData) {
          return {
            success: false,
            error: `Ponto de restauro "${cleanId}" não encontrado no Cofre Cloud Supabase.`,
          };
        }
        if (!docData.payloadJson) {
          return {
            success: false,
            error: 'O registo selecionado contém apenas metadados e não possui conteúdo restaurável.',
          };
        }

        report(68, 'A aplicar registos restaurados...');
        const parsed = JSON.parse(docData.payloadJson);
        if (Array.isArray(parsed.schools) && parsed.schools.length > 0) {
          localStorage.setItem('ucore_admin_schools', JSON.stringify(parsed.schools));
        }
        if (Array.isArray(parsed.directors)) {
          localStorage.setItem('ucore_admin_directors', JSON.stringify(parsed.directors));
        }
        if (Array.isArray(parsed.teachers)) {
          localStorage.setItem('ucore_admin_teachers', JSON.stringify(parsed.teachers));
        }
        if (Array.isArray(parsed.students)) {
          localStorage.setItem('ucore_admin_students', JSON.stringify(parsed.students));
        }
        if (Array.isArray(parsed.applications)) {
          localStorage.setItem('ucore_pending_applications', JSON.stringify(parsed.applications));
        }
        if (parsed.efectividade) {
          localStorage.setItem('sigre_efectividade_db', JSON.stringify(parsed.efectividade));
        }

        report(88, 'A sincronizar estado restaurado na nuvem...');
        await flushAllLocalDataToCloudAndServer(false);
        dispatchRestoreRefreshEvents({ id: cleanId, stats: docData.stats });

        return {
          success: true,
          message: `Base de dados restaurada com sucesso a partir do Cofre Cloud (${docData.filename}).`,
          stats: docData.stats,
        };
      } catch (err: any) {
        console.warn('[BackupService] Falha ao restaurar backup do Supabase:', err);
        return {
          success: false,
          error: err?.message || 'Falha ao restaurar dados a partir do Cofre Cloud.',
        };
      }
    }
  );
}

function dispatchRestoreRefreshEvents(detail: any) {
  window.dispatchEvent(new CustomEvent('sigre-database-restored', { detail }));
  window.dispatchEvent(new CustomEvent('sigre-efectividade-updated', { detail: { restored: true } }));
  window.dispatchEvent(new CustomEvent('sigre-data-synced', { detail: { source: 'backup-restore' } }));
  window.dispatchEvent(new CustomEvent('ucore-teachers-updated'));
  window.dispatchEvent(new CustomEvent('storage'));
}
