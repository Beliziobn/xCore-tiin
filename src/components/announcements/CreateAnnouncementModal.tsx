import React, { useState, useRef, useId, useEffect } from 'react';
import type { SchoolAnnouncement, SchoolDemandType } from '../../types';
import { PRESET_COVER_IMAGES } from '../../utils/announcementStorage';
import { GoogleAnnouncementCard } from './GoogleAnnouncementCard';
import { compressImageFileToDataUrl } from '../../utils/imageCompressor';
import { ModalShell, ActionProgressButton } from '../ui/SigrePrimitives';
import { SigreIcon } from '../ui/SigreIcon';
import { SigreDatePicker } from '../ui/SigreDatePicker';
import {
  ValidatedField,
  useFormValidation,
  focusFieldByKey,
} from '../ui/ValidatedField';
import { NativeOutlinedInput, NativeOutlinedTextarea } from '../mobile-native';
import {
  applyInstitutionalArticleFixes,
  detectInstitutionalArticleIssues,
  resolveTargetSchoolsAddress,
} from '../../utils/institutionalGrammar';

interface CreateAnnouncementModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (announcement: SchoolAnnouncement) => void | Promise<boolean | void>;
  editingAnnouncement?: SchoolAnnouncement | null;
  adminName?: string;
}

type AnnouncementFieldKey = 'title' | 'headline' | 'expirationDate';

function splitDateTime(isoLike?: string): { date: string; time: string } {
  const base = isoLike && isoLike.includes('T') ? isoLike : '';
  if (base) {
    const [d, t] = base.split('T');
    return { date: d.slice(0, 10), time: (t || '23:59').slice(0, 5) };
  }
  const fallback = new Date();
  fallback.setDate(fallback.getDate() + 14);
  return {
    date: fallback.toISOString().slice(0, 10),
    time: '23:59',
  };
}

