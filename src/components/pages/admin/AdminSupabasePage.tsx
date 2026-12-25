import React, { useState, useEffect } from 'react';
import {
  Database,
  Copy,
  Check,
  Download,
  ArrowRightLeft,
  ArrowLeft,
  Loader2,
  AlertTriangle,
  CheckCircle2,
  Lock,
  Archive,
  RefreshCw,
} from 'lucide-react';
import type { UserAccount } from '../../../types';
import { hasSupabaseCredentials, getActiveCloudBackend } from '../../../supabase';
import {
  getSupabaseSchemaSql,
  migrateAllFirestoreToSupabase,
  migrateFromFirestoreCacheToSupabase,
  exportFirestoreCacheToSqlFile,
  MigrationProgress,
  FullMigrationReport,
} from '../../../utils/supabaseMigration';
import { SUPER_ADMIN_EMAIL, MASTER_CONFIRMATION_CODE } from '../../../services/backupService';

const AUTHORIZED_SUPABASE_ADMIN_EMAILS = [
  'dmedoquessua@gmail.com',
  SUPER_ADMIN_EMAIL,
  'socienciadaeduca2018@gmail.com',
];

interface ServerSqlManifestFile {
  filename: string;
  table: string;
  title: string;
  rows: number;
  bytes: number;
  kind: string;
}

interface ServerSqlManifest {
  generatedAt: string;
  totalDomainRows: number;
  totalStatements: number;
  combinedFile: { filename: string; rows: number; bytes: number };
  files: ServerSqlManifestFile[];
}

interface AdminSupabasePageProps {
  currentUser?: UserAccount | null;
  onBackToHome: () => void;
  onOpenBackupManager?: () => void;
}

