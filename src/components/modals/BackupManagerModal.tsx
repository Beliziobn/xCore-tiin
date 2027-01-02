import React, { useState, useEffect } from 'react';
import {
  fetchBackupsList,
  createManualBackup,
  restoreDatabaseFromBackup,
  BackupItem,
  SUPER_ADMIN_EMAIL
} from '../../services/backupService';
import type { UserAccount } from '../../types';
import { InlineProgressBar } from '../ui/InlineProgressBar';
import {
  subscribeActionProgress,
  startActionProgress,
  updateActionProgress,
  finishActionProgress,
  failActionProgress,
  type ActionProgressTask,
} from '../../utils/actionProgress';
import { ModalShell, ActionProgressButton, StatusPill } from '../ui/SigrePrimitives';
import { SigreIcon } from '../ui/SigreIcon';

interface BackupManagerModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentUser?: UserAccount | null;
  onRestoreComplete?: () => void;
}

export const BackupManagerModal: React.FC<BackupManagerModalProps> = ({
  isOpen,
  onClose,
  currentUser,
  onRestoreComplete,
}) => {
  const [backups, setBackups] = useState<BackupItem[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isCreating, setIsCreating] = useState(false);
  const [isRestoring, setIsRestoring] = useState(false);
  const [selectedBackupForRestore, setSelectedBackupForRestore] = useState<BackupItem | null>(null);
  const [confirmationInput, setConfirmationInput] = useState('');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [activeBackupTask, setActiveBackupTask] = useState<ActionProgressTask | null>(null);

  useEffect(() => {
    return subscribeActionProgress((tasks) => {
      const bkp = tasks.find((t) => t.category === 'backup');
      setActiveBackupTask(bkp || null);
    });
  }, []);

  const isSuperAdmin = currentUser?.email?.toLowerCase().trim() === SUPER_ADMIN_EMAIL;

  const loadBackups = async () => {
    setIsLoading(true);
    try {
      const res = await fetchBackupsList();
      if (res && res.backups) {
        setBackups(res.backups);
      }
    } catch (err) {
      console.warn('Erro ao carregar backups:', err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      loadBackups();
      setFeedback(null);
      setSelectedBackupForRestore(null);
      setConfirmationInput('');
    }
  }, [isOpen]);

  const handleCreateSnapshot = async () => {
    setIsCreating(true);
    setFeedback(null);
    const taskId = startActionProgress({
      label: 'Cofre de Cópias de Segurança SIGRE',
      detail: 'A recolher registos de escolas, turmas, docentes e alunos...',
      category: 'backup',
      initialProgress: 25,
      autoAdvance: false,
    });
    try {
      await new Promise((resolve) => setTimeout(resolve, 120));
      updateActionProgress(taskId, 60, 'A selar integridade criptográfica do ponto de restauro...');
      const res = await createManualBackup(
        'snapshot-manual',
        currentUser?.email || SUPER_ADMIN_EMAIL
      );
      if (res.success) {
        updateActionProgress(taskId, 90, 'A actualizar catálogo do cofre institucional...');
        await loadBackups();
        finishActionProgress(taskId, 'Ponto de restauro selado no cofre com sucesso.');
        setFeedback({
          type: 'success',
          message: 'Ponto de restauração salvo com sucesso no cofre de segurança.',
        });
      } else {
        failActionProgress(taskId, res.error || 'Não foi possível gravar a cópia de segurança.');
        setFeedback({
          type: 'error',
          message: res.error || 'Não foi possível gravar o backup.',
        });
      }
    } catch {
      failActionProgress(taskId, 'Erro ao comunicar com o motor do cofre.');
      setFeedback({ type: 'error', message: 'Erro ao conectar ao motor de backup.' });
    } finally {
      setIsCreating(false);
    }
  };

  const handleConfirmRestore = async () => {
    if (!selectedBackupForRestore) return;

    if (!isSuperAdmin) {
      setFeedback({
        type: 'error',
        message: 'Apenas a conta oficial do Administrador Geral pode restaurar a base de dados.',
      });
      return;
    }

    if (confirmationInput.trim().length < 4) {
      setFeedback({
        type: 'error',
        message: 'Introduza o código de autorização mestre configurado no servidor.',
      });
      return;
    }

    setIsRestoring(true);
    setFeedback(null);
    const pointLabel = selectedBackupForRestore.isoDate;
    const taskId = startActionProgress({
      label: `Restauro Institucional — ${pointLabel}`,
      detail: 'A criar cópia preventiva do estado actual antes do restauro...',
      category: 'backup',
      initialProgress: 25,
      autoAdvance: false,
    });

    try {
      await new Promise((resolve) => setTimeout(resolve, 120));
      updateActionProgress(
        taskId,
        65,
        `A repor ${selectedBackupForRestore.stats.students} alunos e ${selectedBackupForRestore.stats.teachers} docentes...`
      );
      const res = await restoreDatabaseFromBackup(
        selectedBackupForRestore.filename,
        currentUser?.email || SUPER_ADMIN_EMAIL,
        confirmationInput.trim()
      );

      if (res.success) {
        updateActionProgress(taskId, 92, 'A validar integridade dos registos restaurados...');
        setFeedback({
          type: 'success',
          message: `Base de dados restaurada com sucesso! (${res.stats?.efectividade || 0} funcionários, ${res.stats?.students || 0} alunos recuperados).`,
        });
        setSelectedBackupForRestore(null);
        setConfirmationInput('');
        await loadBackups();
        finishActionProgress(taskId, 'Restauro concluído e verificado.');
        if (onRestoreComplete) {
          onRestoreComplete();
        }
      } else {
        failActionProgress(taskId, res.error || 'Falha ao restaurar dados.');
        setFeedback({
          type: 'error',
          message: res.error || 'Falha ao restaurar dados.',
        });
      }
    } catch (err: any) {
      failActionProgress(taskId, 'Erro inesperado durante o restauro.');
      setFeedback({
        type: 'error',
        message: err?.message || 'Erro inesperado na restauração.',
      });
    } finally {
      setIsRestoring(false);
    }
  };

  return (
    <ModalShell
      isOpen={isOpen}
      onClose={onClose}
      title="Cofre de Cópias de Segurança e Integridade"
      subtitle="Cópias automáticas diárias e restauro restrito ao Administrador Geral."
      icon={<SigreIcon name="inventory_2" size={20} />}
      size="lg"
      headerRight={
        <StatusPill tone="neutral">Persistência Segura</StatusPill>
      }
      footer={
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 w-full text-xs text-[var(--sigre-muted)]">
          <span>
            Localização do Cofre: <code className="font-mono text-[11px] text-[var(--sigre-ink-secondary)]">/data/backups/</code>
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-full bg-[var(--sigre-bg)] hover:bg-[var(--sigre-border)] text-[var(--sigre-ink)] font-semibold transition-colors cursor-pointer self-end sm:self-auto"
          >
            Fechar
          </button>
        </div>
      }
    >
      <div className="space-y-4">
        {/* Action Bar */}
        <div className="p-4 bg-[var(--sigre-bg)] rounded-[20px] ring-1 ring-[var(--sigre-border)] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs text-[var(--sigre-muted)] font-medium">
            <SigreIcon name="verified_user" size={16} className="text-[var(--sigre-accent)] shrink-0" />
            <span>
              {isSuperAdmin
                ? 'Sessão do Administrador Geral autenticada para restauro total.'
                : 'Acesso restrito: operações de restauro exigem a conta de Administrador Geral.'}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <ActionProgressButton
              type="button"
              onClick={handleCreateSnapshot}
              busy={isCreating}
              busyLabel="A gravar..."
              variant="primary"
              size="sm"
              icon="add"
            >
              Criar Backup Agora
            </ActionProgressButton>

            <button
              type="button"
              onClick={loadBackups}
              disabled={isLoading}
              className="w-9 h-9 rounded-full bg-[var(--sigre-surface)] ring-1 ring-[var(--sigre-border)] hover:bg-[var(--sigre-bg)] text-[var(--sigre-ink-secondary)] flex items-center justify-center transition-colors cursor-pointer disabled:opacity-50"
              title="Recarregar lista"
            >
              <SigreIcon name="refresh" size={16} spinning={isLoading} />
            </button>
          </div>
        </div>

        {(isCreating || isRestoring || activeBackupTask) && (
          <div className="p-3.5 bg-[var(--sigre-bg)] rounded-[20px] ring-1 ring-[var(--sigre-border)]">
            <InlineProgressBar
              active={true}
              progress={activeBackupTask?.progress ?? 20}
              label={
                activeBackupTask?.detail ||
                activeBackupTask?.label ||
                (isRestoring ? 'A restaurar ponto de restauro...' : 'A gravar ponto de restauro no cofre...')
              }
            />
          </div>
        )}

        {/* Feedback message banner */}
        {feedback && (
          <div
            className={`p-3.5 rounded-[16px] text-xs flex items-center gap-2.5 font-semibold ring-1 ${
              feedback.type === 'success'
                ? 'bg-[#F3F5F8] text-[#1E2024] ring-[#E8E8ED]'
                : 'bg-[#FDECEB] text-[#C94237] ring-[#E05A4F]/25'
            }`}
          >
            <SigreIcon
              name={feedback.type === 'success' ? 'check_circle' : 'warning'}
              size={16}
              filled
              className="shrink-0"
            />
            <span>{feedback.message}</span>
          </div>
        )}

        {/* Restore Confirmation Drawer */}
        {selectedBackupForRestore && (
          <div className="p-5 bg-[var(--sigre-bg)] ring-1 ring-[var(--sigre-accent)]/30 rounded-[20px] space-y-3.5 animate-in slide-in-from-top-2">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2 text-[var(--sigre-ink)] font-bold text-sm">
                <SigreIcon name="lock" size={16} className="text-[var(--sigre-accent)]" />
                <span>Confirmação de Restauro Protegido</span>
              </div>
              <button
                type="button"
                onClick={() => setSelectedBackupForRestore(null)}
                className="text-[var(--sigre-muted)] hover:text-[var(--sigre-ink)] text-xs font-semibold cursor-pointer"
              >
                Cancelar
              </button>
            </div>

            <p className="text-xs text-[var(--sigre-ink-secondary)] leading-relaxed">
              Seleccionou o ponto de restauro de{' '}
              <strong>{selectedBackupForRestore.isoDate}</strong> ({selectedBackupForRestore.label}).
              Esta acção recuperará todos os dados registados (
              <strong>{selectedBackupForRestore.stats.efectividade} funcionários da efectividade</strong>,{' '}
              <strong>{selectedBackupForRestore.stats.students} alunos</strong> e{' '}
              <strong>{selectedBackupForRestore.stats.teachers} professores</strong>). Um snapshot de segurança do estado actual será criado antes do restauro.
            </p>

            <div className="pt-1 space-y-2">
              <label className="block text-[11px] font-semibold text-[var(--sigre-ink-secondary)]">
                Introduza o código de autorização mestre para confirmar
              </label>
              <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2">
                <input
                  type="password"
                  value={confirmationInput}
                  onChange={(e) => setConfirmationInput(e.target.value)}
                  placeholder="Código de autorização mestre"
                  className="w-full sm:flex-1 sm:min-w-[240px] h-10 px-3.5 rounded-[14px] ring-1 ring-[var(--sigre-border)] bg-[var(--sigre-surface)] text-xs font-mono font-bold text-[var(--sigre-ink)] outline-none focus:ring-2 focus:ring-[var(--sigre-accent)] transition-all"
                />
                <ActionProgressButton
                  type="button"
                  onClick={handleConfirmRestore}
                  busy={isRestoring}
                  busyLabel="A restaurar..."
                  disabled={confirmationInput.trim().length < 4}
                  variant="primary"
                  icon="settings_backup_restore"
                >
                  Confirmar e Restaurar Agora
                </ActionProgressButton>
              </div>
            </div>
          </div>
        )}

        {/* List of Backups */}
        {isLoading && backups.length === 0 ? (
          <div className="py-12 text-center text-[var(--sigre-muted)] space-y-2">
            <SigreIcon name="progress_activity" size={28} spinning className="mx-auto text-[var(--sigre-muted)]" />
            <p className="text-xs">A carregar registos do cofre de backups...</p>
          </div>
        ) : backups.length === 0 ? (
          <div className="py-12 text-center text-[var(--sigre-muted)] space-y-3">
            <SigreIcon name="inventory_2" size={36} className="text-[var(--sigre-border)] mx-auto" />
            <p className="text-sm font-semibold text-[var(--sigre-ink)]">Nenhum ponto de backup encontrado no disco.</p>
            <button
              type="button"
              onClick={handleCreateSnapshot}
              className="text-xs font-bold text-[var(--sigre-accent)] hover:underline cursor-pointer"
            >
              Gerar o primeiro snapshot de segurança
            </button>
          </div>
        ) : (
          <div className="space-y-2.5">
            <div className="text-[11px] font-semibold text-[var(--sigre-muted)] px-1">
              Pontos de Restauro Disponíveis ({backups.length})
            </div>

            <div className="divide-y divide-[var(--sigre-border)] rounded-[20px] ring-1 ring-[var(--sigre-border)] overflow-hidden bg-[var(--sigre-surface)]">
              {backups.map((b) => {
                const isAuto = b.label.includes('diario') || b.label.includes('auto');
                const isPreWipe = b.label.includes('esvaziamento') || b.label.includes('pre-wipe');

                return (
                  <div
                    key={b.id}
                    className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-[var(--sigre-bg)]/60 transition-colors"
                  >
                    <div className="space-y-1.5 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-bold text-[var(--sigre-ink)] text-sm font-mono">
                          {b.isoDate}
                        </span>
                        <StatusPill tone={isPreWipe ? 'alert' : 'neutral'}>
                          {isPreWipe
                            ? 'Snapshot Pré-Esvaziamento'
                            : isAuto
                            ? 'Backup Diário Automático'
                            : 'Snapshot Manual'}
                        </StatusPill>
                      </div>

                      {/* Counts */}
                      <div className="flex flex-wrap items-center gap-3 text-xs text-[var(--sigre-muted)] font-mono">
                        <span className="flex items-center gap-1">
                          <SigreIcon name="group" size={14} className="text-[var(--sigre-muted)]" />
                          <strong className="text-[var(--sigre-ink)]">{b.stats.efectividade}</strong> Efectividade
                        </span>
                        <span className="flex items-center gap-1">
                          <SigreIcon name="school" size={14} className="text-[var(--sigre-muted)]" />
                          <strong className="text-[var(--sigre-ink)]">{b.stats.students}</strong> Alunos
                        </span>
                        <span className="flex items-center gap-1">
                          <SigreIcon name="description" size={14} className="text-[var(--sigre-muted)]" />
                          <strong className="text-[var(--sigre-ink)]">{b.stats.teachers}</strong> Docentes
                        </span>
                        <span className="flex items-center gap-1">
                          <SigreIcon name="apartment" size={14} className="text-[var(--sigre-muted)]" />
                          <strong className="text-[var(--sigre-ink)]">{b.stats.schools}</strong> Escolas
                        </span>
                      </div>
                    </div>

                    {/* Action */}
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedBackupForRestore(b);
                          setConfirmationInput('');
                          setFeedback(null);
                        }}
                        className="px-4 py-2 rounded-full bg-[var(--sigre-accent)] hover:bg-[var(--sigre-accent-hover)] text-white text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer"
                      >
                        <SigreIcon name="settings_backup_restore" size={14} className="text-white" />
                        <span>Restaurar Este Ponto</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </ModalShell>
  );
};
