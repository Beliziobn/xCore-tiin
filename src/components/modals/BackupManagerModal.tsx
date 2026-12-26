import React, { useState, useEffect } from 'react';
import { ShieldCheck, RotateCcw, Archive, Users, Building2, GraduationCap, FileText, AlertTriangle, CheckCircle2, Plus, Loader2, Lock } from 'lucide-react';
import {
  fetchBackupsList,
  createManualBackup,
  restoreDatabaseFromBackup,
  BackupItem,
  SUPER_ADMIN_EMAIL,
  MASTER_CONFIRMATION_CODE
} from '../../services/backupService';
import type { UserAccount } from '../../types';
import { InlineProgressBar } from '../ui/InlineProgressBar';
import { subscribeActionProgress, type ActionProgressTask } from '../../utils/actionProgress';
import { ModalShell, ActionProgressButton, StatusPill } from '../ui/SigrePrimitives';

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
    try {
      const res = await createManualBackup(
        'snapshot-manual',
        currentUser?.email || SUPER_ADMIN_EMAIL
      );
      if (res.success) {
        setFeedback({
          type: 'success',
          message: 'Ponto de restauração salvo com sucesso no cofre de segurança.',
        });
        await loadBackups();
      } else {
        setFeedback({
          type: 'error',
          message: res.error || 'Não foi possível gravar o backup.',
        });
      }
    } catch {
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

    if (confirmationInput.trim() !== MASTER_CONFIRMATION_CODE) {
      setFeedback({
        type: 'error',
        message: 'Código de autorização incorreto. Verifique o código mestre e tente novamente.',
      });
      return;
    }

    setIsRestoring(true);
    setFeedback(null);

    try {
      const res = await restoreDatabaseFromBackup(
        selectedBackupForRestore.filename,
        currentUser?.email || SUPER_ADMIN_EMAIL,
        confirmationInput.trim()
      );

      if (res.success) {
        setFeedback({
          type: 'success',
          message: `Banco de dados restaurado com sucesso! (${res.stats?.efectividade || 0} funcionários, ${res.stats?.students || 0} alunos recuperados).`,
        });
        setSelectedBackupForRestore(null);
        setConfirmationInput('');
        await loadBackups();
        if (onRestoreComplete) {
          onRestoreComplete();
        }
      } else {
        setFeedback({
          type: 'error',
          message: res.error || 'Falha ao restaurar dados.',
        });
      }
    } catch (err: any) {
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
      icon={<Archive className="w-5 h-5" />}
      size="lg"
      headerRight={
        <StatusPill tone="neutral">Persistência Segura</StatusPill>
      }
      footer={
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 w-full text-xs text-[#6E6E73]">
          <span>
            Localização do Cofre: <code className="font-mono text-[11px] text-[#383B42]">/data/backups/</code>
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-full bg-[#F2F2F7] hover:bg-[#E8E8ED] text-[#232529] font-semibold transition-colors cursor-pointer self-end sm:self-auto"
          >
            Fechar
          </button>
        </div>
      }
    >
      <div className="space-y-4">
        {/* Action Bar */}
        <div className="p-4 bg-[#FBFBFD] rounded-[20px] ring-1 ring-[#E8E8ED] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs text-[#6E6E73] font-medium">
            <ShieldCheck className="w-4 h-4 text-[#f75142] shrink-0" />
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
              icon={<Plus className="w-3.5 h-3.5" />}
            >
              Criar Backup Agora
            </ActionProgressButton>

            <button
              type="button"
              onClick={loadBackups}
              disabled={isLoading}
              className="w-9 h-9 rounded-full bg-white ring-1 ring-[#E8E8ED] hover:bg-[#F2F2F7] text-[#383B42] flex items-center justify-center transition-colors cursor-pointer disabled:opacity-50"
              title="Recarregar lista"
            >
              <RotateCcw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {(isCreating || isRestoring || activeBackupTask) && (
          <div className="p-3.5 bg-[#FBFBFD] rounded-[20px] ring-1 ring-[#E8E8ED]">
            <InlineProgressBar
              active={true}
              progress={activeBackupTask?.progress ?? 20}
              label={
                activeBackupTask?.detail ||
                activeBackupTask?.label ||
                (isRestoring ? 'A restaurar ponto de restauro...' : 'A gravar ponto de restauro na nuvem...')
              }
            />
          </div>
        )}

        {/* Feedback message banner */}
        {feedback && (
          <div
            className={`p-3.5 rounded-[16px] text-xs flex items-center gap-2.5 font-semibold ring-1 ${
              feedback.type === 'success'
                ? 'bg-[#FBFBFD] text-[#232529] ring-[#E8E8ED]'
                : 'bg-[#f75142]/8 text-[#f75142] ring-[#f75142]/25'
            }`}
          >
            {feedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-[#232529] shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-[#f75142] shrink-0" />
            )}
            <span>{feedback.message}</span>
          </div>
        )}

        {/* Restore Confirmation Drawer */}
        {selectedBackupForRestore && (
          <div className="p-5 bg-[#FBFBFD] ring-1 ring-[#f75142]/30 rounded-[20px] space-y-3.5 animate-in slide-in-from-top-2">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2 text-[#232529] font-bold text-sm">
                <Lock className="w-4 h-4 text-[#f75142]" />
                <span>Confirmação de Restauro em 1 Clique</span>
              </div>
              <button
                type="button"
                onClick={() => setSelectedBackupForRestore(null)}
                className="text-[#6E6E73] hover:text-[#232529] text-xs font-semibold cursor-pointer"
              >
                Cancelar
              </button>
            </div>

            <p className="text-xs text-[#383B42] leading-relaxed">
              Seleccionou o ponto de restauro de{' '}
              <strong>{selectedBackupForRestore.isoDate}</strong> ({selectedBackupForRestore.label}).
              Esta acção recuperará todos os dados registados (
              <strong>{selectedBackupForRestore.stats.efectividade} funcionários da efectividade</strong>,{' '}
              <strong>{selectedBackupForRestore.stats.students} alunos</strong> e{' '}
              <strong>{selectedBackupForRestore.stats.teachers} professores</strong>). Um snapshot de segurança do estado actual será criado antes do restauro.
            </p>

            <div className="pt-1 space-y-2">
              <label className="block text-[11px] font-semibold text-[#383B42]">
                Introduza o código de autorização mestre para confirmar
              </label>
              <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2">
                <input
                  type="password"
                  value={confirmationInput}
                  onChange={(e) => setConfirmationInput(e.target.value)}
                  placeholder="Código de autorização mestre"
                  className="w-full sm:flex-1 sm:min-w-[240px] h-10 px-3.5 rounded-[14px] ring-1 ring-[#E8E8ED] bg-[#F2F2F7] focus:bg-white text-xs font-mono font-bold text-[#232529] outline-none focus:ring-2 focus:ring-[#f75142] transition-all"
                />
                <ActionProgressButton
                  type="button"
                  onClick={handleConfirmRestore}
                  busy={isRestoring}
                  busyLabel="A restaurar..."
                  disabled={confirmationInput.trim() !== MASTER_CONFIRMATION_CODE}
                  variant="primary"
                  icon={<RotateCcw className="w-3.5 h-3.5" />}
                >
                  Confirmar e Restaurar Agora
                </ActionProgressButton>
              </div>
            </div>
          </div>
        )}

        {/* List of Backups */}
        {isLoading && backups.length === 0 ? (
          <div className="py-12 text-center text-[#6E6E73] space-y-2">
            <Loader2 className="w-8 h-8 animate-spin mx-auto text-[#6E6E73]" />
            <p className="text-xs">A carregar registos do cofre de backups...</p>
          </div>
        ) : backups.length === 0 ? (
          <div className="py-12 text-center text-[#6E6E73] space-y-3">
            <Archive className="w-10 h-10 text-[#E8E8ED] mx-auto" />
            <p className="text-sm font-semibold text-[#232529]">Nenhum ponto de backup encontrado no disco.</p>
            <button
              type="button"
              onClick={handleCreateSnapshot}
              className="text-xs font-bold text-[#f75142] hover:underline cursor-pointer"
            >
              Gerar o primeiro snapshot de segurança
            </button>
          </div>
        ) : (
          <div className="space-y-2.5">
            <div className="text-[11px] font-semibold text-[#6E6E73] px-1">
              Pontos de Restauro Disponíveis ({backups.length})
            </div>

            <div className="divide-y divide-[#E8E8ED] rounded-[20px] ring-1 ring-[#E8E8ED] overflow-hidden bg-white">
              {backups.map((b) => {
                const isAuto = b.label.includes('diario') || b.label.includes('auto');
                const isPreWipe = b.label.includes('esvaziamento') || b.label.includes('pre-wipe');

                return (
                  <div
                    key={b.id}
                    className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-[#FBFBFD] transition-colors"
                  >
                    <div className="space-y-1.5 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-bold text-[#232529] text-sm font-mono">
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
                      <div className="flex flex-wrap items-center gap-3 text-xs text-[#6E6E73] font-mono">
                        <span className="flex items-center gap-1">
                          <Users className="w-3.5 h-3.5 text-[#6E6E73]" />
                          <strong className="text-[#232529]">{b.stats.efectividade}</strong> Efectividade
                        </span>
                        <span className="flex items-center gap-1">
                          <GraduationCap className="w-3.5 h-3.5 text-[#6E6E73]" />
                          <strong className="text-[#232529]">{b.stats.students}</strong> Alunos
                        </span>
                        <span className="flex items-center gap-1">
                          <FileText className="w-3.5 h-3.5 text-[#6E6E73]" />
                          <strong className="text-[#232529]">{b.stats.teachers}</strong> Docentes
                        </span>
                        <span className="flex items-center gap-1">
                          <Building2 className="w-3.5 h-3.5 text-[#6E6E73]" />
                          <strong className="text-[#232529]">{b.stats.schools}</strong> Escolas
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
                        className="px-4 py-2 rounded-full bg-[#f75142] hover:brightness-95 text-white text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5 text-white" />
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

