import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import type { AdminSchool } from '../../../types';
import { QUESSUA_ZONES_LIST } from '../../../data/municipalitiesData';
import type { AdvancedSchoolFilterCriteria } from '../../../types/schoolFilterTypes';
import { defaultSchoolFilterCriteria } from '../../../types/schoolFilterTypes';
import { matchesSchool } from '../../../utils/schoolFilterHelper';
import { SigreIcon } from '../../ui/SigreIcon';
import { acquireModalBodyScrollLock } from '../../ui/SigrePrimitives';
import { useModalStackEntry } from '../../../utils/modalStack';
import { SmoothCollapse } from '../../ui/SmoothCollapse';
import { NativeBottomSheet, useIsMobileViewport } from '../../mobile-native';

interface SchoolAdvancedFilterDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  filters: AdvancedSchoolFilterCriteria;
  onFilterChange: (filters: AdvancedSchoolFilterCriteria) => void;
  schools: AdminSchool[];
}

interface FilterGroupProps {
  title: string;
  icon: string;
  open: boolean;
  onToggle: () => void;
  active?: boolean;
  children: React.ReactNode;
}

const CollapsibleFilterGroup: React.FC<FilterGroupProps> = ({
  title,
  icon,
  open,
  onToggle,
  active = false,
  children,
}) => (
  <div className="pt-4 border-t border-[#E8E8ED]">
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={open}
      className="w-full flex items-center justify-between gap-2 py-1 text-left cursor-pointer group"
    >
      <span className="flex items-center gap-2 text-[13px] font-semibold text-[#232529]">
        <SigreIcon
          name={icon}
          size={17}
          hoverEffect="none"
          className={active ? 'text-[#E05A4F]' : 'text-[#6E6E73]'}
        />
        <span>{title}</span>
        {active && (
          <span className="w-1.5 h-1.5 rounded-full bg-[#E05A4F]" aria-hidden="true" />
        )}
      </span>
      <SigreIcon
        name="expand_more"
        size={18}
        hoverEffect="none"
        className={`text-[#6E6E73] transition-transform duration-200 ${open ? 'rotate-180' : ''}`}
      />
    </button>
    <SmoothCollapse open={open}>
      <div className="pt-3">{children}</div>
    </SmoothCollapse>
  </div>
);

