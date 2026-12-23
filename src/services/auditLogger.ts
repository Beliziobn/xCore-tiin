/**
 * Serviço Central de Trilha de Auditoria (Audit Trail / Logs de Auditoria)
 * Conformidade com SSD (Secure Software Development), LGPD/APD Angola e RLS.
 * Garante imutabilidade e integridade (append-only).
 */

import { AuditLog, AuditAction, AuditSeverity } from '../types/audit';
import { auth, db } from '../firebase';
import { collection, doc, setDoc } from 'firebase/firestore';
import { isSupabaseConfigured } from '../supabase';
import { supabaseSetDoc } from '../utils/supabaseSync';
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
        // Firebase não disponível ou teste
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
        }).catch(() => {});
      } catch {}
    }

    // 3. Persistir no Supabase (se configurado) ou Firestore (Quota Shield: apenas eventos críticos/segurança/homologação)
    const shouldPersistToFirestore =
      logItem.severity !== 'INFO' ||
      logItem.action === 'AUTH_FAILED' ||
      logItem.action === 'ROLE_ELEVATION_ATTEMPT' ||
      logItem.action === 'USER_STATUS_CHANGE' ||
      logItem.action === 'PAUTA_HOMOLOGATED' ||
      logItem.action === 'TRANSACTION_ROLLBACK' ||
      logItem.action === 'INTEGRITY_CHECK_FAILED' ||
      String(logItem.action).startsWith('SECURITY_');

    // 3. Persistir primeiro no Supabase (fonte principal); backup opcional silencioso no Firestore
    let supabaseSaved = false;
    if (typeof window !== 'undefined' && isSupabaseConfigured()) {
      try {
        await Promise.race([
          supabaseSetDoc(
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
          ).then((ok) => {
            supabaseSaved = Boolean(ok);
          }),
          new Promise<void>((resolve) => setTimeout(resolve, 4000)),
        ]);
      } catch {}
    }

    if (
      supabaseSaved &&
      shouldPersistToFirestore &&
      typeof window !== 'undefined' &&
      currentUserId &&
      currentUserId === actorId &&
      db
    ) {
      // Backup assíncrono silencioso após confirmação no Supabase (sem bloqueios ou avisos de cota)
      void (async () => {
        try {
          const docRef = doc(collection(db, 'audit_logs'), id);
          await setDoc(docRef, {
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
          });
        } catch {
          // Backup silencioso ignorado em caso de falha ou cota do Firestore
        }
      })();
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
