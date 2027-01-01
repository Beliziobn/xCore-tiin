import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Calendar, Check, ChevronDown, Loader2, Search, Sparkles, X } from 'lucide-react';
import type { DemandAudience, DemandEditalItem, DemandKind, DemandPriority } from '../../types/admin';
import type { SchoolDemandType } from '../../types';
import { ANGOLA_EMBLEM_ASSET_URL } from '../../utils/angolaEmblem';
import {
  INSTITUTIONAL_ARTICLE_QUICK_EXAMPLES,
  applyInstitutionalArticleFixes,
  detectInstitutionalArticleIssues,
  resolveTargetSchoolsAddress,
} from '../../utils/institutionalGrammar';
import {
  AUDIENCE_LABELS,
  buildCommuniqueParagraphs,
  formatAudienceLabel,
  formatDatePt,
  resolveOfficialSignatory,
} from './adminUi';

export interface SchoolOption {
  id: string;
  name: string;
}

export interface OfficialAnnouncementA4SheetProps {
  kind: DemandKind;
  referenceCode?: string;
  title: string;
  description: string;
  priority: DemandPriority;
  targetSchoolNames: string[];
  targetAudiences: DemandAudience[];
  dueDate?: string;
  createdAt?: string;
  issuedBy?: string;
  activeField?: 'title' | 'description' | 'audiences' | 'schools' | 'dueDate' | null;
  fontScale?: number; // 0.9 | 1 | 1.12
  showDigitalOriginNote?: boolean;
  showSignatoryName?: boolean;
  className?: string;
}

