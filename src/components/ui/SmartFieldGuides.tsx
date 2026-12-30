import React from 'react';
import {
  analyzeAngolaPhone,
  analyzeEmailInput,
  analyzeSalaryKz,
  getServicePurposeOptions,
} from '../../utils/smartFieldHelpers';

/* ============================================================================
 * 1. GUIA EM TEMPO REAL PARA E-MAIL
 * ============================================================================ */

interface EmailLiveGuideProps {
  value: string;
  required?: boolean;
  onApplySuggestion?: (nextEmail: string) => void;
  className?: string;
}

export const EmailLiveGuide: React.FC<EmailLiveGuideProps> = ({
  value,
  required = false,
  onApplySuggestion,
  className = '',
}) => {
  const analysis = analyzeEmailInput(value, required);

  if (analysis.isEmpty) {
    return null;
  }

  return (
    <div className={`mt-1.5 space-y-1 text-[11px] leading-snug ${className}`}>
      {analysis.isValid ? (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[#15803D]">
          <span className="font-medium">✓ E-mail válido</span>
          {analysis.typoSuggestion && onApplySuggestion && (
            <button
              type="button"
              onClick={() => onApplySuggestion(analysis.typoSuggestion!)}
              className="text-[#6E6E73] hover:text-[#1F1F1F] underline underline-offset-2 cursor-pointer"
            >
              Quis dizer {analysis.typoSuggestion}?
            </button>
          )}
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[#6E6E73]">
          <span className={analysis.steps.hasLocal ? 'text-[#15803D] font-medium' : 'text-[#6E6E73]'}>
            {analysis.steps.hasLocal ? '✓' : '○'} Nome
          </span>
          <span aria-hidden="true" className="text-[#C4C7C5]">·</span>
          <span className={analysis.steps.hasAt ? 'text-[#15803D] font-medium' : 'text-[#6E6E73]'}>
            {analysis.steps.hasAt ? '✓' : '○'} @
          </span>
          <span aria-hidden="true" className="text-[#C4C7C5]">·</span>
          <span className={analysis.steps.hasValidTld ? 'text-[#15803D] font-medium' : 'text-[#6E6E73]'}>
            {analysis.steps.hasValidTld ? '✓' : '○'} Domínio (.com / .ao)
          </span>
          {!analysis.steps.noSpaces && (
            <>
              <span aria-hidden="true" className="text-[#C4C7C5]">·</span>
              <span className="text-[#E05A4F] font-medium">Sem espaços</span>
            </>
          )}
          {analysis.missingHint && analysis.steps.noSpaces && (
            <>
              <span aria-hidden="true" className="text-[#C4C7C5]">—</span>
              <span className="text-[#E05A4F]">{analysis.missingHint}</span>
            </>
          )}
        </div>
      )}

      {!analysis.isValid && analysis.typoSuggestion && onApplySuggestion && (
        <div className="text-[#6E6E73]">
          Possível gralha:{' '}
          <button
            type="button"
            onClick={() => onApplySuggestion(analysis.typoSuggestion!)}
            className="font-medium text-[#E05A4F] hover:underline cursor-pointer"
          >
            Usar {analysis.typoSuggestion}
          </button>
        </div>
      )}

      {!analysis.isValid && analysis.domainSuggestions.length > 0 && onApplySuggestion && (
        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
          <span className="text-[#8E8E93]">Completar:</span>
          {analysis.domainSuggestions.map((suggested) => {
            const domainOnly = suggested.slice(suggested.indexOf('@'));
            return (
              <button
                key={suggested}
                type="button"
                onClick={() => onApplySuggestion(suggested)}
                className="px-2 py-0.5 rounded-md bg-[#F3F5F8] hover:bg-[#E8EAEE] text-[#1F1F1F] font-medium transition-colors cursor-pointer"
              >
                {domainOnly}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};

/* ============================================================================
 * 2. GUIA EM TEMPO REAL PARA TELEFONE ANGOLANO (+244 + 9 DÍGITOS)
 * ============================================================================ */

interface AngolaPhoneLiveGuideProps {
  value: string;
  required?: boolean;
  onApplyFormatted?: (formatted: string) => void;
  className?: string;
}

export const AngolaPhoneLiveGuide: React.FC<AngolaPhoneLiveGuideProps> = ({
  value,
  required = false,
  onApplyFormatted,
  className = '',
}) => {
  const analysis = analyzeAngolaPhone(value, required);

  if (analysis.isEmpty) {
    return null;
  }

  const needsVisualStandardization =
    analysis.isValid && value.trim() !== analysis.formatted;

  return (
    <div className={`mt-1.5 text-[11px] leading-snug tabular-nums ${className}`}>
      {analysis.isValid ? (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[#15803D]">
          <span className="font-medium">
            ✓ Padrão Angola ({analysis.detectedType === 'fixo' ? 'fixo' : 'móvel'}): {analysis.formatted}
          </span>
          {needsVisualStandardization && onApplyFormatted && (
            <button
              type="button"
              onClick={() => onApplyFormatted(analysis.formatted)}
              className="text-[#6E6E73] hover:text-[#1F1F1F] underline underline-offset-2 cursor-pointer"
            >
              Aplicar formato
            </button>
          )}
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-x-1.5 text-[#6E6E73]">
          <span className="font-mono text-[10.5px] text-[#8E8E93]">+244</span>
          <span aria-hidden="true" className="text-[#C4C7C5]">·</span>
          <span className={analysis.localDigits.length > 9 ? 'text-[#E05A4F]' : 'text-[#6E6E73]'}>
            {analysis.hint || analysis.error}
          </span>
        </div>
      )}
    </div>
  );
};

/* ============================================================================
 * 3. LEITURA POR EXTENSO DISCRETA PARA SALÁRIO LÍQUIDO / BASE (KZ)
 * ============================================================================ */

interface SalaryKzLiveGuideProps {
  value: string;
  required?: boolean;
  onApplyNormalized?: (formatted: string) => void;
  className?: string;
}

export const SalaryKzLiveGuide: React.FC<SalaryKzLiveGuideProps> = ({
  value,
  required = false,
  onApplyNormalized,
  className = '',
}) => {
  const analysis = analyzeSalaryKz(value, required);

  if (analysis.isEmpty) {
    return (
      <p className={`mt-1 text-[11px] text-[#8E8E93] leading-snug tabular-nums ${className}`}>
        Salário mínimo permitido: 100.000,00 Kz
      </p>
    );
  }

  if (!analysis.isValid) {
    return (
      <p className={`mt-1 text-[11px] text-[#E05A4F] leading-snug tabular-nums ${className}`}>
        {analysis.error || 'Mínimo permitido: 100.000,00 Kz (cem mil kwanzas).'}
      </p>
    );
  }

  const trimmed = value.trim();
  const showCanonicalAmount =
    analysis.wasAutoConvertedFromShort || trimmed !== analysis.formattedKz;

  return (
    <p className={`mt-1 text-[11px] text-[#6E6E73] leading-snug ${className}`}>
      {showCanonicalAmount && (
        <>
          <span className="font-medium text-[#383B42] tabular-nums">
            {analysis.formattedKz} Kz
          </span>
          <span aria-hidden="true" className="mx-1.5 text-[#C4C7C5]">·</span>
        </>
      )}
      <span className="italic">{analysis.extensoLower}</span>
      {analysis.wasAutoConvertedFromShort && (
        <>
          <span aria-hidden="true" className="mx-1.5 text-[#C4C7C5]">·</span>
          {onApplyNormalized ? (
            <button
              type="button"
              onClick={() => onApplyNormalized(analysis.formattedKz)}
              className="text-[#8E8E93] hover:text-[#1F1F1F] underline underline-offset-2 cursor-pointer"
            >
              ajustado de {trimmed}
            </button>
          ) : (
            <span className="text-[#8E8E93]">ajustado de {trimmed}</span>
          )}
        </>
      )}
    </p>
  );
};

/* ============================================================================
 * 4. OPÇÕES ASSERTIVAS DE FINALIDADE POR TIPO DE SERVIÇO SIGRE
 * ============================================================================ */

interface ServicePurposeSelectorProps {
  serviceType?: string | null;
  value: string;
  onSelect: (purposeText: string) => void;
  className?: string;
}

export const ServicePurposeSelector: React.FC<ServicePurposeSelectorProps> = ({
  serviceType,
  value,
  onSelect,
  className = '',
}) => {
  const options = getServicePurposeOptions(serviceType);
  const currentNorm = value.trim().toLowerCase();

  return (
    <div className={`pt-1.5 space-y-1.5 ${className}`}>
      <p className="text-[11px] text-[#6E6E73] leading-snug">
        Opções frequentes para este serviço (pode clicar ou escrever outro motivo):
      </p>
      <div className="flex flex-wrap gap-1.5">
        {options.map((opt) => {
          const isSelected = currentNorm === opt.value.trim().toLowerCase();
          return (
            <button
              key={opt.label}
              type="button"
              onClick={() => onSelect(opt.value)}
              title={opt.value}
              className={`px-2.5 py-1 rounded-lg text-[11.5px] font-medium transition-colors cursor-pointer ${
                isSelected
                  ? 'bg-[#E05A4F]/10 text-[#E05A4F] ring-1 ring-[#E05A4F]/35'
                  : 'bg-[#F3F5F8] hover:bg-[#E8EAEE] text-[#383B42]'
              }`}
            >
              {opt.label}
            </button>
          );
        })}
      </div>
    </div>
  );
};
