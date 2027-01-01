import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  Loader2,
  RefreshCw,
  ShieldCheck,
  X,
} from 'lucide-react';
import type { AdminAuditItem } from '../../types/audit';
import type { UserAccount } from '../../types';
import { AuditLogger } from '../../services/auditLogger';
import { buildSigreAuthHeaders } from '../../utils/authHeaders';
import {
  enrichAndFilterAuditEntries,
  formatAuditDateTimePt,
  mapUiSectionToAuditPage,
  type EnrichedAuditEntry,
} from '../../utils/auditExtract';
import { drawTrackedText, PDF_TRACKING } from '../../utils/pdfTypography';

export type AuditPanelMode =
  | 'dmeq'
  | 'director'
  | 'subdirector'
  | 'professor'
  | 'encarregado';

export interface ScopedAuditPanelProps {
  mode: AuditPanelMode;
  currentUser?: UserAccount | null;
  hideTitle?: boolean;
  authFetch?: (url: string, init?: RequestInit) => Promise<Response>;
  initialLogs?: AdminAuditItem[];
  schoolNames?: string[];
  allowPdfExport?: boolean;
}

type DatePreset = 'all' | 'today' | '7d' | '30d';

const ROWS_PER_PAGE = 15;

function toYmd(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function mapLocalLogsToAdminItems(
  currentUser?: UserAccount | null,
  mode?: AuditPanelMode
): AdminAuditItem[] {
  try {
    const rawLogs = AuditLogger.getAuditLogs();
    const myId = String(currentUser?.id || '').trim().toLowerCase();
    const myEmail = String(currentUser?.email || '').trim().toLowerCase();
    const myName = `${currentUser?.firstName || ''} ${currentUser?.lastName || ''}`.trim();

    return rawLogs
      .filter((log) => {
        if (mode === 'dmeq') return true;
        const actorId = String(log.actorId || '').trim().toLowerCase();
        const actorEmail = String(log.actorEmail || '').trim().toLowerCase();
        if (myId && actorId === myId) return true;
        if (myEmail && actorEmail === myEmail) return true;
        return false;
      })
      .map((log) => ({
        id: log.id,
        timestamp: formatAuditDateTimePt(Date.parse(log.timestamp), log.timestamp),
        isoTimestamp: log.timestamp,
        actor: log.actorEmail || log.actorId || 'sistema',
        actorName:
          (myEmail && log.actorEmail?.toLowerCase() === myEmail && myName) ||
          log.actorEmail ||
          log.actorId,
        actorRole: log.actorRole,
        actorId: log.actorId,
        action: log.action,
        target: log.targetId || log.targetType || '-',
        detail: log.details,
        page: mapUiSectionToAuditPage(String(log.targetType || '')),
      }));
  } catch {
    return [];
  }
}

function mergeAuditLists(primary: AdminAuditItem[], secondary: AdminAuditItem[]): AdminAuditItem[] {
  const byId = new Map<string, AdminAuditItem>();
  [...primary, ...secondary].forEach((item) => {
    if (!item || !item.id) return;
    if (!byId.has(item.id)) byId.set(item.id, item);
  });
  return Array.from(byId.values());
}

async function generateClientExtractPdfBlob(
  entries: EnrichedAuditEntry[],
  actorDisplayName: string
): Promise<Blob> {
  const { loadJsPdfSafe } = await import('../../utils/safeDynamicImport');
  const { jsPDF } = await loadJsPdfSafe();
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageW = 210;
  const pageH = 297;
  const marginX = 16;
  const innerW = pageW - marginX * 2;
  const issuedStr = formatAuditDateTimePt(Date.now()).split(',')[0];

  const drawHeader = () => {
    doc.setFont('times', 'bold');
    doc.setFontSize(14);
    doc.setTextColor(224, 90, 79);
    doc.text('SIGRE', marginX, 20);
    doc.setTextColor(31, 31, 31);
    doc.setFont('times', 'bold');
    doc.setFontSize(13);
    drawTrackedText(doc, 'Estrato de Auditoria', marginX + 20, 20, {
      tracking: PDF_TRACKING.subtle,
    });
    doc.setFontSize(11);
    doc.text(actorDisplayName, pageW - marginX, 20, { align: 'right' });

    doc.setDrawColor(31, 31, 31);
    doc.setLineWidth(0.5);
    doc.line(marginX, 25, pageW - marginX, 25);

    doc.setFont('times', 'bold');
    doc.setFontSize(9.5);
    doc.text(`Data de Emissão: ${issuedStr}`, pageW - marginX, 32, { align: 'right' });
  };

  drawHeader();
  let y = 42;

  const colWidths = [34, 30, innerW - 88, 24];
  const colHeaders = ['Data', 'Página', 'Assunto', 'Duração'];
  const drawTableHeader = (topY: number) => {
    doc.setFont('times', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(31, 31, 31);
    let cx = marginX;
    colHeaders.forEach((h, i) => {
      doc.text(h, cx + colWidths[i] / 2, topY, { align: 'center' });
      cx += colWidths[i];
    });
    doc.setDrawColor(225, 227, 232);
    doc.setLineWidth(0.25);
    doc.line(marginX, topY + 2.5, pageW - marginX, topY + 2.5);
  };

  drawTableHeader(y);
  y += 8;

  const rows = entries.slice(0, 200);
  doc.setFont('times', 'normal');
  doc.setFontSize(8.5);
  rows.forEach((row) => {
    const lines = doc.splitTextToSize(String(row.summaryText || '-'), colWidths[2] - 4);
    const rowH = Math.max(7, lines.length * 4 + 2.5);
    if (y + rowH > pageH - 22) {
      doc.addPage();
      drawHeader();
      y = 42;
      drawTableHeader(y);
      y += 8;
      doc.setFont('times', 'normal');
      doc.setFontSize(8.5);
    }

    let cx = marginX;
    doc.text(String(row.displayTimestamp || '-'), cx + colWidths[0] / 2, y, {
      align: 'center',
    });
    cx += colWidths[0];
    doc.text(String(row.resolvedPage || '-'), cx + colWidths[1] / 2, y, {
      align: 'center',
    });
    cx += colWidths[1];
    doc.text(lines, cx + colWidths[2] / 2, y, { align: 'center' });
    cx += colWidths[2];
    doc.text(String(row.durationLabel || '-'), cx + colWidths[3] / 2, y, {
      align: 'center',
    });
    y += rowH;
  });

  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setFillColor(224, 90, 79);
    doc.rect(marginX, pageH - 14, 1.3, 5, 'F');
    doc.setFont('times', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(60, 64, 67);
    doc.text(`página ${p} de ${totalPages}`, marginX + 4, pageH - 10.2);
  }

  return doc.output('blob');
}

export const ScopedAuditPanel: React.FC<ScopedAuditPanelProps> = ({
  mode,
  currentUser,
  hideTitle = false,
  authFetch,
  initialLogs = [],
  schoolNames = [],
  allowPdfExport = true,
}) => {
  const isDmeq = mode === 'dmeq';
  const endpoint = mode === 'encarregado' ? '/api/guardian/audit-logs' : '/api/admin/audit-logs';

  const [rawLogs, setRawLogs] = useState<AdminAuditItem[]>(() =>
    mergeAuditLists(initialLogs, mapLocalLogsToAdminItems(currentUser, mode))
  );
  const [availableActors, setAvailableActors] = useState<
    Array<{ actor: string; actorName: string; actorRole: string; schoolName?: string }>
  >([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Filtros
  const [datePreset, setDatePreset] = useState<DatePreset>('all');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [pageFilter, setPageFilter] = useState('todas');
  const [selectedActor, setSelectedActor] = useState('');
  const [selectedRole, setSelectedRole] = useState('');
  const [selectedSchool, setSelectedSchool] = useState('');
  const [currentPage, setCurrentPage] = useState(1);

  // Pré-visualização modal de PDF (sem window.open por compatibilidade iframe)
  const [previewBlobUrl, setPreviewBlobUrl] = useState<string | null>(null);
  const [previewFileName, setPreviewFileName] = useState('estrato-auditoria.pdf');

  useEffect(() => {
    return () => {
      if (previewBlobUrl) URL.revokeObjectURL(previewBlobUrl);
    };
  }, [previewBlobUrl]);

  const performFetch = useCallback(
    async (url: string, init?: RequestInit): Promise<Response> => {
      if (authFetch) return authFetch(url, init);
      const headers = await buildSigreAuthHeaders({
        ...(init?.headers as Record<string, string> | undefined),
        'x-sigre-page': 'Auditoria',
        ...(currentUser?.role ? { 'x-sigre-actor-role': currentUser.role } : {}),
      });
      return fetch(url, { ...init, headers });
    },
    [authFetch, currentUser?.role]
  );

  const loadLogs = useCallback(async () => {
    setIsLoading(true);
    setErrorMsg(null);
    const localItems = mapLocalLogsToAdminItems(currentUser, mode);
    try {
      const qs = new URLSearchParams();
      if (isDmeq && selectedActor) qs.set('actor', selectedActor);
      if (isDmeq && selectedRole) qs.set('role', selectedRole);
      if (isDmeq && selectedSchool) qs.set('school', selectedSchool);
      const url = qs.toString() ? `${endpoint}?${qs.toString()}` : endpoint;
      const res = await performFetch(url, { method: 'GET' });
      if (res.ok) {
        const data = await res.json();
        const serverLogs: AdminAuditItem[] = Array.isArray(data?.logs) ? data.logs : [];
        if (Array.isArray(data?.availableActors)) {
          setAvailableActors(data.availableActors);
        }
        setRawLogs(mergeAuditLists(serverLogs, selectedActor ? [] : localItems));
      } else {
        setRawLogs(mergeAuditLists(initialLogs, localItems));
      }
    } catch {
      setRawLogs(mergeAuditLists(initialLogs, localItems));
    } finally {
      setIsLoading(false);
    }
  }, [
    currentUser,
    endpoint,
    initialLogs,
    isDmeq,
    mode,
    performFetch,
    selectedActor,
    selectedRole,
    selectedSchool,
  ]);

  useEffect(() => {
    void loadLogs();
  }, [loadLogs]);

  const applyDatePreset = (preset: DatePreset) => {
    setDatePreset(preset);
    setCurrentPage(1);
    const today = new Date();
    if (preset === 'all') {
      setFromDate('');
      setToDate('');
      return;
    }
    if (preset === 'today') {
      const s = toYmd(today);
      setFromDate(s);
      setToDate(s);
      return;
    }
    const start = new Date(today);
    start.setDate(today.getDate() - (preset === '7d' ? 6 : 29));
    setFromDate(toYmd(start));
    setToDate(toYmd(today));
  };

  const { entries: filteredEntries, distinctPages } = useMemo(
    () =>
      enrichAndFilterAuditEntries(rawLogs, {
        fromDate,
        toDate,
        pageFilter,
      }),
    [fromDate, pageFilter, rawLogs, toDate]
  );

  const totalPages = Math.max(1, Math.ceil(filteredEntries.length / ROWS_PER_PAGE));
  const safePage = Math.min(currentPage, totalPages);
  const visibleRows = filteredEntries.slice(
    (safePage - 1) * ROWS_PER_PAGE,
    safePage * ROWS_PER_PAGE
  );

  const actorDisplayName = useMemo(() => {
    if (isDmeq && selectedActor) {
      const found = availableActors.find((a) => a.actor === selectedActor);
      return found?.actorName || selectedActor;
    }
    const raw = `${currentUser?.firstName || ''} ${currentUser?.lastName || ''}`.trim();
    return raw || currentUser?.email || 'Utilizador SIGRE';
  }, [availableActors, currentUser, isDmeq, selectedActor]);

  const handleExtractPdf = async (preview: boolean) => {
    if (fromDate && toDate && fromDate > toDate) {
      setErrorMsg('A data inicial não pode ser posterior à data final.');
      return;
    }
    setIsExporting(true);
    setErrorMsg(null);
    const fileName = `estrato-auditoria-${toYmd(new Date())}.pdf`;
    try {
      let blob: Blob | null = null;
      const qs = new URLSearchParams();
      if (fromDate) qs.set('from', fromDate);
      if (toDate) qs.set('to', toDate);
      if (pageFilter && pageFilter !== 'todas') qs.set('page', pageFilter);
      if (isDmeq && selectedActor) qs.set('actor', selectedActor);
      if (isDmeq && selectedRole) qs.set('role', selectedRole);
      if (isDmeq && selectedSchool) qs.set('school', selectedSchool);
      if (preview) qs.set('preview', '1');

      try {
        const res = await performFetch(`/api/admin/audit-logs/extract-pdf?${qs.toString()}`, {
          method: 'GET',
        });
        const ct = (res.headers.get('content-type') || '').toLowerCase();
        if (res.ok && ct.includes('application/pdf')) {
          blob = await res.blob();
        }
      } catch {
        // fallback cliente caso o backend Express não esteja acessível (modo estático/offline)
      }

      if (!blob) {
        blob = await generateClientExtractPdfBlob(filteredEntries, actorDisplayName);
      }

      if (preview) {
        if (previewBlobUrl) URL.revokeObjectURL(previewBlobUrl);
        setPreviewFileName(fileName);
        setPreviewBlobUrl(URL.createObjectURL(blob));
      } else {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = fileName;
        a.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
    } catch {
      setErrorMsg('Não foi possível gerar o extracto em PDF.');
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div className="max-w-[1280px] mx-auto px-4 sm:px-6 py-5 sm:py-7 space-y-5">
      {/* Cabeçalho */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        {!hideTitle ? (
          <div>
            <h1 className="text-[22px] sm:text-[26px] font-bold tracking-tight text-[#1F1F1F] flex items-center gap-2.5">
              <ShieldCheck className="w-6 h-6 text-[#E05A4F]" />
              Auditoria
            </h1>
            <p className="text-[13px] text-[#5F6368] mt-0.5">
              {isDmeq
                ? 'Registo central de actividades da Direcção Municipal e escolas.'
                : 'Registo exclusivo e privado das suas actividades no sistema.'}
            </p>
          </div>
        ) : (
          <div />
        )}

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void loadLogs()}
            disabled={isLoading}
            className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl border border-[#E1E3E8] bg-white hover:bg-[#F3F5F8] text-[13px] font-medium text-[#1F1F1F] cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            Actualizar
          </button>

          {allowPdfExport && (
            <>
              <button
                type="button"
                onClick={() => void handleExtractPdf(true)}
                disabled={isExporting}
                className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl border border-[#E1E3E8] bg-white hover:bg-[#F3F5F8] text-[13px] font-medium text-[#1F1F1F] cursor-pointer disabled:opacity-50"
              >
                <Eye className="w-3.5 h-3.5" />
                Pré-visualizar
              </button>
              <button
                type="button"
                onClick={() => void handleExtractPdf(false)}
                disabled={isExporting}
                className="inline-flex items-center gap-1.5 h-9 px-4 rounded-xl bg-[#E05A4F] hover:bg-[#C94237] text-white text-[13px] font-semibold cursor-pointer disabled:opacity-50"
              >
                {isExporting ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Download className="w-3.5 h-3.5" />
                )}
                Baixar Extracto (PDF)
              </button>
            </>
          )}
        </div>
      </div>

      {/* Filtros & Inspector Cross-User (exclusivo DMEQ/Admin) */}
      <div className="bg-white border border-[#E1E3E8] rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex flex-wrap rounded-xl bg-[#F3F5F8] p-1 border border-[#E1E3E8]">
            {(
              [
                { id: 'all', label: 'Todo o período' },
                { id: 'today', label: 'Hoje' },
                { id: '7d', label: 'Últimos 7 dias' },
                { id: '30d', label: 'Últimos 30 dias' },
              ] as const
            ).map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => applyDatePreset(preset.id)}
                className={`px-3 py-1.5 rounded-lg text-[12px] font-semibold cursor-pointer ${
                  datePreset === preset.id
                    ? 'bg-white text-[#1F1F1F] shadow-sm'
                    : 'text-[#5F6368] hover:text-[#1F1F1F]'
                }`}
              >
                {preset.label}
              </button>
            ))}
          </div>

          <span className="text-[12px] font-medium text-[#5F6368] tabular-nums">
            {filteredEntries.length} registo(s)
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div>
            <label className="block text-[11px] font-semibold text-[#5F6368] mb-1">De</label>
            <input
              type="date"
              value={fromDate}
              onChange={(e) => {
                setFromDate(e.target.value);
                setDatePreset('all');
                setCurrentPage(1);
              }}
              className="w-full h-10 rounded-xl border border-[#E1E3E8] px-3 text-[13px] text-[#1F1F1F]"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-[#5F6368] mb-1">Até</label>
            <input
              type="date"
              value={toDate}
              onChange={(e) => {
                setToDate(e.target.value);
                setDatePreset('all');
                setCurrentPage(1);
              }}
              className="w-full h-10 rounded-xl border border-[#E1E3E8] px-3 text-[13px] text-[#1F1F1F]"
            />
          </div>
          <div className={isDmeq ? '' : 'sm:col-span-2'}>
            <label className="block text-[11px] font-semibold text-[#5F6368] mb-1">
              Página / Área
            </label>
            <select
              value={pageFilter}
              onChange={(e) => {
                setPageFilter(e.target.value);
                setCurrentPage(1);
              }}
              className="w-full h-10 rounded-xl border border-[#E1E3E8] px-3 text-[13px] text-[#1F1F1F] bg-white"
            >
              <option value="todas">Todas as páginas</option>
              {distinctPages.map((pg) => (
                <option key={pg} value={pg}>
                  {pg}
                </option>
              ))}
            </select>
          </div>

          {isDmeq && (
            <div>
              <label className="block text-[11px] font-semibold text-[#5F6368] mb-1">
                Utilizador (Inspector)
              </label>
              <select
                value={selectedActor}
                onChange={(e) => {
                  setSelectedActor(e.target.value);
                  setCurrentPage(1);
                }}
                className="w-full h-10 rounded-xl border border-[#E1E3E8] px-3 text-[13px] text-[#1F1F1F] bg-white"
              >
                <option value="">Todos os utilizadores</option>
                {availableActors.map((a) => (
                  <option key={a.actor} value={a.actor}>
                    {a.actorName} ({a.actorRole})
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        {isDmeq && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
            <select
              value={selectedRole}
              onChange={(e) => {
                setSelectedRole(e.target.value);
                setCurrentPage(1);
              }}
              className="h-9 rounded-xl border border-[#E1E3E8] px-3 text-[12.5px] text-[#1F1F1F] bg-[#F3F5F8]/50"
            >
              <option value="">Todos os perfis</option>
              <option value="admin">Administração (DMEQ)</option>
              <option value="diretor">Direcção Escolar</option>
              <option value="professor">Professores</option>
            </select>
            {schoolNames.length > 0 && (
              <select
                value={selectedSchool}
                onChange={(e) => {
                  setSelectedSchool(e.target.value);
                  setCurrentPage(1);
                }}
                className="h-9 rounded-xl border border-[#E1E3E8] px-3 text-[12.5px] text-[#1F1F1F] bg-[#F3F5F8]/50"
              >
                <option value="">Todas as escolas</option>
                {schoolNames.map((sn) => (
                  <option key={sn} value={sn}>
                    {sn}
                  </option>
                ))}
              </select>
            )}
          </div>
        )}

        {errorMsg && (
          <div className="rounded-xl border border-[#FDECEB] bg-[#FDECEB] px-3.5 py-2 text-[12.5px] text-[#C94237]">
            {errorMsg}
          </div>
        )}
      </div>

      {/* Tabela Paginada (15 linhas por página) */}
      <div className="bg-white border border-[#E1E3E8] rounded-2xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-[13px]">
            <thead>
              <tr className="bg-[#F3F5F8] border-b border-[#E1E3E8] text-[11.5px] uppercase tracking-[0.04em] text-[#5F6368]">
                <th className="py-3 px-4 font-semibold whitespace-nowrap">Data e Hora</th>
                <th className="py-3 px-4 font-semibold whitespace-nowrap">Página / Área</th>
                <th className="py-3 px-4 font-semibold">Acção Realizada</th>
                <th className="py-3 px-4 font-semibold text-right whitespace-nowrap">Duração</th>
              </tr>
            </thead>
            <tbody>
              {visibleRows.length === 0 ? (
                <tr>
                  <td colSpan={4} className="py-12 text-center text-[#5F6368] text-[13px]">
                    {isLoading
                      ? 'A carregar registos de auditoria...'
                      : 'Sem actividades registadas para os filtros seleccionados.'}
                  </td>
                </tr>
              ) : (
                visibleRows.map((row) => (
                  <tr
                    key={row.id}
                    className="border-b border-[#E1E3E8]/60 last:border-0 hover:bg-[#F3F5F8]/40 transition-colors"
                  >
                    <td className="py-3 px-4 text-[#1F1F1F] whitespace-nowrap tabular-nums">
                      {row.displayTimestamp}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <span className="inline-flex px-2.5 py-0.5 rounded-lg bg-[#F3F5F8] border border-[#E1E3E8] text-[12px] font-medium text-[#1F1F1F]">
                        {row.resolvedPage}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-[#1F1F1F]">
                      <p className="font-medium leading-snug">{row.summaryText}</p>
                      {isDmeq && (
                        <p className="text-[11.5px] text-[#5F6368] mt-0.5">
                          {row.actorName || row.actor}
                          {row.actorRole ? `, ${row.actorRole}` : ''}
                        </p>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right text-[#5F6368] whitespace-nowrap tabular-nums">
                      {row.durationLabel}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Paginação */}
        {totalPages > 1 && (
          <div className="px-4 py-3 border-t border-[#E1E3E8] flex items-center justify-between gap-3 bg-[#F3F5F8]/35">
            <span className="text-[12px] text-[#5F6368] tabular-nums">
              Página {safePage} de {totalPages}
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                className="w-8 h-8 rounded-lg border border-[#E1E3E8] bg-white flex items-center justify-center disabled:opacity-40 cursor-pointer"
                aria-label="Página anterior"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                className="w-8 h-8 rounded-lg border border-[#E1E3E8] bg-white flex items-center justify-center disabled:opacity-40 cursor-pointer"
                aria-label="Página seguinte"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Modal de Pré-visualização de Extracto PDF */}
      {previewBlobUrl && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Pré-visualização do Estrato de Auditoria"
          className="fixed inset-0 z-[140] bg-[#232529]/55 flex items-center justify-center p-3 sm:p-6"
          onClick={() => {
            URL.revokeObjectURL(previewBlobUrl);
            setPreviewBlobUrl(null);
          }}
        >
          <div
            className="w-full max-w-[920px] h-[88vh] rounded-2xl bg-white border border-[#E1E3E8] flex flex-col overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-[#E1E3E8] flex items-center justify-between gap-3">
              <h3 className="text-[14px] font-bold text-[#1F1F1F]">
                Pré-visualização — Estrato de Auditoria
              </h3>
              <div className="flex items-center gap-2">
                <a
                  href={previewBlobUrl}
                  download={previewFileName}
                  className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-[#E05A4F] text-white text-[12px] font-semibold"
                >
                  <Download className="w-3.5 h-3.5" />
                  Descarregar
                </a>
                <button
                  type="button"
                  onClick={() => {
                    URL.revokeObjectURL(previewBlobUrl);
                    setPreviewBlobUrl(null);
                  }}
                  aria-label="Fechar pré-visualização"
                  className="w-8 h-8 rounded-lg border border-[#E1E3E8] flex items-center justify-center hover:bg-[#F3F5F8] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <iframe
              src={previewBlobUrl}
              title="Estrato de Auditoria PDF"
              className="w-full flex-1 bg-[#F3F5F8]"
            />
          </div>
        </div>
      )}
    </div>
  );
};
