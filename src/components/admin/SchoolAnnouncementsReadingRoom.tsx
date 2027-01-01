import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCheck,
  ChevronLeft,
  ChevronRight,
  Clock,
  FileDown,
  LayoutList,
  Mail,
  Maximize2,
  Play,
  RotateCcw,
  CheckCircle2,
} from 'lucide-react';
import type { DemandEditalItem, DemandStatus } from '../../types/admin';
import {
  STATUS_LABELS,
  estimateReadingMinutes,
  exportDemandEditalPdf,
  formatDatePt,
  slugifyKey,
} from './adminUi';
import { resolveEffectiveStatusForSchool } from '../../services/announcementsUnifiedService';
import { OfficialAnnouncementA4Sheet } from './AdminAnnouncementsStudio';

export interface SchoolAnnouncementsReadingRoomProps {
  demands: DemandEditalItem[];
  viewerRole: 'diretor' | 'professor';
  schoolId?: string;
  schoolName?: string;
  teacherId?: string;
  canConfirmCompliance?: boolean;
  onUpdateStatus?: (id: string, status: DemandStatus) => Promise<{ ok: boolean; error?: string }>;
  onQuickNavigate?: (demandType: 'notas' | 'matriculas') => void;
}

const FONT_SCALES = [0.9, 1, 1.12] as const;