export const OfficialAnnouncementA4Sheet: React.FC<OfficialAnnouncementA4SheetProps> = ({
  kind,
  referenceCode,
  title,
  description,
  priority,
  targetSchoolNames,
  targetAudiences,
  dueDate,
  createdAt,
  issuedBy,
  activeField = null,
  fontScale = 1,
  showDigitalOriginNote = false,
  showSignatoryName = false,
  className = '',
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [scale, setScale] = useState(0.72);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => {
      const width = el.clientWidth;
      if (width > 0) {
        setScale(Math.min(1, width / 794));
      }
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const codeDisplay = referenceCode || (kind === 'edital' ? 'EDT-2026-PRÉVIA' : 'DEM-2026-PRÉVIA');
  const { opening, bodyParagraphs, closing } = buildCommuniqueParagraphs({
    kind,
    title,
    description,
    dueDate,
    priority,
    targetSchoolNames,
    targetAudiences,
  });
  const address = resolveTargetSchoolsAddress(targetSchoolNames);
  const signatory = resolveOfficialSignatory({ issuedBy });
  const dateDisplay = formatDatePt(createdAt || new Date().toISOString());
  const scaledHeight = Math.round(1123 * scale);

  const highlight = (field: NonNullable<OfficialAnnouncementA4SheetProps['activeField']>) =>
    activeField === field ? 'bg-[#FDECEB] ring-1 ring-[#E05A4F]/35 rounded-md px-1 -mx-1 transition-colors' : '';

  return (
    <div ref={containerRef} className={`w-full relative overflow-hidden ${className}`} style={{ height: `${scaledHeight}px` }}>
      <div
        className="bg-white border border-black/[0.08] shadow-[0_8px_32px_rgba(35,37,41,0.08)] origin-top-left"
        style={{
          width: '794px',
          height: '1123px',
          transform: `scale(${scale})`,
          padding: '64px 78px 64px 78px',
          fontFamily: '"Times New Roman", Georgia, serif',
          color: '#1C1C1E',
        }}
      >
        <div className="h-full flex flex-col justify-between">
          <div>
            {/* Insígnia + Cabeçalho Oficial */}
            <div className="flex flex-col items-center text-center mb-10">
              <img
                src={ANGOLA_EMBLEM_ASSET_URL}
                alt="República de Angola"
                className="w-[68px] h-[68px] object-contain mb-3"
              />
              <p className="text-[14px] font-bold tracking-[0.04em] leading-tight">
                REPÚBLICA DE ANGOLA
              </p>
              <p className="text-[12.5px] leading-snug mt-0.5">
                GOVERNO PROVINCIAL DE MALANJE
              </p>
              <p className="text-[12.5px] leading-snug">
                ADMINISTRAÇÃO MUNICIPAL DO QUÊSSUA
              </p>
              <p className="text-[12.5px] font-bold leading-snug mt-0.5">
                DIRECÇÃO MUNICIPAL DE EDUCAÇÃO DO QUÊSSUA (DME)
              </p>
            </div>

            {/* Bloco do destinatário alinhado à direita */}
            <div className="flex justify-end mb-10">
              <div className="w-[270px] text-[12px] leading-relaxed text-left">
                <p className={`font-bold ${highlight('schools')}`}>{address.headingPreposition}</p>
                <p className={highlight('schools')}>
                  {address.headingTarget}
                </p>
                <p className={highlight('audiences')}>
                  Destinatários: {formatAudienceLabel(targetAudiences)}
                </p>
                <p className="font-bold mt-0.5 tracking-[0.03em]">QUÊSSUA</p>
              </div>
            </div>

            {/* Número e metadados */}
            <div className="mb-7 space-y-1.5">
              <h2 className="text-[15px] font-bold tracking-[0.01em]">
                COMUNICADO OFICIAL N.º {codeDisplay}
              </h2>
              <p className={`text-[13px] ${highlight('title')}`}>
                <span className="font-bold">ASSUNTO:</span>{' '}
                {title.trim() ? (
                  <span className={referenceCode ? 'font-bold' : ''}>{title.trim()}</span>
                ) : (
                  <span className="italic text-[#6E6E73]">Título oficial do comunicado...</span>
                )}
              </p>
              <p className={`text-[12.5px] flex items-center gap-3 flex-wrap ${highlight('dueDate')}`}>
                <span>
                  <span className="font-bold">PRAZO:</span>{' '}
                  {dueDate ? formatDatePt(dueDate) : <span className="italic text-[#6E6E73]">Por definir</span>}
                </span>
                {priority === 'urgente' && (
                  <span className="font-bold text-[#C94237]">Carácter Urgente</span>
                )}
                {priority === 'alta' && (
                  <span className="font-bold text-[#232529]">Prioridade Alta</span>
                )}
              </p>
            </div>

            {/* Corpo do comunicado */}
            <div
              className="space-y-4 text-justify leading-[1.72]"
              style={{ fontSize: `${Math.round(13.5 * fontScale)}px` }}
            >
              <p className="indent-8">{opening}</p>

              <div className={highlight('description')}>
                {bodyParagraphs.length > 0 ? (
                  <div className="space-y-3">
                    {bodyParagraphs.map((para, idx) => (
                      <p key={idx} className="indent-8">
                        {para}
                      </p>
                    ))}
                  </div>
                ) : (
                  <p className="indent-8 italic text-[#6E6E73]">
                    Descreva de forma directa o motivo da orientação e o que as escolas devem executar.
                  </p>
                )}
              </div>

              <p className="indent-8">{closing}</p>
            </div>
          </div>

          {/* Rodapé: Data e Assinatura */}
          <div className="pt-10 pb-2 text-center">
            <p className="text-[12.5px] mb-10">Quêssua, Malanje, aos {dateDisplay}.</p>

            {showDigitalOriginNote ? (
              <div>
                <p className="text-[12.5px] font-bold mb-8">{signatory.roleLine}</p>
                <p className="text-[10px] italic text-[#6E6E73] mb-1">{signatory.originNote}</p>
                <div className="w-[260px] mx-auto border-t border-[#232529] pt-1.5">
                  <p className="text-[12px] font-bold">{signatory.nameLine}</p>
                </div>
              </div>
            ) : (
              <div className="w-[260px] mx-auto border-t border-[#232529] pt-2">
                <p className="text-[12.5px] font-bold">{signatory.roleLine}</p>
                {showSignatoryName && (
                  <p className="text-[11.5px] text-[#6E6E73] mt-0.5">{signatory.nameLine}</p>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

interface AdminAnnouncementsStudioProps {
  schools: SchoolOption[];
  issuedBy?: string;
  onPublish: (payload: {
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
  onPublishedSuccess?: (item: DemandEditalItem) => void;
}

export const AdminAnnouncementsStudio: React.FC<AdminAnnouncementsStudioProps> = ({
  schools,
  issuedBy,
  onPublish,
  onPublishedSuccess,
}) => {
  const [kind, setKind] = useState<DemandKind>('edital');
  const [demandType, setDemandType] = useState<SchoolDemandType>('geral');
  const [priority, setPriority] = useState<DemandPriority>('normal');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [audiences, setAudiences] = useState<DemandAudience[]>(['directores', 'professores']);
  const [selectedSchoolIds, setSelectedSchoolIds] = useState<string[]>([]);
  const [dueDate, setDueDate] = useState('');
  const [publishToBroadcast, setPublishToBroadcast] = useState(true);
  const [activeField, setActiveField] = useState<OfficialAnnouncementA4SheetProps['activeField']>(null);

  const [schoolPopoverOpen, setSchoolPopoverOpen] = useState(false);
  const [schoolSearch, setSchoolSearch] = useState('');
  const [datePopoverOpen, setDatePopoverOpen] = useState(false);
  const [mobilePane, setMobilePane] = useState<'write' | 'preview'>('write');

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const schoolRef = useRef<HTMLDivElement | null>(null);
  const dateRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (schoolRef.current && !schoolRef.current.contains(e.target as Node)) {
        setSchoolPopoverOpen(false);
      }
      if (dateRef.current && !dateRef.current.contains(e.target as Node)) {
        setDatePopoverOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const filteredSchools = useMemo(() => {
    const q = schoolSearch.trim().toLowerCase();
    if (!q) return schools;
    return schools.filter((s) => s.name.toLowerCase().includes(q));
  }, [schools, schoolSearch]);

  const selectedSchoolNames = useMemo(() => {
    if (selectedSchoolIds.length === 0) return [];
    const map = new Map(schools.map((s) => [s.id, s.name]));
    return selectedSchoolIds.map((id) => map.get(id) || '').filter(Boolean);
  }, [schools, selectedSchoolIds]);

  const targetAddress = useMemo(
    () => resolveTargetSchoolsAddress(selectedSchoolNames),
    [selectedSchoolNames]
  );

  const articleIssues = useMemo(
    () => detectInstitutionalArticleIssues(`${title}\n${description}`),
    [title, description]
  );

  const handleApplyArticleFixes = () => {
    setTitle((prev) => applyInstitutionalArticleFixes(prev));
    setDescription((prev) => applyInstitutionalArticleFixes(prev));
  };

  const handleInsertInstitutionalPhrase = (phrase: string) => {
    setActiveField('description');
    setDescription((prev) => {
      const trimmed = prev.trimEnd();
      if (!trimmed) {
        return phrase.charAt(0).toUpperCase() + phrase.slice(1) + ' ';
      }
      const needsSpace = !trimmed.endsWith('\n') && !trimmed.endsWith(' ');
      return `${trimmed}${needsSpace ? ' ' : ''}${phrase} `;
    });
  };

  const toggleAudience = (aud: DemandAudience) => {
    setActiveField('audiences');
    setAudiences((prev) => {
      if (prev.includes(aud)) {
        if (prev.length === 1) return prev; // manter pelo menos 1 destinatário
        return prev.filter((item) => item !== aud);
      }
      return [...prev, aud];
    });
  };

  const toggleSchool = (schoolId: string) => {
    setSelectedSchoolIds((prev) =>
      prev.includes(schoolId) ? prev.filter((id) => id !== schoolId) : [...prev, schoolId]
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (title.trim().length < 3) {
      setErrorMsg('Informe o título oficial do comunicado (mínimo 3 caracteres).');
      return;
    }
    if (description.trim().length < 5) {
      setErrorMsg('Descreva o objectivo e as acções solicitadas às escolas.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await onPublish({
        kind,
        demandType,
        title: title.trim(),
        description: description.trim(),
        priority,
        targetSchoolIds: selectedSchoolIds,
        targetSchoolNames: selectedSchoolNames,
        targetAudiences: audiences,
        dueDate: dueDate || undefined,
        publishToBroadcast,
        issuedBy,
      });
      if (!res.ok) {
        setErrorMsg(res.error || 'Não foi possível publicar o anúncio.');
        return;
      }
      setTitle('');
      setDescription('');
      setDueDate('');
      setSelectedSchoolIds([]);
      setPriority('normal');
      setDemandType('geral');
      setPublishToBroadcast(true);
      setAudiences(['directores', 'professores']);
      setActiveField(null);
      if (res.item && onPublishedSuccess) {
        onPublishedSuccess(res.item);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const schoolButtonLabel =
    selectedSchoolIds.length === 0
      ? 'Todas as Escolas do...'
      : selectedSchoolIds.length === 1
      ? selectedSchoolNames[0] || '1 escola'
      : `${selectedSchoolIds.length} escolas`;

  return (
    <div className="space-y-4">
      {/* Alternador mobile Escrever / Ver A4 */}
      <div className="flex lg:hidden items-center justify-center">
        <div className="inline-flex items-center p-1 rounded-full bg-[#F5F5F7] border border-black/[0.04]">
          <button
            type="button"
            onClick={() => setMobilePane('write')}
            className={`px-4 py-1.5 rounded-full text-xs font-semibold transition-all cursor-pointer ${
              mobilePane === 'write' ? 'bg-white text-[#232529] shadow-sm' : 'text-[#6E6E73]'
            }`}
          >
            Escrever
          </button>
          <button
            type="button"
            onClick={() => setMobilePane('preview')}
            className={`px-4 py-1.5 rounded-full text-xs font-semibold transition-all cursor-pointer ${
              mobilePane === 'preview' ? 'bg-white text-[#232529] shadow-sm' : 'text-[#6E6E73]'
            }`}
          >
            Ver A4
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Coluna Esquerda: Formulário Studio */}
        <form
          onSubmit={handleSubmit}
          className={`lg:col-span-5 rounded-[24px] bg-white border border-black/[0.08] p-5 sm:p-6 space-y-5 shadow-[0_2px_12px_rgba(35,37,41,0.03)] ${
            mobilePane === 'preview' ? 'hidden lg:block' : 'block'
          }`}
        >
          {/* Segmented Controls: Tipo & Prioridade */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center p-1 rounded-full bg-[#F2F2F7]">
              {([
                { id: 'edital', label: 'Edital Oficial' },
                { id: 'demanda', label: 'Demanda' },
              ] as Array<{ id: DemandKind; label: string }>).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setKind(opt.id)}
                  className={`px-3.5 py-1.5 rounded-full text-xs font-semibold transition-all cursor-pointer ${
                    kind === opt.id ? 'bg-white text-[#232529] shadow-xs' : 'text-[#6E6E73] hover:text-[#232529]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <div className="inline-flex items-center p-1 rounded-full bg-[#F2F2F7]">
              {([
                { id: 'normal', label: 'Normal' },
                { id: 'alta', label: 'Alta' },
                { id: 'urgente', label: 'Urgente', dot: true },
              ] as Array<{ id: DemandPriority; label: string; dot?: boolean }>).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setPriority(opt.id)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold transition-all cursor-pointer ${
                    priority === opt.id
                      ? opt.id === 'urgente'
                        ? 'bg-white text-[#C94237] shadow-xs'
                        : 'bg-white text-[#232529] shadow-xs'
                      : 'text-[#6E6E73] hover:text-[#232529]'
                  }`}
                >
                  {opt.dot && (
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${
                        priority === 'urgente' ? 'bg-[#E05A4F]' : 'bg-[#6E6E73]/50'
                      }`}
                    />
                  )}
                  <span>{opt.label}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Título */}
          <div className="space-y-1.5">
            <label htmlFor="studio-demand-title" className="block text-xs font-semibold text-[#232529]">
              {kind === 'edital' ? 'Título do Edital' : 'Título da Demanda'}
            </label>
            <input
              id="studio-demand-title"
              type="text"
              value={title}
              maxLength={180}
              onChange={(e) => setTitle(e.target.value)}
              onFocus={() => setActiveField('title')}
              onBlur={() => setActiveField(null)}
              placeholder="Ex.: Entrega das Pautas do 2.º Trimestre"
              className="w-full h-11 px-4 rounded-xl bg-[#F5F5F7] border border-transparent text-sm text-[#232529] placeholder:text-[#8E8E93] focus:outline-none focus:bg-white focus:border-[#E05A4F]/45 transition-colors"
            />
          </div>

          {/* Descrição */}
          <div className="space-y-1.5">
            <label htmlFor="studio-demand-desc" className="block text-xs font-semibold text-[#232529]">
              Descrição
            </label>
            <textarea
              id="studio-demand-desc"
              rows={4}
              value={description}
              maxLength={4000}
              onChange={(e) => setDescription(e.target.value)}
              onFocus={() => setActiveField('description')}
              onBlur={() => setActiveField(null)}
              placeholder="Indique o objectivo e as acções solicitadas às escolas"
              className="w-full p-4 rounded-xl bg-[#F5F5F7] border border-transparent text-sm text-[#232529] placeholder:text-[#8E8E93] focus:outline-none focus:bg-white focus:border-[#E05A4F]/45 transition-colors resize-y min-h-[116px]"
            />

            {/* Atalhos rápidos de termos e artigos institucionais */}
            <div className="pt-1 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium text-[#6E6E73]">
                  Inserir termo com artigo correcto:
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {INSTITUTIONAL_ARTICLE_QUICK_EXAMPLES.slice(0, 6).map((item) => (
                  <button
                    key={item.label}
                    type="button"
                    onClick={() => handleInsertInstitutionalPhrase(item.phrase)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#F5F5F7] hover:bg-[#ECECF0] text-[11px] font-medium text-[#232529] transition-colors cursor-pointer"
                    title={`Inserir "${item.phrase}"`}
                  >
                    <span className="font-bold text-[#E05A4F]">{item.badge}</span>
                    <span>{item.label}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* Sugestão automática de correcção de artigos / crase */}
            {articleIssues.length > 0 && (
              <div className="mt-2 rounded-xl bg-[#F3F5F8] border border-[#E8E8ED] p-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-[11.5px] font-semibold text-[#232529]">
                    <Sparkles className="w-3.5 h-3.5 text-[#E05A4F] shrink-0" />
                    <span>
                      {articleIssues.length === 1
                        ? 'Sugestão de artigo institucional'
                        : `${articleIssues.length} sugestões de artigos institucionais`}
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={handleApplyArticleFixes}
                    className="px-2.5 py-1 rounded-lg bg-[#232529] hover:bg-[#383B42] text-white text-[11px] font-semibold transition-colors cursor-pointer shrink-0"
                  >
                    Corrigir artigos
                  </button>
                </div>
                <div className="space-y-1">
                  {articleIssues.slice(0, 3).map((issue) => (
                    <p key={issue.id} className="text-[11px] text-[#383B42] leading-snug">
                      <span className="line-through opacity-75">{issue.found}</span>
                      {' → '}
                      <strong className="font-semibold text-[#232529]">{issue.suggestion}</strong>
                      <span className="text-[#6E6E73]">, {issue.reason}</span>
                    </p>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Público-Alvo */}
          <div className="space-y-2">
            <span className="block text-xs font-semibold text-[#232529]">Público-Alvo</span>
            <div className="grid grid-cols-3 gap-2">
              {(['directores', 'professores', 'encarregados'] as DemandAudience[]).map((aud) => {
                const active = audiences.includes(aud);
                return (
                  <button
                    key={aud}
                    type="button"
                    onClick={() => toggleAudience(aud)}
                    className={`h-9 px-2 rounded-xl text-xs font-semibold border transition-all cursor-pointer truncate ${
                      active
                        ? 'bg-[#F5F5F7] border-black/[0.16] text-[#232529]'
                        : 'bg-white border-black/[0.08] text-[#6E6E73] hover:text-[#232529] hover:border-black/[0.16]'
                    }`}
                  >
                    {AUDIENCE_LABELS[aud]}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Escolas Alvo + Data/Prazo */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {/* Multi-select popover de escolas */}
            <div className="space-y-1.5 relative" ref={schoolRef}>
              <span className="block text-xs font-semibold text-[#232529]">Escolas Alvo</span>
              <button
                type="button"
                onClick={() => {
                  setSchoolPopoverOpen((v) => !v);
                  setDatePopoverOpen(false);
                  setActiveField('schools');
                }}
                className="w-full h-10 px-3.5 rounded-xl bg-[#F5F5F7] hover:bg-[#ECECF0] text-xs font-medium text-[#232529] flex items-center justify-between gap-2 transition-colors cursor-pointer"
              >
                <span className="truncate">{schoolButtonLabel}</span>
                <ChevronDown className="w-4 h-4 text-[#6E6E73] shrink-0" />
              </button>

              {schoolPopoverOpen && (
                <div className="absolute left-0 right-0 sm:w-[300px] mt-1.5 z-40 rounded-2xl bg-white border border-black/[0.08] shadow-xl p-2.5 space-y-2">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-[#6E6E73] absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={schoolSearch}
                      onChange={(e) => setSchoolSearch(e.target.value)}
                      placeholder="Filtrar escolas..."
                      className="w-full h-8 pl-8 pr-2 rounded-lg bg-[#F5F5F7] text-xs text-[#232529] focus:outline-none"
                    />
                  </div>
                  <div className="max-h-52 overflow-y-auto space-y-0.5">
                    <button
                      type="button"
                      onClick={() => setSelectedSchoolIds([])}
                      className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-xs text-left cursor-pointer ${
                        selectedSchoolIds.length === 0 ? 'bg-[#FDECEB] text-[#E05A4F] font-semibold' : 'text-[#232529] hover:bg-[#F5F5F7]'
                      }`}
                    >
                      <span>Todas as Escolas do Município</span>
                      {selectedSchoolIds.length === 0 && <Check className="w-3.5 h-3.5 shrink-0" />}
                    </button>
                    {filteredSchools.map((sc) => {
                      const checked = selectedSchoolIds.includes(sc.id);
                      return (
                        <button
                          key={sc.id}
                          type="button"
                          onClick={() => toggleSchool(sc.id)}
                          className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-xs text-left cursor-pointer ${
                            checked ? 'bg-[#FDECEB] text-[#C94237] font-semibold' : 'text-[#232529] hover:bg-[#F5F5F7]'
                          }`}
                        >
                          <span className="truncate">{sc.name}</span>
                          {checked && <Check className="w-3.5 h-3.5 shrink-0" />}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* Popover de Data / Prazo */}
            <div className="space-y-1.5 relative" ref={dateRef}>
              <span className="block text-xs font-semibold text-[#232529]">Data / Prazo</span>
              <button
                type="button"
                onClick={() => {
                  setDatePopoverOpen((v) => !v);
                  setSchoolPopoverOpen(false);
                  setActiveField('dueDate');
                }}
                className="w-full h-10 px-3.5 rounded-xl bg-[#F5F5F7] hover:bg-[#ECECF0] text-xs font-medium flex items-center justify-between gap-2 transition-colors cursor-pointer"
              >
                <span className={`truncate ${dueDate ? 'text-[#232529]' : 'text-[#8E8E93]'}`}>
                  {dueDate ? formatDatePt(dueDate) : 'Definir data limite'}
                </span>
                <ChevronDown className="w-4 h-4 text-[#6E6E73] shrink-0" />
              </button>

              {datePopoverOpen && (
                <div className="absolute right-0 mt-1.5 w-64 z-40 rounded-2xl bg-white border border-black/[0.08] shadow-xl p-3 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-[#232529] inline-flex items-center gap-1.5">
                      <Calendar className="w-3.5 h-3.5 text-[#E05A4F]" />
                      Prazo oficial
                    </span>
                    {dueDate && (
                      <button
                        type="button"
                        onClick={() => setDueDate('')}
                        className="text-[11px] font-semibold text-[#6E6E73] hover:text-[#E05A4F] cursor-pointer"
                      >
                        Limpar
                      </button>
                    )}
                  </div>
                  <input
                    type="date"
                    value={dueDate}
                    onChange={(e) => {
                      setDueDate(e.target.value);
                      setDatePopoverOpen(false);
                    }}
                    className="w-full h-9 px-3 rounded-lg bg-[#F5F5F7] text-xs text-[#232529] focus:outline-none focus:ring-1 focus:ring-[#E05A4F]"
                  />
                </div>
              )}
            </div>
          </div>

          {/* Regra de Prazo Operacional (Banners & Bloqueio de Notas/Matrículas) */}
          <div className="space-y-2">
            <span className="block text-xs font-semibold text-[#232529]">
              Finalidade / Prazo no Sistema
            </span>
            <div className="grid grid-cols-3 gap-2">
              {([
                { id: 'geral', label: 'Geral' },
                { id: 'notas', label: 'Lançar Notas' },
                { id: 'matriculas', label: 'Matrículas' },
              ] as Array<{ id: SchoolDemandType; label: string }>).map((opt) => {
                const active = demandType === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setDemandType(opt.id)}
                    className={`h-9 px-2 rounded-xl text-xs font-semibold border transition-all cursor-pointer truncate ${
                      active
                        ? 'bg-[#F5F5F7] border-black/[0.16] text-[#232529]'
                        : 'bg-white border-black/[0.08] text-[#6E6E73] hover:text-[#232529] hover:border-black/[0.16]'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
            <p className="text-[11px] text-[#6E6E73] leading-snug">
              {demandType === 'notas'
                ? 'Sincroniza o prazo de lançamento de notas nas pautas e mostra aviso em destaque.'
                : demandType === 'matriculas'
                  ? 'Sincroniza o prazo oficial de matrículas e confirmações nas escolas.'
                  : 'Comunicado institucional geral exibido nos avisos e na sala de leitura.'}
            </p>
          </div>

          {/* Identificação automática do termo e artigo para o destinatário escolhido */}
          <div className="rounded-xl bg-[#FAFAFC] border border-black/[0.06] px-3.5 py-2.5 space-y-1">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-semibold text-[#6E6E73]">
                Tratamento e artigo automático
              </span>
              <span className="text-[11px] font-bold text-[#E05A4F] bg-[#FDECEB] px-2 py-0.5 rounded-md">
                {targetAddress.articleBadge}
              </span>
            </div>
            <p className="text-xs font-semibold text-[#232529] leading-snug">
              {targetAddress.displayPhrase}
            </p>
            <p className="text-[11px] text-[#6E6E73] leading-snug">
              {targetAddress.grammarHint}
            </p>
          </div>

          <label className="flex items-start gap-2.5 rounded-xl bg-[#FAFAFC] border border-black/[0.06] px-3.5 py-2.5 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={publishToBroadcast}
              onChange={(e) => setPublishToBroadcast(e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded accent-[#E05A4F] cursor-pointer"
            />
            <span className="text-xs text-[#232529] leading-snug">
              <strong className="font-semibold block">Espelhar no Canal Comunicados Oficiais DME</strong>
              <span className="text-[11px] text-[#6E6E73]">
                Envia cópia automática em tempo real para o bate-papo institucional (só leitura para escolas).
              </span>
            </span>
          </label>

          {errorMsg && (
            <div className="flex items-start gap-2 px-3.5 py-2.5 rounded-xl bg-[#FDECEB] border border-[#E05A4F]/25 text-xs text-[#C94237]">
              <X className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          <div className="flex justify-end pt-1">
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center justify-center gap-2 h-11 px-6 rounded-full bg-[#E05A4F] hover:bg-[#C94237] text-white text-sm font-semibold transition-all shadow-sm active:scale-[0.98] disabled:opacity-60 cursor-pointer"
            >
              {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>{submitting ? 'A publicar...' : 'Publicar Anúncio'}</span>
            </button>
          </div>
        </form>

        {/* Coluna Direita: Pré-visualização A4 oficial ao vivo */}
        <div className={`lg:col-span-7 min-w-0 ${mobilePane === 'write' ? 'hidden lg:block' : 'block'}`}>
          <OfficialAnnouncementA4Sheet
            kind={kind}
            title={title}
            description={description}
            priority={priority}
            targetSchoolNames={selectedSchoolNames}
            targetAudiences={audiences}
            dueDate={dueDate}
            issuedBy={issuedBy}
            activeField={activeField}
          />
        </div>
      </div>
    </div>
  );
};
