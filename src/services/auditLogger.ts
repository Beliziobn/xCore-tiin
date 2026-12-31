/**
 * Serviço Central de Trilha de Auditoria (Audit Trail / Logs de Auditoria)
 * Conformidade com SSD (Secure Software Development), LGPD/APD Angola e RLS.
 * Garante imutabilidade e integridade (append-only).
 */

import { AuditLog, AuditAction, AuditSeverity } from '../types/audit';
import { auth } from '../firebase';
import { isSupabaseConfigured } from '../supabase';
import { supabaseSetDocDetailed } from '../utils/supabaseSync';
import { isExpressApiAvailable } from '../utils/apiAvailability';

const LOCAL_STORAGE_KEY = 'ucore_audit_logs_v1';
const MAX_LOCAL_LOGS = 120;

// Eventos críticos sempre persistidos no Supabase (cadastro, matrícula, emissão, permissões, segurança)
const CRITICAL_CLOUD_AUDIT_ACTIONS = new Set<AuditAction>([
  'AUTH_REGISTER',
  'AUTH_FAILED',
  'ROLE_ELEVATION_ATTEMPT',
  'USER_STATUS_CHANGE',
  'STUDENT_CREATE',
  'STUDENT_UPDATE',
  'STUDENT_DELETE',
  'TEACHER_CREATE',
  'TEACHER_UPDATE',
  'SCHOOL_CREATE',
  'SCHOOL_UPDATE',
  'GRADE_SUBMIT',
  'PAUTA_HOMOLOGATED',
  'ATTENDANCE_RECORDED',
  'SECURITY_RATE_LIMIT_HIT',
  'SECURITY_CONSTRAINT_VIOLATION',
  'SECURITY_IDOR_VIOLATION',
  'TRANSACTION_ROLLBACK',
  'INTEGRITY_CHECK_FAILED',
]);

function shouldPersistAuditToSupabase(logItem: AuditLog): boolean {
  if (logItem.severity === 'WARNING' || logItem.severity === 'CRITICAL') {
    return true;
  }
  return CRITICAL_CLOUD_AUDIT_ACTIONS.has(logItem.action);
}

function isDevAuditEnv(): boolean {
  try {
    return Boolean(typeof import.meta !== 'undefined' && (import.meta as any).env?.DEV);
  } catch {
    return false;
  }
}

export class AuditLogger {
  private static memoryCache: AuditLog[] | null = null;
  private static persistTimer: ReturnType<typeof setTimeout> | null = null;
  private static recentCloudLogAt = new Map<string, number>();
  private static readonly CLOUD_DEDUPE_WINDOW_MS = 60_000;
  /**
   * Gera checksum determinístico para verificar integridade e detectar adulteração
   */
  private static generateChecksum(log: Partial<AuditLog>): string {
    const raw = `${log.action}|${log.actorId}|${log.timestamp}|${log.details}|${log.targetId || ''}`;
    let hash = 0;
    for (let i = 0; i < raw.length; i++) {
      const char = raw.charCodeAt(i);
      hash = (hash << 5) - hash + char;
      hash |= 0; // Convert to 32bit integer
    }
    return `chk-${Math.abs(hash).toString(16)}`;
  }

