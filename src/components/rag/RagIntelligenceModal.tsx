import React, { useState, useEffect, useRef } from 'react';
import { Search, UploadCloud, CheckCircle2, Copy, Check, Database, Layers, RefreshCw, Cpu, Trash2, ChevronDown, ChevronUp, Bookmark, ShieldCheck, Award } from 'lucide-react';
import type { RagDocumentClient, RagQueryResultClient, RagStatsClient, RagChunkClient, RagCategory, UserAccount } from '../../types';
import { ragService } from '../../utils/ragService';
import { SigreAutoTextarea } from '../ui/SigreAutoTextarea';
import { ModalShell, SoftTabs, StatusPill } from '../ui/SigrePrimitives';

interface RagIntelligenceModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentUser?: UserAccount | null;
  activeRole?: string;
  initialQuery?: string;
}

const CATEGORY_LABELS: Record<RagCategory | 'todos', { label: string; tone: 'neutral' | 'warning' }> = {
  todos: { label: 'Todos os Normativos', tone: 'neutral' },
  normativo_med: { label: 'Normativos MED Angola', tone: 'neutral' },
  pedagogico: { label: 'Directrizes Pedagógicas', tone: 'neutral' },
  secretaria_matriculas: { label: 'Secretaria & Matrículas', tone: 'neutral' },
  calendario_letivo: { label: 'Calendário & Prazos', tone: 'neutral' },
  sistema_ucore: { label: 'Sistema Sigre', tone: 'warning' },
  institucional: { label: 'Institucional / Circular', tone: 'neutral' },
};

const SUGGESTED_QUERIES = [
  'Como é calculada a nota trimestral (MT) e qual o peso da MAC?',
  'Quais as regras oficiais de transição de classe com notas negativas?',
  'Qual o limite de faltas injustificadas para exclusão de frequência?',
  'Quais os documentos obrigatórios para efectuar a matrícula de um novo aluno?',
  'Como funciona o conselho de notas e o prazo para reclamação de pauta?',
  'Quais os mecanismos de segurança e validação de notas na plataforma Sigre?',
];

