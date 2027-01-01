import React, { useEffect, useState } from 'react';
import { ActionProgressButton, ModalShell, StatusPill } from '../ui/SigrePrimitives';
import { SigreIcon } from '../ui/SigreIcon';
import { triggerHaptic } from '../../utils/haptics';

export interface InstitutionalSealMetric {
  label: string;
  value: string | number;
  tone?: 'neutral' | 'success' | 'warning' | 'danger';
}

export interface InstitutionalSealCta {
  label: string;
  loadingLabel?: string;
  icon?: string;
  isLoading?: boolean;
  disabled?: boolean;
  onClick: () => void | Promise<void>;
}

export interface InstitutionalSealCardProps {
  /** Rótulo curto no topo do selo (ex.: "ACTA OFICIAL SELADA", "PAUTA HOMOLOGADA") */
  badgeLabel?: string;
  /** Título solene do acto oficial */
  title: string;
  /** Subtítulo opcional descrevendo a turma/disciplina/período */
  subtitle?: string;
  /** Resumo numérico da entidade (total de alunos, média geral, aprovados/reprovados, etc.) */
  metrics: InstitutionalSealMetric[];
  /** Assinatura digital do responsável */
  signerName: string;
  signerRole: string;
  schoolName: string;
  /** Carimbo de data/hora do acto oficial (ISO ou formatado) */
  timestampIso?: string;
  /** Código de Autenticidade SIGRE (ex.: SIGRE-2027-8B-9F3A) */
  authenticityCode: string;
  /** Nota institucional discreta no rodapé do documento */
  auditNote?: string;
  /** Acção primária clara — próximo passo imediato */
  primaryAction: InstitutionalSealCta;
  /** Acção secundária clara — saída sem beco sem saída */
  secondaryAction: InstitutionalSealCta;
  /** Variante visual do selo */
  variant?: 'accent' | 'success';
  className?: string;
}

/**
 * Gera um Código de Autenticidade SIGRE determinístico e verificável
 * no formato `SIGRE-2027-8B-9F3A`.
 */
export function generateSigreAuthenticityCode(params: {
  classe?: string;
  turma?: string;
  disciplina?: string;
  periodo?: string;
  schoolName?: string;
  timestampIso?: string;
  year?: number;
}): string {
  const year = params.year || new Date(params.timestampIso || Date.now()).getFullYear() || 2027;
  const classeMatch = String(params.classe || '').match(/\d+/);
  const classeToken = classeMatch
    ? classeMatch[0]
    : String(params.classe || 'CL')
        .replace(/[^A-Za-z0-9]/g, '')
        .slice(0, 2)
        .toUpperCase() || 'SG';
  const turmaClean = String(params.turma || 'A')
    .replace(/turma/i, '')
    .replace(/[^A-Za-z0-9]/g, '')
    .slice(0, 2)
    .toUpperCase() || 'A';
  const entitySegment = `${classeToken}${turmaClean}`.slice(0, 4);

  const seed = [
    year,
    params.schoolName || '',
    params.classe || '',
    params.turma || '',
    params.disciplina || '',
    params.periodo || '',
    params.timestampIso || '',
  ].join('|');

  let hash = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const hex4 = ((hash >>> 0) % 0x10000).toString(16).toUpperCase().padStart(4, '0');
  return `SIGRE-${year}-${entitySegment}-${hex4}`;
}

function formatOfficialStampDate(iso?: string): string {
  const date = iso ? new Date(iso) : new Date();
  if (Number.isNaN(date.getTime())) return String(iso || '');
  const dd = String(date.getDate()).padStart(2, '0');
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const yyyy = date.getFullYear();
  const hh = String(date.getHours()).padStart(2, '0');
  const min = String(date.getMinutes()).padStart(2, '0');
  return `${dd}/${mm}/${yyyy} às ${hh}:${min}`;
}

const METRIC_TONE_CLASSES: Record<NonNullable<InstitutionalSealMetric['tone']>, string> = {
  neutral: 'text-[#1E2024]',
  success: 'text-[#1E2024]',
  warning: 'text-[#383B42]',
  danger: 'text-[#E05A4F]',
};

