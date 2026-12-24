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
const MAX_LOCAL_LOGS = 500;

export class AuditLogger {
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

    // 2. Enviar para a API Express apenas quando o servidor Express estiver ativo
    if (typeof window !== 'undefined' && typeof fetch === 'function' && isExpressApiAvailable()) {
      try {
        fetch('/api/audit/log', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(logItem),
        }).catch((err) => {
          console.warn('[AuditLogger] Falha ao enviar log para API local:', err);
        });
      } catch {}
    }

    // 3. Persistir exclusivamente no Supabase (único destino de escrita do SIGRE)
    if (typeof window !== 'undefined' && isSupabaseConfigured()) {
      try {
        const res = await Promise.race([
          supabaseSetDocDetailed(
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
          ),
          new Promise<{ ok: boolean; error?: string }>((resolve) =>
            setTimeout(() => resolve({ ok: false, error: 'Tempo limite excedido ao gravar audit_logs.' }), 4000)
          ),
        ]);
        if (!res.ok && res.error) {
          console.warn('[AuditLogger] Falha ao persistir em audit_logs no Supabase:', res.error);
        }
      } catch (err) {
        console.warn('[AuditLogger] Exceção ao persistir em audit_logs no Supabase:', err);
      }
    }

    return logItem;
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
    if (typeof window === 'undefined' || !window.localStorage) {
      return this.getInitialSeedLogs();
    }
    try {
      const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
      let logs: AuditLog[] = raw ? JSON.parse(raw) : [];

      if (!logs || logs.length === 0) {
        logs = this.getInitialSeedLogs();
      }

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
    } catch {
      return this.getInitialSeedLogs();
    }
  }

  private static saveToLocalCache(log: AuditLog): void {
    if (typeof window === 'undefined' || !window.localStorage) return;
    try {
      const current = this.getAuditLogs({ limit: MAX_LOCAL_LOGS });
      const updated = [log, ...current].slice(0, MAX_LOCAL_LOGS);
      localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(updated));
    } catch (e) {
      console.warn('Falha ao gravar log no cache local:', e);
    }
  }

  private static getInitialSeedLogs(): AuditLog[] {
    return [];
  }
}
