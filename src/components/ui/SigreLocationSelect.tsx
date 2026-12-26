import React, { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { SigreIcon } from './SigreIcon';
import {
  ANGOLA_PROVINCIAS_LIST,
  getMunicipalityOptionsForProvince,
  getBairroOptionsForMunicipality,
  normalizeGeoText,
  normalizeProvinceName,
  normalizeMunicipioName,
} from '../../data/angolaLocations';

export type SigreLocationKind = 'provincia' | 'municipio' | 'bairro';

export interface SigreLocationOption {
  value: string;
  label: string;
  subtitle?: string;
  group?: string;
  featured?: boolean;
}

export interface SigreLocationSelectProps {
  kind: SigreLocationKind;
  value: string;
  onChange: (value: string) => void;
  /** Província associada (usada quando kind === 'municipio') */
  province?: string;
  /** Município associado (usado quando kind === 'bairro') */
  municipality?: string;
  placeholder?: string;
  id?: string;
  disabled?: boolean;
  invalid?: boolean;
  className?: string;
  'aria-label'?: string;
  'data-field'?: string;
  onBlur?: () => void;
}

export const SigreLocationSelect: React.FC<SigreLocationSelectProps> = ({
  kind,
  value,
  onChange,
  province = 'Malanje',
  municipality = 'Quêssua',
  placeholder,
  id,
  disabled = false,
  invalid = false,
  className = '',
  'aria-label': ariaLabel,
  'data-field': dataField,
  onBlur,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [animateIn, setAnimateIn] = useState(false);
  const [filterText, setFilterText] = useState('');
  const [activeGroupTab, setActiveGroupTab] = useState<string>('Todos');
  const [highlightedIdx, setHighlightedIdx] = useState<number>(0);
  const [coords, setCoords] = useState<{ top: number; left: number; width: number; openUp: boolean }>({
    top: 0,
    left: 0,
    width: 320,
    openUp: false,
  });

  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const filterInputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const normalizedProvince = useMemo(() => normalizeProvinceName(province || 'Malanje'), [province]);
  const normalizedMunicipality = useMemo(
    () => normalizeMunicipioName(municipality || 'Quêssua', normalizedProvince),
    [municipality, normalizedProvince]
  );

  const baseOptions = useMemo<SigreLocationOption[]>(() => {
    if (kind === 'provincia') {
      return ANGOLA_PROVINCIAS_LIST.map((p) => ({
        value: p.name,
        label: p.name,
        subtitle: `Capital: ${p.capital}`,
        group: p.name === 'Malanje' || p.name === 'Luanda' ? 'Principais' : `Região ${p.region}`,
        featured: p.name === 'Malanje' || p.name === 'Luanda',
      }));
    }

    if (kind === 'municipio') {
      const muns = getMunicipalityOptionsForProvince(normalizedProvince);
      return muns.map((m) => ({
        value: m.name,
        label: m.name,
        subtitle: m.tag || `Província de ${m.province}`,
        group: m.featured ? 'Acesso rápido' : `Municípios de ${m.province}`,
        featured: m.featured,
      }));
    }

    const bairros = getBairroOptionsForMunicipality(normalizedMunicipality);
    return bairros.map((b) => ({
      value: b.name,
      label: b.name,
      subtitle: b.comuna && b.comuna !== b.name ? `Comuna / Área: ${b.comuna}` : b.municipality,
      group: b.zone,
      featured: b.featured,
    }));
  }, [kind, normalizedProvince, normalizedMunicipality]);

  // Se existir um valor herdado de registo antigo que não esteja literalmente na lista oficial,
  // preserva-o visível na edição sem abrir espaço de escrita livre.
  const allOptions = useMemo<SigreLocationOption[]>(() => {
    const cleanVal = String(value || '').trim();
    if (!cleanVal) return baseOptions;
    const exists = baseOptions.some(
      (opt) => normalizeGeoText(opt.value) === normalizeGeoText(cleanVal)
    );
    if (exists) return baseOptions;
    return [
      {
        value: cleanVal,
        label: cleanVal,
        subtitle: 'Registo actual guardado',
        group: 'Registo Actual',
        featured: false,
      },
      ...baseOptions,
    ];
  }, [baseOptions, value]);

  const groupTabs = useMemo<string[]>(() => {
    if (kind !== 'bairro') return [];
    const groups = Array.from(new Set(allOptions.map((o) => o.group).filter(Boolean) as string[]));
    return groups.length > 1 ? ['Todos', ...groups] : [];
  }, [kind, allOptions]);

  const quickChips = useMemo<SigreLocationOption[]>(() => {
    return allOptions.filter((o) => o.featured).slice(0, 5);
  }, [allOptions]);

  const filteredOptions = useMemo<SigreLocationOption[]>(() => {
    const q = normalizeGeoText(filterText);
    return allOptions.filter((opt) => {
      if (activeGroupTab !== 'Todos' && opt.group !== activeGroupTab) return false;
      if (!q) return true;
      return (
        normalizeGeoText(opt.label).includes(q) ||
        normalizeGeoText(opt.subtitle).includes(q) ||
        normalizeGeoText(opt.group).includes(q)
      );
    });
  }, [allOptions, filterText, activeGroupTab]);

  const groupedEntries = useMemo(() => {
    const map = new Map<string, SigreLocationOption[]>();
    for (const opt of filteredOptions) {
      const g = opt.group || 'Opções';
      const arr = map.get(g);
      if (arr) arr.push(opt);
      else map.set(g, [opt]);
    }
    return Array.from(map.entries());
  }, [filteredOptions]);

  const updatePosition = useCallback(() => {
    const btn = triggerRef.current;
    if (!btn) return;
    const rect = btn.getBoundingClientRect();
    const margin = 12;
    const maxViewportW = Math.max(260, window.innerWidth - margin * 2);
    const popWidth = Math.min(Math.max(rect.width, 320), Math.min(400, maxViewportW));
    const popHeight = 368;

    const spaceBelow = window.innerHeight - rect.bottom;
    const openUp = spaceBelow < popHeight && rect.top > popHeight;
    const top = openUp
      ? Math.max(margin, rect.top - popHeight - 6)
      : Math.min(window.innerHeight - popHeight - margin, rect.bottom + 6);

    const maxLeft = Math.max(margin, window.innerWidth - popWidth - margin);
    const left = Math.min(Math.max(margin, rect.left), maxLeft);

    setCoords({ top, left, width: popWidth, openUp });
  }, []);

  useEffect(() => {
    if (!isOpen) {
      setAnimateIn(false);
      return;
    }
    setFilterText('');
    setActiveGroupTab('Todos');
    const selectedIndex = allOptions.findIndex(
      (o) => normalizeGeoText(o.value) === normalizeGeoText(value)
    );
    setHighlightedIdx(selectedIndex >= 0 ? selectedIndex : 0);
    updatePosition();
    const raf = requestAnimationFrame(() => {
      setAnimateIn(true);
      filterInputRef.current?.focus({ preventScroll: true });
    });

    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target)) return;
      if (popoverRef.current?.contains(target)) return;
      setIsOpen(false);
      onBlur?.();
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsOpen(false);
        triggerRef.current?.focus();
      }
    };
    const handleReposition = () => updatePosition();

    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    window.addEventListener('resize', handleReposition);
    window.addEventListener('scroll', handleReposition, true);

    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
      window.removeEventListener('resize', handleReposition);
      window.removeEventListener('scroll', handleReposition, true);
    };
  }, [isOpen, updatePosition, allOptions, value, onBlur]);

  const handleSelectOption = (opt: SigreLocationOption) => {
    onChange(opt.value);
    setIsOpen(false);
    triggerRef.current?.focus();
    onBlur?.();
  };

  const handleFilterKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightedIdx((idx) => (filteredOptions.length > 0 ? (idx + 1) % filteredOptions.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightedIdx((idx) =>
        filteredOptions.length > 0 ? (idx - 1 + filteredOptions.length) % filteredOptions.length : 0
      );
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const chosen = filteredOptions[highlightedIdx] || filteredOptions[0];
      if (chosen) handleSelectOption(chosen);
    }
  };

  const iconName =
    kind === 'provincia' ? 'public' : kind === 'municipio' ? 'location_city' : 'location_on';

  const resolvedPlaceholder =
    placeholder ||
    (kind === 'provincia'
      ? 'Seleccionar província de Angola'
      : kind === 'municipio'
      ? `Seleccionar município (${normalizedProvince})`
      : normalizedMunicipality === 'Quêssua'
      ? 'Seleccionar bairro do Quêssua'
      : `Seleccionar bairro / localidade (${normalizedMunicipality})`);

  const matchedSelected = allOptions.find(
    (o) => normalizeGeoText(o.value) === normalizeGeoText(value)
  );
  const displayLabel = matchedSelected?.label || value || '';

  const headerTitle =
    kind === 'provincia'
      ? 'Províncias de Angola (21)'
      : kind === 'municipio'
      ? `Municípios · ${normalizedProvince} (${baseOptions.length})`
      : normalizedMunicipality === 'Quêssua'
      ? `Bairros do Quêssua (${baseOptions.length})`
      : `Bairros · ${normalizedMunicipality}`;

  return (
    <>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        disabled={disabled}
        data-field={dataField}
        aria-label={ariaLabel || resolvedPlaceholder}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        onClick={() => !disabled && setIsOpen((v) => !v)}
        className={`group w-full h-11 px-3.5 rounded-[14px] text-[14px] text-left flex items-center justify-between gap-2.5 transition-all duration-150 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed focus:outline-none ${
          invalid
            ? 'bg-[#f75142]/[0.04] ring-2 ring-[#f75142]/40'
            : isOpen
            ? 'bg-white ring-4 ring-[#232529]/[0.07]'
            : 'bg-[#F2F2F7] hover:bg-[#E8E8ED]/80'
        } ${className}`}
      >
        <span className="flex items-center gap-2.5 min-w-0 flex-1">
          <SigreIcon
            name={iconName}
            size={18}
            hoverEffect="none"
            className={`shrink-0 transition-colors ${
              invalid
                ? 'text-[#f75142]'
                : isOpen || displayLabel
                ? 'text-[#f75142]'
                : 'text-[#6E6E73]'
            }`}
          />
          <span
            className={`truncate ${
              displayLabel ? 'text-[#232529] font-medium' : 'text-[#6E6E73]/75 font-normal'
            }`}
          >
            {displayLabel || resolvedPlaceholder}
          </span>
        </span>

        <SigreIcon
          name="expand_more"
          size={18}
          hoverEffect="none"
          className={`shrink-0 transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] ${
            isOpen ? 'rotate-180 text-[#f75142]' : 'text-[#6E6E73]'
          }`}
        />
      </button>

      {isOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={popoverRef}
            role="listbox"
            aria-label={headerTitle}
            style={{
              position: 'fixed',
              top: coords.top,
              left: coords.left,
              width: coords.width,
              zIndex: 99999,
            }}
            className={`rounded-[20px] bg-white border border-[#E8E8ED] shadow-[0_20px_50px_-12px_rgba(35,37,41,0.22)] overflow-hidden transition-all duration-150 ease-[cubic-bezier(0.16,1,0.3,1)] ${
              animateIn
                ? 'opacity-100 translate-y-0 scale-100'
                : coords.openUp
                ? 'opacity-0 translate-y-1.5 scale-[0.98]'
                : 'opacity-0 -translate-y-1.5 scale-[0.98]'
            }`}
          >
            {/* Cabeçalho contextual + barra de pesquisa de opções */}
            <div className="p-3 bg-[#FBFBFD] border-b border-[#E8E8ED] space-y-2.5">
              <div className="flex items-center justify-between gap-2 px-0.5">
                <span className="text-[12px] font-semibold text-[#232529] truncate">
                  {headerTitle}
                </span>
                <span className="text-[11.5px] font-medium text-[#6E6E73] tabular-nums shrink-0">
                  {filteredOptions.length} {filteredOptions.length === 1 ? 'opção' : 'opções'}
                </span>
              </div>

              <div className="relative flex items-center">
                <SigreIcon
                  name="search"
                  size={16}
                  hoverEffect="none"
                  className="pointer-events-none absolute left-3 text-[#6E6E73]"
                />
                <input
                  ref={filterInputRef}
                  type="text"
                  value={filterText}
                  onChange={(e) => {
                    setFilterText(e.target.value);
                    setHighlightedIdx(0);
                  }}
                  onKeyDown={handleFilterKeyDown}
                  placeholder={
                    kind === 'provincia'
                      ? 'Procurar província...'
                      : kind === 'municipio'
                      ? 'Procurar município...'
                      : 'Procurar bairro na lista...'
                  }
                  className="w-full h-9 pl-10 pr-8 rounded-[12px] bg-[#F2F2F7] text-[13px] text-[#232529] placeholder:text-[#6E6E73]/75 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#232529]/10 transition"
                />
                {filterText && (
                  <button
                    type="button"
                    onClick={() => setFilterText('')}
                    aria-label="Limpar filtro"
                    className="absolute right-2.5 text-[#6E6E73] hover:text-[#232529] cursor-pointer"
                  >
                    <SigreIcon name="close" size={15} hoverEffect="none" />
                  </button>
                )}
              </div>

              {/* Atalhos rápidos (1 clique sem precisar procurar) */}
              {!filterText && quickChips.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {quickChips.map((chip) => {
                    const isActive = normalizeGeoText(chip.value) === normalizeGeoText(value);
                    return (
                      <button
                        key={chip.value}
                        type="button"
                        onClick={() => handleSelectOption(chip)}
                        className={`px-2.5 py-1 rounded-full text-[11.5px] font-medium transition cursor-pointer ${
                          isActive
                            ? 'bg-[#f75142] text-white'
                            : 'bg-white border border-[#E8E8ED] text-[#383B42] hover:bg-[#F2F2F7]'
                        }`}
                      >
                        {chip.label}
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Separadores por zona para Bairros do Quêssua */}
              {groupTabs.length > 0 && !filterText && (
                <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
                  {groupTabs.map((tab) => {
                    const active = activeGroupTab === tab;
                    const shortLabel =
                      tab === 'Carreira de Tiro e Expansão'
                        ? 'Carreira de Tiro'
                        : tab === 'Bairros Históricos e Zonas'
                        ? 'Históricos'
                        : tab === 'Localidades e Comunas'
                        ? 'Localidades'
                        : tab;
                    return (
                      <button
                        key={tab}
                        type="button"
                        onClick={() => {
                          setActiveGroupTab(tab);
                          setHighlightedIdx(0);
                        }}
                        className={`px-2.5 py-1 rounded-[10px] text-[11.5px] font-medium whitespace-nowrap shrink-0 transition cursor-pointer ${
                          active
                            ? 'bg-[#232529] text-white'
                            : 'text-[#6E6E73] hover:bg-[#F2F2F7] hover:text-[#232529]'
                        }`}
                      >
                        {shortLabel}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Lista de opções */}
            <div ref={listRef} className="max-h-[224px] overflow-y-auto p-1.5 space-y-2">
              {filteredOptions.length === 0 ? (
                <div className="px-3 py-6 text-center space-y-1">
                  <p className="text-[13px] font-medium text-[#383B42]">
                    Nenhuma opção encontrada
                  </p>
                  <p className="text-[12px] text-[#6E6E73]">
                    Seleccione apenas a partir da lista oficial apresentada.
                  </p>
                </div>
              ) : (
                groupedEntries.map(([groupName, items]) => (
                  <div key={groupName} className="space-y-0.5">
                    {groupedEntries.length > 1 && (
                      <div className="px-2.5 pt-1 pb-0.5 text-[11px] font-semibold text-[#6E6E73]">
                        {groupName}
                      </div>
                    )}
                    {items.map((opt) => {
                      const flatIdx = filteredOptions.indexOf(opt);
                      const isSelected = normalizeGeoText(opt.value) === normalizeGeoText(value);
                      const isHighlighted = flatIdx === highlightedIdx;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          role="option"
                          aria-selected={isSelected}
                          onMouseEnter={() => setHighlightedIdx(flatIdx)}
                          onClick={() => handleSelectOption(opt)}
                          className={`w-full px-3 py-2 rounded-[12px] text-left flex items-center justify-between gap-2 transition cursor-pointer ${
                            isSelected
                              ? 'bg-[#f75142]/10 text-[#232529]'
                              : isHighlighted
                              ? 'bg-[#F2F2F7] text-[#232529]'
                              : 'text-[#383B42] hover:bg-[#F2F2F7]'
                          }`}
                        >
                          <div className="min-w-0 flex-1">
                            <div
                              className={`text-[13.5px] truncate ${
                                isSelected ? 'font-semibold text-[#f75142]' : 'font-medium text-[#232529]'
                              }`}
                            >
                              {opt.label}
                            </div>
                            {opt.subtitle && (
                              <div className="text-[11.5px] text-[#6E6E73] truncate">
                                {opt.subtitle}
                              </div>
                            )}
                          </div>
                          {isSelected && (
                            <SigreIcon
                              name="check"
                              size={17}
                              hoverEffect="none"
                              className="text-[#f75142] shrink-0"
                            />
                          )}
                        </button>
                      );
                    })}
                  </div>
                ))
              )}
            </div>
          </div>,
          document.body
        )}
    </>
  );
};
