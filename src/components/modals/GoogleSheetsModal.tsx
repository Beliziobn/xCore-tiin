import React, { useState, useEffect } from 'react';
import { FileSpreadsheet, ExternalLink, CheckCircle2, RefreshCw, LogOut, Layers, Users, GraduationCap, Copy, Check, Eye, AlertCircle, History, ShieldCheck } from 'lucide-react';
import { ModalShell, SoftTabs, StatusPill } from '../ui/SigrePrimitives';
import { GoogleSignInButton } from '../common/GoogleSignInButton';
import { GoogleSheetsConfirmModal } from './GoogleSheetsConfirmModal';
import {
  initAuth,
  googleSignIn,
  logoutGoogle,
  getAccessToken,
  getGoogleUser
} from '../../utils/googleAuth';
import {
  createGoogleSpreadsheet,
  updateExistingSpreadsheet,
  fetchSpreadsheetMetadata,
  fetchSheetValues,
  buildFullSystemSheetDefinitions,
  buildStudentsSheetDefinition,
  buildTeachersSheetDefinition,
  buildOfficialSigeSheetDefinitions,
  getSavedSpreadsheets,
  SavedSpreadsheetRecord,
  GoogleSpreadsheetResult
} from '../../services/googleSheetsService';
import type { AdminSchool, AdminTeacher, AdminDirector, AdminStudent } from '../../types';
import { getUnifiedSystemDataset } from '../../utils/excelExport';
import { isSubdirectorOrNonTeachingRole } from '../../utils/teacherStorage';

interface GoogleSheetsModalProps {
  isOpen: boolean;
  onClose: () => void;
  schools?: AdminSchool[];
  teachers?: AdminTeacher[];
  directors?: AdminDirector[];
  students?: AdminStudent[];
  initialMode?: 'export' | 'sync' | 'preview';
  prefilledTitle?: string;
}