export const AdminSupabasePage: React.FC<AdminSupabasePageProps> = ({
  currentUser,
  onBackToHome,
  onOpenBackupManager,
}) => {
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [isMigrating, setIsMigrating] = useState(false);
  const [migrationMode, setMigrationMode] = useState<'server' | 'cache' | 'sql_export' | null>(null);
  const [migrationProgress, setMigrationProgress] = useState<MigrationProgress | null>(null);
  const [migrationReport, setMigrationReport] = useState<FullMigrationReport | null>(null);
  const [copiedSchema, setCopiedSchema] = useState(false);
  const [manifest, setManifest] = useState<ServerSqlManifest | null>(null);
  const [loadingManifest, setLoadingManifest] = useState(false);
  const [authCode, setAuthCode] = useState('');
  const [busyFile, setBusyFile] = useState<string | null>(null);
  const [copiedFile, setCopiedFile] = useState<string | null>(null);

  const userEmail = (currentUser?.email || '').toLowerCase().trim();
  const isAuthorizedAdmin = AUTHORIZED_SUPABASE_ADMIN_EMAILS.includes(userEmail);
  const supabaseReady = hasSupabaseCredentials();
  const activeBackend = getActiveCloudBackend();
  const isCodeValid = authCode.trim() === MASTER_CONFIRMATION_CODE;

  const loadManifest = async () => {
    setLoadingManifest(true);
    try {
      const res = await fetch('/api/backup/real-sql-manifest');
      if (!res.ok) return;
      const data = await res.json();
      if (data?.success && Array.isArray(data.files)) {
        setManifest(data);
      }
    } catch {
      // Sem backend Express disponível neste ambiente
    } finally {
      setLoadingManifest(false);
    }
  };

  useEffect(() => {
    loadManifest();
  }, []);

  const handleCopySchemaSql = async () => {
    try {
      const sql = getSupabaseSchemaSql();
      if (navigator?.clipboard?.writeText) {
        await navigator.clipboard.writeText(sql);
        setCopiedSchema(true);
        setTimeout(() => setCopiedSchema(false), 2500);
        setFeedback({
          type: 'success',
          message: 'Estrutura SQL copiada com sucesso.',
        });
      }
    } catch {
      setFeedback({
        type: 'error',
        message: 'Use o botão Baixar neste navegador.',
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
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      setFeedback({
        type: 'error',
        message: 'Falha ao gerar supabase_migration.sql.',
      });
    }
  };

  const handleMigrateToSupabase = async () => {
    if (!supabaseReady || isMigrating) return;
    setIsMigrating(true);
    setMigrationMode('server');
    setMigrationProgress(null);
    setMigrationReport(null);
    setFeedback(null);
    try {
      const report = await migrateAllFirestoreToSupabase((prog) => {
        setMigrationProgress(prog);
      });
      setMigrationReport(report);
      setFeedback({
        type: report.success ? 'success' : 'error',
        message: report.success
          ? `Migração concluída: ${report.totalMigrated} transferidos e ${report.totalConfirmed} confirmados.`
          : report.errors[0] || `Migração parcial: ${report.totalMigrated} transferidos.`,
      });
    } catch (err: any) {
      setFeedback({
        type: 'error',
        message: err?.message || 'Erro ao migrar para Supabase.',
      });
    } finally {
      setIsMigrating(false);
      setMigrationMode(null);
    }
  };

  const handleMigrateFromCacheToSupabase = async () => {
    if (!supabaseReady || isMigrating) return;
    setIsMigrating(true);
    setMigrationMode('cache');
    setMigrationProgress(null);
    setMigrationReport(null);
    setFeedback(null);
    try {
      const report = await migrateFromFirestoreCacheToSupabase((prog) => {
        setMigrationProgress(prog);
      });
      setMigrationReport(report);
      setFeedback({
        type: report.failoverActivated && report.errors.length === 0 ? 'success' : 'error',
        message: report.failoverActivated
          ? `Failover ativado com ${report.totalMigrated} registos enviados do cache local.`
          : report.errors[0] || 'Migração via cache local incompleta.',
      });
    } catch (err: any) {
      setFeedback({
        type: 'error',
        message: err?.message || 'Erro ao migrar via cache local.',
      });
    } finally {
      setIsMigrating(false);
      setMigrationMode(null);
    }
  };

  const handleExportCacheSql = async () => {
    if (isMigrating) return;
    setIsMigrating(true);
    setMigrationMode('sql_export');
    setMigrationProgress(null);
    setMigrationReport(null);
    setFeedback(null);
    try {
      const report = await exportFirestoreCacheToSqlFile(
        (prog) => setMigrationProgress(prog),
        { autoDownload: true }
      );
      setMigrationReport(report);
      setFeedback({
        type: report.errors.length === 0 ? 'success' : 'error',
        message:
          report.errors[0] ||
          `Ficheiro ${report.filename} gerado com ${report.totalMigrated} registo(s).`,
      });
    } catch (err: any) {
      setFeedback({
        type: 'error',
        message: err?.message || 'Erro ao exportar SQL do cache local.',
      });
    } finally {
      setIsMigrating(false);
      setMigrationMode(null);
    }
  };

  const fetchServerSqlText = async (targetFilename: string): Promise<string | null> => {
    if (!isAuthorizedAdmin) {
      setFeedback({
        type: 'error',
        message: 'Acesso restrito a contas administrativas autorizadas.',
      });
      return null;
    }
    if (!isCodeValid) {
      setFeedback({
        type: 'error',
        message: `Introduza o código ${MASTER_CONFIRMATION_CODE}.`,
      });
      return null;
    }
    const res = await fetch('/api/backup/export-real-sql', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-sigre-client-request': 'sigre-quessua-2026',
      },
      body: JSON.stringify({
        filename: targetFilename,
        adminEmail: currentUser?.email || '',
        confirmationCode: authCode.trim(),
      }),
    });
    if (!res.ok) {
      let errMsg = 'Falha ao obter o ficheiro SQL.';
      try {
        const errJson = await res.json();
        if (errJson?.error) errMsg = errJson.error;
      } catch {}
      setFeedback({ type: 'error', message: errMsg });
      return null;
    }
    return await res.text();
  };

  const handleCopyServerSql = async (targetFilename: string) => {
    if (busyFile) return;
    setBusyFile(targetFilename);
    setFeedback(null);
    try {
      const sqlText = await fetchServerSqlText(targetFilename);
      if (!sqlText) return;
      if (navigator?.clipboard?.writeText) {
        await navigator.clipboard.writeText(sqlText);
        setCopiedFile(targetFilename);
        setTimeout(() => setCopiedFile((prev) => (prev === targetFilename ? null : prev)), 2500);
        setFeedback({
          type: 'success',
          message: `${targetFilename} copiado. Cole no SQL Editor do Supabase e execute.`,
        });
      } else {
        setFeedback({ type: 'error', message: 'Use o botão Baixar neste navegador.' });
      }
    } catch {
      setFeedback({ type: 'error', message: 'Erro ao copiar ficheiro SQL.' });
    } finally {
      setBusyFile(null);
    }
  };

  const handleDownloadServerSql = async (targetFilename: string) => {
    if (busyFile) return;
    setBusyFile(targetFilename);
    setFeedback(null);
    try {
      const sqlText = await fetchServerSqlText(targetFilename);
      if (!sqlText) return;
      const blob = new Blob([sqlText], { type: 'application/sql;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = targetFilename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setFeedback({
        type: 'success',
        message: `${targetFilename} descarregado.`,
      });
    } catch {
      setFeedback({ type: 'error', message: 'Erro ao descarregar ficheiro SQL.' });
    } finally {
      setBusyFile(null);
    }
  };

  if (!isAuthorizedAdmin) {
    return (
      <main className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
        <div className="bg-white rounded-[24px] shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] p-6 sm:p-8 space-y-4">
          <div className="flex items-center gap-3 text-[#232529]">
            <Lock className="w-5 h-5 shrink-0" />
            <h1 className="text-lg font-bold">Acesso restrito</h1>
          </div>
          <p className="text-sm text-slate-600">
            Página reservada à administração municipal.
          </p>
          <button
            type="button"
            onClick={onBackToHome}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#f75142] text-white text-xs font-bold cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Voltar</span>
          </button>
        </div>
      </main>
    );
  }

  return (
    <main className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6 pb-24">
      {/* Cabeçalho */}
      <header className="bg-[#f75142] text-white rounded-2xl p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-11 h-11 rounded-xl bg-white/10 border border-white/15 flex items-center justify-center shrink-0">
            <Database className="w-5 h-5 text-white" />
          </div>
          <div className="min-w-0">
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight truncate">
              Supabase
            </h1>
            <p className="text-xs text-slate-300 mt-0.5 truncate">
              {activeBackend === 'supabase' ? 'Supabase ativo' : 'Firestore ativo'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {onOpenBackupManager && (
            <button
              type="button"
              onClick={onOpenBackupManager}
              className="px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-bold flex items-center gap-2 transition-colors cursor-pointer"
            >
              <Archive className="w-3.5 h-3.5" />
              <span>Backups</span>
            </button>
          )}
          <button
            type="button"
            onClick={onBackToHome}
            className="px-3.5 py-2 rounded-xl bg-white text-[#232529] hover:bg-slate-100 text-xs font-bold flex items-center gap-2 transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Painel</span>
          </button>
        </div>
      </header>

      {/* Feedback */}
      {feedback && (
        <div
          className={`p-4 rounded-2xl border text-xs font-semibold flex items-start gap-2.5 ${
            feedback.type === 'success'
              ? 'bg-slate-50 border-slate-300 text-[#232529]'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-[#232529] shrink-0 mt-0.5" />
          ) : (
            <AlertTriangle className="w-4 h-4 text-[#f75142] shrink-0 mt-0.5" />
          )}
          <span className="break-words">{feedback.message}</span>
        </div>
      )}

      {/* Bloco 1: Estrutura e Migração Automática */}
      <section className="bg-white rounded-[24px] shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
          <h2 className="text-base font-bold text-[#232529]">Estrutura e migração</h2>
          <span className="text-[11px] font-bold px-2.5 py-1 rounded-lg bg-slate-100 text-[#232529]">
            {supabaseReady ? 'Credenciais configuradas' : 'Aguardando credenciais'}
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
          <button
            type="button"
            onClick={handleCopySchemaSql}
            className="min-h-[44px] px-3 py-2.5 rounded-xl bg-white border border-slate-300 hover:bg-slate-50 text-[#232529] text-xs font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            {copiedSchema ? <Check className="w-4 h-4 shrink-0" /> : <Copy className="w-4 h-4 shrink-0" />}
            <span>{copiedSchema ? 'Copiado' : 'Copiar schema'}</span>
          </button>

          <button
            type="button"
            onClick={handleDownloadSchemaSql}
            className="min-h-[44px] px-3 py-2.5 rounded-xl bg-white border border-slate-300 hover:bg-slate-50 text-[#232529] text-xs font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            <Download className="w-4 h-4 shrink-0" />
            <span>Baixar schema</span>
          </button>

          <button
            type="button"
            onClick={handleMigrateToSupabase}
            disabled={!supabaseReady || isMigrating}
            className="min-h-[44px] px-3 py-2.5 rounded-xl bg-[#f75142] hover:bg-[#f75142] disabled:opacity-45 text-white text-xs font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            {isMigrating && migrationMode === 'server' ? (
              <Loader2 className="w-4 h-4 animate-spin shrink-0" />
            ) : (
              <ArrowRightLeft className="w-4 h-4 shrink-0" />
            )}
            <span>Migrar servidor</span>
          </button>

          <button
            type="button"
            onClick={handleMigrateFromCacheToSupabase}
            disabled={!supabaseReady || isMigrating}
            className="min-h-[44px] px-3 py-2.5 rounded-xl bg-[#f75142] hover:bg-[#f75142] disabled:opacity-45 text-white text-xs font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            {isMigrating && migrationMode === 'cache' ? (
              <Loader2 className="w-4 h-4 animate-spin shrink-0" />
            ) : (
              <Database className="w-4 h-4 shrink-0" />
            )}
            <span>Migrar cache</span>
          </button>

          <button
            type="button"
            onClick={handleExportCacheSql}
            disabled={isMigrating}
            className="min-h-[44px] px-3 py-2.5 rounded-xl bg-white border border-[#232529] hover:bg-slate-50 disabled:opacity-45 text-[#232529] text-xs font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            {isMigrating && migrationMode === 'sql_export' ? (
              <Loader2 className="w-4 h-4 animate-spin shrink-0" />
            ) : (
              <Download className="w-4 h-4 shrink-0" />
            )}
            <span>Exportar cache SQL</span>
          </button>
        </div>

        {isMigrating && migrationProgress && (
          <div className="space-y-2 pt-3 border-t border-slate-100">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-semibold text-slate-700">
              <span>{migrationProgress.collection}</span>
              <span>
                {Math.round(
                  (migrationProgress.completedCollections / Math.max(1, migrationProgress.totalCollections)) * 100
                )}
                %
              </span>
            </div>
            <div className="w-full h-2 bg-slate-200 rounded-full overflow-hidden">
              <div
                className={`h-full transition-all duration-200 ${
                  migrationMode === 'cache' ? 'bg-[#f75142]' : 'bg-[#f75142]'
                }`}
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
          <div className="pt-3 border-t border-slate-100 space-y-3">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <div className="p-3 bg-slate-50 rounded-[20px] shadow-[0_6px_20px_-14px_rgba(35,37,41,0.14)] ring-1 ring-[#232529]/[0.04]">
                <div className="text-[11px] font-bold text-slate-500">Lidos</div>
                <div className="text-lg font-bold text-[#232529]">{migrationReport.totalFirestoreRead}</div>
              </div>
              <div className="p-3 bg-slate-50 rounded-[20px] shadow-[0_6px_20px_-14px_rgba(35,37,41,0.14)] ring-1 ring-[#232529]/[0.04]">
                <div className="text-[11px] font-bold text-slate-500">Enviados</div>
                <div className="text-lg font-bold text-[#232529]">{migrationReport.totalMigrated}</div>
              </div>
              <div className="p-3 bg-slate-50 rounded-[20px] shadow-[0_6px_20px_-14px_rgba(35,37,41,0.14)] ring-1 ring-[#232529]/[0.04]">
                <div className="text-[11px] font-bold text-slate-500">Confirmados</div>
                <div className="text-lg font-bold text-[#232529]">{migrationReport.totalConfirmed}</div>
              </div>
              <div className="p-3 bg-slate-50 rounded-[20px] shadow-[0_6px_20px_-14px_rgba(35,37,41,0.14)] ring-1 ring-[#232529]/[0.04]">
                <div className="text-[11px] font-bold text-slate-500">Erros</div>
                <div className={`text-lg font-bold ${migrationReport.errors.length > 0 ? 'text-[#f75142]' : 'text-[#232529]'}`}>
                  {migrationReport.errors.length}
                </div>
              </div>
            </div>

            <div className="border border-slate-200 rounded-xl overflow-hidden">
              <div className="max-h-72 overflow-y-auto overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="bg-slate-100 text-slate-600 font-bold sticky top-0">
                    <tr>
                      <th className="py-2.5 px-3">Tabela</th>
                      <th className="py-2.5 px-2 text-right">Origem</th>
                      <th className="py-2.5 px-2 text-right">Enviados</th>
                      <th className="py-2.5 px-2 text-right">Confirmados</th>
                      <th className="py-2.5 px-3 text-right">Estado</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {migrationReport.collections.map((row) => (
                      <tr key={row.table} className="hover:bg-slate-50">
                        <td className="py-2 px-3 font-medium text-[#232529] whitespace-nowrap">{row.table}</td>
                        <td className="py-2 px-2 text-right text-slate-600">{row.firestoreCount}</td>
                        <td className="py-2 px-2 text-right font-semibold text-[#232529]">{row.transferredCount}</td>
                        <td className="py-2 px-2 text-right font-semibold text-[#232529]">
                          {row.supabaseConfirmedCount === null ? '' : row.supabaseConfirmedCount}
                        </td>
                        <td className="py-2 px-3 text-right font-bold">
                          <span className={row.status === 'error' || row.status === 'partial' ? 'text-[#f75142]' : 'text-[#232529]'}>
                            {row.status === 'ok' ? 'OK' : row.status === 'empty' ? 'Vazio' : row.status === 'partial' ? 'Parcial' : 'Erro'}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Bloco 2: SQL Real do Servidor em 24 Partes */}
      <section className="bg-white rounded-[24px] shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
          <div className="flex items-center gap-2 min-w-0">
            <Lock className="w-4 h-4 text-[#232529] shrink-0" />
            <h2 className="text-base font-bold text-[#232529] truncate">
              SQL real do servidor
            </h2>
          </div>

          <div className="flex items-center gap-2">
            {manifest && (
              <span className="text-[11px] font-bold px-2.5 py-1 rounded-lg bg-slate-100 text-[#232529]">
                {manifest.totalDomainRows} registos em {manifest.files.length} partes
              </span>
            )}
            <button
              type="button"
              onClick={loadManifest}
              disabled={loadingManifest}
              aria-label="Actualizar lista"
              className="w-8 h-8 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 flex items-center justify-center cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-[#232529] ${loadingManifest ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {/* Autorização + Baixar completo */}
        <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
          <input
            type="password"
            value={authCode}
            onChange={(e) => setAuthCode(e.target.value)}
            placeholder="Código de autorização"
            className="w-full sm:flex-1 h-11 px-3.5 rounded-xl border border-slate-300 bg-slate-50 focus:bg-white text-xs font-mono font-bold text-[#232529] outline-none focus:border-[#f75142]"
          />
          {manifest && (
            <button
              type="button"
              onClick={() => handleDownloadServerSql('supabase_dados_reais_completo.sql')}
              disabled={!isCodeValid || Boolean(busyFile)}
              className="w-full sm:w-auto justify-center h-11 px-5 rounded-xl bg-[#f75142] hover:bg-[#f75142] disabled:opacity-45 text-white text-xs font-bold flex items-center gap-2 transition-colors cursor-pointer shrink-0"
            >
              {busyFile === 'supabase_dados_reais_completo.sql' ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Download className="w-4 h-4" />
              )}
              <span>Baixar completo ({Math.max(1, Math.round(manifest.combinedFile.bytes / 1024))} KB)</span>
            </button>
          )}
        </div>

        {/* Lista de partes */}
        {loadingManifest && !manifest ? (
          <div className="py-10 flex items-center justify-center gap-2 text-xs font-semibold text-slate-500">
            <Loader2 className="w-4 h-4 animate-spin" />
            <span>A carregar partes</span>
          </div>
        ) : !manifest ? (
          <div className="py-8 text-center text-xs text-slate-500">
            Lista de partes indisponível neste ambiente.
          </div>
        ) : (
          <div className="border border-slate-200 rounded-xl overflow-hidden divide-y divide-slate-100">
            {manifest.files.map((f, index) => (
              <div
                key={f.filename}
                className="p-3 sm:px-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 hover:bg-slate-50"
              >
                <div className="min-w-0 flex-1 flex items-start sm:items-center gap-3">
                  <span className="w-7 h-7 rounded-lg bg-slate-100 text-[#232529] text-[11px] font-bold flex items-center justify-center shrink-0 tabular-nums">
                    {index + 1}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="font-mono text-xs font-bold text-[#232529] break-all">
                      {f.filename}
                    </div>
                    <div className="text-[11px] text-slate-500 flex flex-wrap items-center gap-x-3 gap-y-0.5 mt-0.5">
                      <span>{f.title}</span>
                      <span>{f.rows > 0 ? `${f.rows} registos` : 'Estrutura'}</span>
                      <span>{Math.max(1, Math.round(f.bytes / 1024))} KB</span>
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0 pl-10 sm:pl-0">
                  <button
                    type="button"
                    onClick={() => handleCopyServerSql(f.filename)}
                    disabled={!isCodeValid || Boolean(busyFile)}
                    className="flex-1 sm:flex-initial justify-center h-9 px-3 rounded-lg border border-[#232529] bg-white hover:bg-slate-100 disabled:opacity-40 text-[#232529] text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                  >
                    {copiedFile === f.filename ? (
                      <Check className="w-3.5 h-3.5 shrink-0" />
                    ) : (
                      <Copy className="w-3.5 h-3.5 shrink-0" />
                    )}
                    <span>{copiedFile === f.filename ? 'Copiado' : 'Copiar'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleDownloadServerSql(f.filename)}
                    disabled={!isCodeValid || Boolean(busyFile)}
                    className="flex-1 sm:flex-initial justify-center h-9 px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 disabled:opacity-40 text-[#232529] text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                  >
                    {busyFile === f.filename ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                    ) : (
                      <Download className="w-3.5 h-3.5 shrink-0" />
                    )}
                    <span>Baixar</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </main>
  );
};
