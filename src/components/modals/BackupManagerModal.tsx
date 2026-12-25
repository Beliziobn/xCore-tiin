import React, { useState, useEffect } from 'react';
import {
  ShieldCheck,
  RotateCcw,
  Archive,
  Calendar,
  Users,
  Building2,
  GraduationCap,
  FileText,
  AlertTriangle,
  CheckCircle2,
  X,
  Plus,
  Loader2,
  Lock,
  Download,
  Clock,
  Database
} from 'lucide-react';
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

const AUTHORIZED_SUPABASE_ADMIN_EMAILS = [
  'dmedoquessua@gmail.com',
  SUPER_ADMIN_EMAIL,
  'socienciadaeduca2018@gmail.com',
];

interface BackupManagerModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentUser?: UserAccount | null;
  onRestoreComplete?: () => void;
  onOpenSupabasePage?: () => void;
}

export const BackupManagerModal: React.FC<BackupManagerModalProps> = ({
  isOpen,
  onClose,
  currentUser,
  onRestoreComplete,
  onOpenSupabasePage,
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
  const isSupabaseAdmin = AUTHORIZED_SUPABASE_ADMIN_EMAILS.includes(
    (currentUser?.email || '').toLowerCase().trim()
  );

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
        message: 'Apenas a conta oficial do Administrador Máximo (beliziodos20@gmail.com) pode restaurar o banco de dados.',
      });
      return;
    }

    if (confirmationInput.trim() !== MASTER_CONFIRMATION_CODE) {
      setFeedback({
        type: 'error',
        message: `Código de autorização incorreto. Digite exatamente "${MASTER_CONFIRMATION_CODE}".`,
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

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2.5 sm:p-4 bg-[#232529]/55 backdrop-blur-xs animate-in fade-in duration-150">
      <div
        role="dialog"
        aria-modal="true"
        className="w-full max-w-4xl bg-white rounded-[28px] shadow-[var(--shadow-soft-modal)] ring-1 ring-[#232529]/[0.06] overflow-hidden flex flex-col max-h-[92dvh] animate-in zoom-in-95 duration-200"
      >
        {/* Header */}
        <div className="p-4 sm:p-6 bg-white text-[#232529] flex items-start sm:items-center justify-between gap-3 border-b border-[#E8E8ED]">
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="w-10 h-10 rounded-[14px] bg-[#f75142]/10 text-[#f75142] flex items-center justify-center shrink-0">
              <Archive className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-base sm:text-lg font-bold tracking-tight text-[#232529]">
                  Cofre de Cópias de Segurança e Integridade
                </h2>
                <span className="text-[11px] font-semibold bg-[#F2F2F7] text-[#383B42] px-2.5 py-0.5 rounded-full">
                  Persistência Segura
                </span>
              </div>
              <p className="text-xs text-[#6E6E73] mt-0.5">
                Cópias automáticas diárias e restauro de 1 clique restrito ao Administrador Máximo Belízio.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-full bg-[#F2F2F7] hover:bg-[#E8E8ED] text-[#383B42] flex items-center justify-center transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4.5 h-4.5" />
          </button>
        </div>

        {/* Action Bar */}
        <div className="p-4 sm:p-5 bg-[#FBFBFD] border-b border-[#E8E8ED] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs text-[#6E6E73] font-medium">
            <ShieldCheck className="w-4 h-4 text-[#f75142]" />
            <span>
              {isSuperAdmin
                ? 'Sessão do Administrador Máximo Belízio autenticada para restauro total.'
                : 'Acesso seguro: operações de restauro exigem a conta mestre Belízio.'}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleCreateSnapshot}
              disabled={isCreating}
              className="px-4 py-2 rounded-xl bg-[#f75142] hover:bg-[#f75142] disabled:opacity-50 text-white text-xs font-bold flex items-center gap-2 transition-colors cursor-pointer"
            >
              {isCreating ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
              <span>Criar Backup Agora</span>
            </button>

            <button
              type="button"
              onClick={loadBackups}
              disabled={isLoading}
              className="p-2 rounded-xl bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 transition-colors cursor-pointer"
              title="Recarregar lista"
            >
              <RotateCcw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {(isCreating || isRestoring || activeBackupTask) && (
          <div className="px-4 sm:px-5 py-3 bg-[#FBFBFD] border-b border-[#E8E8ED]">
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
            className={`p-4 border-b text-xs flex items-center gap-2 font-semibold ${
              feedback.type === 'success'
                ? 'bg-slate-50 text-slate-900 border-slate-200'
                : 'bg-rose-50 text-rose-900 border-rose-200'
            }`}
          >
            {feedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-slate-800 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
            )}
            <span>{feedback.message}</span>
          </div>
        )}

        {/* Main Content Area */}
        <div className="p-4 sm:p-6 overflow-y-auto space-y-4 flex-1">
          {/* Shortcut to dedicated Supabase Admin Page */}
          {isSupabaseAdmin && onOpenSupabasePage && (
            <div className="p-3.5 bg-slate-50 rounded-[24px] shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-[#f75142] text-white flex items-center justify-center shrink-0">
                  <Database className="w-4 h-4" />
                </div>
                <span className="text-xs font-bold text-[#232529]">Supabase</span>
              </div>
              <button
                type="button"
                onClick={onOpenSupabasePage}
                className="px-3.5 py-2 rounded-xl bg-[#f75142] hover:bg-[#f75142] text-white text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <Database className="w-3.5 h-3.5" />
                <span>Abrir página Supabase</span>
              </button>
            </div>
          )}

          {/* Restore Confirmation Drawer */}
          {selectedBackupForRestore && (
            <div className="p-5 bg-slate-50 border-2 border-[#232529] rounded-2xl space-y-3.5 animate-in slide-in-from-top-2">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-2 text-slate-900 font-bold text-sm">
                  <Lock className="w-4 h-4 text-slate-700" />
                  <span>Confirmação de Restauração em 1 Clique</span>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedBackupForRestore(null)}
                  className="text-slate-600 hover:text-slate-950 text-xs font-bold cursor-pointer"
                >
                  Cancelar
                </button>
              </div>

              <p className="text-xs text-slate-700 leading-relaxed">
                Você selecionou o ponto de restauro de{' '}
                <strong>{selectedBackupForRestore.isoDate}</strong> ({selectedBackupForRestore.label}).
                Esta ação recuperará todos os dados cadastrados (
                <strong>{selectedBackupForRestore.stats.efectividade} funcionários da efectividade</strong>,{' '}
                <strong>{selectedBackupForRestore.stats.students} alunos</strong> e{' '}
                <strong>{selectedBackupForRestore.stats.teachers} professores</strong>). Um snapshot de segurança do estado atual será criado antes da restauração.
              </p>

              <div className="pt-1 space-y-2">
                <label className="block text-[11px] font-bold text-slate-800 uppercase tracking-wider">
                  Digite o código mestre para confirmar: <span className="text-[#f75142]">SIGRE-BELIZIO-2026</span>
                </label>
                <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2">
                  <input
                    type="text"
                    value={confirmationInput}
                    onChange={(e) => setConfirmationInput(e.target.value)}
                    placeholder="Digite SIGRE-BELIZIO-2026"
                    className="w-full sm:flex-1 sm:min-w-[240px] h-10 px-3 rounded-xl border border-slate-300 bg-white text-xs font-mono font-bold text-slate-900 outline-none focus:border-[#f75142]"
                  />
                  <button
                    type="button"
                    onClick={handleConfirmRestore}
                    disabled={isRestoring || confirmationInput.trim() !== MASTER_CONFIRMATION_CODE}
                    className="w-full sm:w-auto justify-center h-10 px-5 rounded-xl bg-[#f75142] hover:bg-[#f75142] disabled:opacity-50 text-white text-xs font-bold flex items-center gap-2 cursor-pointer transition-colors"
                  >
                    {isRestoring ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RotateCcw className="w-3.5 h-3.5" />}
                    <span>Confirmar e Restaurar Agora</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* List of Backups */}
          {isLoading && backups.length === 0 ? (
            <div className="py-12 text-center text-slate-400 space-y-2">
              <Loader2 className="w-8 h-8 animate-spin mx-auto text-slate-400" />
              <p className="text-xs">A carregar registos do cofre de backups...</p>
            </div>
          ) : backups.length === 0 ? (
            <div className="py-12 text-center text-slate-500 space-y-3">
              <Archive className="w-10 h-10 text-slate-300 mx-auto" />
              <p className="text-sm font-semibold">Nenhum ponto de backup encontrado no disco.</p>
              <button
                type="button"
                onClick={handleCreateSnapshot}
                className="text-xs font-bold text-[#f75142] hover:underline"
              >
                Gerar o primeiro snapshot de segurança
              </button>
            </div>
          ) : (
            <div className="space-y-2.5">
              <div className="text-xs font-bold text-slate-500 uppercase tracking-wider px-1">
                Pontos de Restauração Disponíveis ({backups.length})
              </div>

              <div className="divide-y divide-slate-100 rounded-[24px] shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] overflow-hidden bg-white">
                {backups.map((b) => {
                  const isAuto = b.label.includes('diario') || b.label.includes('auto');
                  const isPreWipe = b.label.includes('esvaziamento') || b.label.includes('pre-wipe');

                  return (
                    <div
                      key={b.id}
                      className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-slate-50/70 transition-colors"
                    >
                      <div className="space-y-1.5 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-bold text-slate-900 text-sm">
                            {b.isoDate}
                          </span>
                          <span
                            className={`text-[10px] font-bold px-2 py-0.5 rounded-md ${
                              isPreWipe
                                ? 'bg-[#f75142] text-white border border-[#232529]'
                                : isAuto
                                ? 'bg-slate-200 text-slate-800 border border-slate-300'
                                : 'bg-slate-100 text-slate-800 border border-slate-200'
                            }`}
                          >
                            {isPreWipe
                              ? 'Snapshot Pré-Esvaziamento'
                              : isAuto
                              ? 'Backup Diário Automático'
                              : 'Snapshot Manual'}
                          </span>
                        </div>

                        {/* Counts */}
                        <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600 font-mono">
                          <span className="flex items-center gap-1">
                            <Users className="w-3.5 h-3.5 text-slate-400" />
                            <strong>{b.stats.efectividade}</strong> Efectividade
                          </span> <span className="flex items-center gap-1">
                            <GraduationCap className="w-3.5 h-3.5 text-slate-400" />
                            <strong>{b.stats.students}</strong> Alunos
                          </span> <span className="flex items-center gap-1">
                            <FileText className="w-3.5 h-3.5 text-slate-400" />
                            <strong>{b.stats.teachers}</strong> Docentes
                          </span> <span className="flex items-center gap-1">
                            <Building2 className="w-3.5 h-3.5 text-slate-400" />
                            <strong>{b.stats.schools}</strong> Escolas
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
                          className="px-3.5 py-2 rounded-xl bg-[#f75142] hover:bg-[#f75142] text-white text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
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

        {/* Footer */}
        <div className="p-4 bg-slate-50 border-t border-slate-200 flex items-center justify-between text-xs text-slate-500">
          <span>Localização do Cofre: <code className="font-mono text-[11px]">/data/backups/</code></span>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 font-bold transition-colors cursor-pointer"
          >
            Fechar
          </button>
        </div>
      </div>
    </div>
  );
};
