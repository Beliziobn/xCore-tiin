import React, { useMemo, useState } from 'react';
import { FileDown, FileText, Loader2, Megaphone, Search, Trash2, X } from 'lucide-react';
import type { AnnouncementSchoolReceipt, DemandAudience, DemandEditalItem, DemandKind, DemandPriority, DemandStatus } from '../../types/admin';
import type { SchoolDemandType } from '../../types';
import {
  PRIORITY_LABELS,
  STATUS_LABELS,
  exportDemandEditalPdf,
  formatAudienceLabel,
  formatDatePt,
  formatTargetSchoolsLabel,
} from './adminUi';
import { AdminAnnouncementsStudio, OfficialAnnouncementA4Sheet, type SchoolOption } from './AdminAnnouncementsStudio';
import { CargoReadOnlyBanner } from '../common/CargoReadOnlyBanner';

export interface AdminDemandsTabProps {
  demands: DemandEditalItem[];
  schools: SchoolOption[];
  isLoading?: boolean;
  issuedBy?: string;
  onCreateDemand: (payload: {
    kind: DemandKind;
    demandType?: SchoolDemandType;
    title: string;
    description: string;
    priority: DemandPriority;
    targetSchoolIds: string[];
    targetSchoolNames: string[];
    targetAudiences: DemandAudience[];
    dueDate?: string;
    publishToBroadcast?: boolean;
    issuedBy?: string;
  }) => Promise<{ ok: boolean; error?: string; item?: DemandEditalItem }>;
  onUpdateDemandStatus: (id: string, status: DemandStatus) => Promise<{ ok: boolean; error?: string }>;
  onDeleteDemand: (id: string) => Promise<{ ok: boolean; error?: string }>;
  canManageNotices?: boolean;
  cargoLabel?: string;
}

type PublicationFilter = 'todos' | 'editais' | 'demandas' | 'aberto' | 'concluido';

