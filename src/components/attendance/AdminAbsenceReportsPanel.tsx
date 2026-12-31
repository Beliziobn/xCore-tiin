import React, { useEffect, useMemo, useState } from 'react';
import {
  Search,
  RefreshCw,
  Download,
  Eye,
  CheckCircle2,
  RotateCcw,
  Clock,
  FileText,
} from 'lucide-react';
import { ModalShell } from '../ui/SigrePrimitives';
import { Textarea } from '@/components/ui/textarea';
import {
  ABSENCE_REPORTS_UPDATED_EVENT,
  formatDatePtShort,
  getStoredAbsenceReports,
  reviewAbsenceReportByAdmin,
  syncAbsenceReportsFromCloud,
  type AbsenceReportRecord,
  type AbsenceReportStatus,
} from '../../utils/absenceReportStorage';
import { exportAbsenceReportOfficialPdf } from '../../utils/absenceReportPdfGenerator';

interface AdminAbsenceReportsPanelProps {
  adminName: string;
  showToast?: (msg: string) => void;
  onPendingCountChange?: (count: number) => void;
}

function getStatusVisual(status: AbsenceReportStatus): {
  label: string;
  textClass: string;
  Icon: React.ComponentType<{ className?: string }>;
} {
  if (status === 'homologado') {
    return { label: 'Homologado (Visto)', textClass: 'text-[#232529]', Icon: CheckCircle2 };
  }
  if (status === 'devolvido') {
    return { label: 'Devolvido à Escola', textClass: 'text-[#f75142]', Icon: RotateCcw };
  }
  return { label: 'Aguardando Visto', textClass: 'text-[#6E6E73]', Icon: Clock };
}