export const RagIntelligenceModal: React.FC<RagIntelligenceModalProps> = ({
  isOpen,
  onClose,
  currentUser,
  activeRole = 'administrador',
  initialQuery = '',
}) => {
  const [activeTab, setActiveTab] = useState<'consulta' | 'documentos' | 'ingestao' | 'inspetor'>('consulta');
  const [queryInput, setQueryInput] = useState(initialQuery);
  const [selectedCategory, setSelectedCategory] = useState<string>('todos');
  const [isLoading, setIsLoading] = useState(false);
  const [currentResult, setCurrentResult] = useState<RagQueryResultClient | null>(null);
  const [copiedAnswer, setCopiedAnswer] = useState(false);
  const [expandedChunkId, setExpandedChunkId] = useState<string | null>(null);

  // Documents and stats state
  const [documents, setDocuments] = useState<RagDocumentClient[]>([]);
  const [stats, setStats] = useState<RagStatsClient | null>(null);
  const [isLoadingDocs, setIsLoadingDocs] = useState(false);

  // Ingestion Form State
  const [newTitle, setNewTitle] = useState('');
  const [newCategory, setNewCategory] = useState<RagCategory>('institucional');
  const [newSummary, setNewSummary] = useState('');
  const [newLegalRef, setNewLegalRef] = useState('');
  const [newContent, setNewContent] = useState('');
  const [isIngesting, setIsIngesting] = useState(false);
  const [ingestSuccessMsg, setIngestSuccessMsg] = useState<string | null>(null);
  const [ragErrorMsg, setRagErrorMsg] = useState<string | null>(null);
  const [pendingDeleteDocId, setPendingDeleteDocId] = useState<string | null>(null);

  // Inspector State
  const [inspectorQuery, setInspectorQuery] = useState('');
  const [inspectedChunks, setInspectedChunks] = useState<RagChunkClient[]>([]);
  const [isInspecting, setIsInspecting] = useState(false);

  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isOpen) {
      loadStatsAndDocs();
      if (initialQuery && initialQuery.trim()) {
        handleExecuteQuery(initialQuery.trim());
      }
      setTimeout(() => inputRef.current?.focus(), 150);
    }
  }, [isOpen]);

  const loadStatsAndDocs = async () => {
    setIsLoadingDocs(true);
    try {
      const [docsData, statsData] = await Promise.all([
        ragService.getDocuments(),
        ragService.getStats(),
      ]);
      setDocuments(docsData);
      setStats(statsData);
    } catch (err) {
      console.error('Falha ao obter documentos RAG:', err);
    } finally {
      setIsLoadingDocs(false);
    }
  };

  const handleExecuteQuery = async (queryText: string) => {
    if (!queryText.trim() || isLoading) return;

    setIsLoading(true);
    setCopiedAnswer(false);

    try {
      const result = await ragService.query({
        query: queryText,
        category: selectedCategory !== 'todos' ? selectedCategory : undefined,
        userRole: activeRole,
        userName: currentUser?.name || 'Utilizador',
      });

      setCurrentResult(result);
      if (result.retrievedChunks.length > 0) {
        setExpandedChunkId(result.retrievedChunks[0].id);
      }
    } catch (err: any) {
      setRagErrorMsg(err?.message || 'Falha ao executar consulta na base documental.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleCopyText = (text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedAnswer(true);
    setTimeout(() => setCopiedAnswer(false), 2500);
  };

  const handleIngestSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim() || !newContent.trim()) return;

    setIsIngesting(true);
    setIngestSuccessMsg(null);
    setRagErrorMsg(null);

    try {
      const res = await ragService.ingestDocument({
        title: newTitle.trim(),
        category: newCategory,
        summary: newSummary.trim() || undefined,
        legalReference: newLegalRef.trim() || undefined,
        content: newContent.trim(),
        author: currentUser?.name || 'Direcção Escolar',
      });

      setIngestSuccessMsg(`Documento registado com sucesso! Foram criadas ${res.chunksCreated} secções de consulta.`);
      setNewTitle('');
      setNewSummary('');
      setNewLegalRef('');
      setNewContent('');
      loadStatsAndDocs();
    } catch (err: any) {
      setRagErrorMsg(err?.message || 'Erro ao indexar novo documento.');
    } finally {
      setIsIngesting(false);
    }
  };

  const handleConfirmDeleteDocument = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setRagErrorMsg(null);
    try {
      await ragService.deleteDocument(id);
      setPendingDeleteDocId(null);
      loadStatsAndDocs();
    } catch {
      setRagErrorMsg('Erro ao eliminar documento da base documental.');
    }
  };

  const handleRunInspector = async () => {
    if (!inspectorQuery.trim()) return;
    setIsInspecting(true);
    try {
      const chunks = await ragService.searchChunks(inspectorQuery.trim());
      setInspectedChunks(chunks);
    } catch (err) {
      console.error(err);
    } finally {
      setIsInspecting(false);
    }
  };

  return (
    <ModalShell
      isOpen={isOpen}
      onClose={onClose}
      title="Legislação e Normas Escolares"
      subtitle="Consulta normativa MED Angola, regulamentos pedagógicos e circulares"
      icon="menu_book"
      maxWidthClass="max-w-5xl"
      bodyClassName="flex-1 flex flex-col overflow-hidden bg-[#F2F2F7]"
      headerRight={
        stats ? (
          <StatusPill tone="neutral" icon="database" className="hidden md:inline-flex">
            {stats.totalChunks} secções
          </StatusPill>
        ) : undefined
      }
      footer={
        <div className="w-full flex items-center justify-end">
          <button
            type="button"
            onClick={onClose}
            className="h-10 px-6 rounded-full bg-[#F2F2F7] hover:bg-[#E8E8ED] text-[#232529] text-[13px] font-semibold transition-colors cursor-pointer"
          >
            Fechar
          </button>
        </div>
      }
    >
      {/* Segmented Tab Bar */}
      <div className="px-5 sm:px-6 py-3 bg-[#FBFBFD] border-b border-[#E8E8ED] shrink-0 overflow-x-auto">
        <SoftTabs
          size="sm"
          activeId={activeTab}
          onChange={(id) => setActiveTab(id)}
          items={[
            { id: 'consulta', label: 'Consulta Inteligente', icon: 'search' },
            { id: 'documentos', label: 'Base Normativa', icon: 'menu_book', badge: documents.length },
            { id: 'ingestao', label: 'Adicionar Documento', icon: 'upload_file' },
            { id: 'inspetor', label: 'Pesquisar Artigos', icon: 'tune' },
          ]}
        />
      </div>

      {/* Main Scrollable Content */}
      <div className="flex-1 overflow-y-auto p-5 sm:p-6">
        {activeTab === 'consulta' && (
          <div className="max-w-4xl mx-auto space-y-5">
            <div className="bg-white p-5 rounded-[28px] shadow-[0_2px_12px_rgba(35,37,41,0.04)] ring-1 ring-[#232529]/[0.04] space-y-4">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleExecuteQuery(queryInput);
                }}
                className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5"
              >
                <div className="relative flex-1">
                  <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[#6E6E73]" />
                  <input
                    ref={inputRef}
                    type="text"
                    value={queryInput}
                    onChange={(e) => setQueryInput(e.target.value)}
                    placeholder="Faça uma pergunta sobre normas MED, faltas, médias, transições, matrículas..."
                    className="w-full h-11 pl-10 pr-4 text-[13px] bg-[#F2F2F7] hover:bg-[#E8E8ED]/60 focus:bg-white border border-transparent focus:border-[#f75142] rounded-[14px] outline-none focus:ring-2 focus:ring-[#f75142]/20 transition-all text-[#232529] placeholder:text-[#6E6E73] font-medium"
                    disabled={isLoading}
                  />
                </div>

                <div className="flex items-center gap-2">
                  <select
                    value={selectedCategory}
                    onChange={(e) => setSelectedCategory(e.target.value)}
                    className="h-11 px-4 text-[12.5px] font-semibold bg-[#F2F2F7] border border-transparent rounded-full text-[#232529] outline-none focus:ring-2 focus:ring-[#f75142]/20 cursor-pointer"
                  >
                    <option value="todos">Todas as Áreas</option>
                    <option value="normativo_med">Legislação MED</option>
                    <option value="pedagogico">Pedagógico & Avaliação</option>
                    <option value="secretaria_matriculas">Secretaria & Matrículas</option>
                    <option value="calendario_letivo">Calendário Lectivo</option>
                    <option value="sistema_ucore">Sistema Sigre</option>
                    <option value="institucional">Circulares Internas</option>
                  </select>

                  <button
                    type="submit"
                    disabled={isLoading || !queryInput.trim()}
                    className="h-11 px-5 bg-[#f75142] hover:brightness-95 disabled:opacity-50 text-white rounded-full text-[13px] font-semibold transition-all flex items-center justify-center gap-2 cursor-pointer shadow-[0_4px_14px_rgba(247,81,66,0.22)] whitespace-nowrap"
                  >
                    {isLoading ? (
                      <>
                        <RefreshCw className="w-4 h-4 animate-spin" />
                        <span>A consultar...</span>
                      </>
                    ) : (
                      <>
                        <Search className="w-4 h-4" />
                        <span>Obter Parecer</span>
                      </>
                    )}
                  </button>
                </div>
              </form>

              <div className="pt-3 border-t border-[#E8E8ED] flex flex-wrap items-center gap-2">
                <span className="text-[11.5px] font-semibold text-[#6E6E73] mr-1">
                  Sugestões Frequentes:
                </span>
                {SUGGESTED_QUERIES.map((chip, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={() => {
                      setQueryInput(chip);
                      handleExecuteQuery(chip);
                    }}
                    className="text-[11.5px] px-3 py-1.5 bg-[#F2F2F7] hover:bg-[#E8E8ED] text-[#383B42] hover:text-[#232529] rounded-full transition-colors text-left cursor-pointer"
                  >
                    {chip}
                  </button>
                ))}
              </div>
            </div>

            {isLoading && (
              <div className="bg-white p-8 rounded-[28px] ring-1 ring-[#232529]/[0.04] flex flex-col items-center justify-center text-center space-y-3">
                <Cpu className="w-6 h-6 text-[#f75142]" />
                <h4 className="text-[14px] font-bold text-[#232529]">A pesquisar normas...</h4>
                <div className="w-48 h-1.5 bg-[#F2F2F7] rounded-full overflow-hidden">
                  <div className="w-full h-full bg-[#f75142] animate-indeterminate" />
                </div>
              </div>
            )}

            {currentResult && !isLoading && (
              <div className="space-y-4">
                <div className="bg-white rounded-[28px] shadow-[0_2px_12px_rgba(35,37,41,0.04)] ring-1 ring-[#232529]/[0.04] overflow-hidden">
                  <div className="flex items-center justify-between px-6 py-3.5 bg-[#FBFBFD] border-b border-[#E8E8ED]">
                    <div className="flex items-center gap-2">
                      <Award className="w-4 h-4 text-[#f75142]" />
                      <span className="text-[13px] font-bold text-[#232529]">
                        Parecer e Resposta Estruturada
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={() => handleCopyText(currentResult.answer)}
                      className="inline-flex items-center gap-1.5 px-3.5 h-8 text-[12px] font-semibold bg-[#F2F2F7] hover:bg-[#E8E8ED] text-[#232529] rounded-full transition-all cursor-pointer"
                    >
                      {copiedAnswer ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-[#f75142]" />
                          <span className="font-bold">Copiado</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5 text-[#6E6E73]" />
                          <span>Copiar</span>
                        </>
                      )}
                    </button>
                  </div>

                  <div className="p-6 text-[13.5px] text-[#232529] leading-relaxed whitespace-pre-line">
                    {currentResult.answer}
                  </div>

                  <div className="px-6 py-3 bg-[#FBFBFD] border-t border-[#E8E8ED] flex items-center gap-2 text-[11.5px] text-[#6E6E73]">
                    <ShieldCheck className="w-4 h-4 text-[#232529] shrink-0" />
                    <span>
                      Conteúdo ancorado em documentos oficiais da Educação de Angola e parâmetros da plataforma Sigre.
                    </span>
                  </div>
                </div>

                <div className="bg-white rounded-[28px] shadow-[0_2px_12px_rgba(35,37,41,0.04)] ring-1 ring-[#232529]/[0.04] p-6 space-y-3.5">
                  <div className="flex items-center gap-2">
                    <Layers className="w-4 h-4 text-[#f75142]" />
                    <h3 className="text-[13px] font-bold text-[#232529]">
                      Fontes Consultadas ({currentResult.retrievedChunks.length})
                    </h3>
                  </div>

                  <div className="grid grid-cols-1 gap-3 pt-1">
                    {currentResult.retrievedChunks.map((chunk, idx) => {
                      const isExpanded = expandedChunkId === chunk.id;
                      const scorePercent = Math.round((chunk.similarityScore || 0) * 100);
                      const catMeta = CATEGORY_LABELS[chunk.category];

                      return (
                        <div
                          key={chunk.id}
                          className={`p-4 rounded-[20px] ring-1 transition-all cursor-pointer ${
                            isExpanded
                              ? 'ring-[#232529]/15 bg-[#FBFBFD]'
                              : 'ring-[#232529]/[0.04] bg-[#FBFBFD] hover:bg-[#F2F2F7]/60'
                          }`}
                          onClick={() => setExpandedChunkId(isExpanded ? null : chunk.id)}
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div className="space-y-1.5 min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                <StatusPill tone="neutral">Fonte {idx + 1}</StatusPill>
                                <StatusPill tone={catMeta?.tone || 'neutral'}>
                                  {catMeta?.label || chunk.category}
                                </StatusPill>
                                <h4 className="text-[13px] font-bold text-[#232529]">
                                  {chunk.sectionTitle}
                                </h4>
                              </div>
                              <p className="text-[12px] text-[#6E6E73]">
                                {chunk.documentTitle}
                              </p>
                            </div>

                            <div className="flex items-center gap-2.5 shrink-0">
                              <div className="text-right">
                                <span className="text-[13px] font-bold text-[#232529] tabular-nums">
                                  {scorePercent}%
                                </span>
                                <span className="block text-[11px] text-[#6E6E73] font-medium">
                                  Similaridade
                                </span>
                              </div>
                              {isExpanded ? (
                                <ChevronUp className="w-4 h-4 text-[#6E6E73]" />
                              ) : (
                                <ChevronDown className="w-4 h-4 text-[#6E6E73]" />
                              )}
                            </div>
                          </div>

                          {isExpanded && (
                            <div className="mt-3 pt-3 border-t border-[#E8E8ED] text-[12.5px] text-[#383B42] space-y-2.5">
                              <p className="bg-white p-3.5 rounded-[14px] ring-1 ring-[#232529]/[0.04] italic leading-relaxed text-[#232529]">
                                "{chunk.content}"
                              </p>
                              {chunk.legalReference && (
                                <p className="text-[11.5px] text-[#232529] font-semibold flex items-center gap-1.5">
                                  <Bookmark className="w-3.5 h-3.5 text-[#f75142]" />
                                  <span>Amparo Oficial: {chunk.legalReference}</span>
                                </p>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {activeTab === 'documentos' && (
          <div className="max-w-4xl mx-auto space-y-4">
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 bg-white p-5 rounded-[28px] shadow-[0_2px_12px_rgba(35,37,41,0.04)] ring-1 ring-[#232529]/[0.04]">
              <div>
                <h3 className="text-[15px] font-bold text-[#232529]">
                  Base de Normas e Regulamentos
                </h3>
                <p className="text-[12.5px] text-[#6E6E73] mt-0.5">
                  Legislações em vigor, regulamentos ministeriais de Angola e circulares da instituição educacional.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={loadStatsAndDocs}
                  className="w-10 h-10 text-[#383B42] hover:text-[#232529] bg-[#F2F2F7] hover:bg-[#E8E8ED] rounded-full transition-colors cursor-pointer flex items-center justify-center"
                  title="Recarregar Documentos"
                >
                  <RefreshCw className={`w-4 h-4 ${isLoadingDocs ? 'animate-spin' : ''}`} />
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('ingestao')}
                  className="h-10 px-4 bg-[#f75142] hover:brightness-95 text-white rounded-full text-[13px] font-semibold transition-all flex items-center gap-2 cursor-pointer shadow-[0_4px_14px_rgba(247,81,66,0.22)]"
                >
                  <UploadCloud className="w-4 h-4" />
                  <span>Novo Documento</span>
                </button>
              </div>
            </div>

            {ragErrorMsg && (
              <div className="text-[12.5px] text-[#f75142] bg-[#f75142]/10 rounded-[20px] px-4 py-3 font-medium">
                {ragErrorMsg}
              </div>
            )}

            {isLoadingDocs ? (
              <div className="text-center py-12 text-[#6E6E73]">
                <RefreshCw className="w-6 h-6 mx-auto animate-spin mb-2" />
                <p className="text-[12.5px]">A carregar documentos da base...</p>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3.5">
                {documents.map((doc) => {
                  const catMeta = CATEGORY_LABELS[doc.category];
                  return (
                    <div
                      key={doc.id}
                      className="bg-white p-5 rounded-[28px] shadow-[0_2px_12px_rgba(35,37,41,0.04)] ring-1 ring-[#232529]/[0.04] space-y-3"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="space-y-1.5 min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <StatusPill tone={catMeta?.tone || 'neutral'}>
                              {catMeta?.label || doc.category}
                            </StatusPill>
                            {doc.isCustom && (
                              <StatusPill tone="neutral">Documento Interno da Escola</StatusPill>
                            )}
                          </div>
                          <h4 className="text-[14px] font-bold text-[#232529] leading-snug">
                            {doc.title}
                          </h4>
                        </div>

                        {doc.isCustom && (
                          pendingDeleteDocId === doc.id ? (
                            <div className="flex items-center gap-1.5 bg-[#f75142]/10 rounded-full px-3 py-1.5 shrink-0">
                              <span className="text-[11.5px] font-semibold text-[#f75142]">Remover?</span>
                              <button
                                type="button"
                                onClick={(e) => handleConfirmDeleteDocument(doc.id, e)}
                                className="px-2.5 py-0.5 text-[11px] font-bold bg-[#f75142] hover:brightness-95 text-white rounded-full cursor-pointer"
                              >
                                Sim
                              </button>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setPendingDeleteDocId(null);
                                }}
                                className="px-2.5 py-0.5 text-[11px] font-semibold bg-white text-[#383B42] rounded-full cursor-pointer"
                              >
                                Não
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setPendingDeleteDocId(doc.id);
                              }}
                              className="w-8 h-8 rounded-full text-[#6E6E73] hover:text-[#f75142] hover:bg-[#f75142]/10 flex items-center justify-center transition-colors cursor-pointer shrink-0"
                              title="Eliminar documento"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )
                        )}
                      </div>

                      <p className="text-[12.5px] text-[#6E6E73] leading-relaxed">
                        {doc.summary}
                      </p>

                      <div className="pt-2.5 border-t border-[#E8E8ED] flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-[#6E6E73]">
                        <div className="flex items-center gap-3 flex-wrap">
                          <span><strong className="text-[#232529]">Emissor:</strong> {doc.author}</span>
                          {doc.legalReference && (
                            <span className="hidden sm:inline"><strong className="text-[#232529]">Amparo:</strong> {doc.legalReference}</span>
                          )}
                        </div>
                        <StatusPill tone="neutral">{doc.chunkCount} secções</StatusPill>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {activeTab === 'ingestao' && (
          <div className="max-w-2xl mx-auto bg-white p-6 rounded-[28px] shadow-[0_2px_12px_rgba(35,37,41,0.04)] ring-1 ring-[#232529]/[0.04] space-y-4">
            <div>
              <h3 className="text-[15px] font-bold text-[#232529]">
                Registar Novo Documento Oficial ou Circular Escolar
              </h3>
              <p className="text-[12.5px] text-[#6E6E73] mt-1">
                Adicione circulares internas, regulamentos pedagógicos da escola ou comunicados oficiais para consulta rápida por qualquer docente ou director.
              </p>
            </div>

            {ingestSuccessMsg && (
              <div className="p-3.5 bg-[#FBFBFD] ring-1 ring-[#232529]/[0.08] rounded-[20px] flex items-center gap-2.5 text-[12.5px] text-[#232529] font-medium">
                <CheckCircle2 className="w-4 h-4 text-[#f75142] shrink-0" />
                <span>{ingestSuccessMsg}</span>
              </div>
            )}

            <form onSubmit={handleIngestSubmit} className="space-y-3.5">
              <div>
                <label className="block text-[12px] font-semibold text-[#383B42] mb-1.5">
                  Título do Documento ou Circular
                </label>
                <input
                  type="text"
                  required
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="Ex: Circular n.º 04/2026 - Prazos do Conselho de Turma do 2.º Trimestre"
                  className="w-full h-11 px-4 text-[13px] bg-[#F2F2F7] border border-transparent focus:bg-white focus:border-[#f75142] rounded-[14px] outline-none focus:ring-2 focus:ring-[#f75142]/20 text-[#232529] placeholder:text-[#6E6E73]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-[12px] font-semibold text-[#383B42] mb-1.5">
                    Categoria Temática
                  </label>
                  <select
                    value={newCategory}
                    onChange={(e) => setNewCategory(e.target.value as RagCategory)}
                    className="w-full h-11 px-4 text-[13px] bg-[#F2F2F7] border border-transparent focus:bg-white focus:border-[#f75142] rounded-[14px] outline-none focus:ring-2 focus:ring-[#f75142]/20 text-[#232529]"
                  >
                    <option value="institucional">Circular Interna da Escola</option>
                    <option value="pedagogico">Directrizes Pedagógicas</option>
                    <option value="secretaria_matriculas">Secretaria & Matrículas</option>
                    <option value="calendario_letivo">Calendário & Eventos</option>
                    <option value="normativo_med">Normativo Regulatório</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[12px] font-semibold text-[#383B42] mb-1.5">
                    Amparo / Despacho Legal
                  </label>
                  <input
                    type="text"
                    value={newLegalRef}
                    onChange={(e) => setNewLegalRef(e.target.value)}
                    placeholder="Ex: Despacho da Direcção Pedagógica"
                    className="w-full h-11 px-4 text-[13px] bg-[#F2F2F7] border border-transparent focus:bg-white focus:border-[#f75142] rounded-[14px] outline-none focus:ring-2 focus:ring-[#f75142]/20 text-[#232529] placeholder:text-[#6E6E73]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[12px] font-semibold text-[#383B42] mb-1.5">
                  Breve Resumo
                </label>
                <input
                  type="text"
                  value={newSummary}
                  onChange={(e) => setNewSummary(e.target.value)}
                  placeholder="Resumo sintético do objectivo da comunicação..."
                  className="w-full h-11 px-4 text-[13px] bg-[#F2F2F7] border border-transparent focus:bg-white focus:border-[#f75142] rounded-[14px] outline-none focus:ring-2 focus:ring-[#f75142]/20 text-[#232529] placeholder:text-[#6E6E73]"
                />
              </div>

              <div>
                <label className="block text-[12px] font-semibold text-[#383B42] mb-1.5">
                  Conteúdo Completo do Documento
                </label>
                <SigreAutoTextarea
                  required
                  minRows={7}
                  value={newContent}
                  onChange={(e) => setNewContent(e.target.value)}
                  placeholder="Cole aqui o texto dos artigos, normas, datas ou regras que devem ser indexadas na base de conhecimento..."
                  className="w-full p-4 text-[13px] bg-[#F2F2F7] border border-transparent focus:bg-white focus:border-[#f75142] rounded-[14px] outline-none focus:ring-2 focus:ring-[#f75142]/20 leading-relaxed font-mono text-[#232529] placeholder:text-[#6E6E73]"
                />
              </div>

              <div className="pt-2 flex justify-end">
                <button
                  type="submit"
                  disabled={isIngesting || !newTitle.trim() || !newContent.trim()}
                  className="h-11 px-6 bg-[#f75142] hover:brightness-95 disabled:opacity-50 text-white rounded-full text-[13px] font-semibold transition-all flex items-center gap-2 cursor-pointer shadow-[0_4px_14px_rgba(247,81,66,0.22)]"
                >
                  {isIngesting ? (
                    <>
                      <RefreshCw className="w-4 h-4 animate-spin" />
                      <span>A guardar documento...</span>
                    </>
                  ) : (
                    <>
                      <UploadCloud className="w-4 h-4" />
                      <span>Guardar na Base de Normas</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        )}

        {activeTab === 'inspetor' && (
          <div className="max-w-3xl mx-auto space-y-4">
            <div className="bg-white p-5 rounded-[28px] shadow-[0_2px_12px_rgba(35,37,41,0.04)] ring-1 ring-[#232529]/[0.04] space-y-3">
              <div>
                <h3 className="text-[15px] font-bold text-[#232529]">
                  Pesquisa Directa de Artigos e Secções Normativas
                </h3>
                <p className="text-[12.5px] text-[#6E6E73] mt-0.5">
                  Escreva uma palavra ou frase para encontrar os trechos exactos dos regulamentos e circulares registados.
                </p>
              </div>

              <div className="flex flex-col sm:flex-row gap-2.5">
                <input
                  type="text"
                  value={inspectorQuery}
                  onChange={(e) => setInspectorQuery(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleRunInspector()}
                  placeholder="Ex: limite de faltas injustificadas no trimestre..."
                  className="flex-1 h-11 px-4 text-[13px] bg-[#F2F2F7] border border-transparent focus:bg-white focus:border-[#f75142] rounded-[14px] outline-none focus:ring-2 focus:ring-[#f75142]/20 text-[#232529] placeholder:text-[#6E6E73]"
                />
                <button
                  type="button"
                  onClick={handleRunInspector}
                  disabled={isInspecting || !inspectorQuery.trim()}
                  className="h-11 px-5 bg-[#f75142] hover:brightness-95 disabled:opacity-50 text-white rounded-full text-[13px] font-semibold transition-all flex items-center justify-center gap-2 cursor-pointer"
                >
                  {isInspecting ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
                  <span>Pesquisar</span>
                </button>
              </div>
            </div>

            {inspectedChunks.length > 0 && (
              <div className="space-y-2.5">
                <h4 className="text-[12.5px] font-semibold text-[#6E6E73] px-1">
                  Artigos Encontrados ({inspectedChunks.length})
                </h4>
                {inspectedChunks.map((chunk, idx) => (
                  <div
                    key={chunk.id}
                    className="bg-white p-4 rounded-[20px] ring-1 ring-[#232529]/[0.04] space-y-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[12.5px]">
                      <span className="font-bold text-[#232529]">#{idx + 1} {chunk.sectionTitle}</span>
                      <span className="text-[11.5px] text-[#6E6E73]">{chunk.documentTitle}</span>
                    </div>
                    <p className="text-[12.5px] text-[#383B42] italic leading-relaxed">
                      "{chunk.content}"
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </ModalShell>
  );
};