export const SchoolAnnouncementsReadingRoom: React.FC<SchoolAnnouncementsReadingRoomProps> = ({
  demands,
  viewerRole,
  schoolId,
  schoolName,
  teacherId,
  canConfirmCompliance,
  onUpdateStatus,
  onQuickNavigate,
}) => {
  const canDirectorConfirm =
    typeof canConfirmCompliance === 'boolean' ? canConfirmCompliance : viewerRole === 'diretor';
  const storageKey = useMemo(() => {
    if (viewerRole === 'professor') {
      return `sigre_teacher_read_announcements_v1_${slugifyKey(teacherId || 'docente')}`;
    }
    return `sigre_school_read_announcements_v1_${slugifyKey(schoolName || 'escola')}`;
  }, [viewerRole, schoolName, teacherId]);

  const [readIds, setReadIds] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(storageKey);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string') : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    try {
      const raw = localStorage.getItem(storageKey);
      const parsed = raw ? JSON.parse(raw) : [];
      setReadIds(Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string') : []);
    } catch {
      setReadIds([]);
    }
  }, [storageKey]);

  const persistReadIds = (next: string[]) => {
    setReadIds(next);
    try {
      localStorage.setItem(storageKey, JSON.stringify(next));
    } catch {
      // ignore storage quota errors
    }
  };

  // Lista lateral visível por omissão no desktop (utilizador pode alternar modo foco)
  const [focusMode, setFocusMode] = useState(false);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [fontScaleIdx, setFontScaleIdx] = useState<0 | 1 | 2>(1);
  const [updatingStatus, setUpdatingStatus] = useState(false);

  useEffect(() => {
    if (selectedIndex >= demands.length && demands.length > 0) {
      setSelectedIndex(0);
    }
  }, [demands.length, selectedIndex]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (demands.length <= 1) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) {
        return;
      }
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSelectedIndex((prev) => Math.min(demands.length - 1, prev + 1));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSelectedIndex((prev) => Math.max(0, prev - 1));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [demands.length]);

  const current = demands[selectedIndex] || null;
  const effectiveStatus = current
    ? resolveEffectiveStatusForSchool(current, schoolId, schoolName)
    : 'aberto';
  const isCurrentRead = current ? readIds.includes(current.id) : false;

  const toggleRead = (id: string) => {
    if (readIds.includes(id)) {
      persistReadIds(readIds.filter((item) => item !== id));
    } else {
      persistReadIds([...readIds, id]);
    }
  };

  const markAllRead = () => {
    persistReadIds(Array.from(new Set([...readIds, ...demands.map((d) => d.id)])));
  };

  const handleStatusUpdate = async (nextStatus: DemandStatus) => {
    if (!current) return;
    if (!readIds.includes(current.id)) {
      persistReadIds([...readIds, current.id]);
    }
    if (!onUpdateStatus || viewerRole !== 'diretor') return;
    setUpdatingStatus(true);
    try {
      await onUpdateStatus(current.id, nextStatus);
    } finally {
      setUpdatingStatus(false);
    }
  };

  if (demands.length === 0) {
    return (
      <div className="w-full max-w-[1160px] mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6">
        <header className="flex items-center justify-between gap-4 pb-5 border-b border-black/[0.06]">
          <h1 className="text-2xl sm:text-[28px] font-bold text-[#232529] tracking-[-0.02em]">
            Comunicados e Circulares
          </h1>
        </header>
        <div className="rounded-[24px] bg-[#FAFAFC] border border-black/[0.06] py-16 px-6 text-center space-y-2">
          <Mail className="w-8 h-8 text-[#8E8E93] mx-auto" />
          <p className="text-sm font-semibold text-[#232529]">Sem comunicados disponíveis</p>
          <p className="text-xs text-[#6E6E73]">
            Quando a Direcção Municipal publicar novos editais ou circulares, aparecerão aqui.
          </p>
        </div>
      </div>
    );
  }

  const readMinutes = current ? estimateReadingMinutes(`${current.title} ${current.description}`) : 1;

  return (
    <div className="w-full max-w-[1180px] mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-5">
      {/* Cabeçalho */}
      <header className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-black/[0.06]">
        <h1 className="text-2xl sm:text-[28px] font-bold text-[#232529] tracking-[-0.02em]">
          Comunicados e Circulares
        </h1>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setFocusMode((v) => !v)}
            className="hidden lg:inline-flex items-center gap-1.5 h-9 px-3.5 rounded-full border border-black/[0.08] bg-white hover:bg-[#F5F5F7] text-xs font-semibold text-[#232529] transition-colors cursor-pointer"
          >
            {focusMode ? <LayoutList className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
            <span>{focusMode ? 'Mostrar lista' : 'Modo leitura'}</span>
          </button>

          <button
            type="button"
            onClick={markAllRead}
            className="inline-flex items-center gap-1.5 h-9 px-4 rounded-full border border-black/[0.08] bg-white hover:bg-[#F5F5F7] text-xs font-semibold text-[#232529] transition-colors cursor-pointer"
          >
            <CheckCheck className="w-3.5 h-3.5 text-[#232529]" />
            <span>Marcar todos como lidos</span>
          </button>
        </div>
      </header>

      {/* Toolbar de leitura */}
      {current && (
        <div className="flex flex-wrap items-center justify-between gap-3 py-1">
          <div className="flex flex-wrap items-center gap-3">
            <div className="inline-flex items-center gap-2">
              <button
                type="button"
                disabled={selectedIndex <= 0}
                onClick={() => setSelectedIndex((i) => Math.max(0, i - 1))}
                className="w-8 h-8 rounded-full border border-black/[0.08] bg-white hover:bg-[#F5F5F7] disabled:opacity-40 flex items-center justify-center cursor-pointer"
                aria-label="Comunicado anterior"
              >
                <ChevronLeft className="w-4 h-4 text-[#232529]" />
              </button>
              <span className="text-xs font-semibold text-[#232529] tabular-nums min-w-[40px] text-center">
                {selectedIndex + 1} / {demands.length}
              </span>
              <button
                type="button"
                disabled={selectedIndex >= demands.length - 1}
                onClick={() => setSelectedIndex((i) => Math.min(demands.length - 1, i + 1))}
                className="w-8 h-8 rounded-full border border-black/[0.08] bg-white hover:bg-[#F5F5F7] disabled:opacity-40 flex items-center justify-center cursor-pointer"
                aria-label="Comunicado seguinte"
              >
                <ChevronRight className="w-4 h-4 text-[#232529]" />
              </button>
            </div>

            <span className="hidden sm:inline-block h-4 w-px bg-black/[0.1]" />

            <span className="inline-flex items-center gap-1.5 text-xs text-[#6E6E73]">
              <Clock className="w-3.5 h-3.5" />
              <span>{readMinutes} min de leitura</span>
            </span>

            <span className="hidden md:inline-block text-xs text-[#8E8E93] tabular-nums">
              A4, 210 × 297 mm
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Controlo A- | A | A+ */}
            <div className="inline-flex items-center p-0.5 rounded-full bg-[#F5F5F7] border border-black/[0.06]">
              {(['A-', 'A', 'A+'] as const).map((label, idx) => (
                <button
                  key={label}
                  type="button"
                  onClick={() => setFontScaleIdx(idx as 0 | 1 | 2)}
                  className={`w-7 h-7 rounded-full text-[11px] font-bold transition-colors cursor-pointer ${
                    fontScaleIdx === idx ? 'bg-white text-[#232529] shadow-xs' : 'text-[#6E6E73] hover:text-[#232529]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => toggleRead(current.id)}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-full border border-black/[0.08] bg-white hover:bg-[#F5F5F7] text-xs font-semibold text-[#232529] transition-colors cursor-pointer"
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${isCurrentRead ? 'bg-[#8E8E93]' : 'bg-[#f75142]'}`}
              />
              <span>{isCurrentRead ? 'Lido' : 'Não lido'}</span>
            </button>

            <button
              type="button"
              onClick={() => void exportDemandEditalPdf(current)}
              className="inline-flex items-center gap-1.5 h-9 px-4 rounded-full bg-[#f75142] hover:bg-[#e14334] text-white text-xs font-semibold transition-colors shadow-xs cursor-pointer"
            >
              <FileDown className="w-3.5 h-3.5" />
              <span>Exportar PDF</span>
            </button>
          </div>
        </div>
      )}

      {/* Área principal: Lista + Folha A4 */}
      <div className={`grid grid-cols-1 gap-5 items-start ${focusMode ? '' : 'lg:grid-cols-12'}`}>
        {!focusMode && (
          <aside className="lg:col-span-4 rounded-[22px] bg-white border border-black/[0.08] overflow-hidden divide-y divide-black/[0.06] max-h-[760px] overflow-y-auto">
            {demands.map((item, idx) => {
              const active = idx === selectedIndex;
              const unread = !readIds.includes(item.id);
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setSelectedIndex(idx)}
                  className={`w-full text-left p-4 transition-colors cursor-pointer ${
                    active ? 'bg-[#fff5f4]' : 'hover:bg-[#FAFAFC]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#6E6E73] tabular-nums">
                      {unread && <span className="w-1.5 h-1.5 rounded-full bg-[#f75142]" />}
                      {item.referenceCode}
                    </span>
                    <span className="text-[11px] text-[#8E8E93] tabular-nums">
                      {formatDatePt(item.createdAt)}
                    </span>
                  </div>
                  <p className={`text-sm leading-snug line-clamp-2 ${unread ? 'font-bold text-[#232529]' : 'font-medium text-[#232529]'}`}>
                    {item.title}
                  </p>
                  <p className="text-[11px] text-[#6E6E73] mt-1.5 flex items-center justify-between">
                    <span>{item.priority === 'urgente' ? 'Urgente' : item.kind === 'edital' ? 'Edital' : 'Demanda'}</span>
                    <span className="font-semibold text-[#232529]">
                      {STATUS_LABELS[resolveEffectiveStatusForSchool(item, schoolId, schoolName)]}
                    </span>
                  </p>
                </button>
              );
            })}
          </aside>
        )}

        {current && (
          <div className={`${focusMode ? 'max-w-[820px] mx-auto w-full' : 'lg:col-span-8 min-w-0'} space-y-4`}>
            <div className="rounded-[24px] bg-[#F5F5F7] p-4 sm:p-7">
              <OfficialAnnouncementA4Sheet
                kind={current.kind}
                referenceCode={current.referenceCode}
                title={current.title}
                description={current.description}
                priority={current.priority}
                targetSchoolNames={current.targetSchoolNames}
                targetAudiences={current.targetAudiences}
                dueDate={current.dueDate}
                createdAt={current.createdAt}
                issuedBy={current.issuedBy}
                fontScale={FONT_SCALES[fontScaleIdx]}
                showDigitalOriginNote
              />
            </div>

            {/* Barra inferior de cumprimento */}
            <div className="rounded-[22px] bg-white border border-black/[0.08] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-[#fff3f1] text-[#f75142] flex items-center justify-center shrink-0">
                  <Mail className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <p className="text-[11px] font-medium text-[#6E6E73]">Estado de Cumprimento</p>
                  <p
                    className={`text-sm font-bold ${
                      effectiveStatus === 'concluido' ? 'text-[#232529]' : 'text-[#f75142]'
                    }`}
                  >
                    {STATUS_LABELS[effectiveStatus]}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {onQuickNavigate &&
                  (current.demandType === 'notas' || current.demandType === 'matriculas') && (
                    <button
                      type="button"
                      onClick={() => onQuickNavigate(current.demandType as 'notas' | 'matriculas')}
                      className="inline-flex items-center gap-1.5 h-10 px-4 rounded-full border border-black/[0.1] bg-white hover:bg-[#F5F5F7] text-xs sm:text-sm font-semibold text-[#232529] transition-colors cursor-pointer"
                    >
                      <span>
                        {current.demandType === 'notas' ? 'Lançar notas agora' : 'Aceder a Matrículas'}
                      </span>
                    </button>
                  )}

                {canDirectorConfirm && onUpdateStatus ? (
                  <>
                    {effectiveStatus === 'aberto' && (
                      <button
                        type="button"
                        disabled={updatingStatus}
                        onClick={() => void handleStatusUpdate('em_curso')}
                        className="inline-flex items-center gap-1.5 h-10 px-4 rounded-full border border-black/[0.1] bg-white hover:bg-[#F5F5F7] text-xs sm:text-sm font-semibold text-[#232529] transition-colors cursor-pointer disabled:opacity-60"
                      >
                        <Play className="w-3.5 h-3.5" />
                        <span>Tomar Conhecimento</span>
                      </button>
                    )}

                    {effectiveStatus !== 'concluido' ? (
                      <button
                        type="button"
                        disabled={updatingStatus}
                        onClick={() => void handleStatusUpdate('concluido')}
                        className="inline-flex items-center gap-1.5 h-10 px-5 rounded-full bg-[#f75142] hover:bg-[#e14334] text-white text-xs sm:text-sm font-semibold transition-colors cursor-pointer disabled:opacity-60"
                      >
                        <CheckCircle2 className="w-4 h-4" />
                        <span>Confirmar Cumprimento</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={updatingStatus}
                        onClick={() => void handleStatusUpdate('em_curso')}
                        className="inline-flex items-center gap-1.5 h-10 px-4 rounded-full border border-black/[0.1] bg-white hover:bg-[#F5F5F7] text-xs sm:text-sm font-semibold text-[#232529] transition-colors cursor-pointer disabled:opacity-60"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>Reabrir</span>
                      </button>
                    )}
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      if (!isCurrentRead) toggleRead(current.id);
                    }}
                    className={`inline-flex items-center gap-1.5 h-10 px-5 rounded-full text-xs sm:text-sm font-semibold transition-colors cursor-pointer ${
                      isCurrentRead
                        ? 'bg-[#F5F5F7] text-[#232529]'
                        : 'bg-[#f75142] hover:bg-[#e14334] text-white'
                    }`}
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    <span>{isCurrentRead ? 'Conhecimento confirmado' : 'Tomar Conhecimento'}</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