export const AdminAbsenceReportsPanel: React.FC<AdminAbsenceReportsPanelProps> = ({
  adminName,
  showToast,
  onPendingCountChange,
}) => {
  const [reports, setReports] = useState<AbsenceReportRecord[]>(() => getStoredAbsenceReports());
  const [isSyncing, setIsSyncing] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'todos' | AbsenceReportStatus>('todos');
  const [monthFilter, setMonthFilter] = useState<string>('todos');
  const [selectedReport, setSelectedReport] = useState<AbsenceReportRecord | null>(null);
  const [despachoText, setDespachoText] = useState('');
  const [isReviewing, setIsReviewing] = useState(false);
  const [exportingId, setExportingId] = useState<string | null>(null);

  useEffect(() => {
    const refresh = () => {
      const list = getStoredAbsenceReports();
      setReports(list);
      onPendingCountChange?.(list.filter((r) => r.status === 'submetido').length);
    };
    refresh();
    setIsSyncing(true);
    void syncAbsenceReportsFromCloud()
      .then((list) => {
        setReports(list);
        onPendingCountChange?.(list.filter((r) => r.status === 'submetido').length);
      })
      .finally(() => setIsSyncing(false));

    window.addEventListener(ABSENCE_REPORTS_UPDATED_EVENT, refresh);
    window.addEventListener('sigre-data-synced', refresh);
    return () => {
      window.removeEventListener(ABSENCE_REPORTS_UPDATED_EVENT, refresh);
      window.removeEventListener('sigre-data-synced', refresh);
    };
  }, [onPendingCountChange]);

  const counts = useMemo(() => {
    let submetido = 0;
    let homologado = 0;
    let devolvido = 0;
    reports.forEach((r) => {
      if (r.status === 'homologado') homologado += 1;
      else if (r.status === 'devolvido') devolvido += 1;
      else submetido += 1;
    });
    return { total: reports.length, submetido, homologado, devolvido };
  }, [reports]);

  const availableMonths = useMemo(() => {
    const map = new Map<string, string>();
    reports.forEach((r) => {
      if (r.periodMonth && !map.has(r.periodMonth)) {
        map.set(r.periodMonth, r.periodLabel || r.periodMonth);
      }
    });
    return Array.from(map.entries()).sort((a, b) => b[0].localeCompare(a[0]));
  }, [reports]);

  const filteredReports = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return reports.filter((r) => {
      if (statusFilter !== 'todos' && r.status !== statusFilter) return false;
      if (monthFilter !== 'todos' && r.periodMonth !== monthFilter) return false;
      if (q) {
        const hay = `${r.protocolo} ${r.schoolName} ${r.submittedBy} ${r.periodLabel}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [reports, statusFilter, monthFilter, searchQuery]);

  const handleManualSync = async () => {
    setIsSyncing(true);
    try {
      const list = await syncAbsenceReportsFromCloud({ force: true });
      setReports(list);
      onPendingCountChange?.(list.filter((r) => r.status === 'submetido').length);
      showToast?.('Lista de relatórios de faltas sincronizada com sucesso.');
    } finally {
      setIsSyncing(false);
    }
  };

  const handleOpenReport = (report: AbsenceReportRecord) => {
    setSelectedReport(report);
    setDespachoText(report.dmeDespacho || '');
  };

  const handleExportPdf = async (report: AbsenceReportRecord) => {
    if (exportingId) return;
    setExportingId(report.id);
    try {
      await exportAbsenceReportOfficialPdf(report);
      showToast?.(`PDF oficial (${report.protocolo}) descarregado.`);
    } catch (err) {
      console.error('[AdminAbsenceReportsPanel] Erro ao gerar PDF:', err);
      showToast?.('Falha ao gerar o PDF oficial. Tente novamente.');
    } finally {
      setExportingId(null);
    }
  };

  const handleDecision = async (decision: 'homologado' | 'devolvido') => {
    if (!selectedReport || isReviewing) return;
    if (decision === 'devolvido' && !despachoText.trim()) {
      showToast?.('Indique no despacho o motivo da devolução à Direcção Escolar.');
      return;
    }
    setIsReviewing(true);
    try {
      const res = await reviewAbsenceReportByAdmin({
        reportId: selectedReport.id,
        decision,
        despacho: despachoText,
        adminName,
      });
      if (res.ok && res.report) {
        const nextList = getStoredAbsenceReports();
        setReports(nextList);
        setSelectedReport(res.report);
        onPendingCountChange?.(nextList.filter((r) => r.status === 'submetido').length);
        showToast?.(
          decision === 'homologado'
            ? `Relatório ${res.report.protocolo} (${res.report.schoolName}) homologado com Visto da DME.`
            : `Relatório ${res.report.protocolo} devolvido à Direcção Escolar com despacho registado.`
        );
      }
    } finally {
      setIsReviewing(false);
    }
  };

  return (
    <section className="space-y-5">
      {/* Faixa KPI de Recepção DME (Single-Elevation) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 bg-white border border-[#E5E7EB] rounded-2xl divide-y lg:divide-y-0 lg:divide-x divide-[#E5E7EB] tabular-nums">
        <div className="p-4 sm:p-5">
          <div className="text-xs text-[#6E6E73]">Relatórios Recebidos</div>
          <div className="text-2xl font-bold text-[#1E2024] mt-1">{counts.total}</div>
          <div className="text-[11px] text-[#6E6E73] mt-0.5">Rede escolar do Quêssua</div>
        </div>
        <div className="p-4 sm:p-5">
          <div className="text-xs text-[#6E6E73]">Aguardando Visto DME</div>
          <div className="text-2xl font-bold text-[#383B42] mt-1">{counts.submetido}</div>
          <div className="text-[11px] text-[#6E6E73] mt-0.5">Pendentes de despacho</div>
        </div>
        <div className="p-4 sm:p-5">
          <div className="text-xs text-[#6E6E73]">Homologados</div>
          <div className="text-2xl font-bold text-[#232529] mt-1">{counts.homologado}</div>
          <div className="text-[11px] text-[#6E6E73] mt-0.5">Visto oficial concedido</div>
        </div>
        <div className="p-4 sm:p-5">
          <div className="text-xs text-[#6E6E73]">Devolvidos</div>
          <div className="text-2xl font-bold text-[#f75142] mt-1">{counts.devolvido}</div>
          <div className="text-[11px] text-[#6E6E73] mt-0.5">Em esclarecimento na escola</div>
        </div>
      </div>

      {/* Barra de Filtros e Pesquisa */}
      <div className="bg-white border border-[#E5E7EB] rounded-2xl p-4 space-y-3.5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="inline-flex items-center gap-1 p-1 bg-[#F3F5F8] rounded-lg overflow-x-auto scrollbar-none max-w-full tabular-nums">
            {(
              [
                { key: 'todos', label: `Todos (${counts.total})` },
                { key: 'submetido', label: `Aguardando Visto (${counts.submetido})` },
                { key: 'homologado', label: `Homologados (${counts.homologado})` },
                { key: 'devolvido', label: `Devolvidos (${counts.devolvido})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setStatusFilter(tab.key)}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  statusFilter === tab.key
                    ? 'bg-white text-[#1E2024] shadow-xs'
                    : 'text-[#6E6E73] hover:text-[#1E2024]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 sm:flex-initial min-w-[210px]">
              <Search className="w-3.5 h-3.5 text-[#8E929B] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Pesquisar escola, protocolo ou director..."
                className="w-full h-9 pl-8.5 pr-3 rounded-lg border border-[#D4D7DD] bg-white text-xs text-[#1E2024] placeholder:text-[#8E929B] focus:outline-none focus:border-[#232529]"
              />
            </div>

            <select
              value={monthFilter}
              onChange={(e) => setMonthFilter(e.target.value)}
              aria-label="Filtrar por mês"
              className="h-9 px-3 rounded-lg border border-[#D4D7DD] bg-white text-xs font-medium text-[#1E2024] focus:outline-none focus:border-[#232529]"
            >
              <option value="todos">Todos os períodos</option>
              {availableMonths.map(([monthKey, label]) => (
                <option key={monthKey} value={monthKey}>
                  {label}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={handleManualSync}
              disabled={isSyncing}
              className="h-9 px-3.5 rounded-lg border border-[#D4D7DD] bg-white hover:bg-[#F7F8FA] text-[#1E2024] text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
              Sincronizar
            </button>
          </div>
        </div>

        {/* Tabela Principal de Relatórios de Faltas */}
        {filteredReports.length === 0 ? (
          <div className="py-12 px-4 text-center border border-[#EFEFEF] rounded-xl">
            <FileText className="w-8 h-8 text-[#9CA3AF] mx-auto mb-2.5" />
            <p className="text-sm font-semibold text-[#1E2024]">
              {reports.length === 0
                ? 'Ainda não foram recebidos relatórios de faltas das escolas'
                : 'Nenhum relatório corresponde aos filtros seleccionados'}
            </p>
            <p className="text-xs text-[#6E6E73] mt-1 max-w-md mx-auto">
              Assim que um Director Escolar clicar em &ldquo;Relatório de Faltas → DME&rdquo; no Livro de
              Ponto, o mapa consolidado aparecerá aqui para apreciação, despacho e descarga em PDF oficial.
            </p>
          </div>
        ) : (
          <div className="border border-[#E5E7EB] rounded-xl overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs tabular-nums">
              <thead>
                <tr className="bg-[#F8F9FA] border-b border-[#E5E7EB] text-[#4B5563]">
                  <th className="py-3 px-3.5 font-semibold">Protocolo</th>
                  <th className="py-3 px-3.5 font-semibold">Unidade Escolar / Remetente</th>
                  <th className="py-3 px-3.5 font-semibold">Período</th>
                  <th className="py-3 px-3.5 font-semibold text-right">Faltas Docentes</th>
                  <th className="py-3 px-3.5 font-semibold text-right">Faltas Discentes</th>
                  <th className="py-3 px-3.5 font-semibold">Estado DME</th>
                  <th className="py-3 px-3.5 font-semibold text-right">Acções</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFEFEF]">
                {filteredReports.map((rep) => {
                  const st = getStatusVisual(rep.status);
                  const StatusIcon = st.Icon;
                  return (
                    <tr key={rep.id} className="hover:bg-[#FAFAFB] transition-colors">
                      <td className="py-3 px-3.5 font-mono font-bold text-[#1E2024] whitespace-nowrap">
                        {rep.protocolo}
                      </td>
                      <td className="py-3 px-3.5">
                        <div className="font-semibold text-[#1E2024]">{rep.schoolName}</div>
                        <div className="text-[11px] text-[#6E6E73]">
                          {rep.submittedBy} · {formatDatePtShort(rep.submittedAt)}
                        </div>
                      </td>
                      <td className="py-3 px-3.5 text-[#374151] whitespace-nowrap">
                        {rep.periodLabel}
                      </td>
                      <td className="py-3 px-3.5 text-right">
                        <span className="font-bold text-[#1E2024]">{rep.summary.faltasDocentes}</span>
                        <span className="text-[11px] text-[#6E6E73] block">
                          {rep.summary.taxaAssiduidadeDocente === null
                            ? 'Sem reg.'
                            : `${rep.summary.taxaAssiduidadeDocente}% assid.`}
                        </span>
                      </td>
                      <td className="py-3 px-3.5 text-right">
                        <span className="font-bold text-[#1E2024]">{rep.summary.faltasDiscentes}</span>
                        <span className="text-[11px] text-[#6E6E73] block">
                          {rep.summary.taxaAssiduidadeDiscente === null
                            ? 'Sem reg.'
                            : `${rep.summary.taxaAssiduidadeDiscente}% assid.`}
                        </span>
                      </td>
                      <td className="py-3 px-3.5 whitespace-nowrap">
                        <span className={`inline-flex items-center gap-1.5 font-semibold ${st.textClass}`}>
                          <StatusIcon className="w-3.5 h-3.5" />
                          {st.label}
                        </span>
                      </td>
                      <td className="py-3 px-3.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleOpenReport(rep)}
                            className="h-8 px-3 rounded-md bg-[#232529] hover:bg-[#111214] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            Analisar
                          </button>
                          <button
                            type="button"
                            onClick={() => handleExportPdf(rep)}
                            disabled={Boolean(exportingId)}
                            className="h-8 px-2.5 rounded-md border border-[#D4D7DD] bg-white hover:bg-[#F3F5F8] text-[#1E2024] text-xs font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                            title="Descarregar PDF Oficial Institucional"
                          >
                            <Download className="w-3.5 h-3.5" />
                            PDF
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Modal de Análise Completa e Despacho DME */}
      <ModalShell
        id="admin-absence-report-detail-modal"
        isOpen={Boolean(selectedReport)}
        onClose={() => setSelectedReport(null)}
        size="xl"
        mobileFullScreen
        title={
          selectedReport
            ? `Relatório Oficial de Faltas · ${selectedReport.protocolo}`
            : 'Relatório Oficial de Faltas'
        }
        subtitle={
          selectedReport
            ? `${selectedReport.schoolName} · ${selectedReport.periodLabel} · Remetido por ${selectedReport.submittedBy}`
            : undefined
        }
        footer={
          selectedReport ? (
            <div className="w-full flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5">
              <button
                type="button"
                onClick={() => handleExportPdf(selectedReport)}
                disabled={Boolean(exportingId)}
                className="h-10 px-4 rounded-lg border border-[#D4D7DD] bg-white hover:bg-[#F7F8FA] text-[#1E2024] text-xs font-semibold inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
              >
                <Download className="w-4 h-4" />
                {exportingId === selectedReport.id ? 'A gerar PDF...' : 'Baixar PDF Oficial'}
              </button>

              <div className="flex flex-wrap items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => handleDecision('devolvido')}
                  disabled={isReviewing}
                  className="h-10 px-4 rounded-lg border border-[#FCA5A5] bg-white hover:bg-[#FEF2F2] text-[#DC2626] text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Devolver para Esclarecimento
                </button>
                <button
                  type="button"
                  onClick={() => handleDecision('homologado')}
                  disabled={isReviewing}
                  className="h-10 px-4 rounded-lg bg-[#232529] hover:bg-[#383B42] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  {isReviewing ? 'A registar despacho...' : 'Homologar / Dar Visto DME'}
                </button>
              </div>
            </div>
          ) : null
        }
      >
        {selectedReport && (
          <div className="space-y-6">
            {/* Resumo Estrutural */}
            <div className="grid grid-cols-2 sm:grid-cols-4 border border-[#E5E7EB] rounded-lg divide-y sm:divide-y-0 sm:divide-x divide-[#E5E7EB] bg-[#FAFAFB] tabular-nums">
              <div className="p-3.5">
                <div className="text-xs text-[#6E6E73]">Faltas Docentes</div>
                <div className="text-xl font-bold text-[#1E2024] mt-1">
                  {selectedReport.summary.faltasDocentes}
                </div>
                <div className="text-[11px] text-[#6E6E73] mt-0.5">
                  {selectedReport.summary.faltasDocentesJustificadas} just. ·{' '}
                  {selectedReport.summary.faltasDocentesInjustificadas} inj.
                </div>
              </div>
              <div className="p-3.5">
                <div className="text-xs text-[#6E6E73]">Assiduidade Docente</div>
                <div className="text-xl font-bold text-[#1E2024] mt-1">
                  {selectedReport.summary.taxaAssiduidadeDocente === null
                    ? '—'
                    : `${selectedReport.summary.taxaAssiduidadeDocente}%`}
                </div>
                <div className="text-[11px] text-[#6E6E73] mt-0.5">
                  {selectedReport.summary.totalRegistosDocentes} registo(s)
                </div>
              </div>
              <div className="p-3.5">
                <div className="text-xs text-[#6E6E73]">Faltas Discentes</div>
                <div className="text-xl font-bold text-[#1E2024] mt-1">
                  {selectedReport.summary.faltasDiscentes}
                </div>
                <div className="text-[11px] text-[#6E6E73] mt-0.5">
                  {selectedReport.summary.alunosComFaltas} aluno(s)
                </div>
              </div>
              <div className="p-3.5">
                <div className="text-xs text-[#6E6E73]">Assiduidade Discente</div>
                <div className="text-xl font-bold text-[#1E2024] mt-1">
                  {selectedReport.summary.taxaAssiduidadeDiscente === null
                    ? '—'
                    : `${selectedReport.summary.taxaAssiduidadeDiscente}%`}
                </div>
                <div className="text-[11px] text-[#6E6E73] mt-0.5">
                  {selectedReport.summary.totalTurmasAvaliadas} turma(s)
                </div>
              </div>
            </div>

            {/* Secção I: Faltas Docentes */}
            <div className="space-y-2">
              <h4 className="text-xs font-semibold text-[#1E2024]">
                I. Relação Nominal de Faltas Docentes ({selectedReport.teacherAbsenceRows.length})
              </h4>
              <div className="border border-[#E5E7EB] rounded-lg overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs tabular-nums">
                  <thead>
                    <tr className="bg-[#F8F9FA] border-b border-[#E5E7EB] text-[#4B5563]">
                      <th className="py-2.5 px-3 font-semibold">Docente</th>
                      <th className="py-2.5 px-3 font-semibold">Turno</th>
                      <th className="py-2.5 px-3 font-semibold">Data</th>
                      <th className="py-2.5 px-3 font-semibold">Situação</th>
                      <th className="py-2.5 px-3 font-semibold">Justificativa / Observação</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EFEFEF]">
                    {selectedReport.teacherAbsenceRows.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="py-4 px-3 text-center text-[#6E6E73]">
                          Nada a constar. Nenhuma falta docente registada neste período.
                        </td>
                      </tr>
                    ) : (
                      selectedReport.teacherAbsenceRows.map((row, idx) => (
                        <tr key={`${row.teacherId}-${row.date}-${idx}`}>
                          <td className="py-2.5 px-3 font-medium text-[#1E2024]">{row.teacherName}</td>
                          <td className="py-2.5 px-3 text-[#4B5563]">{row.shift}</td>
                          <td className="py-2.5 px-3 text-[#4B5563]">{formatDatePtShort(row.date)}</td>
                          <td className="py-2.5 px-3 font-semibold">
                            <span className={row.justified ? 'text-[#232529]' : 'text-[#f75142]'}>
                              {row.justified ? 'Justificada' : 'Injustificada'}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-[#4B5563]">{row.observacao}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Secção II: Mapa Discente por Turma */}
            <div className="space-y-2">
              <h4 className="text-xs font-semibold text-[#1E2024]">
                II. Mapa Consolidado Discente por Turma ({selectedReport.studentTurmaSummaries.length})
              </h4>
              <div className="border border-[#E5E7EB] rounded-lg overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs tabular-nums">
                  <thead>
                    <tr className="bg-[#F8F9FA] border-b border-[#E5E7EB] text-[#4B5563]">
                      <th className="py-2.5 px-3 font-semibold">Turma / Classe</th>
                      <th className="py-2.5 px-3 font-semibold text-right">Alunos Aval.</th>
                      <th className="py-2.5 px-3 font-semibold text-right">Chamadas</th>
                      <th className="py-2.5 px-3 font-semibold text-right">Presenças</th>
                      <th className="py-2.5 px-3 font-semibold text-right">Faltas</th>
                      <th className="py-2.5 px-3 font-semibold text-right">Taxa</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EFEFEF]">
                    {selectedReport.studentTurmaSummaries.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-4 px-3 text-center text-[#6E6E73]">
                          Sem registos de chamada discente contabilizados neste período.
                        </td>
                      </tr>
                    ) : (
                      selectedReport.studentTurmaSummaries.map((row) => (
                        <tr key={row.turma}>
                          <td className="py-2.5 px-3 font-medium text-[#1E2024]">{row.turma}</td>
                          <td className="py-2.5 px-3 text-right text-[#4B5563]">{row.totalAlunosComRegisto}</td>
                          <td className="py-2.5 px-3 text-right text-[#4B5563]">{row.totalRegistos}</td>
                          <td className="py-2.5 px-3 text-right text-[#4B5563]">{row.presencas}</td>
                          <td className="py-2.5 px-3 text-right font-semibold text-[#1E2024]">{row.faltas}</td>
                          <td className="py-2.5 px-3 text-right font-semibold text-[#1E2024]">
                            {row.taxaAssiduidade === null ? '—' : `${row.taxaAssiduidade}%`}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Observações da Direcção Escolar */}
            <div className="p-3.5 rounded-lg border border-[#E5E7EB] bg-[#FAFAFB] space-y-1">
              <div className="text-xs font-semibold text-[#1E2024]">
                Parecer da Direcção Escolar ({selectedReport.submittedBy})
              </div>
              <p className="text-xs text-[#374151] leading-relaxed">
                {selectedReport.directorObservations ||
                  'Sem observações adicionais declaradas pela Direcção Escolar.'}
              </p>
            </div>

            {/* Despacho Oficial da DME */}
            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-[#1E2024]">
                Despacho Oficial da Direcção Municipal da Educação (DME)
              </label>
              <Textarea
                rows={3}
                value={despachoText}
                onChange={(e) => setDespachoText(e.target.value)}
                placeholder="Ex: Visto e homologado pela DME. Arquive-se para efeitos de efectividade mensal e processamento salarial."
                className="w-full rounded-lg border border-[#D4D7DD] bg-white text-xs text-[#1E2024] placeholder:text-[#8E929B] p-3 focus-visible:ring-2 focus-visible:ring-[#232529]/15 resize-none"
              />
              {selectedReport.dmeReviewedBy && (
                <p className="text-[11px] text-[#6E6E73]">
                  Último despacho por <strong>{selectedReport.dmeReviewedBy}</strong> em{' '}
                  {formatDatePtShort(selectedReport.dmeReviewedAt)}.
                </p>
              )}
            </div>
          </div>
        )}
      </ModalShell>
    </section>
  );
};
