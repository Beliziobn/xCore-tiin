import React, { useMemo, useState } from 'react';
import {
  EDUCATION_LEVELS,
  II_CICLO_CLASSES,
  type EducationLevelDefinition,
  type EducationLevelId,
  type MultiLevelSelection,
} from '../../data/educationStructure';
import { SmoothCollapse } from './SmoothCollapse';
import { SigreIcon } from './SigreIcon';

export interface SingleLevelSelection {
  levelId: EducationLevelId;
  optionId: string;
  /** Classe académica real: nos níveis 1–7 coincide com optionId; no II.º Ciclo é 10.ª–13.ª Classe */
  classe: string;
  /** Curso seleccionado quando levelId === 'secundario_ii_ciclo' */
  curso: string;
}

interface BasePickerProps {
  allowedLevelIds?: readonly EducationLevelId[];
  showEvaluationHint?: boolean;
  compact?: boolean;
  disabled?: boolean;
  className?: string;
}

export interface MultiEducationLevelPickerProps extends BasePickerProps {
  mode: 'multi';
  value: MultiLevelSelection;
  onChange: (next: MultiLevelSelection) => void;
}

export interface SingleEducationLevelPickerProps extends BasePickerProps {
  mode: 'single';
  value: SingleLevelSelection | null;
  onChange: (next: SingleLevelSelection | null) => void;
  /** Quando true, no II.º Ciclo exige/revela também a classe (10.ª–13.ª) encadeada ao curso */
  requireCiclo2Class?: boolean;
  /** Permite limpar a selecção voltando ao estado inicial fechado */
  allowClear?: boolean;
}

export type EducationLevelPickerProps =
  | MultiEducationLevelPickerProps
  | SingleEducationLevelPickerProps;

/**
 * Componente reutilizável de selecção de níveis de ensino com revelação progressiva (SmoothCollapse).
 *
 * Regras de interacção:
 * - Estado inicial: TODAS as opções filhas (classes, módulos, etapas, cursos) estão ocultas.
 * - Clicar num nível expande suavemente APENAS as opções desse nível.
 * - Desmarcar/limpar um nível recolhe as suas opções e evita guardar filhos órfãos.
 * - No II.º Ciclo (modo single com requireCiclo2Class), seleccionar um curso revela as classes 10.ª–13.ª.
 * - Paleta fechada de 8 tokens (#FFFFFF, #F8F9FA, #F3F5F8, #E8E8ED, #232529, #383B42, #6E6E73, #E05A4F).
 */