export const AdminDemandsTab: React.FC<AdminDemandsTabProps> = ({
  demands,
  schools,
  isLoading = false,
  issuedBy,
  onCreateDemand,
  onUpdateDemandStatus,
  onDeleteDemand,
  canManageNotices = true,
  cargoLabel,
}) => {
  const [activeTab, setActiveTab] = useState<'compor' | 'publicacoes'>(canManageNotices ? 'compor' : 'publicacoes');
  const [filter, setFilter] = useState<PublicationFilter>('todos');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const filteredDemands = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return demands.filter((item) => {
      if (filter === 'editais' && item.kind !== 'edital') return false;
      if (filter === 'demandas' && item.kind !== 'demanda') return false;
      if (filter === 'aberto' && item.status !== 'aberto' && item.status !== 'em_curso') return false;
      if (filter === 'concluido' && item.status !== 'concluido') return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.referenceCode.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        formatTargetSchoolsLabel(item.targetSchoolNames).toLowerCase().includes(q)
      );
    });
  }, [demands, filter, searchQuery]);

  const selectedItem = useMemo(() => {
    if (!filteredDemands.length) return null;
    return filteredDemands.find((d) => d.id === selectedId) || filteredDemands[0];
  }, [filteredDemands, selectedId]);

  const showNotice = (type: 'ok' | 'err', text: string) => {
    setFeedback({ type, text });
    window.setTimeout(() => setFeedback(null), 4000);
  };

  const handleStatusChange = async (id: string, nextStatus: DemandStatus) => {
    setBusyId(id);
    try {
      const res = await onUpdateDemandStatus(id, nextStatus);
      if (!res.ok) {
        showNotice('err', res.error || 'Erro ao actualizar o estado.');
      } else {
        showNotice('ok', `Estado actualizado para "${STATUS_LABELS[nextStatus]}".`);
      }
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteClick = async (id: string) => {
    if (confirmDeleteId !== id) {
      setConfirmDeleteId(id);
      return;
    }
    setBusyId(id);
    try {
      const res = await onDeleteDemand(id);
      setConfirmDeleteId(null);
      if (!res.ok) {
        showNotice('err', res.error || 'Não foi possível eliminar o comunicado.');
      } else {
        showNotice('ok', 'Comunicado eliminado com sucesso.');
        if (selectedId === id) setSelectedId(null);
      }
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="w-full max-w-[1160px] mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6">
      {/* Cabeçalho idêntico ao modelo */}
      <header className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b border-black/[0.06]">
        <h1 className="text-2xl sm:text-[28px] font-bold text-[#232529] tracking-[-0.02em]">
          Anúncios e Comunicados
        </h1>

        <div className="inline-flex items-center p-1 rounded-full bg-[#F2F2F7] border border-black/[0.04]">
          {canManageNotices && (
            <button
              type="button"
              onClick={() => setActiveTab('compor')}
              className={`px-4 py-1.5 rounded-full text-xs sm:text-sm font-semibold transition-all cursor-pointer ${
                activeTab === 'compor' ? 'bg-white text-[#232529] shadow-sm' : 'text-[#6E6E73] hover:text-[#232529]'
              }`}
            >
              Compor anúncio
            </button>
          )}
          <button
            type="button"
            onClick={() => setActiveTab('publicacoes')}
            className={`inline-flex items-center gap-2 px-4 py-1.5 rounded-full text-xs sm:text-sm font-semibold transition-all cursor-pointer tabular-nums ${
              activeTab === 'publicacoes' || !canManageNotices ? 'bg-white text-[#232529] shadow-sm' : 'text-[#6E6E73] hover:text-[#232529]'
            }`}
          >
            <span>Publicações</span>
            <span className="text-[11px] font-bold text-[#6E6E73]">{demands.length}</span>
          </button>
        </div>
      </header>

      {!canManageNotices && (
        <CargoReadOnlyBanner
          cargoLabel={cargoLabel}
          sectionLabel="comunicados, demandas e editais municipais"
        />
      )}

      {feedback && (
        <div
          role="status"
          className={`px-4 py-2.5 rounded-2xl text-xs font-semibold flex items-center justify-between gap-3 border ${
            feedback.type === 'ok'
              ? 'bg-[#232529] text-white border-[#232529]'
              : 'bg-[#FDECEB] text-[#C94237] border-[#E05A4F]/30'
          }`}
        >
          <span>{feedback.text}</span>
          <button type="button" onClick={() => setFeedback(null)} className="cursor-pointer opacity-70 hover:opacity-100">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {activeTab === 'compor' && canManageNotices ? (
        <AdminAnnouncementsStudio
          schools={schools}
          issuedBy={issuedBy}
          onPublish={onCreateDemand}
          onPublishedSuccess={(item) => {
            setSelectedId(item.id);
            showNotice('ok', `Publicado: ${item.referenceCode}`);
            setActiveTab('publicacoes');
          }}
        />
      ) : (
        <div className="space-y-4">
          {/* Barra de filtros + pesquisa */}
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-full bg-[#F2F2F7]">
              {([
                { id: 'todos', label: 'Todos' },
                { id: 'editais', label: 'Editais' },
                { id: 'demandas', label: 'Demandas' },
                { id: 'aberto', label: 'Em aberto' },
                { id: 'concluido', label: 'Concluídos' },
              ] as Array<{ id: PublicationFilter; label: string }>).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setFilter(opt.id)}
                  className={`px-3.5 py-1.5 rounded-full text-xs font-semibold transition-all cursor-pointer ${
                    filter === opt.id ? 'bg-white text-[#232529] shadow-xs' : 'text-[#6E6E73] hover:text-[#232529]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <div className="relative w-full md:w-72">
              <Search className="w-4 h-4 text-[#6E6E73] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Pesquisar código, título ou escola"
                className="w-full h-10 pl-10 pr-8 rounded-full bg-[#F5F5F7] text-xs sm:text-sm text-[#232529] placeholder:text-[#8E8E93] focus:outline-none focus:bg-white focus:ring-1 focus:ring-[#E05A4F]/45"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#6E6E73] hover:text-[#232529] cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          {isLoading ? (
            <div className="py-14 flex items-center justify-center gap-2 text-sm text-[#6E6E73]">
              <Loader2 className="w-4 h-4 animate-spin text-[#E05A4F]" />
              <span>A carregar publicações...</span>
            </div>
          ) : filteredDemands.length === 0 ? (
            <div className="rounded-[24px] bg-[#FAFAFC] border border-black/[0.06] py-14 px-6 text-center space-y-2">
              <Megaphone className="w-8 h-8 text-[#8E8E93] mx-auto" />
              <p className="text-sm font-semibold text-[#232529]">Nenhuma publicação encontrada</p>
              <p className="text-xs text-[#6E6E73]">
                Publique um novo Edital Oficial ou Demanda no separador &ldquo;Compor anúncio&rdquo;.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              {/* Lista master (5 colunas) */}
              <div className="lg:col-span-5 rounded-[22px] bg-white border border-black/[0.08] overflow-hidden divide-y divide-black/[0.06]">
                {filteredDemands.map((item) => {
                  const active = selectedItem?.id === item.id;
                  const receiptsList: AnnouncementSchoolReceipt[] = item.schoolReceipts
                    ? Object.values(item.schoolReceipts)
                    : [];
                  const completedCount = receiptsList.filter((r) => r.status === 'concluido').length;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setSelectedId(item.id);
                        setConfirmDeleteId(null);
                      }}
                      className={`w-full text-left p-4 transition-colors cursor-pointer ${
                        active ? 'bg-[#FDECEB]' : 'hover:bg-[#FAFAFC]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <span className="text-[11px] font-bold text-[#6E6E73] tabular-nums">
                          {item.referenceCode}
                        </span>
                        <span
                          className={`text-[11px] font-semibold ${
                            item.priority === 'urgente' ? 'text-[#E05A4F]' : 'text-[#6E6E73]'
                          }`}
                        >
                          {PRIORITY_LABELS[item.priority]}
                        </span>
                      </div>
                      <p className="text-sm font-semibold text-[#232529] leading-snug line-clamp-2">
                        {item.title}
                      </p>
                      <div className="flex items-center justify-between gap-2 mt-2 text-[11px] text-[#6E6E73]">
                        <span className="truncate">{formatTargetSchoolsLabel(item.targetSchoolNames)}</span>
                        <span className="shrink-0 font-semibold text-[#232529] tabular-nums">
                          {completedCount > 0
                            ? `${STATUS_LABELS[item.status]} · ${completedCount} esc.`
                            : STATUS_LABELS[item.status]}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Detalhe + A4 (7 colunas) */}
              {selectedItem && (
                <div className="lg:col-span-7 space-y-4 min-w-0">
                  <div className="rounded-[22px] bg-white border border-black/[0.08] p-4 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2 min-w-0">
                      <FileText className="w-4 h-4 text-[#E05A4F] shrink-0" />
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-[#232529] truncate">{selectedItem.referenceCode}</p>
                        <p className="text-[11px] text-[#6E6E73] truncate">
                          {formatAudienceLabel(selectedItem.targetAudiences)}, Prazo: {formatDatePt(selectedItem.dueDate)}
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {canManageNotices && (
                        <select
                          value={selectedItem.status}
                          disabled={busyId === selectedItem.id}
                          onChange={(e) => handleStatusChange(selectedItem.id, e.target.value as DemandStatus)}
                          className="h-9 px-3 rounded-full bg-[#F5F5F7] text-xs font-semibold text-[#232529] focus:outline-none focus:ring-1 focus:ring-[#E05A4F] cursor-pointer"
                          aria-label="Estado da publicação"
                        >
                          {(['aberto', 'em_curso', 'concluido', 'arquivado'] as DemandStatus[]).map((st) => (
                            <option key={st} value={st}>
                              {STATUS_LABELS[st]}
                            </option>
                          ))}
                        </select>
                      )}

                      <button
                        type="button"
                        onClick={() => void exportDemandEditalPdf(selectedItem)}
                        className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-full bg-[#E05A4F] hover:bg-[#C94237] text-white text-xs font-semibold transition-colors cursor-pointer"
                      >
                        <FileDown className="w-3.5 h-3.5" />
                        <span>Exportar PDF</span>
                      </button>

                      {canManageNotices && (
                        <button
                          type="button"
                          disabled={busyId === selectedItem.id}
                          onClick={() => void handleDeleteClick(selectedItem.id)}
                          className={`inline-flex items-center gap-1.5 h-9 px-3.5 rounded-full text-xs font-semibold transition-colors cursor-pointer ${
                            confirmDeleteId === selectedItem.id
                              ? 'bg-[#C94237] text-white'
                              : 'bg-[#F5F5F7] text-[#6E6E73] hover:text-[#C94237] hover:bg-[#FDECEB]'
                          }`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>{confirmDeleteId === selectedItem.id ? 'Confirmar' : 'Eliminar'}</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {selectedItem.schoolReceipts && Object.keys(selectedItem.schoolReceipts).length > 0 && (() => {
                    const receiptRows: AnnouncementSchoolReceipt[] = Object.values(selectedItem.schoolReceipts || {});
                    return (
                      <div className="rounded-[20px] bg-[#FAFAFC] border border-black/[0.06] px-4 py-3 space-y-2">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-semibold text-[#232529]">
                            Confirmações das Escolas
                          </span>
                          <span className="text-[#6E6E73] tabular-nums">
                            {receiptRows.filter((r) => r.status === 'concluido').length} cumpridas ·{' '}
                            {receiptRows.filter((r) => r.status === 'em_curso').length} em curso
                          </span>
                        </div>
                        <div className="divide-y divide-black/[0.05]">
                          {receiptRows
                            .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))
                            .map((receipt) => (
                              <div
                                key={receipt.schoolKey}
                                className="py-1.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                              >
                                <span className="font-medium text-[#232529] truncate">
                                  {receipt.schoolName}
                                </span>
                                <span className="text-[11px] text-[#6E6E73] tabular-nums">
                                  <span
                                    className={`font-semibold ${
                                      receipt.status === 'concluido' ? 'text-[#232529]' : 'text-[#E05A4F]'
                                    }`}
                                  >
                                    {STATUS_LABELS[receipt.status]}
                                  </span>
                                  {receipt.updatedByName ? ` · ${receipt.updatedByName}` : ''}
                                  {` · ${formatDatePt(receipt.updatedAt)}`}
                                </span>
                              </div>
                            ))}
                        </div>
                      </div>
                    );
                  })()}

                  <OfficialAnnouncementA4Sheet
                    kind={selectedItem.kind}
                    referenceCode={selectedItem.referenceCode}
                    title={selectedItem.title}
                    description={selectedItem.description}
                    priority={selectedItem.priority}
                    targetSchoolNames={selectedItem.targetSchoolNames}
                    targetAudiences={selectedItem.targetAudiences}
                    dueDate={selectedItem.dueDate}
                    createdAt={selectedItem.createdAt}
                    issuedBy={selectedItem.issuedBy}
                    showDigitalOriginNote
                  />
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
