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
  Database,
  Copy,
  ArrowRightLeft,
  Check
} from 'lucide-react';
import {
  fetchBackupsList,
  createManualBackup,
  restoreDatabaseFromBackup,
  BackupItem,
  SUPER_ADMIN_EMAIL,
  MASTER_CONFIRMATION_CODE
} from '../../services/backupService';
import {
  hasSupabaseCredentials,
  getActiveCloudBackend,
} from '../../supabase';
import {
  getSupabaseSchemaSql,
  migrateAllFirestoreToSupabase,
  MigrationProgress,
  FullMigrationReport,
} from '../../utils/supabaseMigration';
import type { UserAccount } from '../../types';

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
  const [isMigrating, setIsMigrating] = useState(false);
  const [migrationProgress, setMigrationProgress] = useState<MigrationProgress | null>(null);
  const [migrationReport, setMigrationReport] = useState<FullMigrationReport | null>(null);
  const [copiedSchema, setCopiedSchema] = useState(false);

  const isSuperAdmin = currentUser?.email?.toLowerCase().trim() === SUPER_ADMIN_EMAIL;
  const supabaseReady = hasSupabaseCredentials();
  const activeBackend = getActiveCloudBackend();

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

  const handleCopySchemaSql = async () => {
    try {
      const sql = getSupabaseSchemaSql();
      if (navigator?.clipboard?.writeText) {
        await navigator.clipboard.writeText(sql);
        setCopiedSchema(true);
        setTimeout(() => setCopiedSchema(false), 2500);
        setFeedback({
          type: 'success',
          message: 'Script SQL copiado. Cole e execute no SQL Editor do seu projecto Supabase.',
        });
      }
    } catch {
      setFeedback({
        type: 'error',
        message: 'Não foi possível copiar automaticamente. Utilize o botão de descarga (.sql).',
      });
    }
  };

  const handleDownloadSchemaSql = () => {
    try {
      const sql = getSupabaseSchemaSql();
      const blob = new Blob([sql], { type: 'application/sql;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'supabase_migration.sql';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch {
      setFeedback({
        type: 'error',
        message: 'Falha ao gerar o ficheiro supabase_migration.sql.',
      });
    }
  };

  const handleMigrateToSupabase = async () => {
    if (!supabaseReady || isMigrating) return;
    setIsMigrating(true);
    setMigrationProgress(null);
    setMigrationReport(null);
    setFeedback(null);
    try {
      const report = await migrateAllFirestoreToSupabase((prog) => {
        setMigrationProgress(prog);
      });
      setMigrationReport(report);
      if (report.success) {
        setFeedback({
          type: 'success',
          message: `Migração concluída: ${report.totalMigrated} registos transferidos e ${report.totalConfirmed} confirmados no Supabase.`,
        });
      } else {
        setFeedback({
          type: 'error',
          message:
            report.errors[0] ||
            `Migração parcial: ${report.totalMigrated} transferidos, ${report.errors.length} aviso(s).`,
        });
      }
    } catch (err: any) {
      setFeedback({
        type: 'error',
        message: err?.message || 'Erro ao executar migração para Supabase.',
      });
    } finally {
      setIsMigrating(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2.5 sm:p-4 bg-slate-950/60 backdrop-blur-xs animate-in fade-in duration-150">
      <div
        role="dialog"
        aria-modal="true"
        className="w-full max-w-4xl bg-white rounded-3xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[92dvh] animate-in zoom-in-95 duration-200"
      >
        {/* Header */}
        <div className="p-4 sm:p-6 bg-[#002133] text-white flex items-start sm:items-center justify-between gap-3 border-b border-slate-800">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-white/10 text-white flex items-center justify-center border border-white/15">
              <Archive className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base sm:text-lg font-bold tracking-tight text-white">
                  Cofre de Backups & Integridade de Dados
                </h2>
                <span className="text-[10px] font-mono uppercase bg-white/15 text-white border border-white/20 px-2 py-0.5 rounded-md font-bold">
                  Persistência Rígida
                </span>
              </div>
              <p className="text-xs text-slate-300 mt-0.5">
                Backups automáticos diários e restauração de 1 clique restrita ao Administrador Máximo Belízio.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-xl bg-white/10 hover:bg-white/20 text-slate-300 hover:text-white flex items-center justify-center transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Action Bar */}
        <div className="p-4 sm:p-5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs text-slate-600 font-medium">
            <ShieldCheck className="w-4 h-4 text-slate-700" />
            <span>
              {isSuperAdmin
                ? 'Sessão do Super Admin Belízio autenticada para restauração total.'
                : 'Acesso seguro: operações de restauração exigem a conta mestre Belízio.'}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleCreateSnapshot}
              disabled={isCreating}
              className="px-4 py-2 rounded-xl bg-[#f75142] hover:bg-[#e04436] disabled:opacity-50 text-white text-xs font-bold flex items-center gap-2 transition-colors cursor-pointer"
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
          {/* Supabase Migration & Schema Panel */}
          <div className="p-4 bg-slate-50 border border-slate-200 rounded-2xl space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-[#002133] text-white flex items-center justify-center shrink-0">
                  <Database className="w-4 h-4" />
                </div>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-bold text-slate-900">Base de Dados Supabase (PostgreSQL)</span>
                    <span
                      className={`text-[10px] font-bold px-2 py-0.5 rounded-md border ${
                        activeBackend === 'supabase'
                          ? 'bg-slate-50 text-[#002133] border-slate-200'
                          : 'bg-slate-50 text-[#002133] border-slate-200'
                      }`}
                    >
                      {activeBackend === 'supabase'
                        ? 'Supabase PostgreSQL Ativo'
                        : 'Cloud Firestore — Aguardando projecto Supabase'}
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleCopySchemaSql}
                  className="px-3 py-1.5 rounded-xl bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  {copiedSchema ? <Check className="w-3.5 h-3.5 text-[#002133]" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedSchema ? 'Copiado' : 'Copiar schema.sql'}</span>
                </button>

                <button
                  type="button"
                  onClick={handleDownloadSchemaSql}
                  className="px-3 py-1.5 rounded-xl bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Descarregar schema.sql</span>
                </button>

                <button
                  type="button"
                  onClick={handleMigrateToSupabase}
                  disabled={!supabaseReady || isMigrating}
                  className="px-3.5 py-1.5 rounded-xl bg-[#002133] hover:bg-[#00314d] disabled:opacity-45 text-white text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
                  title={supabaseReady ? 'Transferir registos para PostgreSQL' : 'Configure VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY'}
                >
                  {isMigrating ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ArrowRightLeft className="w-3.5 h-3.5" />}
                  <span>{isMigrating ? 'A migrar...' : 'Migrar Firestore → Supabase'}</span>
                </button>
              </div>
            </div>

            {isMigrating && migrationProgress && (
              <div className="space-y-1.5 pt-2 border-t border-slate-200">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-semibold text-slate-700">
                  <span>
                    Coleção: <strong className="text-[#002133]">{migrationProgress.collection}</strong>{' '}
                    {migrationProgress.phase === 'reading'
                      ? '(a ler servidor Firestore)'
                      : migrationProgress.phase === 'uploading'
                      ? `(lote ${migrationProgress.batchesDone}/${Math.max(1, migrationProgress.totalBatches)})`
                      : '(concluído)'}
                  </span>
                  <span>
                    {Math.round(
                      (migrationProgress.completedCollections / Math.max(1, migrationProgress.totalCollections)) * 100
                    )}
                    % ({migrationProgress.completedCollections}/{migrationProgress.totalCollections})
                  </span>
                </div>
                <div className="w-full h-1.5 bg-slate-200 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-[#002133] transition-all duration-200"
                    style={{
                      width: `${Math.round(
                        (migrationProgress.completedCollections / Math.max(1, migrationProgress.totalCollections)) * 100
                      )}%`,
                    }}
                  />
                </div>
              </div>
            )}

            {migrationReport && (
              <div className="pt-3 border-t border-slate-200 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-xs font-bold text-[#002133]">
                    Relatório de Migração
                  </h3>
                  <span className="text-[11px] font-semibold text-slate-600">
                    {(migrationReport.durationMs / 1000).toFixed(1)}s
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <div className="p-2.5 bg-white border border-slate-200 rounded-xl">
                    <div className="text-[10px] font-bold uppercase text-slate-500">Firestore</div>
                    <div className="text-base font-bold text-[#002133]">{migrationReport.totalFirestoreRead}</div>
                  </div>
                  <div className="p-2.5 bg-white border border-slate-200 rounded-xl">
                    <div className="text-[10px] font-bold uppercase text-slate-500">Transferidos</div>
                    <div className="text-base font-bold text-[#002133]">{migrationReport.totalMigrated}</div>
                  </div>
                  <div className="p-2.5 bg-white border border-slate-200 rounded-xl">
                    <div className="text-[10px] font-bold uppercase text-slate-500">Confirmados</div>
                    <div className="text-base font-bold text-[#002133]">{migrationReport.totalConfirmed}</div>
                  </div>
                  <div className="p-2.5 bg-white border border-slate-200 rounded-xl">
                    <div className="text-[10px] font-bold uppercase text-slate-500">Erros</div>
                    <div className={`text-base font-bold ${migrationReport.errors.length > 0 ? 'text-[#f75142]' : 'text-[#002133]'}`}>
                      {migrationReport.errors.length}
                    </div>
                  </div>
                </div>

                <div className="border border-slate-200 rounded-xl bg-white overflow-hidden">
                  <div className="max-h-64 overflow-y-auto overflow-x-auto">
                    <table className="w-full text-left border-collapse text-[11px]">
                      <thead className="bg-slate-100 text-slate-600 font-bold sticky top-0">
                        <tr>
                          <th className="py-2 px-3">Coleção / Tabela</th>
                          <th className="py-2 px-2 text-right">Firestore</th>
                          <th className="py-2 px-2 text-right">Enviados</th>
                          <th className="py-2 px-2 text-right">Confirmados</th>
                          <th className="py-2 px-3 text-right">Estado</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {migrationReport.collections.map((row) => (
                          <tr key={row.table} className="hover:bg-slate-50">
                            <td className="py-1.5 px-3 font-medium text-slate-900">
                              <div className="truncate max-w-[180px] sm:max-w-none">{row.table}</div>
                              {row.error && (
                                <div className="text-[10px] text-[#f75142] truncate max-w-[220px]">
                                  {row.error}
                                </div>
                              )}
                            </td>
                            <td className="py-1.5 px-2 text-right text-slate-700">{row.firestoreCount}</td>
                            <td className="py-1.5 px-2 text-right font-semibold text-[#002133]">{row.transferredCount}</td>
                            <td className="py-1.5 px-2 text-right font-semibold text-[#002133]">
                              {row.supabaseConfirmedCount === null ? '—' : row.supabaseConfirmedCount}
                            </td>
                            <td className="py-1.5 px-3 text-right font-bold">
                              {row.status === 'ok' && <span className="text-[#002133]">OK</span>}
                              {row.status === 'empty' && <span className="text-slate-400">Vazio</span>}
                              {row.status === 'partial' && <span className="text-[#f75142]">Parcial</span>}
                              {row.status === 'error' && <span className="text-[#f75142]">Erro</span>}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Restore Confirmation Drawer */}
          {selectedBackupForRestore && (
            <div className="p-5 bg-slate-50 border-2 border-[#002133] rounded-2xl space-y-3.5 animate-in slide-in-from-top-2">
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
                    className="w-full sm:flex-1 sm:min-w-[240px] h-10 px-3 rounded-xl border border-slate-300 bg-white text-xs font-mono font-bold text-slate-900 outline-none focus:border-[#002133]"
                  />
                  <button
                    type="button"
                    onClick={handleConfirmRestore}
                    disabled={isRestoring || confirmationInput.trim() !== MASTER_CONFIRMATION_CODE}
                    className="w-full sm:w-auto justify-center h-10 px-5 rounded-xl bg-[#f75142] hover:bg-[#e04436] disabled:opacity-50 text-white text-xs font-bold flex items-center gap-2 cursor-pointer transition-colors"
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

              <div className="divide-y divide-slate-100 border border-slate-200 rounded-2xl overflow-hidden bg-white">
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
                                ? 'bg-[#002133] text-white border border-[#002133]'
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
                          </span>
                          <span>•</span>
                          <span className="flex items-center gap-1">
                            <GraduationCap className="w-3.5 h-3.5 text-slate-400" />
                            <strong>{b.stats.students}</strong> Alunos
                          </span>
                          <span>•</span>
                          <span className="flex items-center gap-1">
                            <FileText className="w-3.5 h-3.5 text-slate-400" />
                            <strong>{b.stats.teachers}</strong> Docentes
                          </span>
                          <span>•</span>
                          <span className="flex items-center gap-1">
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
                          className="px-3.5 py-2 rounded-xl bg-[#002133] hover:bg-[#00314d] text-white text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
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