export const EducationLevelPicker: React.FC<EducationLevelPickerProps> = (props) => {
  const {
    allowedLevelIds,
    showEvaluationHint = false,
    compact = false,
    disabled = false,
    className = '',
  } = props;

  // Estado inicial: nenhum nível expandido até clique explícito do utilizador
  const [expandedLevelId, setExpandedLevelId] = useState<EducationLevelId | null>(null);

  const visibleLevels = useMemo<readonly EducationLevelDefinition[]>(() => {
    if (!allowedLevelIds || allowedLevelIds.length === 0) return EDUCATION_LEVELS;
    const set = new Set(allowedLevelIds);
    return EDUCATION_LEVELS.filter((l) => set.has(l.id));
  }, [allowedLevelIds]);

  const handleToggleExpand = (levelId: EducationLevelId) => {
    if (disabled) return;
    setExpandedLevelId((prev) => (prev === levelId ? null : levelId));
  };

  // ==================== MULTI MODE ====================
  if (props.mode === 'multi') {
    const { value, onChange } = props;

    const toggleMultiOption = (level: EducationLevelDefinition, optionId: string) => {
      if (disabled) return;
      const current = value[level.id] || [];
      const exists = current.includes(optionId);
      const nextList = exists
        ? current.filter((o) => o !== optionId)
        : [...current, optionId];
      const next: MultiLevelSelection = { ...value };
      if (nextList.length === 0) {
        delete next[level.id];
      } else {
        next[level.id] = nextList;
      }
      onChange(next);
    };

    const selectAllForLevel = (level: EducationLevelDefinition) => {
      if (disabled) return;
      onChange({
        ...value,
        [level.id]: level.options.map((o) => o.id),
      });
    };

    const clearLevel = (levelId: EducationLevelId, collapseAfter = true) => {
      if (disabled) return;
      const next: MultiLevelSelection = { ...value };
      delete next[levelId];
      onChange(next);
      if (collapseAfter && expandedLevelId === levelId) {
        setExpandedLevelId(null);
      }
    };

    return (
      <div className={`space-y-2 ${className}`.trim()}>
        {visibleLevels.map((level) => {
          const selectedOptions = value[level.id] || [];
          const hasSelection = selectedOptions.length > 0;
          const isExpanded = expandedLevelId === level.id;
          const allSelected = selectedOptions.length === level.options.length;

          return (
            <div
              key={level.id}
              className={`rounded-[20px] transition-colors ${
                hasSelection
                  ? 'bg-[#E05A4F]/[0.04] ring-1 ring-[#E05A4F]/30'
                  : isExpanded
                  ? 'bg-white ring-1 ring-[#E8E8ED]'
                  : 'bg-[#F8F9FA] ring-1 ring-[#E8E8ED]/80'
              }`}
            >
              <div className={`flex items-center justify-between gap-2 ${compact ? 'px-3.5 py-2.5' : 'px-4 py-3'}`}>
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => handleToggleExpand(level.id)}
                  aria-expanded={isExpanded}
                  className="flex-1 min-w-0 flex items-center gap-3 text-left cursor-pointer disabled:cursor-not-allowed"
                >
                  <span
                    className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 transition-colors ${
                      hasSelection
                        ? 'bg-[#E05A4F] text-white'
                        : 'bg-[#F3F5F8] text-[#6E6E73]'
                    }`}
                  >
                    <SigreIcon
                      name={hasSelection ? 'check' : 'add'}
                      size={13}
                      hoverEffect="none"
                    />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="text-[13px] font-semibold text-[#232529] leading-snug">
                      {level.label}
                    </div>
                    {hasSelection && !isExpanded && (
                      <div className="text-[11.5px] font-medium text-[#E05A4F] truncate mt-0.5">
                        {selectedOptions.join(' · ')}
                      </div>
                    )}
                    {showEvaluationHint && !hasSelection && !isExpanded && level.evaluationNote && (
                      <div className="text-[11.5px] text-[#6E6E73] mt-0.5">
                        {level.evaluationNote}
                      </div>
                    )}
                  </div>
                </button>

                <div className="flex items-center gap-1.5 shrink-0">
                  {hasSelection && (
                    <button
                      type="button"
                      disabled={disabled}
                      onClick={(e) => {
                        e.stopPropagation();
                        clearLevel(level.id, true);
                      }}
                      title="Desmarcar este nível"
                      className="h-7 px-2.5 rounded-full bg-white hover:bg-[#F3F5F8] text-[#6E6E73] hover:text-[#E05A4F] ring-1 ring-[#E8E8ED] text-[11px] font-semibold transition-colors cursor-pointer"
                    >
                      Limpar
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => handleToggleExpand(level.id)}
                    aria-label={isExpanded ? `Recolher ${level.label}` : `Expandir ${level.label}`}
                    className="w-7 h-7 rounded-full bg-[#F3F5F8] hover:bg-[#E8E8ED] text-[#383B42] flex items-center justify-center transition-transform cursor-pointer"
                  >
                    <SigreIcon
                      name="expand_more"
                      size={16}
                      hoverEffect="none"
                      className={`transition-transform duration-200 ${isExpanded ? 'rotate-180' : ''}`}
                    />
                  </button>
                </div>
              </div>

              <SmoothCollapse open={isExpanded}>
                <div className={`${compact ? 'px-3.5 pb-3 pt-2' : 'px-4 pb-3.5 pt-2.5'} border-t border-[#E8E8ED]/80 space-y-2.5`}>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11.5px] font-semibold text-[#6E6E73]">
                      {level.optionGroupLabel}
                      {showEvaluationHint && level.evaluationNote ? ` · ${level.evaluationNote}` : ''}
                    </span>
                    {level.options.length > 1 && (
                      <button
                        type="button"
                        disabled={disabled}
                        onClick={() =>
                          allSelected ? clearLevel(level.id, false) : selectAllForLevel(level)
                        }
                        className="text-[11.5px] font-semibold text-[#E05A4F] hover:underline cursor-pointer"
                      >
                        {allSelected ? 'Desmarcar todos' : 'Seleccionar todos'}
                      </button>
                    )}
                  </div>

                  <div className="flex flex-wrap gap-2">
                    {level.options.map((opt) => {
                      const active = selectedOptions.includes(opt.id);
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          disabled={disabled}
                          onClick={() => toggleMultiOption(level, opt.id)}
                          className={`px-3 py-1.5 rounded-full text-[12px] font-semibold transition-all cursor-pointer inline-flex items-center gap-1.5 ${
                            active
                              ? 'bg-[#E05A4F] text-white hover:brightness-95'
                              : 'bg-white text-[#383B42] ring-1 ring-[#E8E8ED] hover:bg-[#F3F5F8]'
                          }`}
                        >
                          {active && <SigreIcon name="check" size={13} hoverEffect="none" />}
                          <span>
                            {level.id === 'primario_regular' &&
                            (opt.id === '5.ª Classe' || opt.id === '6.ª Classe')
                              ? `${opt.label} (Regime Geral)`
                              : level.id === 'primario_monodocencia_assistida'
                                ? `${opt.label} (Monodocência Assistida)`
                                : opt.label}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </SmoothCollapse>
            </div>
          );
        })}
      </div>
    );
  }

  // ==================== SINGLE MODE ====================
  const { value, onChange, requireCiclo2Class = true, allowClear = false } = props;

  const handleSelectSingleOption = (level: EducationLevelDefinition, optionId: string) => {
    if (disabled) return;
    if (level.id === 'secundario_ii_ciclo') {
      const preservedClass =
        value?.levelId === 'secundario_ii_ciclo' && value.classe
          ? value.classe
          : requireCiclo2Class
          ? '10.ª Classe'
          : '';
      onChange({
        levelId: 'secundario_ii_ciclo',
        optionId,
        curso: optionId,
        classe: preservedClass || '10.ª Classe',
      });
      return;
    }

    onChange({
      levelId: level.id,
      optionId,
      classe: optionId,
      curso: '',
    });
  };

  const handleSelectCiclo2Class = (cls: string) => {
    if (disabled || !value || value.levelId !== 'secundario_ii_ciclo') return;
    onChange({
      ...value,
      classe: cls,
    });
  };

  return (
    <div className={`space-y-2 ${className}`.trim()}>
      {visibleLevels.map((level) => {
        const isSelectedLevel = value?.levelId === level.id;
        const isExpanded = expandedLevelId === level.id;
        const selectedSummary = isSelectedLevel
          ? level.id === 'secundario_ii_ciclo'
            ? [value.curso || value.optionId, requireCiclo2Class ? value.classe : '']
                .filter(Boolean)
                .join(' · ')
            : level.id === 'primario_regular' &&
                (value.optionId === '5.ª Classe' || value.optionId === '6.ª Classe')
              ? `${value.optionId} (Regime Geral)`
              : level.id === 'primario_monodocencia_assistida'
                ? `${value.optionId} (Monodocência Assistida)`
                : value.optionId
          : '';

        return (
          <div
            key={level.id}
            className={`rounded-[20px] transition-colors ${
              isSelectedLevel
                ? 'bg-[#E05A4F]/[0.04] ring-1 ring-[#E05A4F]/35'
                : isExpanded
                ? 'bg-white ring-1 ring-[#E8E8ED]'
                : 'bg-[#F8F9FA] ring-1 ring-[#E8E8ED]/80'
            }`}
          >
            <div className={`flex items-center justify-between gap-2 ${compact ? 'px-3.5 py-2.5' : 'px-4 py-3'}`}>
              <button
                type="button"
                disabled={disabled}
                onClick={() => handleToggleExpand(level.id)}
                aria-expanded={isExpanded}
                className="flex-1 min-w-0 flex items-center gap-3 text-left cursor-pointer disabled:cursor-not-allowed"
              >
                <span
                  className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 transition-colors ${
                    isSelectedLevel
                      ? 'bg-[#E05A4F] text-white'
                      : 'bg-[#F3F5F8] text-[#6E6E73]'
                  }`}
                >
                  <SigreIcon
                    name={isSelectedLevel ? 'check' : 'chevron_right'}
                    size={13}
                    hoverEffect="none"
                  />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="text-[13px] font-semibold text-[#232529] leading-snug">
                    {level.label}
                  </div>
                  {selectedSummary && !isExpanded && (
                    <div className="text-[11.5px] font-semibold text-[#E05A4F] truncate mt-0.5">
                      {selectedSummary}
                    </div>
                  )}
                  {showEvaluationHint && !selectedSummary && !isExpanded && level.evaluationNote && (
                    <div className="text-[11.5px] text-[#6E6E73] mt-0.5">
                      {level.evaluationNote}
                    </div>
                  )}
                </div>
              </button>

              <div className="flex items-center gap-1.5 shrink-0">
                {allowClear && isSelectedLevel && (
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={(e) => {
                      e.stopPropagation();
                      onChange(null);
                      setExpandedLevelId(null);
                    }}
                    className="h-7 px-2.5 rounded-full bg-white hover:bg-[#F3F5F8] text-[#6E6E73] hover:text-[#E05A4F] ring-1 ring-[#E8E8ED] text-[11px] font-semibold transition-colors cursor-pointer"
                  >
                    Limpar
                  </button>
                )}
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => handleToggleExpand(level.id)}
                  aria-label={isExpanded ? `Recolher ${level.label}` : `Expandir ${level.label}`}
                  className="w-7 h-7 rounded-full bg-[#F3F5F8] hover:bg-[#E8E8ED] text-[#383B42] flex items-center justify-center transition-transform cursor-pointer"
                >
                  <SigreIcon
                    name="expand_more"
                    size={16}
                    hoverEffect="none"
                    className={`transition-transform duration-200 ${isExpanded ? 'rotate-180' : ''}`}
                  />
                </button>
              </div>
            </div>

            <SmoothCollapse open={isExpanded}>
              <div className={`${compact ? 'px-3.5 pb-3 pt-2' : 'px-4 pb-3.5 pt-2.5'} border-t border-[#E8E8ED]/80 space-y-3`}>
                <div className="space-y-2">
                  <span className="block text-[11.5px] font-semibold text-[#6E6E73]">
                    {level.optionGroupLabel}
                    {showEvaluationHint && level.evaluationNote ? ` · ${level.evaluationNote}` : ''}
                  </span>
                  <div className="flex flex-wrap gap-2">
                    {level.options.map((opt) => {
                      const active = isSelectedLevel && value?.optionId === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          disabled={disabled}
                          onClick={() => handleSelectSingleOption(level, opt.id)}
                          className={`px-3 py-1.5 rounded-full text-[12px] font-semibold transition-all cursor-pointer inline-flex items-center gap-1.5 ${
                            active
                              ? 'bg-[#E05A4F] text-white hover:brightness-95'
                              : 'bg-white text-[#383B42] ring-1 ring-[#E8E8ED] hover:bg-[#F3F5F8]'
                          }`}
                        >
                          {active && <SigreIcon name="check" size={13} hoverEffect="none" />}
                          <span>
                            {level.id === 'primario_regular' &&
                            (opt.id === '5.ª Classe' || opt.id === '6.ª Classe')
                              ? `${opt.label} (Regime Geral)`
                              : level.id === 'primario_monodocencia_assistida'
                                ? `${opt.label} (Monodocência Assistida)`
                                : opt.label}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Encadeamento de Classe (10.ª–13.ª) após escolher o curso do II.º Ciclo */}
                {level.id === 'secundario_ii_ciclo' && requireCiclo2Class && (
                  <SmoothCollapse open={isSelectedLevel && Boolean(value?.optionId)}>
                    <div className="pt-2.5 border-t border-[#E8E8ED]/70 space-y-2">
                      <span className="block text-[11.5px] font-semibold text-[#6E6E73]">
                        Classe do II.º Ciclo ({value?.optionId})
                      </span>
                      <div className="flex flex-wrap gap-2">
                        {II_CICLO_CLASSES.map((cls) => {
                          const activeCls = isSelectedLevel && value?.classe === cls;
                          return (
                            <button
                              key={cls}
                              type="button"
                              disabled={disabled}
                              onClick={() => handleSelectCiclo2Class(cls)}
                              className={`px-3 py-1.5 rounded-full text-[12px] font-semibold transition-all cursor-pointer ${
                                activeCls
                                  ? 'bg-[#E05A4F] text-white hover:brightness-95'
                                  : 'bg-white text-[#383B42] ring-1 ring-[#E8E8ED] hover:bg-[#F3F5F8]'
                              }`}
                            >
                              {cls}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </SmoothCollapse>
                )}
              </div>
            </SmoothCollapse>
          </div>
        );
      })}
    </div>
  );
};
