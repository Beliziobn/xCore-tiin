import React, { useState, useEffect } from 'react';
import { AuditLogger } from '../../../services/auditLogger';
import { RollbackManager, StateTransaction } from '../../../services/rollbackManager';
import { AuditLog, AuditSeverity } from '../../../types/audit';
import { SigreIcon } from '../../ui/SigreIcon';
import {
  ModalShell,
  SoftCard,
  SoftTabs,
  FilterToolbar,
  StatusPill,
  ActionProgressButton,
} from '../../ui/SigrePrimitives';

interface AdminAuditLogsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const SEVERITY_LABELS: Record<AuditSeverity | 'ALL', string> = {
  ALL: 'Todos',
  INFO: 'Informação',
  WARNING: 'Aviso',
  CRITICAL: 'Crítico',
};

export const AdminAuditLogsModal: React.FC<AdminAuditLogsModalProps> = ({ isOpen, onClose }) => {
  const [activeTab, setActiveTab] = useState<'audit' | 'rollback'>('audit');
  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [transactions, setTransactions] = useState<StateTransaction[]>([]);
  const [selectedSeverity, setSelectedSeverity] = useState<AuditSeverity | 'ALL'>('ALL');
  const [searchTerm, setSearchTerm] = useState('');
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [rollbackStatusMessage, setRollbackStatusMessage] = useState<string | null>(null);
  const [rollbackErrorMessage, setRollbackErrorMessage] = useState<string | null>(null);
  const [pendingRollbackTxId, setPendingRollbackTxId] = useState<string | null>(null);

  const loadData = () => {
    setIsRefreshing(true);
    try {
      setLogs(AuditLogger.getAuditLogs());
      setTransactions(RollbackManager.getTransactions());
    } finally {
      setTimeout(() => setIsRefreshing(false), 260);
    }
  };

  useEffect(() => {
    if (isOpen) {
      loadData();
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleConfirmRollback = (txId: string) => {
    const tx = transactions.find((t) => t.id === txId);
    if (!tx) return;

    const result = RollbackManager.rollback(txId, {
      id: 'admin-current',
      name: 'Administrador Municipal',
      role: 'admin',
    });

    setPendingRollbackTxId(null);

    if (result.success) {
      setRollbackErrorMessage(null);
      setRollbackStatusMessage(result.message);
      loadData();
      setTimeout(() => setRollbackStatusMessage(null), 5000);
    } else {
      setRollbackStatusMessage(null);
      setRollbackErrorMessage(`Falha no restauro: ${result.message}`);
      setTimeout(() => setRollbackErrorMessage(null), 6000);
    }
  };

  const filteredLogs = logs.filter((log) => {
    if (selectedSeverity !== 'ALL' && log.severity !== selectedSeverity) {
      return false;
    }
    if (!searchTerm.trim()) return true;
    const term = searchTerm.toLowerCase();
    return (
      log.action.toLowerCase().includes(term) ||
      log.details.toLowerCase().includes(term) ||
      (log.actorEmail && log.actorEmail.toLowerCase().includes(term)) ||
      log.actorRole.toLowerCase().includes(term) ||
      (log.targetType && log.targetType.toLowerCase().includes(term))
    );
  });

  const filteredTransactions = transactions.filter((tx) => {
    if (!searchTerm.trim()) return true;
    const term = searchTerm.toLowerCase();
    return (
      tx.description.toLowerCase().includes(term) ||
      tx.entityType.toLowerCase().includes(term) ||
      tx.entityId.toLowerCase().includes(term) ||
      tx.action.toLowerCase().includes(term) ||
      tx.authorName.toLowerCase().includes(term)
    );
  });

  const renderSeverityPill = (severity: AuditSeverity) => {
    if (severity === 'CRITICAL') {
      return (
        <StatusPill tone="alert" icon="error">
          Crítico
        </StatusPill>
      );
    }
    if (severity === 'WARNING') {
      return (
        <StatusPill tone="warning" icon="warning">
          Aviso
        </StatusPill>
      );
    }
    return (
      <StatusPill tone="neutral" icon="info">
        Informação
      </StatusPill>
    );
  };

  const exportLogsAsJson = async () => {
    const exportData = activeTab === 'audit' ? logs : transactions;
    const dataStr =
      'data:text/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(exportData, null, 2));
    const downloadAnchor = document.createElement('a');
    downloadAnchor.setAttribute('href', dataStr);
    downloadAnchor.setAttribute(
      'download',
      `sigre_${activeTab}_export_${new Date().toISOString().slice(0, 10)}.json`
    );
    document.body.appendChild(downloadAnchor);
    downloadAnchor.click();
    downloadAnchor.remove();
  };

  const formatActionLabel = (action: string) => {
    if (action === 'CREATE') return 'Criação';
    if (action === 'UPDATE') return 'Actualização';
    if (action === 'DELETE') return 'Eliminação';
    return action;
  };

  return (
    <ModalShell
      isOpen={isOpen}
      onClose={onClose}
      title="Histórico de Segurança, Registos e Restauro"
      subtitle="Auditoria de operações e restauro de registos alterados"
      icon="shield_lock"
      maxWidthClass="max-w-5xl"
      headerRight={
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={loadData}
            title="Actualizar registos"
            className="w-9 h-9 rounded-full bg-[#F2F2F7] text-[#383B42] hover:bg-[#E8E8ED] hover:text-[#232529] flex items-center justify-center transition-colors cursor-pointer"
          >
            <SigreIcon name="refresh" size={18} spinning={isRefreshing} />
          </button>
          <ActionProgressButton
            variant="secondary"
            size="sm"
            icon="download"
            busyLabel="A transferir..."
            actionKey="audit-export-json"
            onClick={exportLogsAsJson}
          >
            Exportar
          </ActionProgressButton>
        </div>
      }
      footer={
        <>
          <span className="text-[12px] text-[#6E6E73]">
            Apenas administradores credenciados podem restaurar operações.
          </span>
          <button
            type="button"
            onClick={onClose}
            className="h-10 px-5 rounded-full bg-[#F2F2F7] text-[#232529] text-[13px] font-semibold hover:bg-[#E8E8ED] transition-colors cursor-pointer"
          >
            Fechar Painel
          </button>
        </>
      }
      bodyClassName="flex-1 flex flex-col overflow-hidden"
    >
      {/* Top Controls */}
      <div className="px-6 sm:px-7 py-4 bg-[#FBFBFD] border-b border-[#E8E8ED] space-y-3.5 shrink-0">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <SoftTabs
            activeId={activeTab}
            onChange={setActiveTab}
            items={[
              {
                id: 'audit',
                label: 'Registo de Actividades',
                icon: 'description',
                badge: logs.length,
              },
              {
                id: 'rollback',
                label: 'Alterações e Restauro',
                icon: 'history',
                badge: transactions.length,
              },
            ]}
          />

          <div className="flex flex-wrap items-center gap-2">
            <StatusPill tone="neutral" icon="verified_user">
              Protecção Activa
            </StatusPill>
            <StatusPill tone="neutral" icon="domain_verification">
              Escolas Isoladas
            </StatusPill>
          </div>
        </div>

        <FilterToolbar
          searchValue={searchTerm}
          onSearchChange={setSearchTerm}
          searchPlaceholder={
            activeTab === 'audit'
              ? 'Pesquisar acção, utilizador ou detalhes...'
              : 'Pesquisar operação, entidade ou autor...'
          }
          rightSlot={
            activeTab === 'audit' ? (
              <SoftTabs
                size="sm"
                activeId={selectedSeverity}
                onChange={setSelectedSeverity}
                items={(['ALL', 'INFO', 'WARNING', 'CRITICAL'] as const).map((sev) => ({
                  id: sev,
                  label: SEVERITY_LABELS[sev],
                }))}
              />
            ) : undefined
          }
        />
      </div>

      {/* Feedback banners */}
      {rollbackStatusMessage && (
        <div className="mx-6 sm:mx-7 mt-4 p-3.5 rounded-[16px] bg-[#F2F2F7] text-[#232529] text-[12.5px] font-medium flex items-center gap-2">
          <SigreIcon name="check_circle" size={18} filled className="text-[#f75142] shrink-0" />
          <span>{rollbackStatusMessage}</span>
        </div>
      )}

      {rollbackErrorMessage && (
        <div className="mx-6 sm:mx-7 mt-4 p-3.5 rounded-[16px] bg-[#f75142]/10 text-[#f75142] text-[12.5px] font-medium flex items-center justify-between gap-2">
          <span className="flex items-center gap-2">
            <SigreIcon name="error" size={18} className="shrink-0" />
            {rollbackErrorMessage}
          </span>
          <button
            type="button"
            onClick={() => setRollbackErrorMessage(null)}
            className="text-[#f75142] hover:opacity-75 cursor-pointer"
          >
            <SigreIcon name="close" size={16} />
          </button>
        </div>
      )}

      {/* Tab 1: Audit Trail */}
      {activeTab === 'audit' && (
        <div className="flex-1 overflow-y-auto px-6 sm:px-7 py-5">
          {filteredLogs.length === 0 ? (
            <div className="text-center py-12 text-[#6E6E73]">
              <div className="w-12 h-12 rounded-full bg-[#F2F2F7] flex items-center justify-center mx-auto mb-3">
                <SigreIcon name="description" size={24} className="text-[#6E6E73]" />
              </div>
              <p className="text-[15px] font-semibold text-[#232529]">
                Nenhum registo de auditoria encontrado
              </p>
              <p className="text-[12.5px] text-[#6E6E73] mt-1">
                Ajuste os filtros ou execute uma acção no sistema.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {filteredLogs.map((log) => (
                <SoftCard key={log.id} variant="inset" padding="sm" className="space-y-2.5">
                  <div className="flex items-start justify-between gap-3 flex-wrap">
                    <div className="flex items-center gap-2 flex-wrap">
                      {renderSeverityPill(log.severity)}
                      <span className="font-mono text-[12px] font-semibold text-[#232529] bg-white px-2.5 py-0.5 rounded-full ring-1 ring-[#E8E8ED]">
                        {log.action}
                      </span>
                      {log.targetType && (
                        <span className="text-[12px] text-[#6E6E73]">
                          Alvo: <strong className="text-[#232529]">{log.targetType}</strong>
                        </span>
                      )}
                    </div>
                    <span className="text-[11.5px] font-mono text-[#6E6E73] tabular-nums whitespace-nowrap">
                      {new Date(log.timestamp).toLocaleString('pt-AO')}
                    </span>
                  </div>

                  <p className="text-[13.5px] text-[#383B42] leading-relaxed">{log.details}</p>

                  <div className="pt-2 border-t border-[#E8E8ED] flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-[#6E6E73] font-mono">
                    <span className="inline-flex items-center gap-1.5">
                      <SigreIcon name="person" size={14} />
                      {log.actorEmail || log.actorId} ({log.actorRole})
                    </span>
                    <span className="tabular-nums">ID: {log.id}</span>
                  </div>
                </SoftCard>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Tab 2: Rollback History */}
      {activeTab === 'rollback' && (
        <div className="flex-1 overflow-y-auto px-6 sm:px-7 py-5">
          {filteredTransactions.length === 0 ? (
            <div className="text-center py-12 text-[#6E6E73]">
              <div className="w-12 h-12 rounded-full bg-[#F2F2F7] flex items-center justify-center mx-auto mb-3">
                <SigreIcon name="history" size={24} className="text-[#6E6E73]" />
              </div>
              <p className="text-[15px] font-semibold text-[#232529]">
                Nenhuma operação registada para restauro
              </p>
              <p className="text-[12.5px] text-[#6E6E73] mt-1">
                Operações de criação, actualização ou eliminação aparecerão aqui.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {filteredTransactions.map((tx) => (
                <SoftCard
                  key={tx.id}
                  variant="inset"
                  padding="sm"
                  className={`space-y-2.5 ${tx.rolledBack ? 'opacity-75' : ''}`}
                >
                  <div className="flex items-start justify-between gap-3 flex-wrap">
                    <div className="flex items-center gap-2 flex-wrap">
                      <StatusPill
                        tone={
                          tx.action === 'DELETE'
                            ? 'alert-soft'
                            : tx.action === 'CREATE'
                            ? 'warning'
                            : 'neutral'
                        }
                      >
                        {formatActionLabel(tx.action)}
                      </StatusPill>

                      <span className="text-[12px] font-semibold text-[#232529]">
                        {tx.entityType}
                      </span>

                      <span className="text-[11.5px] font-mono text-[#6E6E73]">
                        ID: {tx.entityId}
                      </span>

                      {tx.rolledBack ? (
                        <StatusPill tone="neutral" icon="undo">
                          Revertido
                        </StatusPill>
                      ) : (
                        <StatusPill tone="neutral">Activo</StatusPill>
                      )}
                    </div>

                    <div className="flex items-center gap-2 flex-wrap">
                      {!tx.rolledBack &&
                        (pendingRollbackTxId === tx.id ? (
                          <div className="flex items-center gap-1.5 bg-white ring-1 ring-[#E8E8ED] rounded-full px-2.5 py-1">
                            <span className="text-[11.5px] font-semibold text-[#232529] px-1">
                              Confirmar restauro?
                            </span>
                            <button
                              type="button"
                              onClick={() => handleConfirmRollback(tx.id)}
                              className="px-3 py-1 rounded-full bg-[#f75142] text-white text-[11.5px] font-semibold cursor-pointer"
                            >
                              Sim, reverter
                            </button>
                            <button
                              type="button"
                              onClick={() => setPendingRollbackTxId(null)}
                              className="px-3 py-1 rounded-full bg-[#F2F2F7] text-[#383B42] text-[11.5px] font-semibold cursor-pointer"
                            >
                              Cancelar
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setPendingRollbackTxId(tx.id)}
                            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#f75142]/10 text-[#f75142] hover:bg-[#f75142] hover:text-white text-[12px] font-semibold transition-colors cursor-pointer"
                          >
                            <SigreIcon name="undo" size={14} />
                            Desfazer alteração
                          </button>
                        ))}
                      <span className="text-[11.5px] font-mono text-[#6E6E73] tabular-nums whitespace-nowrap">
                        {new Date(tx.timestamp).toLocaleString('pt-AO')}
                      </span>
                    </div>
                  </div>

                  <p className="text-[13.5px] text-[#232529] font-medium">{tx.description}</p>

                  <div className="pt-2 border-t border-[#E8E8ED] flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-[#6E6E73] font-mono">
                    <span className="inline-flex items-center gap-1.5">
                      <SigreIcon name="person" size={14} />
                      Autor: {tx.authorName} ({tx.authorRole})
                    </span>
                    {tx.rolledBack && tx.rolledBackBy && (
                      <span className="text-[#383B42]">
                        Restaurado por: {tx.rolledBackBy}{' '}
                        {tx.rolledBackAt
                          ? `às ${new Date(tx.rolledBackAt).toLocaleTimeString('pt-AO')}`
                          : ''}
                      </span>
                    )}
                    <span>Código: {tx.id}</span>
                  </div>
                </SoftCard>
              ))}
            </div>
          )}
        </div>
      )}
    </ModalShell>
  );
};