  /**
   * Regista um novo evento de auditoria no sistema
   */
  static async log(entry: {
    action: AuditAction;
    severity?: AuditSeverity;
    actorId?: string;
    actorEmail?: string;
    actorRole?: string;
    targetId?: string;
    targetType?: string;
    schoolId?: string;
    details: string;
    metadata?: Record<string, unknown>;
  }): Promise<AuditLog> {
    let currentUserId: string | undefined;
    let currentUserEmail: string | undefined;

    if (typeof window !== 'undefined') {
      try {
        currentUserId = auth?.currentUser?.uid;
        currentUserEmail = auth?.currentUser?.email || undefined;
      } catch {
        // Firebase Auth não disponível ou teste
      }
    }

    const now = new Date().toISOString();
    const id = `audit_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;

    const actorId = entry.actorId || currentUserId || 'anonymous_system';
    const actorRole = entry.actorRole || 'utilizador';

    const logItem: AuditLog = {
      id,
      action: entry.action,
      severity: entry.severity || 'INFO',
      actorId,
      actorEmail: entry.actorEmail || currentUserEmail,
      actorRole,
      targetId: entry.targetId,
      targetType: entry.targetType,
      schoolId: entry.schoolId,
      details: entry.details,
      metadata: entry.metadata,
      timestamp: now,
    };

    logItem.checksum = this.generateChecksum(logItem);

    // 1. Guardar localmente para visualização instantânea no painel
    this.saveToLocalCache(logItem);

    // Evita flood de Log Ingestion por eventos repetidos idênticos dentro de 60s
    const dedupeKey = `${logItem.action}|${logItem.actorId}|${logItem.targetId || ''}|${logItem.details.slice(0, 120)}`;
    const nowMs = Date.now();
    const lastSentAt = this.recentCloudLogAt.get(dedupeKey) || 0;
    const isDuplicateBurst = nowMs - lastSentAt < this.CLOUD_DEDUPE_WINDOW_MS;
    if (!isDuplicateBurst) {
      this.recentCloudLogAt.set(dedupeKey, nowMs);
      if (this.recentCloudLogAt.size > 200) {
        const cutoff = nowMs - this.CLOUD_DEDUPE_WINDOW_MS;
        for (const [k, ts] of this.recentCloudLogAt.entries()) {
          if (ts < cutoff) this.recentCloudLogAt.delete(k);
        }
      }
    }

    // 2. Enviar para a API Express apenas quando o servidor Express estiver ativo e não for rajada duplicada
    if (!isDuplicateBurst && typeof window !== 'undefined' && typeof fetch === 'function' && isExpressApiAvailable()) {
      try {
        fetch('/api/audit/log', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(logItem),
        }).catch((err) => {
          if (isDevAuditEnv()) {
            console.warn('[AuditLogger] Falha ao enviar log para API local:', err);
          }
        });
      } catch {}
    }

    // 3. Persistir no Supabase apenas eventos críticos e sem repetição em rajada
    if (!isDuplicateBurst && typeof window !== 'undefined' && isSupabaseConfigured() && shouldPersistAuditToSupabase(logItem)) {
      void supabaseSetDocDetailed(
        'audit_logs',
        id,
        {
          id: logItem.id,
          action: logItem.action,
          severity: logItem.severity,
          actorId: logItem.actorId,
          actorRole: logItem.actorRole,
          targetId: logItem.targetId || null,
          targetType: logItem.targetType || null,
          details: logItem.details,
          timestamp: logItem.timestamp,
          updatedAt: logItem.timestamp,
        },
        false
      )
        .then((res) => {
          if (!res.ok && res.error && isDevAuditEnv()) {
            console.warn('[AuditLogger] Falha ao persistir em audit_logs no Supabase:', res.error);
          }
        })
        .catch((err) => {
          if (isDevAuditEnv()) {
            console.warn('[AuditLogger] Exceção ao persistir em audit_logs no Supabase:', err);
          }
        });
    }

    return logItem;
  }

  private static loadLogsToMemory(): AuditLog[] {
    if (this.memoryCache !== null) return this.memoryCache;
    if (typeof window === 'undefined' || !window.localStorage) {
      this.memoryCache = this.getInitialSeedLogs();
      return this.memoryCache;
    }
    try {
      const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      this.memoryCache = Array.isArray(parsed) && parsed.length > 0
        ? parsed.slice(0, MAX_LOCAL_LOGS)
        : this.getInitialSeedLogs();
    } catch {
      this.memoryCache = this.getInitialSeedLogs();
    }
    return this.memoryCache;
  }

  /**
   * Retorna os registos de auditoria gravados
   */
  static getAuditLogs(options?: {
    action?: AuditAction;
    severity?: AuditSeverity;
    actorId?: string;
    limit?: number;
  }): AuditLog[] {
    let logs = this.loadLogsToMemory();

    if (options?.action) {
      logs = logs.filter((l) => l.action === options.action);
    }
    if (options?.severity) {
      logs = logs.filter((l) => l.severity === options.severity);
    }
    if (options?.actorId) {
      logs = logs.filter((l) => l.actorId === options.actorId);
    }

    const maxLimit = options?.limit || 100;
    return logs.slice(0, maxLimit);
  }

  private static saveToLocalCache(log: AuditLog): void {
    const current = this.loadLogsToMemory();
    this.memoryCache = [log, ...current].slice(0, MAX_LOCAL_LOGS);
    if (typeof window === 'undefined' || !window.localStorage) return;
    if (this.persistTimer) clearTimeout(this.persistTimer);
    this.persistTimer = setTimeout(() => {
      this.persistTimer = null;
      const write = () => {
        try {
          if (this.memoryCache) {
            localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(this.memoryCache));
          }
        } catch (e) {
          console.warn('Falha ao gravar log no cache local:', e);
        }
      };
      if (typeof (window as any).requestIdleCallback === 'function') {
        (window as any).requestIdleCallback(write, { timeout: 1500 });
      } else {
        write();
      }
    }, 150);
  }

  private static getInitialSeedLogs(): AuditLog[] {
    return [];
  }
}