export const CreateAnnouncementModal: React.FC<CreateAnnouncementModalProps> = ({
  isOpen,
  onClose,
  onSave,
  editingAnnouncement,
  adminName = 'Administração Central Sigre',
}) => {
  const fileInputId = useId();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const validation = useFormValidation<AnnouncementFieldKey>();

  const initialSplit = splitDateTime(editingAnnouncement?.expirationDate);

  const [title, setTitle] = useState(editingAnnouncement?.title || '');
  const [demandType, setDemandType] = useState<SchoolDemandType>(editingAnnouncement?.demandType || 'notas');
  const [headline, setHeadline] = useState(editingAnnouncement?.headline || '');
  const [description, setDescription] = useState(editingAnnouncement?.description || '');
  const [displayUrl, setDisplayUrl] = useState(
    editingAnnouncement?.displayUrl || 'sigredmedoquessua.com > secretarias > demandas-2026'
  );
  const [targetSchools, setTargetSchools] = useState(
    editingAnnouncement?.targetSchools || 'Todas as Escolas Municipais do Quêssua'
  );
  const [expirationDateOnly, setExpirationDateOnly] = useState(initialSplit.date);
  const [expirationTimeOnly, setExpirationTimeOnly] = useState(initialSplit.time);
  const [ctaText, setCtaText] = useState(editingAnnouncement?.ctaText || 'Aceder à Demanda');
  const [badgeText, setBadgeText] = useState(editingAnnouncement?.badgeText || 'Anúncio Oficial, MED');
  const [priority, setPriority] = useState<'urgente' | 'alta' | 'normal'>(
    editingAnnouncement?.priority || 'alta'
  );
  const [coverImage, setCoverImage] = useState<string>(
    editingAnnouncement?.coverImage || PRESET_COVER_IMAGES[0].url
  );
  const [coverImageName, setCoverImageName] = useState<string>(
    editingAnnouncement?.coverImageName || 'capa-padrao.jpg'
  );

  const [validationError, setValidationError] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    validation.resetValidation();
    setValidationError('');
    const parts = splitDateTime(editingAnnouncement?.expirationDate);
    setTitle(editingAnnouncement?.title || '');
    setDemandType(editingAnnouncement?.demandType || 'notas');
    setHeadline(editingAnnouncement?.headline || '');
    setDescription(editingAnnouncement?.description || '');
    setDisplayUrl(
      editingAnnouncement?.displayUrl || 'sigredmedoquessua.com > secretarias > demandas-2026'
    );
    setTargetSchools(editingAnnouncement?.targetSchools || 'Todas as Escolas Municipais do Quêssua');
    setExpirationDateOnly(parts.date);
    setExpirationTimeOnly(parts.time);
    setCtaText(editingAnnouncement?.ctaText || 'Aceder à Demanda');
    setBadgeText(editingAnnouncement?.badgeText || 'Anúncio Oficial, MED');
    setPriority(editingAnnouncement?.priority || 'alta');
    setCoverImage(editingAnnouncement?.coverImage || PRESET_COVER_IMAGES[0].url);
    setCoverImageName(editingAnnouncement?.coverImageName || 'capa-padrao.jpg');
  }, [isOpen, editingAnnouncement]);

  if (!isOpen) return null;

  const combinedExpiration = expirationDateOnly
    ? `${expirationDateOnly}T${(expirationTimeOnly || '23:59').slice(0, 5)}`
    : '';

  const handleFileUpload = async (file: File) => {
    if (!file.type.startsWith('image/')) {
      setValidationError('Seleccione um ficheiro de imagem válido (JPG, PNG ou WebP).');
      return;
    }
    if (file.size > 100 * 1024 * 1024) {
      setValidationError('O ficheiro é demasiado grande (máximo 100MB).');
      return;
    }
    try {
      const compressed = await compressImageFileToDataUrl(file, {
        maxWidth: 480,
        maxHeight: 300,
        quality: 0.7,
        maxBytes: 58 * 1024,
      });
      setCoverImage(compressed);
      setCoverImageName(file.name);
      setValidationError('');
    } catch {
      setValidationError('Não foi possível comprimir a imagem seleccionada.');
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      handleFileUpload(e.dataTransfer.files[0]);
    }
  };

  const setExpirationInDays = (days: number) => {
    const d = new Date();
    d.setDate(d.getDate() + days);
    setExpirationDateOnly(d.toISOString().slice(0, 10));
    setExpirationTimeOnly('23:59');
    validation.setFieldError('expirationDate', undefined);
  };

  const setExpiredNow = () => {
    const d = new Date();
    d.setMinutes(d.getMinutes() - 30);
    setExpirationDateOnly(d.toISOString().slice(0, 10));
    setExpirationTimeOnly(d.toTimeString().slice(0, 5));
    validation.setFieldError('expirationDate', undefined);
  };

  const handleDemandTypeChange = (type: SchoolDemandType) => {
    setDemandType(type);
    if (type === 'notas') {
      setTitle((prev) => prev || 'Lançamento de Notas - 1.º Trimestre');
      setHeadline((prev) => prev || 'Prazo Oficial de Inserção de Notas e Médias no Sistema');
      setDescription(
        (prev) =>
          prev ||
          'Docentes e direções: certifiquem-se de registar as notas de todas as disciplinas antes do encerramento oficial. O sistema será bloqueado após a data limite.'
      );
      setDisplayUrl('sigredmedoquessua.com > gestao-academica > notas-trimestre');
      setCtaText('Lançar Notas da Turma');
      setCoverImage(PRESET_COVER_IMAGES[0].url);
      setCoverImageName('pauta-avaliacao.jpg');
    } else if (type === 'matriculas') {
      setTitle((prev) => prev || 'Campanha Oficial de Matrículas e Inscrições');
      setHeadline((prev) => prev || 'Período Regulamentar para Confirmação e Matrícula de Alunos');
      setDescription(
        (prev) =>
          prev ||
          'Direções escolares municipais: realizem o registo e conferência de vagas de estudantes para o ano lectivo actual. Matrículas bloqueadas após o prazo.'
      );
      setDisplayUrl('sigredmedoquessua.com > secretarias > matriculas-e-vagas');
      setCtaText('Aceder às Matrículas');
      setCoverImage(PRESET_COVER_IMAGES[1].url);
      setCoverImageName('matricula-estudantes.jpg');
    } else {
      setTitle((prev) => prev || 'Comunicado Geral da Direcção Municipal');
      setHeadline((prev) => prev || 'Directrizes Oficiais e Cronograma Geral das Escolas');
      setDescription(
        (prev) =>
          prev || 'Informativo administrativo para todas as unidades escolares do município do Quêssua.'
      );
      setDisplayUrl('sigredmedoquessua.com > directrizes > cronograma-geral');
      setCtaText('Aceder às Directrizes');
      setCoverImage(PRESET_COVER_IMAGES[3].url);
      setCoverImageName('calendario-oficial.jpg');
    }
  };

  const handleSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (isSaving) return;
    setValidationError('');

    const result = validation.validateAll({
      title: !title.trim() ? 'Campo obrigatório' : undefined,
      headline: !headline.trim() ? 'Campo obrigatório' : undefined,
      expirationDate: !expirationDateOnly ? 'Seleccione a data limite' : undefined,
    });
    if (!result.valid) {
      if (result.firstErrorKey) {
        focusFieldByKey(result.firstErrorKey, 'data-announcement-field');
      }
      return;
    }

    const newAnnouncement: SchoolAnnouncement = {
      id: editingAnnouncement?.id || `ad-${Date.now()}`,
      title: title.trim(),
      demandType,
      headline: headline.trim(),
      description: description.trim() || 'Demanda oficial do sistema de educação municipal.',
      displayUrl: displayUrl.trim() || 'sigredmedoquessua.com > demandas',
      targetSchools: targetSchools.trim() || 'Todas as Escolas',
      coverImage,
      coverImageName,
      createdAt: editingAnnouncement?.createdAt || new Date().toISOString(),
      createdBy: editingAnnouncement?.createdBy || adminName,
      expirationDate: combinedExpiration,
      ctaText: ctaText.trim() || 'Aceder à Demanda',
      badgeText: badgeText.trim() || 'Anúncio Oficial',
      priority,
      viewsCount: editingAnnouncement?.viewsCount || 0,
      clicksCount: editingAnnouncement?.clicksCount || 0,
    };

    setIsSaving(true);
    try {
      const savedOk = await onSave(newAnnouncement);
      if (savedOk === false) {
        setValidationError('Não foi possível confirmar a gravação do anúncio no servidor.');
        return;
      }
      onClose();
    } catch (err: any) {
      setValidationError(err?.message || 'Erro ao guardar o anúncio no servidor.');
    } finally {
      setIsSaving(false);
    }
  };

  const previewAnnouncement: SchoolAnnouncement = {
    id: editingAnnouncement?.id || 'preview-id',
    title: title || 'Título da Demanda',
    demandType,
    headline: headline || 'Título Principal do Edital Oficial',
    description:
      description ||
      'Descrição detalhada do comunicado que será visualizada pelos professores e directores das escolas municipais.',
    displayUrl: displayUrl || 'sigredmedoquessua.com > secretarias > demandas',
    targetSchools: targetSchools || 'Todas as Escolas Municipais',
    coverImage,
    coverImageName,
    createdAt: new Date().toISOString(),
    createdBy: adminName,
    expirationDate: combinedExpiration || new Date().toISOString().slice(0, 16),
    ctaText,
    badgeText,
    priority,
    viewsCount: editingAnnouncement?.viewsCount || 0,
    clicksCount: editingAnnouncement?.clicksCount || 0,
  };

  const fieldErrors = validation.errors;

  return (
    <ModalShell
      isOpen={isOpen}
      onClose={onClose}
      size="lg"
      icon="campaign"
      title={editingAnnouncement ? 'Editar Anúncio' : 'Novo Anúncio'}
      subtitle="Demanda oficial com regra de prazo e bloqueio automático"
      bodyClassName="px-6 sm:px-7 py-5 space-y-5 flex-1 overflow-y-auto"
      footer={
        <div className="w-full flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] h-11 px-5 rounded-full bg-[#F3F5F8] hover:bg-[#E1E3E8] text-[#1F1F1F] text-[13px] font-medium transition-colors cursor-pointer"
          >
            Cancelar
          </button>

          <ActionProgressButton
            type="button"
            onClick={() => handleSubmit()}
            isLoading={isSaving}
            label={editingAnnouncement ? 'Guardar alterações' : 'Publicar anúncio'}
            loadingLabel="A guardar..."
            icon="send"
            className="min-h-[44px]"
          />
        </div>
      }
    >
      {validationError && (
        <div
          role="alert"
          className="px-4 py-3 rounded-[14px] bg-[#FDECEB] text-[#C94237] text-[13px] font-medium flex items-center gap-2"
        >
          <SigreIcon name="error" size={18} hoverEffect="none" className="shrink-0" />
          <span>{validationError}</span>
        </div>
      )}

      <form id="form-create-announcement" onSubmit={handleSubmit} noValidate className="space-y-5">
        {/* 1. Tipo de Demanda */}
        <div>
          <label className="block text-[13px] font-medium text-[#1F1F1F] mb-2">
            Tipo de demanda
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {[
              {
                id: 'notas' as SchoolDemandType,
                label: 'Lançamento de Notas',
                tag: 'Pautas',
                desc: 'Bloqueia a inserção e edição de notas ao expirar.',
              },
              {
                id: 'matriculas' as SchoolDemandType,
                label: 'Matrículas e Inscrições',
                tag: 'Alunos',
                desc: 'Bloqueia novas matrículas escolares ao expirar.',
              },
              {
                id: 'geral' as SchoolDemandType,
                label: 'Comunicado Geral',
                tag: 'Edital',
                desc: 'Avisos, censos e directrizes administrativas.',
              },
            ].map((item) => {
              const active = demandType === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleDemandTypeChange(item.id)}
                  className={`p-4 rounded-[18px] text-left transition-all cursor-pointer flex flex-col justify-between min-h-[44px] ${
                    active
                      ? 'bg-[#E05A4F] text-white'
                      : 'bg-[#F3F5F8] hover:bg-[#E1E3E8] text-[#1F1F1F]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <span className="text-[13px] font-semibold">{item.label}</span>
                    <span
                      className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${
                        active ? 'bg-white/20 text-white' : 'bg-white text-[#5F6368]'
                      }`}
                    >
                      {item.tag}
                    </span>
                  </div>
                  <p
                    className={`text-[12px] leading-snug ${
                      active ? 'text-white/85' : 'text-[#5F6368]'
                    }`}
                  >
                    {item.desc}
                  </p>
                </button>
              );
            })}
          </div>
        </div>

        {/* 2. Conteúdo */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <NativeOutlinedInput
            label="Título interno da demanda *"
            type="text"
            data-announcement-field="title"
            value={title}
            error={fieldErrors.title}
            onBlur={() =>
              validation.handleBlur('title', () => (!title.trim() ? 'Campo obrigatório' : undefined))
            }
            onChange={(e) => {
              const v = e.target.value;
              setTitle(v);
              validation.handleChangeRevalidate('title', () => (!v.trim() ? 'Campo obrigatório' : undefined));
            }}
            placeholder="Lançamento de Notas - 1.º Trimestre"
          />

          <NativeOutlinedInput
            label="Etiqueta oficial"
            type="text"
            value={badgeText}
            onChange={(e) => setBadgeText(e.target.value)}
            placeholder="Anúncio Oficial, MED"
          />

          <div className="md:col-span-2">
            <NativeOutlinedInput
              label="Título principal do edital *"
              type="text"
              data-announcement-field="headline"
              value={headline}
              error={fieldErrors.headline}
              onBlur={() =>
                validation.handleBlur('headline', () => (!headline.trim() ? 'Campo obrigatório' : undefined))
              }
              onChange={(e) => {
                const v = e.target.value;
                setHeadline(v);
                validation.handleChangeRevalidate('headline', () =>
                  !v.trim() ? 'Campo obrigatório' : undefined
                );
              }}
              placeholder="Período regulamentar de inserção de notas e médias"
            />
          </div>

          <div className="md:col-span-2 space-y-2">
            <NativeOutlinedTextarea
              label="Descrição do comunicado"
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Descreva as instruções obrigatórias que as escolas devem seguir antes do encerramento"
            />
            {(() => {
              const issues = detectInstitutionalArticleIssues(`${title}\n${headline}\n${description}`);
              if (issues.length === 0) return null;
              return (
                <div className="rounded-[14px] bg-[#FFF8F0] border border-[#F59E0B]/35 px-3.5 py-2.5 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[12px] font-semibold text-[#92400E]">
                      {issues.length === 1
                        ? 'Sugestão de artigo institucional detectada'
                        : `${issues.length} sugestões de artigos institucionais`}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setTitle((p) => applyInstitutionalArticleFixes(p));
                        setHeadline((p) => applyInstitutionalArticleFixes(p));
                        setDescription((p) => applyInstitutionalArticleFixes(p));
                      }}
                      className="px-2.5 py-1 rounded-lg bg-[#1F1F1F] hover:bg-[#383B42] text-white text-[11px] font-semibold transition-colors cursor-pointer"
                    >
                      Corrigir artigos
                    </button>
                  </div>
                  {issues.slice(0, 2).map((issue) => (
                    <p key={issue.id} className="text-[11.5px] text-[#78350F]">
                      <span className="line-through opacity-75">{issue.found}</span>
                      {' → '}
                      <strong className="font-semibold text-[#1F1F1F]">{issue.suggestion}</strong>
                    </p>
                  ))}
                </div>
              );
            })()}
          </div>

          <NativeOutlinedInput
            label="URL de referência"
            type="text"
            value={displayUrl}
            onChange={(e) => setDisplayUrl(e.target.value)}
            placeholder="sigredmedoquessua.com > secretarias > notas"
            className="font-mono"
          />

          <div className="space-y-2">
            <NativeOutlinedInput
              label="Escolas abrangidas"
              type="text"
              value={targetSchools}
              onChange={(e) => setTargetSchools(e.target.value)}
              placeholder="Todas as Escolas Municipais do Quêssua"
            />
            {(() => {
              const targetAddress = resolveTargetSchoolsAddress(
                targetSchools.trim() ? [targetSchools.trim()] : []
              );
              return (
                <div className="rounded-[12px] bg-[#F3F5F8] px-3 py-2 space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <span className="text-[11px] font-semibold text-[#1F1F1F]">
                      {targetAddress.displayPhrase}
                    </span>
                    <span className="text-[10.5px] font-bold text-[#E05A4F] bg-white px-2 py-0.5 rounded-md">
                      {targetAddress.articleBadge}
                    </span>
                  </div>
                  <p className="text-[10.5px] text-[#5F6368] leading-snug">
                    {targetAddress.grammarHint}
                  </p>
                  <div className="flex flex-wrap gap-1 pt-0.5">
                    {[
                      'Todas as Escolas Municipais do Quêssua',
                      'Complexo Escolar ',
                      'Escola Primária ',
                      'Liceu ',
                      'Magistério ',
                    ].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setTargetSchools(preset)}
                        className="px-2 py-0.5 rounded-md bg-white hover:bg-[#E1E3E8] text-[10.5px] font-medium text-[#1F1F1F] transition-colors cursor-pointer"
                      >
                        {preset.trim()}
                      </button>
                    ))}
                  </div>
                </div>
              );
            })()}
          </div>

          <div className="md:col-span-2">
            <label className="block text-[13px] font-medium text-[#1F1F1F] mb-1.5">Prioridade</label>
            <div className="flex flex-wrap gap-2">
              {[
                { id: 'urgente' as const, label: 'Urgente' },
                { id: 'alta' as const, label: 'Alta prioridade' },
                { id: 'normal' as const, label: 'Informativo' },
              ].map((p) => {
                const active = priority === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setPriority(p.id)}
                    className={`min-h-[44px] px-4 rounded-full text-[13px] font-medium transition cursor-pointer ${
                      active
                        ? 'bg-[#E05A4F] text-white'
                        : 'bg-[#F3F5F8] text-[#1F1F1F] hover:bg-[#E1E3E8]'
                    }`}
                  >
                    {p.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* 3. Prazo Limite */}
        <div className="p-4 sm:p-5 rounded-[20px] bg-[#F3F5F8] border border-[#E1E3E8] space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-[13px] font-semibold text-[#1F1F1F]">
              <SigreIcon name="schedule" size={18} className="text-[#E05A4F]" hoverEffect="none" />
              <span>Prazo limite de expiração</span>
            </div>
            <span className="text-[11.5px] font-medium text-[#5F6368]">
              Bloqueio automático
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-end">
            <ValidatedField
              label="Data limite"
              required
              isDatePicker
              error={fieldErrors.expirationDate}
              className="sm:col-span-2"
            >
              <SigreDatePicker
                data-announcement-field="expirationDate"
                value={expirationDateOnly}
                onChange={(val) => {
                  setExpirationDateOnly(val);
                  validation.setFieldError('expirationDate', !val ? 'Seleccione a data limite' : undefined);
                }}
                placeholder="DD/MM/AAAA"
                minYear={new Date().getFullYear() - 1}
                maxYear={new Date().getFullYear() + 5}
              />
            </ValidatedField>

            <NativeOutlinedInput
              label="Hora limite"
              type="time"
              value={expirationTimeOnly}
              onChange={(e) => setExpirationTimeOnly(e.target.value)}
              className="font-mono tabular-nums"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {[
              { label: '+3 dias', days: 3 },
              { label: '+7 dias', days: 7 },
              { label: '+15 dias', days: 15 },
              { label: '+30 dias', days: 30 },
            ].map((shortcut) => (
              <button
                key={shortcut.days}
                type="button"
                onClick={() => setExpirationInDays(shortcut.days)}
                className="min-h-[40px] px-3.5 rounded-full bg-white hover:bg-[#E1E3E8] text-[#1F1F1F] text-[12.5px] font-medium border border-[#E1E3E8] transition-colors cursor-pointer"
              >
                {shortcut.label}
              </button>
            ))}
            <button
              type="button"
              onClick={setExpiredNow}
              className="min-h-[40px] px-3.5 rounded-full bg-[#FDECEB] hover:bg-[#E05A4F]/20 text-[#C94237] text-[12.5px] font-semibold transition-colors cursor-pointer inline-flex items-center gap-1"
            >
              <SigreIcon name="lock" size={14} hoverEffect="none" />
              <span>Expirar agora</span>
            </button>
          </div>
        </div>

        {/* 4. Capa */}
        <div className="p-4 sm:p-5 rounded-[20px] bg-[#F3F5F8] border border-[#E1E3E8] space-y-3">
          <div className="flex items-center gap-2 text-[13px] font-semibold text-[#1F1F1F]">
            <SigreIcon name="image" size={18} className="text-[#E05A4F]" hoverEffect="none" />
            <span>Capa do anúncio</span>
          </div>

          <div
            onDragOver={(e) => e.preventDefault()}
            onDrop={handleDrop}
            onClick={() => fileInputRef.current?.click()}
            className="rounded-[16px] bg-white border border-dashed border-[#E1E3E8] hover:border-[#E05A4F] p-4 text-center cursor-pointer transition-colors"
          >
            <input
              id={fileInputId}
              ref={fileInputRef}
              type="file"
              accept="image/*"
              onChange={(e) => {
                if (e.target.files && e.target.files[0]) {
                  handleFileUpload(e.target.files[0]);
                }
              }}
              className="hidden"
            />
            <div className="flex flex-col items-center justify-center gap-1">
              <SigreIcon name="upload" size={20} className="text-[#5F6368]" hoverEffect="none" />
              <p className="text-[12.5px] font-semibold text-[#1F1F1F]">
                Clique ou arraste uma imagem de capa
              </p>
              <p className="text-[11px] text-[#5F6368]">
                PNG, JPG ou WebP (optimizada automaticamente)
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
            {PRESET_COVER_IMAGES.map((preset) => {
              const selected = coverImage === preset.url;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => {
                    setCoverImage(preset.url);
                    setCoverImageName(preset.name);
                  }}
                  className={`relative aspect-[16/10] rounded-[12px] overflow-hidden transition-all cursor-pointer ${
                    selected ? 'ring-2 ring-[#E05A4F]' : 'opacity-85 hover:opacity-100'
                  }`}
                >
                  <img
                    src={preset.url}
                    alt={preset.name}
                    className="w-full h-full object-cover"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-[#1F1F1F]/75 via-transparent to-transparent flex items-end p-1.5">
                    <span className="text-[11px] font-medium text-white leading-tight truncate">
                      {preset.name}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>

          {coverImage && (
            <div className="flex items-center justify-between gap-3 px-3 py-2 bg-white border border-[#E1E3E8] rounded-[12px] text-[12px]">
              <div className="flex items-center gap-2.5 min-w-0">
                <img
                  src={coverImage}
                  alt="Capa seleccionada"
                  className="w-12 h-8 rounded-[8px] object-cover shrink-0"
                />
                <span className="font-medium text-[#1F1F1F] truncate">{coverImageName}</span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setCoverImage('');
                  setCoverImageName('');
                }}
                className="min-w-[44px] min-h-[44px] w-11 h-11 rounded-full hover:bg-[#F3F5F8] text-[#5F6368] hover:text-[#E05A4F] flex items-center justify-center transition-colors cursor-pointer"
                aria-label="Remover capa"
              >
                <SigreIcon name="delete" size={18} hoverEffect="none" />
              </button>
            </div>
          )}
        </div>

        {/* 5. Pré-visualização */}
        <div className="space-y-2.5">
          <div className="flex items-center gap-2 text-[13px] font-semibold text-[#1F1F1F]">
            <SigreIcon name="visibility" size={18} className="text-[#5F6368]" hoverEffect="none" />
            <span>Pré-visualização</span>
          </div>
          <div className="bg-[#F3F5F8] p-3 sm:p-4 rounded-[20px] border border-[#E1E3E8]">
            <GoogleAnnouncementCard announcement={previewAnnouncement} isAdminView={false} />
          </div>
        </div>
      </form>
    </ModalShell>
  );
};