export const SchoolAdvancedFilterDrawer: React.FC<SchoolAdvancedFilterDrawerProps> = ({
  isOpen,
  onClose,
  filters,
  onFilterChange,
  schools,
}) => {
  const isMobile = useIsMobileViewport();
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({
    tipo: false,
    desempenho: false,
    dimensao: false,
    docs: false,
    frequencia: false,
    estado: false,
  });

  const toggleGroup = (key: string) =>
    setOpenGroups((prev) => ({ ...prev, [key]: !prev[key] }));

  const directorsList = useMemo(() => {
    const set = new Set<string>();
    schools.forEach((s) => {
      if (s.directorName && s.directorName.trim() !== '') {
        set.add(s.directorName.trim());
      }
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'pt'));
  }, [schools]);

  const previewCount = useMemo(() => {
    return schools.filter((s) => matchesSchool(s, filters)).length;
  }, [schools, filters]);

  const updateField = <K extends keyof AdvancedSchoolFilterCriteria>(
    field: K,
    value: AdvancedSchoolFilterCriteria[K]
  ) => {
    onFilterChange({
      ...filters,
      [field]: value,
    });
  };

  const handleReset = () => {
    onFilterChange(defaultSchoolFilterCriteria);
  };

  const { zIndex: desktopStackZ } = useModalStackEntry({
    isOpen: isOpen && !isMobile,
    onClose,
    baseZIndex: 110,
  });

  useEffect(() => {
    if (!isOpen || isMobile) return;
    return acquireModalBodyScrollLock();
  }, [isOpen, isMobile]);

  if (!isOpen) return null;

  const chipClass = (isActive: boolean) =>
    `px-3.5 py-2 rounded-full text-[12.5px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
      isActive
        ? 'bg-[#E05A4F] text-white'
        : 'bg-[#F3F5F8] text-[#383B42] hover:bg-[#E8E8ED]'
    }`;

  const filterBodyContent = (
    <div className="space-y-5 text-[#232529]">
      {/* 1. Identificação (open by default) */}
      <div className="space-y-3">
        <h3 className="flex items-center gap-2 text-[13px] font-semibold text-[#232529]">
          <SigreIcon name="search" size={17} className="text-[#6E6E73]" hoverEffect="none" />
          <span>Identificação da Instituição</span>
        </h3>
        <div>
          <label className="text-[12.5px] font-medium text-[#383B42] block mb-1.5">
            Nome da escola ou código SIGE
          </label>
          <input
            type="text"
            value={filters.search}
            onChange={(e) => updateField('search', e.target.value)}
            placeholder="Pesquisar escola ou código..."
            className="w-full h-10 max-md:min-h-[48px] max-md:h-auto max-md:py-2.5 text-[13px] max-md:text-[16px] px-3.5 bg-[#F3F5F8] max-md:bg-[#FFFFFF] rounded-[14px] max-md:rounded-[10px] border-0 max-md:border max-md:border-[#C4C7C5] text-[#232529] max-md:text-[#1F1F1F] placeholder:text-[#6E6E73]/70 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#232529]/10 max-md:focus:ring-0 max-md:focus:border-2 max-md:focus:border-[#E05A4F] transition"
          />
        </div>
        <div>
          <label className="text-[12.5px] font-medium text-[#383B42] block mb-1.5">
            Director responsável
          </label>
          <div className="relative">
            <select
              value={filters.directorName}
              onChange={(e) => updateField('directorName', e.target.value)}
              className="no-soft-select appearance-none cursor-pointer w-full h-10 max-md:min-h-[48px] max-md:h-auto max-md:py-2.5 text-[13px] max-md:text-[16px] pl-3.5 pr-9 bg-[#F3F5F8] max-md:bg-[#FFFFFF] rounded-[14px] max-md:rounded-[10px] border-0 max-md:border max-md:border-[#C4C7C5] text-[#232529] max-md:text-[#1F1F1F] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#232529]/10 max-md:focus:ring-0 max-md:focus:border-2 max-md:focus:border-[#E05A4F] transition"
            >
              <option value="all">Todos os directores</option>
              {directorsList.map((dir) => (
                <option key={dir} value={dir}>
                  {dir}
                </option>
              ))}
            </select>
            <SigreIcon
              name="expand_more"
              size={18}
              hoverEffect="none"
              className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[#6E6E73]"
            />
          </div>
        </div>
      </div>

          {/* 2. Zona (open by default — flex-wrap so zero truncation / 2-line wrap) */}
          <div className="space-y-3 pt-4 border-t border-[#E8E8ED]">
            <h3 className="flex items-center gap-2 text-[13px] font-semibold text-[#232529]">
              <SigreIcon name="location_on" size={17} className="text-[#6E6E73]" hoverEffect="none" />
              <span>Localização / Zona</span>
            </h3>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => updateField('zone', 'all')}
                className={chipClass(filters.zone === 'all')}
              >
                Todas as zonas
              </button>
              {QUESSUA_ZONES_LIST.map((z) => (
                <button
                  key={z}
                  type="button"
                  onClick={() => updateField('zone', z)}
                  className={chipClass(filters.zone === z)}
                >
                  {z}
                </button>
              ))}
            </div>
          </div>

          {/* 3. Natureza (open by default) */}
          <div className="space-y-3 pt-4 border-t border-[#E8E8ED]">
            <h3 className="flex items-center gap-2 text-[13px] font-semibold text-[#232529]">
              <SigreIcon name="apartment" size={17} className="text-[#6E6E73]" hoverEffect="none" />
              <span>Natureza da Instituição</span>
            </h3>
            <div className="flex flex-wrap gap-2">
              {[
                { id: 'all', label: 'Todas' },
                { id: 'Pública', label: 'Pública' },
                { id: 'Público-Privada', label: 'Público-Privada' },
                { id: 'Privada', label: 'Privada' },
                { id: 'Comunitária', label: 'Comunitária' },
              ].map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => updateField('natureza', item.id as any)}
                  className={chipClass(filters.natureza === item.id)}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          {/* 4. Tipo & Modalidade (collapsible) */}
          <CollapsibleFilterGroup
            title="Tipo e Modalidade"
            icon="school"
            open={openGroups.tipo}
            onToggle={() => toggleGroup('tipo')}
            active={filters.isComplexo !== 'all' || filters.institutionType !== 'all'}
          >
            <div className="space-y-3">
              <div>
                <span className="block text-[12px] font-medium text-[#6E6E73] mb-1.5">Tipo</span>
                <div className="flex flex-wrap gap-2">
                  {[
                    { id: 'all', label: 'Todos' },
                    { id: 'sim', label: 'Complexo escolar' },
                    { id: 'nao', label: 'Escola singular' },
                  ].map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => updateField('isComplexo', item.id as any)}
                      className={chipClass(filters.isComplexo === item.id)}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <span className="block text-[12px] font-medium text-[#6E6E73] mb-1.5">Modalidade</span>
                <div className="flex flex-wrap gap-2">
                  {[
                    { id: 'all', label: 'Todas' },
                    { id: 'regular', label: 'Regular' },
                    { id: 'sede', label: 'Sede / Central' },
                    { id: 'especial', label: 'Ensino Especial' },
                  ].map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => updateField('institutionType', item.id as any)}
                      className={chipClass(filters.institutionType === item.id)}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </CollapsibleFilterGroup>

          {/* 5. Desempenho (exclusive ranges) */}
          <CollapsibleFilterGroup
            title="Desempenho Escolar"
            icon="workspace_premium"
            open={openGroups.desempenho}
            onToggle={() => toggleGroup('desempenho')}
            active={filters.performanceRange !== 'all'}
          >
            <div className="flex flex-wrap gap-2">
              {[
                { id: 'all', label: 'Todos' },
                { id: '<70', label: '< 70%' },
                { id: '70-79', label: '70%–79%' },
                { id: '80-84', label: '80%–84%' },
                { id: '85-89', label: '85%–89%' },
                { id: '90+', label: '≥ 90%' },
              ].map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => updateField('performanceRange', item.id as any)}
                  className={chipClass(filters.performanceRange === item.id)}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </CollapsibleFilterGroup>

          {/* 6. Dimensão (exclusive ranges) */}
          <CollapsibleFilterGroup
            title="Dimensão da Escola"
            icon="groups"
            open={openGroups.dimensao}
            onToggle={() => toggleGroup('dimensao')}
            active={filters.dimension !== 'all'}
          >
            <div className="flex flex-wrap gap-2">
              {[
                { id: 'all', label: 'Todas' },
                { id: 'pequena', label: '< 300 alunos' },
                { id: 'media', label: '300–800 alunos' },
                { id: 'grande', label: '> 800 alunos' },
              ].map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => updateField('dimension', item.id as any)}
                  className={chipClass(filters.dimension === item.id)}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </CollapsibleFilterGroup>

          {/* 7. Documentação */}
          <CollapsibleFilterGroup
            title="Regularização Documental"
            icon="fact_check"
            open={openGroups.docs}
            onToggle={() => toggleGroup('docs')}
            active={filters.documentStatus !== 'all'}
          >
            <div className="flex flex-wrap gap-2">
              {[
                { id: 'all', label: 'Todas' },
                { id: 'regularizada', label: 'Regularizada (≥ 80%)' },
                { id: 'em_tratamento', label: 'Em tratamento (50–79%)' },
                { id: 'pendente', label: 'Com pendências' },
              ].map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => updateField('documentStatus', item.id as any)}
                  className={chipClass(filters.documentStatus === item.id)}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </CollapsibleFilterGroup>

          {/* 8. Frequência */}
          <CollapsibleFilterGroup
            title="Taxa de Frequência"
            icon="monitoring"
            open={openGroups.frequencia}
            onToggle={() => toggleGroup('frequencia')}
            active={filters.attendanceRange !== 'all'}
          >
            <div className="flex flex-wrap gap-2">
              {[
                { id: 'all', label: 'Todas' },
                { id: '<90', label: '< 90%' },
                { id: '90-95', label: '90%–95%' },
                { id: '>95', label: '> 95%' },
              ].map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => updateField('attendanceRange', item.id as any)}
                  className={chipClass(filters.attendanceRange === item.id)}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </CollapsibleFilterGroup>

          {/* 9. Estado da Rede */}
          <CollapsibleFilterGroup
            title="Estado da Rede"
            icon="layers"
            open={openGroups.estado}
            onToggle={() => toggleGroup('estado')}
            active={filters.networkStatus !== 'all'}
          >
            <div className="flex flex-wrap gap-2">
              {[
                { id: 'all', label: 'Todos' },
                { id: 'ativa', label: 'Rede Activa' },
                { id: 'sem_dados_recentes', label: 'Sem dados recentes' },
                { id: 'pendente_atualizacao', label: 'Actualização pendente' },
              ].map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => updateField('networkStatus', item.id as any)}
                  className={chipClass(filters.networkStatus === item.id)}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </CollapsibleFilterGroup>
    </div>
  );

  const filterFooterContent = (
    <div className="flex items-center gap-3 w-full">
      <button
        type="button"
        onClick={handleReset}
        className="h-10 max-md:h-11 px-4 rounded-full bg-[#F3F5F8] hover:bg-[#E8E8ED] text-[#383B42] text-[13px] font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
      >
        <SigreIcon name="restart_alt" size={17} hoverEffect="none" />
        <span>Limpar</span>
      </button>

      <button
        type="button"
        onClick={onClose}
        className="flex-1 h-10 max-md:h-11 px-5 bg-[#E05A4F] hover:brightness-95 text-white rounded-full text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 transition-all cursor-pointer"
      >
        <SigreIcon name="check" size={17} hoverEffect="none" />
        <span>
          Ver {previewCount} {previewCount === 1 ? 'Escola' : 'Escolas'}
        </span>
      </button>
    </div>
  );

  if (isMobile) {
    return (
      <NativeBottomSheet
        id="school-advanced-filter-drawer"
        isOpen={isOpen}
        onClose={onClose}
        zIndexClass="z-[110]"
        title="Filtros de Escolas"
        bodyClassName="px-5 py-4 overflow-y-auto flex-1 min-h-0 overscroll-contain"
        footer={filterFooterContent}
      >
        {filterBodyContent}
      </NativeBottomSheet>
    );
  }

  const drawerNode = (
    <div
      id="school-advanced-filter-drawer"
      data-modal-shell="true"
      data-no-sheet="true"
      role="dialog"
      aria-modal="true"
      aria-label="Filtros avançados de escolas"
      style={{ zIndex: desktopStackZ }}
      className="fixed inset-0 z-[110] overflow-hidden bg-[#232529]/45 backdrop-blur-xs flex justify-end transition-opacity duration-200"
      onClick={onClose}
    >
      <div
        className="w-full max-w-[460px] bg-white h-full shadow-[0_24px_64px_rgba(35,37,41,0.18)] flex flex-col justify-between overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Clean Light Header */}
        <div className="px-6 py-5 border-b border-[#E8E8ED] bg-white flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-full bg-[#E05A4F]/10 text-[#E05A4F] flex items-center justify-center shrink-0">
              <SigreIcon name="tune" size={20} filled hoverEffect="none" />
            </div>
            <div>
              <h2 className="text-[17px] font-bold text-[#232529] tracking-tight">
                Filtros de Escolas
              </h2>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar filtros"
            className="w-9 h-9 rounded-full bg-[#F3F5F8] hover:bg-[#E8E8ED] text-[#383B42] flex items-center justify-center transition-colors cursor-pointer"
          >
            <SigreIcon name="close" size={18} />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="px-6 py-5 overflow-y-auto flex-1">
          {filterBodyContent}
        </div>

        {/* Clean Footer */}
        <div className="px-6 py-4 border-t border-[#E8E8ED] bg-[#F8F9FA] flex items-center gap-3 shrink-0">
          {filterFooterContent}
        </div>
      </div>
    </div>
  );

  if (typeof document !== 'undefined' && document.body) {
    return createPortal(drawerNode, document.body);
  }
  return drawerNode;
};