export const GoogleSheetsModal: React.FC<GoogleSheetsModalProps> = ({
  isOpen,
  onClose,
  schools,
  teachers,
  directors,
  students,
  initialMode = 'export',
  prefilledTitle,
}) => {
  const [activeTab, setActiveTab] = useState<'export' | 'sync' | 'preview' | 'history'>(initialMode);
  const [googleUser, setGoogleUser] = useState<any>(null);
  const [isConnected, setIsConnected] = useState(false);
  const [isAuthLoading, setIsAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  // Export options
  const [exportScope, setExportScope] = useState<'sige_official' | 'all' | 'students' | 'teachers'>('sige_official');
  const [spreadsheetTitle, setSpreadsheetTitle] = useState(
    prefilledTitle || `SIGE 2026/2027 - Estatística Oficial de Quêssua (${new Date().toLocaleDateString('pt-PT')})`
  );
  const [isExporting, setIsExporting] = useState(false);
  const [exportResult, setExportResult] = useState<GoogleSpreadsheetResult | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);

  // Sync / Overwrite options
  const [targetSpreadsheetId, setTargetSpreadsheetId] = useState('');
  const [syncHistory, setSyncHistory] = useState<SavedSpreadsheetRecord[]>([]);
  const [isSyncConfirmOpen, setIsSyncConfirmOpen] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncSuccessMsg, setSyncSuccessMsg] = useState<string | null>(null);

  // Preview options
  const [previewId, setPreviewId] = useState('');
  const [isLoadingPreview, setIsLoadingPreview] = useState(false);
  const [previewMetadata, setPreviewMetadata] = useState<any>(null);
  const [previewSelectedSheet, setPreviewSelectedSheet] = useState<string>('');
  const [previewValues, setPreviewValues] = useState<{ headers: string[]; rows: string[][] } | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);

  // Check auth state on mount
  useEffect(() => {
    if (!isOpen) return;

    setSyncHistory(getSavedSpreadsheets());

    const unsubscribe = initAuth(
      (user, token) => {
        setGoogleUser(user);
        setIsConnected(!!token);
        setIsAuthLoading(false);
      },
      () => {
        setGoogleUser(null);
        setIsConnected(false);
        setIsAuthLoading(false);
      }
    );

    // Initial check for cached state
    getAccessToken().then((token) => {
      const user = getGoogleUser();
      if (token && user) {
        setGoogleUser(user);
        setIsConnected(true);
      }
    });

    return () => {
      unsubscribe();
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const dataset = getUnifiedSystemDataset({ schools, teachers, directors, students });

  const totalTeachers = dataset.teachers.filter((t) => !isSubdirectorOrNonTeachingRole(t)).length;
  const totalDirectors = dataset.directors.length;
  const totalStudents = dataset.students.length;
  const totalSchools = dataset.schools.length;
  const totalRecords = totalTeachers + totalDirectors + totalStudents + totalSchools;

  const handleConnectGoogle = async () => {
    try {
      setIsAuthLoading(true);
      setAuthError(null);
      const res = await googleSignIn({ requireWorkspaceScopes: true });
      if (res && res.user) {
        setGoogleUser(res.user);
        setIsConnected(true);
      }
    } catch (err: any) {
      const isCancellation =
        err?.code === 'auth/popup-closed-by-user' ||
        err?.code === 'auth/cancelled-popup-request' ||
        (typeof err?.message === 'string' && err.message.includes('auth/popup-closed-by-user'));

      if (isCancellation) return;

      console.warn('Google Sign-in não concluído:', err?.message || err);
      setAuthError(err.message || 'Não foi possível autorizar o acesso ao Google Sheets.');
    } finally {
      setIsAuthLoading(false);
    }
  };

  const handleDisconnect = async () => {
    try {
      await logoutGoogle();
      setGoogleUser(null);
      setIsConnected(false);
      setExportResult(null);
    } catch (err) {
      console.warn('Aviso ao desconectar Google:', err);
    }
  };

  const handleExecuteExport = async () => {
    if (!isConnected) {
      await handleConnectGoogle();
      return;
    }

    try {
      setIsExporting(true);
      setAuthError(null);

      let sheetDefs;
      if (exportScope === 'sige_official') {
        sheetDefs = buildOfficialSigeSheetDefinitions(dataset);
      } else if (exportScope === 'students') {
        sheetDefs = buildStudentsSheetDefinition(dataset.students);
      } else if (exportScope === 'teachers') {
        sheetDefs = buildTeachersSheetDefinition(dataset.teachers);
      } else {
        sheetDefs = buildFullSystemSheetDefinitions(dataset);
      }

      const result = await createGoogleSpreadsheet(spreadsheetTitle, sheetDefs);
      setExportResult(result);
      setSyncHistory(getSavedSpreadsheets());
    } catch (err: any) {
      console.error('Erro ao exportar folha Google:', err);
      setAuthError(err.message || 'Ocorreu um erro ao exportar os dados para o Google Folhas de Cálculo.');
    } finally {
      setIsExporting(false);
    }
  };

  const handleCopyLink = (url: string) => {
    navigator.clipboard.writeText(url);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2000);
  };

  const handleInitiateSync = () => {
    if (!targetSpreadsheetId.trim()) {
      setAuthError('Por favor, indique o ID ou a ligação da folha de cálculo Google para sincronizar.');
      return;
    }
    setAuthError(null);
    setIsSyncConfirmOpen(true);
  };

  const handleConfirmSync = async () => {
    setIsSyncConfirmOpen(false);
    setIsSyncing(true);
    setSyncSuccessMsg(null);
    setAuthError(null);

    try {
      let cleanId = targetSpreadsheetId.trim();
      if (cleanId.includes('/spreadsheets/d/')) {
        const match = cleanId.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
        if (match && match[1]) {
          cleanId = match[1];
        }
      }

      const sheetDefs = buildFullSystemSheetDefinitions(dataset);
      const res = await updateExistingSpreadsheet(cleanId, sheetDefs);
      setSyncSuccessMsg(`Folha de cálculo actualizada com sucesso. Foram sincronizadas ${res.updatedRows} linhas.`);
    } catch (err: any) {
      console.error('Erro na sincronização:', err);
      setAuthError(err.message || 'Erro ao sincronizar com a folha de cálculo indicada.');
    } finally {
      setIsSyncing(false);
    }
  };

  const handleLoadPreview = async (idToPreview?: string) => {
    const rawId = idToPreview || previewId;
    if (!rawId.trim()) return;

    let cleanId = rawId.trim();
    if (cleanId.includes('/spreadsheets/d/')) {
      const match = cleanId.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
      if (match && match[1]) {
        cleanId = match[1];
      }
    }

    try {
      setIsLoadingPreview(true);
      setPreviewError(null);
      setPreviewMetadata(null);
      setPreviewValues(null);

      const meta = await fetchSpreadsheetMetadata(cleanId);
      setPreviewMetadata(meta);

      if (meta.sheets.length > 0) {
        const firstSheet = meta.sheets[0].title;
        setPreviewSelectedSheet(firstSheet);
        const values = await fetchSheetValues(cleanId, firstSheet, 'A1:Z30');
        setPreviewValues(values);
      }
    } catch (err: any) {
      console.error('Erro ao ler visualização da planilha:', err);
      setPreviewError(err.message || 'Não foi possível carregar a pré-visualização.');
    } finally {
      setIsLoadingPreview(false);
    }
  };

  const handleSelectPreviewSheet = async (sheetTitle: string) => {
    if (!previewMetadata) return;
    try {
      setPreviewSelectedSheet(sheetTitle);
      const values = await fetchSheetValues(previewMetadata.id, sheetTitle, 'A1:Z30');
      setPreviewValues(values);
    } catch (err: any) {
      console.error('Erro ao ler aba:', err);
    }
  };

  return (
    <>
      <ModalShell
        isOpen={isOpen}
        onClose={onClose}
        title="Google Folhas de Cálculo"
        subtitle="Exportação directa, sincronização e leitura em tempo real na sua conta Google Drive."
        icon="table_view"
        size="lg"
        headerRight={<StatusPill tone="neutral">Nuvem Google</StatusPill>}
        bodyClassName="flex-1 overflow-hidden flex flex-col bg-[#F2F2F7]"
        footer={
          <div className="w-full flex flex-col sm:flex-row items-center justify-between gap-3 text-[13px] text-[#383B42]">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-[#232529] shrink-0" />
              <span>
                Total de Registos Disponíveis na Rede:{' '}
                <strong className="text-[#232529] font-semibold tabular-nums">{totalRecords}</strong>
              </span>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="w-full sm:w-auto h-10 px-5 rounded-full bg-[#F2F2F7] hover:bg-[#E8E8ED] text-[#232529] font-semibold text-[13px] transition-colors cursor-pointer"
            >
              Fechar Janela
            </button>
          </div>
        }
      >
        {/* Barra de Estado Google & Navegação */}
        <div className="px-6 py-3.5 bg-white border-b border-[#E8E8ED] flex flex-col gap-3 shrink-0">
          <div className="flex flex-wrap items-center justify-between gap-3 text-[12.5px]">
            <div className="flex items-center gap-2">
              <span className="font-medium text-[#6E6E73]">Conta Google:</span>
              {isConnected && googleUser ? (
                <div className="flex items-center gap-2 px-3 py-1 bg-[#FBFBFD] ring-1 ring-[#E8E8ED] rounded-full text-[#232529] font-medium">
                  {googleUser.photoURL ? (
                    <img
                      src={googleUser.photoURL}
                      alt="Avatar"
                      className="w-4 h-4 rounded-full"
                      referrerPolicy="no-referrer"
                    />
                  ) : (
                    <span className="w-2 h-2 rounded-full bg-[#f75142]" />
                  )}
                  <span className="text-[12.5px] font-semibold">{googleUser.displayName || googleUser.email}</span>
                  <StatusPill tone="coral">Ligada</StatusPill>
                </div>
              ) : (
                <span className="text-[#6E6E73] text-[12.5px]">Não ligada</span>
              )}
            </div>

            <div>
              {isConnected ? (
                <button
                  type="button"
                  onClick={handleDisconnect}
                  className="text-[12.5px] font-semibold text-[#6E6E73] hover:text-[#f75142] flex items-center gap-1.5 cursor-pointer transition-colors h-8 px-3 rounded-full hover:bg-[#f75142]/10"
                  title="Terminar sessão Google"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Desligar</span>
                </button>
              ) : (
                <GoogleSignInButton
                  onClick={handleConnectGoogle}
                  isLoading={isAuthLoading}
                  label="Ligar Google"
                />
              )}
            </div>
          </div>

          <div className="overflow-x-auto">
            <SoftTabs
              activeId={activeTab}
              onChange={(id) => setActiveTab(id as 'export' | 'sync' | 'preview' | 'history')}
              items={[
                { id: 'export', label: 'Criar e Exportar' },
                { id: 'sync', label: 'Sincronizar Existente' },
                { id: 'preview', label: 'Visualizar Folha' },
                {
                  id: 'history',
                  label: 'Histórico',
                  badge: syncHistory.length > 0 ? syncHistory.length : undefined,
                },
              ]}
            />
          </div>
        </div>

        {/* Área Principal do Conteúdo */}
        <div className="flex-1 overflow-y-auto p-6 sm:p-7 space-y-5">
          {authError && (
            <div
              role="alert"
              className="p-4 bg-[#f75142]/10 rounded-[20px] text-[#f75142] text-[13px] flex items-start gap-3"
            >
              <AlertCircle className="w-4 h-4 text-[#f75142] shrink-0 mt-0.5" />
              <div>
                <span className="font-semibold">Atenção:</span> {authError}
              </div>
            </div>
          )}

          {/* TAB 1: CRIAR & EXPORTAR */}
          {activeTab === 'export' && (
            <div className="space-y-5">
              {!isConnected && (
                <div className="p-5 rounded-[20px] bg-white shadow-[0_6px_20px_-14px_rgba(35,37,41,0.12)] ring-1 ring-[#E8E8ED] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                  <div className="space-y-0.5">
                    <h4 className="text-[13.5px] font-semibold text-[#232529]">
                      Ligue a sua conta Google para gravar directamente no Google Drive
                    </h4>
                    <p className="text-[12px] text-[#6E6E73] leading-relaxed">
                      Ao autorizar, a folha de cálculo será criada no seu Google Drive com todas as abas e cabeçalhos formatados.
                    </p>
                  </div>
                  <GoogleSignInButton
                    onClick={handleConnectGoogle}
                    isLoading={isAuthLoading}
                    label="Autorizar Google"
                  />
                </div>
              )}

              {exportResult ? (
                <div className="p-6 rounded-[28px] bg-white shadow-[0_8px_24px_-14px_rgba(35,37,41,0.12)] ring-1 ring-[#E8E8ED] space-y-4">
                  <div className="flex items-start gap-3 text-[#232529]">
                    <div className="w-10 h-10 rounded-full bg-[#F2F2F7] text-[#232529] flex items-center justify-center shrink-0">
                      <CheckCircle2 className="w-5 h-5" />
                    </div>
                    <div>
                      <h3 className="text-[15.5px] font-semibold text-[#232529]">
                        Folha de cálculo criada com sucesso no Google Drive
                      </h3>
                      <p className="text-[13px] text-[#6E6E73] mt-0.5">
                        Documento: <strong className="text-[#232529]">{exportResult.title}</strong> ({exportResult.sheetsCount} abas, {exportResult.totalRows} linhas estruturadas)
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5 pt-3 border-t border-[#E8E8ED]">
                    <a
                      href={exportResult.spreadsheetUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="h-10 px-5 bg-[#f75142] hover:brightness-95 text-white text-[13px] font-semibold rounded-full flex items-center gap-2 transition-all cursor-pointer no-underline"
                    >
                      <ExternalLink className="w-4 h-4" />
                      <span>Abrir no Google Folhas de Cálculo</span>
                    </a>
                    <button
                      type="button"
                      onClick={() => handleCopyLink(exportResult.spreadsheetUrl)}
                      className="h-10 px-4 bg-[#F2F2F7] hover:bg-[#E8E8ED] text-[#232529] text-[13px] font-medium rounded-full transition-all flex items-center gap-1.5 cursor-pointer"
                    >
                      {copiedLink ? <Check className="w-4 h-4 text-[#232529]" /> : <Copy className="w-4 h-4" />}
                      <span>{copiedLink ? 'Ligação copiada' : 'Copiar Ligação'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setExportResult(null)}
                      className="h-10 px-4 text-[13px] font-medium text-[#6E6E73] hover:text-[#232529] rounded-full hover:bg-[#F2F2F7] transition-colors cursor-pointer"
                    >
                      Criar outra folha de cálculo
                    </button>
                  </div>
                </div>
              ) : (
                <div className="p-6 rounded-[28px] bg-white shadow-[0_8px_24px_-14px_rgba(35,37,41,0.12)] space-y-5">
                  {/* Título da Folha de Cálculo */}
                  <div>
                    <label className="block text-[13px] font-medium text-[#383B42] mb-1.5">
                      Título da Nova Folha de Cálculo no Google Drive
                    </label>
                    <input
                      type="text"
                      value={spreadsheetTitle}
                      onChange={(e) => setSpreadsheetTitle(e.target.value)}
                      placeholder="Ex: SIGE 2026/2027 - Estatística Oficial de Quêssua"
                      className="w-full h-11 px-3.5 rounded-[14px] bg-[#F2F2F7] border-0 text-[14px] text-[#232529] placeholder:text-[#6E6E73]/70 focus:bg-white focus:outline-none focus:ring-4 focus:ring-[#232529]/[0.06] transition"
                    />
                  </div>

                  {/* Modelos de Exportação */}
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <label className="block text-[13px] font-medium text-[#383B42]">
                        Seleccione o Modelo de Exportação
                      </label>
                      <span className="text-[12px] text-[#6E6E73]">
                        Escolha conforme o destino da informação
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                      {/* Opção 1: SIGE OFICIAL */}
                      <div
                        onClick={() => {
                          setExportScope('sige_official');
                          setSpreadsheetTitle(`SIGE 2026/2027 - Estatística Oficial de Quêssua (${new Date().toLocaleDateString('pt-PT')})`);
                        }}
                        className={`p-4 rounded-[20px] transition-all cursor-pointer flex flex-col justify-between ${
                          exportScope === 'sige_official'
                            ? 'bg-[#FBFBFD] ring-2 ring-[#f75142] text-[#232529]'
                            : 'bg-[#FBFBFD] ring-1 ring-[#E8E8ED] hover:bg-[#F2F2F7]/60 text-[#383B42]'
                        }`}
                      >
                        <div className="space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <ShieldCheck className={`w-4 h-4 ${exportScope === 'sige_official' ? 'text-[#f75142]' : 'text-[#232529]'}`} />
                              <span className="text-[14px] font-semibold text-[#232529]">Instrumento Oficial SIGE</span>
                            </div>
                            <StatusPill tone={exportScope === 'sige_official' ? 'coral' : 'neutral'}>
                              Oficial GEPE
                            </StatusPill>
                          </div>
                          <p className="text-[12px] text-[#6E6E73] leading-relaxed">
                            <strong className="text-[#383B42]">8 Abas Estatísticas:</strong> Capa, 1-Alunos, 2-Docentes, 3-Infra, 4-Aproveitamento, 5-Repetentes, 6-NEE e 7-Não Docentes.
                          </p>
                          <div className="p-2.5 bg-white rounded-[14px] ring-1 ring-[#E8E8ED] text-[11.5px] text-[#383B42] flex items-start gap-1.5">
                            <Check className="w-3.5 h-3.5 text-[#232529] shrink-0 mt-0.5" />
                            <span><strong>Zero Dados Nominais:</strong> Agregações por nível, classe, idade e género.</span>
                          </div>
                        </div>
                        <span className="text-[11.5px] font-semibold text-[#232529] mt-3 flex items-center gap-1.5">
                          <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${exportScope === 'sige_official' ? 'bg-[#f75142]' : 'bg-[#232529]'}`} aria-hidden="true" />
                          Recomendado para o Ministério da Educação
                        </span>
                      </div>

                      {/* Opção 2: LISTAGEM INTERNA */}
                      <div
                        onClick={() => {
                          setExportScope('all');
                          setSpreadsheetTitle(`Sigre - Gestão Operacional Interna (${new Date().toLocaleDateString('pt-PT')})`);
                        }}
                        className={`p-4 rounded-[20px] transition-all cursor-pointer flex flex-col justify-between ${
                          exportScope === 'all'
                            ? 'bg-[#FBFBFD] ring-2 ring-[#f75142] text-[#232529]'
                            : 'bg-[#FBFBFD] ring-1 ring-[#E8E8ED] hover:bg-[#F2F2F7]/60 text-[#383B42]'
                        }`}
                      >
                        <div className="space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <Layers className={`w-4 h-4 ${exportScope === 'all' ? 'text-[#f75142]' : 'text-[#383B42]'}`} />
                              <span className="text-[14px] font-semibold text-[#232529]">Listagem de Gestão Interna</span>
                            </div>
                            <StatusPill tone={exportScope === 'all' ? 'coral' : 'neutral'}>
                              Secretaria
                            </StatusPill>
                          </div>
                          <p className="text-[12px] text-[#6E6E73] leading-relaxed">
                            <strong className="text-[#383B42]">5 Abas Operacionais:</strong> Resumo Geral, Alunos, Professores, Directores e Escolas da Rede.
                          </p>
                          <div className="p-2.5 bg-white rounded-[14px] ring-1 ring-[#E8E8ED] text-[11.5px] text-[#6E6E73]">
                            Contém dados nominais completos para suporte e administração escolar.
                          </div>
                        </div>
                        <span className="text-[11.5px] font-semibold text-[#6E6E73] mt-3 tabular-nums">
                          {totalRecords} registos na rede
                        </span>
                      </div>
                    </div>

                    {/* Sub-selectores compactos */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          setExportScope('students');
                          setSpreadsheetTitle(`Sigre - Registo de Alunos (${new Date().toLocaleDateString('pt-PT')})`);
                        }}
                        className={`px-4 h-10 rounded-full text-[12.5px] cursor-pointer flex items-center justify-between transition-all ${
                          exportScope === 'students'
                            ? 'bg-[#f75142] text-white font-semibold'
                            : 'bg-[#F2F2F7] text-[#383B42] hover:bg-[#E8E8ED] font-medium'
                        }`}
                      >
                        <span className="flex items-center gap-2">
                          <GraduationCap className={`w-4 h-4 ${exportScope === 'students' ? 'text-white' : 'text-[#383B42]'}`} />
                          Apenas Pauta de Alunos (Nominal)
                        </span>
                        <span className={`text-[11.5px] font-semibold tabular-nums ${exportScope === 'students' ? 'text-white/90' : 'text-[#6E6E73]'}`}>
                          {totalStudents}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setExportScope('teachers');
                          setSpreadsheetTitle(`Sigre - Quadro de Professores (${new Date().toLocaleDateString('pt-PT')})`);
                        }}
                        className={`px-4 h-10 rounded-full text-[12.5px] cursor-pointer flex items-center justify-between transition-all ${
                          exportScope === 'teachers'
                            ? 'bg-[#f75142] text-white font-semibold'
                            : 'bg-[#F2F2F7] text-[#383B42] hover:bg-[#E8E8ED] font-medium'
                        }`}
                      >
                        <span className="flex items-center gap-2">
                          <Users className={`w-4 h-4 ${exportScope === 'teachers' ? 'text-white' : 'text-[#383B42]'}`} />
                          Apenas Quadro Docente (Nominal)
                        </span>
                        <span className={`text-[11.5px] font-semibold tabular-nums ${exportScope === 'teachers' ? 'text-white/90' : 'text-[#6E6E73]'}`}>
                          {totalTeachers}
                        </span>
                      </button>
                    </div>
                  </div>

                  {/* Botão de Acção */}
                  <div className="pt-2">
                    <button
                      type="button"
                      onClick={handleExecuteExport}
                      disabled={isExporting}
                      className="h-11 px-6 bg-[#f75142] hover:brightness-95 text-white text-[13.5px] font-semibold rounded-full transition-all cursor-pointer inline-flex items-center justify-center gap-2.5 disabled:opacity-50"
                    >
                      {isExporting ? (
                        <>
                          <RefreshCw className="w-4 h-4 animate-spin text-white" />
                          <span>A criar e formatar folha de cálculo...</span>
                        </>
                      ) : (
                        <>
                          <FileSpreadsheet className="w-4 h-4 text-white" />
                          <span>Exportar para o Google Folhas de Cálculo</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB 2: SINCRONIZAR EXISTENTE */}
          {activeTab === 'sync' && (
            <div className="p-6 rounded-[28px] bg-white shadow-[0_8px_24px_-14px_rgba(35,37,41,0.12)] space-y-5">
              <div className="p-4 bg-[#FBFBFD] rounded-[20px] ring-1 ring-[#E8E8ED] text-[13px] text-[#232529]">
                <div className="font-semibold flex items-center gap-2">
                  <RefreshCw className="w-4 h-4 text-[#f75142]" />
                  <span>Sincronizar Folha de Cálculo Existente</span>
                </div>
              </div>

              {syncSuccessMsg && (
                <div className="p-3.5 bg-[#FBFBFD] ring-1 ring-[#E8E8ED] rounded-[14px] text-[#232529] text-[13px] flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-[#232529] shrink-0" />
                  <span>{syncSuccessMsg}</span>
                </div>
              )}

              <div>
                <label className="block text-[13px] font-medium text-[#383B42] mb-1.5">
                  ID ou Ligação da Folha de Cálculo Google (URL)
                </label>
                <div className="flex flex-col sm:flex-row gap-2.5">
                  <input
                    type="text"
                    value={targetSpreadsheetId}
                    onChange={(e) => setTargetSpreadsheetId(e.target.value)}
                    placeholder="Ex: https://docs.google.com/spreadsheets/d/1BxiMVs... ou o ID"
                    className="flex-1 h-11 px-3.5 rounded-[14px] bg-[#F2F2F7] border-0 text-[13px] text-[#232529] placeholder:text-[#6E6E73]/70 focus:bg-white focus:outline-none focus:ring-4 focus:ring-[#232529]/[0.06] transition font-mono"
                  />
                  <button
                    type="button"
                    onClick={handleInitiateSync}
                    disabled={isSyncing || !targetSpreadsheetId.trim()}
                    className="h-11 px-6 bg-[#f75142] hover:brightness-95 text-white text-[13px] font-semibold rounded-full transition-all cursor-pointer inline-flex items-center justify-center gap-2 disabled:opacity-50 shrink-0"
                  >
                    <RefreshCw className={`w-4 h-4 text-white ${isSyncing ? 'animate-spin' : ''}`} />
                    <span>{isSyncing ? 'A sincronizar...' : 'Sincronizar'}</span>
                  </button>
                </div>
              </div>

              {syncHistory.length > 0 && (
                <div className="space-y-2.5 pt-2">
                  <label className="block text-[13px] font-medium text-[#383B42]">
                    Folhas de Cálculo Criadas Recentemente:
                  </label>
                  <div className="space-y-2">
                    {syncHistory.map((item) => (
                      <div
                        key={item.id}
                        className="p-3.5 bg-[#FBFBFD] rounded-[20px] ring-1 ring-[#E8E8ED] flex items-center justify-between gap-3 text-[13px]"
                      >
                        <div className="min-w-0">
                          <div className="font-semibold text-[#232529] truncate">{item.title}</div>
                          <div className="text-[11.5px] text-[#6E6E73] font-mono truncate">
                            ID: {item.id} — {item.sheets.join(', ')}
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => setTargetSpreadsheetId(item.id)}
                            className="h-8 px-3.5 text-[12px] font-semibold text-[#232529] bg-[#F2F2F7] hover:bg-[#E8E8ED] rounded-full transition-colors cursor-pointer"
                          >
                            Seleccionar
                          </button>
                          <a
                            href={item.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="w-8 h-8 rounded-full bg-[#F2F2F7] hover:bg-[#E8E8ED] text-[#383B42] flex items-center justify-center transition-colors"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB 3: VISUALIZAR FOLHA */}
          {activeTab === 'preview' && (
            <div className="p-6 rounded-[28px] bg-white shadow-[0_8px_24px_-14px_rgba(35,37,41,0.12)] space-y-5">
              <div>
                <label className="block text-[13px] font-medium text-[#383B42] mb-1.5">
                  Indicar ID ou URL da Folha de Cálculo Google para Leitura
                </label>
                <div className="flex flex-col sm:flex-row gap-2.5">
                  <input
                    type="text"
                    value={previewId}
                    onChange={(e) => setPreviewId(e.target.value)}
                    placeholder="Ex: 1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms ou URL completa"
                    className="flex-1 h-11 px-3.5 rounded-[14px] bg-[#F2F2F7] border-0 text-[13px] text-[#232529] placeholder:text-[#6E6E73]/70 focus:bg-white focus:outline-none focus:ring-4 focus:ring-[#232529]/[0.06] transition font-mono"
                  />
                  <button
                    type="button"
                    onClick={() => handleLoadPreview()}
                    disabled={isLoadingPreview || !previewId.trim()}
                    className="h-11 px-6 bg-[#f75142] hover:brightness-95 text-white text-[13px] font-semibold rounded-full transition-all cursor-pointer inline-flex items-center justify-center gap-2 disabled:opacity-50 shrink-0"
                  >
                    <Eye className="w-4 h-4 text-white" />
                    <span>{isLoadingPreview ? 'A carregar...' : 'Ler Folha'}</span>
                  </button>
                </div>
              </div>

              {previewError && (
                <div className="p-3.5 bg-[#f75142]/10 rounded-[14px] text-[13px] text-[#f75142]">
                  {previewError}
                </div>
              )}

              {previewMetadata && (
                <div className="space-y-3.5 pt-2">
                  <div className="flex flex-wrap items-center justify-between gap-3 p-4 bg-[#FBFBFD] rounded-[20px] ring-1 ring-[#E8E8ED]">
                    <div>
                      <div className="text-[14px] font-semibold text-[#232529]">{previewMetadata.title}</div>
                      <div className="text-[12px] text-[#6E6E73]">
                        {previewMetadata.sheets.length} abas disponíveis no documento
                      </div>
                    </div>
                    <a
                      href={`https://docs.google.com/spreadsheets/d/${previewMetadata.id}/edit`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="h-9 px-4 rounded-full bg-[#F2F2F7] hover:bg-[#E8E8ED] text-[12.5px] font-semibold text-[#232529] flex items-center gap-1.5 no-underline transition-colors"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span>Abrir no Google Folhas de Cálculo</span>
                    </a>
                  </div>

                  {/* Abas disponíveis */}
                  <div className="flex items-center gap-2 overflow-x-auto pb-1">
                    {previewMetadata.sheets.map((sheet: any) => (
                      <button
                        key={sheet.id}
                        type="button"
                        onClick={() => handleSelectPreviewSheet(sheet.title)}
                        className={`px-3.5 h-8 rounded-full text-[12px] font-semibold transition-all cursor-pointer whitespace-nowrap ${
                          previewSelectedSheet === sheet.title
                            ? 'bg-[#f75142] text-white'
                            : 'bg-[#F2F2F7] hover:bg-[#E8E8ED] text-[#383B42]'
                        }`}
                      >
                        {sheet.title} ({sheet.rowCount} lins)
                      </button>
                    ))}
                  </div>

                  {/* Tabela de valores */}
                  {previewValues && previewValues.headers.length > 0 ? (
                    <div className="rounded-[20px] ring-1 ring-[#E8E8ED] overflow-hidden bg-white">
                      <div className="max-h-72 overflow-auto">
                        <table className="w-full text-left text-[12.5px] border-collapse">
                          <thead className="bg-[#FBFBFD] text-[#6E6E73] border-b border-[#E8E8ED] sticky top-0">
                            <tr>
                              {previewValues.headers.map((h, i) => (
                                <th key={i} className="px-3.5 py-2.5 font-semibold whitespace-nowrap border-r border-[#E8E8ED] last:border-r-0">
                                  {h}
                                </th>
                              ))}
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#E8E8ED] bg-white">
                            {previewValues.rows.map((row, rIdx) => (
                              <tr key={rIdx} className="hover:bg-[#FBFBFD] transition-colors">
                                {row.map((cell, cIdx) => (
                                  <td key={cIdx} className="px-3.5 py-2 whitespace-nowrap text-[#383B42] border-r border-[#E8E8ED] last:border-r-0 text-[12px]">
                                    {cell}
                                  </td>
                                ))}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  ) : (
                    <div className="text-center py-6 text-[13px] text-[#6E6E73]">
                      Nenhum registo retornado para esta aba.
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* TAB 4: HISTÓRICO */}
          {activeTab === 'history' && (
            <div className="p-6 rounded-[28px] bg-white shadow-[0_8px_24px_-14px_rgba(35,37,41,0.12)] space-y-4">
              <div className="flex items-center justify-between">
                <h4 className="text-[14px] font-semibold text-[#232529]">
                  Folhas de Cálculo Geradas Nesta Sessão
                </h4>
                <span className="text-[12.5px] text-[#6E6E73] tabular-nums">
                  {syncHistory.length} documento{syncHistory.length === 1 ? '' : 's'}
                </span>
              </div>

              {syncHistory.length === 0 ? (
                <div className="p-8 text-center bg-[#FBFBFD] rounded-[20px] ring-1 ring-[#E8E8ED] text-[13px] text-[#6E6E73]">
                  Ainda não gerou folhas de cálculo no Google Drive nesta sessão. Utilize a aba "Criar e Exportar".
                </div>
              ) : (
                <div className="space-y-2.5">
                  {syncHistory.map((item) => (
                    <div
                      key={item.id}
                      className="p-4 bg-[#FBFBFD] rounded-[20px] ring-1 ring-[#E8E8ED] transition-all flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3"
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <FileSpreadsheet className="w-4 h-4 text-[#232529] shrink-0" />
                          <h5 className="text-[13.5px] font-semibold text-[#232529] truncate">{item.title}</h5>
                        </div>
                        <p className="text-[12px] text-[#6E6E73]">
                          {new Date(item.createdAt).toLocaleString('pt-PT')} — {item.totalRows} registos
                        </p>
                        <div className="flex flex-wrap gap-1.5 pt-0.5">
                          {item.sheets.map((s, idx) => (
                            <span key={idx} className="text-[11px] px-2.5 py-0.5 bg-[#F2F2F7] text-[#383B42] rounded-full font-medium">
                              {s}
                            </span>
                          ))}
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            setPreviewId(item.id);
                            setActiveTab('preview');
                            handleLoadPreview(item.id);
                          }}
                          className="h-9 px-4 text-[12.5px] font-semibold text-[#232529] bg-[#F2F2F7] hover:bg-[#E8E8ED] rounded-full transition-colors cursor-pointer"
                        >
                          Visualizar
                        </button>
                        <a
                          href={item.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="h-9 px-4 text-[12.5px] font-semibold text-white bg-[#f75142] hover:brightness-95 rounded-full transition-colors inline-flex items-center gap-1.5 no-underline"
                        >
                          <ExternalLink className="w-3.5 h-3.5 text-white" />
                          <span>Abrir</span>
                        </a>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </ModalShell>

      {/* Confirmação explícita de sobrescrita */}
      <GoogleSheetsConfirmModal
        isOpen={isSyncConfirmOpen}
        onClose={() => setIsSyncConfirmOpen(false)}
        onConfirm={handleConfirmSync}
        title="Confirmar Sobrescrita de Dados na Folha Google"
        description="Esta acção substituirá e actualizará os dados das abas correspondentes na folha de cálculo Google indicada com os dados educacionais mais recentes do SIGRE."
        affectedItem={`Folha ID: ${targetSpreadsheetId}`}
        details={[
          'Os dados das abas (Resumo, Alunos, Professores, Directores e Escolas) serão sobrescritos com a versão actual.',
          'Esta alteração é irreversível no documento Google.',
          'Recomendamos verificar se o documento está correcto antes de prosseguir.',
        ]}
        confirmLabel="Confirmar Sobrescrita"
        cancelLabel="Cancelar"
        isDangerous={true}
        isLoading={isSyncing}
      />
    </>
  );
};