export const InstitutionalSealCard: React.FC<InstitutionalSealCardProps> = ({
  badgeLabel = 'Registo Oficial Autenticado',
  title,
  subtitle,
  metrics,
  signerName,
  signerRole,
  schoolName,
  timestampIso,
  authenticityCode,
  auditNote,
  primaryAction,
  secondaryAction,
  variant = 'accent',
  className = '',
}) => {
  const [copied, setCopied] = useState(false);
  const formattedStamp = formatOfficialStampDate(timestampIso);
  const isSuccess = variant === 'success';

  useEffect(() => {
    triggerHaptic('seal');
  }, []);

  const handleCopyCode = async () => {
    try {
      await navigator.clipboard?.writeText(authenticityCode);
      triggerHaptic('success');
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard indisponível em contextos sem permissão
    }
  };

  return (
    <section
      aria-label={title}
      className={`rounded-[24px] bg-[var(--sigre-surface)] border border-[var(--sigre-border)] p-1.5 shadow-[var(--shadow-soft-modal)] ${className}`}
    >
      {/* Borda dupla institucional subtil de documento oficial selado */}
      <div className="rounded-[18px] border border-[var(--sigre-border)] bg-[var(--sigre-surface)] p-4 sm:p-5 space-y-5">
        {/* Cabeçalho com Insígnia / Carimbo Animado */}
        <div className="flex flex-col sm:flex-row sm:items-start gap-4">
          <div className="relative shrink-0 self-start">
            <div
              className={`sigre-seal-stamp sigre-seal-sheen relative overflow-hidden w-14 h-14 rounded-2xl border-2 flex items-center justify-center ${
                isSuccess
                  ? 'bg-[#F3F5F8] border-[#1E2024]/20 text-[#1E2024]'
                  : 'bg-[#FDECEB] border-[#E05A4F]/35 text-[#E05A4F]'
              }`}
              aria-hidden="true"
            >
              <SigreIcon
                name={isSuccess ? 'verified' : 'workspace_premium'}
                size={28}
                filled
              />
            </div>
            <span
              className={`absolute -bottom-1 -right-1 w-5 h-5 rounded-full flex items-center justify-center ring-2 ring-[#FFFFFF] ${
                isSuccess
                  ? 'bg-[#1E2024] text-white'
                  : 'bg-[#E05A4F] text-white'
              }`}
              aria-hidden="true"
            >
              <SigreIcon name="check" size={12} />
            </span>
          </div>

          <div className="min-w-0 flex-1 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <StatusPill tone={isSuccess ? 'success' : 'alert-soft'}>
                {badgeLabel}
              </StatusPill>
              <span className="text-[11px] font-medium text-[var(--sigre-muted)] tabular-nums">
                {formattedStamp}
              </span>
            </div>
            <h3 className="text-[18px] sm:text-[19px] font-bold tracking-[-0.02em] text-[var(--sigre-ink)] leading-snug">
              {title}
            </h3>
            {subtitle && (
              <p className="text-[13px] text-[var(--sigre-ink-secondary)] leading-relaxed">
                {subtitle}
              </p>
            )}
          </div>
        </div>

        {/* Resumo Numérico da Entidade */}
        {metrics.length > 0 && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            {metrics.map((metric) => (
              <div
                key={metric.label}
                className="rounded-[12px] bg-[var(--sigre-bg)] border border-[var(--sigre-border)]/70 px-3.5 py-2.5"
              >
                <p className="text-[11px] font-semibold text-[var(--sigre-muted)] truncate">
                  {metric.label}
                </p>
                <p
                  className={`mt-0.5 text-[18px] font-bold tracking-[-0.02em] tabular-nums ${
                    METRIC_TONE_CLASSES[metric.tone || 'neutral']
                  }`}
                >
                  {metric.value}
                </p>
              </div>
            ))}
          </div>
        )}

        {/* Bloco de Assinatura Digital + Código de Autenticidade SIGRE */}
        <div className="rounded-[12px] bg-[var(--sigre-bg)] border border-[var(--sigre-border)] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="min-w-0 space-y-1">
            <p className="text-[10.5px] font-semibold uppercase tracking-[0.06em] text-[var(--sigre-muted)]">
              Assinatura Digital Institucional
            </p>
            <p className="text-[13.5px] font-bold text-[var(--sigre-ink)] break-words leading-snug">
              {signerName || 'Responsável Institucional'}
            </p>
            <p className="text-[12px] text-[var(--sigre-ink-secondary)] break-words leading-snug">
              {signerRole} · {schoolName || 'Unidade Escolar'}
            </p>
          </div>

          <div className="sm:text-right shrink-0 space-y-1">
            <p className="text-[10.5px] font-semibold uppercase tracking-[0.06em] text-[var(--sigre-muted)]">
              Código de Autenticidade SIGRE
            </p>
            <div className="inline-flex items-center gap-1.5 rounded-[10px] bg-[var(--sigre-surface)] border border-[var(--sigre-border)] px-3 py-1.5">
              <SigreIcon name="fingerprint" size={14} className="text-[var(--sigre-accent)]" />
              <code className="text-[12.5px] font-bold tracking-[0.04em] text-[var(--sigre-ink)] font-mono selectable-text">
                {authenticityCode}
              </code>
              <button
                type="button"
                onClick={handleCopyCode}
                title="Copiar código de autenticidade"
                aria-label="Copiar código de autenticidade"
                className="ml-1 inline-flex items-center justify-center w-6 h-6 rounded-md text-[var(--sigre-muted)] hover:text-[var(--sigre-ink)] hover:bg-[var(--sigre-bg)] active:scale-[0.97] transition-all duration-150 cursor-pointer"
              >
                <SigreIcon name={copied ? 'check' : 'content_copy'} size={14} />
              </button>
            </div>
          </div>
        </div>

        {auditNote && (
          <div className="flex items-start gap-2 text-[12px] text-[var(--sigre-muted)] leading-relaxed">
            <SigreIcon name="history" size={15} className="text-[var(--sigre-muted)] shrink-0 mt-0.5" />
            <span>{auditNote}</span>
          </div>
        )}

        {/* Próximo Passo Claro: 1 CTA Primário + 1 CTA Secundário */}
        <div className="pt-2 border-t border-[var(--sigre-border)] flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2.5">
          <button
            type="button"
            disabled={secondaryAction.disabled}
            onClick={() => {
              triggerHaptic('selection');
              void secondaryAction.onClick();
            }}
            className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-full bg-[var(--sigre-surface)] border border-[var(--sigre-border)] hover:bg-[var(--sigre-bg)] text-[13px] font-semibold text-[var(--sigre-ink)] active:scale-[0.97] transition-all duration-150 cursor-pointer disabled:opacity-50"
          >
            {secondaryAction.icon && (
              <SigreIcon name={secondaryAction.icon} size={16} className="text-[var(--sigre-ink-secondary)]" />
            )}
            <span>{secondaryAction.label}</span>
          </button>

          <ActionProgressButton
            type="button"
            label={primaryAction.label}
            loadingLabel={primaryAction.loadingLabel}
            icon={primaryAction.icon || 'arrow_forward'}
            isLoading={primaryAction.isLoading}
            disabled={primaryAction.disabled}
            onClick={primaryAction.onClick}
            className="w-full sm:w-auto min-h-[44px]"
          />
        </div>
      </div>
    </section>
  );
};

export interface InstitutionalSealModalProps extends InstitutionalSealCardProps {
  isOpen: boolean;
  onClose: () => void;
  modalId?: string;
}

export const InstitutionalSealModal: React.FC<InstitutionalSealModalProps> = ({
  isOpen,
  onClose,
  modalId = 'sigre-institutional-seal-modal',
  ...cardProps
}) => {
  return (
    <ModalShell
      id={modalId}
      isOpen={isOpen}
      onClose={onClose}
      title={cardProps.badgeLabel || 'Acto Oficial Registado'}
      subtitle="Documento institucional selado no SIGRE"
      icon={<SigreIcon name={cardProps.variant === 'success' ? 'verified' : 'workspace_premium'} size={20} filled />}
      maxWidthClass="max-w-2xl"
      bodyClassName="p-4 sm:p-5 bg-[var(--sigre-bg)]"
    >
      <InstitutionalSealCard {...cardProps} />
    </ModalShell>
  );
};
