import React, { useState, useMemo, useEffect, useRef } from 'react';
import { SigreIcon } from '../../ui/SigreIcon';
import type { AdminSchool, AdminTeacher, AdminStudent } from '../../../types';
import type { AdvancedFilterCriteria } from '../../../types/filterTypes';
import {
  areSameCanonicalSchool,
  doesStudentBelongToSchool,
  doesTeacherBelongToSchool,
} from '../../../utils/schoolMatcher';
import {
  canonicalDisplayClass,
  isNonTeachingTurmaOrClassLabel,
  normalizeClassLabel,
} from '../../../utils/statisticsFilter';
import { getSubdirectorRoleProfile } from '../../../utils/teacherStorage';

interface AdminAdvancedFilterProps {
  schools: AdminSchool[];
  teachers: AdminTeacher[];
  students: AdminStudent[];
  filters: AdvancedFilterCriteria;
  onFilterChange: (newFilters: AdvancedFilterCriteria) => void;
  onResetFilters: () => void;
  feedbackText: string;
  activeFilterCount: number;
  activeChips: { key: string; label: string; value: string }[];
  onRemoveChip: (key: string) => void;
  onExportFilteredExcel?: () => void;
  isExporting?: boolean;
}

const SELECT_CLS =
  'w-full h-10 px-3.5 bg-[#F2F2F7] hover:bg-[#E8E8ED] rounded-[14px] border-0 text-xs font-medium text-[#232529] focus:outline-none focus:bg-white focus:ring-2 focus:ring-[#232529]/10 transition-colors cursor-pointer';

const SUB_SELECT_CLS =
  'w-full h-9 px-3 bg-[#F2F2F7] hover:bg-[#E8E8ED] rounded-[12px] border-0 text-xs font-medium text-[#232529] focus:outline-none focus:bg-white focus:ring-2 focus:ring-[#232529]/10 transition-colors cursor-pointer';

export const AdminAdvancedFilter: React.FC<AdminAdvancedFilterProps> = ({
  schools,
  teachers,
  students,
  filters,
  onFilterChange,
  onResetFilters,
  feedbackText,
  activeFilterCount,
  activeChips,
  onRemoveChip,
  onExportFilteredExcel,
  isExporting = false,
}) => {
  const [isMoreFiltersOpen, setIsMoreFiltersOpen] = useState(false);
  const [isSchoolDropdownOpen, setIsSchoolDropdownOpen] = useState(false);
  const [schoolSearchQuery, setSchoolSearchQuery] = useState('');
  const schoolDropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (schoolDropdownRef.current && !schoolDropdownRef.current.contains(event.target as Node)) {
        setIsSchoolDropdownOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const selectedSchoolsList = useMemo(() => {
    if (filters.schools.includes('all') || filters.schools.length === 0) return schools;
    return schools.filter((s) =>
      filters.schools.some(
        (selId) => s.id === selId || s.name === selId || areSameCanonicalSchool(s, { id: selId, name: selId })
      )
    );
  }, [schools, filters.schools]);

  const availableClasses = useMemo(() => {
    const classSet = new Set<string>();
    const isAllSchools = filters.schools.includes('all') || filters.schools.length === 0;

    students.forEach((st) => {
      const match =
        isAllSchools || selectedSchoolsList.some((sc) => doesStudentBelongToSchool(st as any, sc, schools));
      if (match) {
        const cl = canonicalDisplayClass(st.gradeClass || st.registrationData?.classe);
        if (cl && !isNonTeachingTurmaOrClassLabel(cl)) classSet.add(cl);
      }
    });

    teachers.forEach((tc) => {
      if (getSubdirectorRoleProfile(tc).isNonTeaching) return;
      const match =
        isAllSchools || selectedSchoolsList.some((sc) => doesTeacherBelongToSchool(tc as any, sc, schools));
      if (match) {
        const cl = canonicalDisplayClass(tc.gradeClass);
        if (cl && !isNonTeachingTurmaOrClassLabel(cl)) classSet.add(cl);
        const assigned = Array.isArray((tc as any).assignedTurmas) ? (tc as any).assignedTurmas : [];
        assigned.forEach((a: any) => {
          const acl = canonicalDisplayClass(a?.gradeClass || a?.classe);
          if (acl && !isNonTeachingTurmaOrClassLabel(acl)) classSet.add(acl);
        });
      }
    });

    if (classSet.size === 0) {
      ['Iniciação', '1ª Classe', '2ª Classe', '3ª Classe', '4ª Classe', '5ª Classe', '6ª Classe', '7ª Classe', '8ª Classe', '9ª Classe'].forEach((c) =>
        classSet.add(c)
      );
    }

    return Array.from(classSet).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  }, [schools, teachers, students, filters.schools, selectedSchoolsList]);

  const availableTurmas = useMemo(() => {
    const turmaSet = new Set<string>();
    const isAllSchools = filters.schools.includes('all') || filters.schools.length === 0;
    const fClassNorm = filters.gradeClass === 'all' ? '' : normalizeClassLabel(filters.gradeClass);

    students.forEach((st) => {
      const schoolMatch =
        isAllSchools || selectedSchoolsList.some((sc) => doesStudentBelongToSchool(st as any, sc, schools));
      const clNorm = normalizeClassLabel(st.gradeClass || st.registrationData?.classe);
      const classMatch = filters.gradeClass === 'all' || (clNorm && (clNorm === fClassNorm || clNorm.includes(fClassNorm)));
      if (schoolMatch && classMatch) {
        const tu = (st.turma || st.registrationData?.turma || '').trim();
        if (tu && !isNonTeachingTurmaOrClassLabel(tu)) turmaSet.add(tu);
      }
    });

    teachers.forEach((tc) => {
      if (getSubdirectorRoleProfile(tc).isNonTeaching) return;
      const schoolMatch =
        isAllSchools || selectedSchoolsList.some((sc) => doesTeacherBelongToSchool(tc as any, sc, schools));
      if (!schoolMatch) return;
      const clNorm = normalizeClassLabel(tc.gradeClass);
      const classMatch = filters.gradeClass === 'all' || (clNorm && (clNorm === fClassNorm || clNorm.includes(fClassNorm)));
      if (classMatch && tc.turma && !isNonTeachingTurmaOrClassLabel(tc.turma)) {
        turmaSet.add(tc.turma.trim());
      }
      const assigned = Array.isArray((tc as any).assignedTurmas) ? (tc as any).assignedTurmas : [];
      assigned.forEach((a: any) => {
        const aClNorm = normalizeClassLabel(a?.gradeClass || a?.classe);
        const aClassMatch = filters.gradeClass === 'all' || (aClNorm && (aClNorm === fClassNorm || aClNorm.includes(fClassNorm)));
        const aTurma = String(a?.turma || '').trim();
        if (aClassMatch && aTurma && !isNonTeachingTurmaOrClassLabel(aTurma)) {
          turmaSet.add(aTurma);
        }
      });
    });

    if (turmaSet.size === 0) {
      ['Turma A', 'Turma B', 'Turma C', 'Turma D'].forEach((t) => turmaSet.add(t));
    }

    return Array.from(turmaSet).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  }, [schools, teachers, students, filters.schools, filters.gradeClass, selectedSchoolsList]);

  const handleUpdate = <K extends keyof AdvancedFilterCriteria>(key: K, value: AdvancedFilterCriteria[K]) => {
    const updated = { ...filters, [key]: value };
    if (key === 'schools') {
      updated.gradeClass = 'all';
      updated.turma = 'all';
    } else if (key === 'gradeClass') {
      updated.turma = 'all';
    }
    onFilterChange(updated);
  };

  const handleToggleSchool = (schoolId: string) => {
    if (schoolId === 'all') {
      handleUpdate('schools', ['all']);
      return;
    }
    let newSchools = filters.schools.filter((id) => id !== 'all');
    if (newSchools.includes(schoolId)) {
      newSchools = newSchools.filter((id) => id !== schoolId);
      if (newSchools.length === 0) newSchools = ['all'];
    } else {
      newSchools.push(schoolId);
    }
    handleUpdate('schools', newSchools);
  };

  const filteredSchoolsList = useMemo(() => {
    if (!schoolSearchQuery.trim()) return schools;
    const q = schoolSearchQuery.toLowerCase();
    return schools.filter((s) => s.name.toLowerCase().includes(q) || s.location.toLowerCase().includes(q));
  }, [schools, schoolSearchQuery]);

  const schoolButtonLabel = useMemo(() => {
    if (filters.schools.includes('all') || filters.schools.length === 0) {
      return `Toda a rede (${schools.length})`;
    }
    if (filters.schools.length === 1) {
      const sc = schools.find((s) => s.id === filters.schools[0] || s.name === filters.schools[0]);
      return sc ? sc.name : filters.schools[0];
    }
    return `${filters.schools.length} escolas`;
  }, [filters.schools, schools]);

  return (
    <div
      id="admin-advanced-filter-panel"
      className="w-full bg-white rounded-[28px] shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] transition-all"
    >
      {/* Clean single-row header */}
      <div className="px-5 sm:px-6 pt-5 pb-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-baseline gap-2.5 min-w-0">
          <h2 className="text-[15px] font-semibold text-[#232529] tracking-[-0.015em] m-0">
            Filtros
          </h2>
          {activeFilterCount > 0 && (
            <span className="text-xs font-medium text-[#f75142] tabular-nums">
              {activeFilterCount} {activeFilterCount === 1 ? 'activo' : 'activos'}
            </span>
          )}
        </div>

        <div className="flex items-center flex-wrap gap-2">
          {activeFilterCount > 0 && (
            <button
              id="btn-limpar-todos-filtros"
              type="button"
              onClick={onResetFilters}
              className="h-9 px-3.5 rounded-full bg-transparent hover:bg-[#F2F2F7] text-[#6E6E73] hover:text-[#232529] text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer border-0 whitespace-nowrap"
            >
              <SigreIcon name="restart_alt" size={16} />
              <span>Limpar</span>
            </button>
          )}

          <button
            id="btn-mais-filtros-toggle"
            type="button"
            onClick={() => setIsMoreFiltersOpen(!isMoreFiltersOpen)}
            className={`h-9 px-3.5 rounded-full text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer border-0 whitespace-nowrap ${
              isMoreFiltersOpen || activeFilterCount > 3
                ? 'bg-[#232529] text-white'
                : 'bg-[#F2F2F7] hover:bg-[#E8E8ED] text-[#232529]'
            }`}
          >
            <SigreIcon name="tune" size={16} />
            <span>Mais filtros</span>
          </button>

          {onExportFilteredExcel && (
            <button
              id="btn-exportar-filtrado"
              type="button"
              onClick={onExportFilteredExcel}
              disabled={isExporting}
              className="h-9 px-4 rounded-full bg-[#f75142] hover:brightness-95 active:scale-[0.97] text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-all cursor-pointer disabled:opacity-50 border-0 whitespace-nowrap"
              title="Exportar exactamente os dados filtrados para Excel"
            >
              <SigreIcon name="download" size={16} />
              <span>{isExporting ? 'A exportar...' : 'Exportar .xlsx'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Flat borderless filter controls */}
      <div className="px-5 sm:px-6 pb-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-4 gap-y-3.5">
        <div className="relative" ref={schoolDropdownRef}>
          <label className="block text-xs font-medium text-[#6E6E73] mb-1.5">
            Escola
          </label>
          <button
            type="button"
            onClick={() => setIsSchoolDropdownOpen(!isSchoolDropdownOpen)}
            className="w-full h-10 px-3.5 text-left bg-[#F2F2F7] hover:bg-[#E8E8ED] rounded-[14px] border-0 text-xs font-medium text-[#232529] flex items-center justify-between focus:outline-none focus:bg-white focus:ring-2 focus:ring-[#232529]/10 transition-colors cursor-pointer"
          >
            <span className="truncate pr-2">{schoolButtonLabel}</span>
            <SigreIcon
              name={isSchoolDropdownOpen ? 'expand_less' : 'expand_more'}
              size={18}
              className="text-[#6E6E73]"
            />
          </button>

          {isSchoolDropdownOpen && (
            <div className="absolute z-40 top-full left-0 mt-2 w-80 max-w-[90vw] bg-white rounded-[20px] shadow-[var(--shadow-soft-hover)] ring-1 ring-[#232529]/[0.06] p-3">
              <div className="relative mb-2">
                <SigreIcon
                  name="search"
                  size={16}
                  className="text-[#6E6E73] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                />
                <input
                  type="text"
                  placeholder="Pesquisar escola..."
                  value={schoolSearchQuery}
                  onChange={(e) => setSchoolSearchQuery(e.target.value)}
                  className="w-full h-9 pl-9 pr-3 text-xs bg-[#F2F2F7] rounded-[12px] border-0 text-[#232529] placeholder:text-[#6E6E73] focus:outline-none focus:bg-white focus:ring-2 focus:ring-[#232529]/10"
                  autoFocus
                />
              </div>

              <div className="max-h-56 overflow-y-auto space-y-0.5 pr-1 text-xs">
                <button
                  type="button"
                  onClick={() => handleToggleSchool('all')}
                  className={`w-full px-3 py-2 rounded-[10px] flex items-center justify-between text-left transition-colors cursor-pointer border-0 ${
                    filters.schools.includes('all')
                      ? 'bg-[#F2F2F7] text-[#232529] font-semibold'
                      : 'bg-transparent hover:bg-[#FBFBFD] text-[#383B42]'
                  }`}
                >
                  <span>Toda a rede ({schools.length})</span>
                  {filters.schools.includes('all') && <SigreIcon name="check" size={16} className="text-[#f75142]" />}
                </button>

                <div className="h-px bg-[#E8E8ED] my-1.5" />

                {filteredSchoolsList.map((s) => {
                  const isChecked = filters.schools.includes(s.id);
                  return (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => handleToggleSchool(s.id)}
                      className={`w-full px-3 py-2 rounded-[10px] flex items-center justify-between text-left transition-colors cursor-pointer border-0 ${
                        isChecked
                          ? 'bg-[#F2F2F7] text-[#232529] font-semibold'
                          : 'bg-transparent hover:bg-[#FBFBFD] text-[#383B42]'
                      }`}
                    >
                      <div className="truncate pr-2 min-w-0">
                        <p className="truncate text-xs m-0">{s.name}</p>
                        <p className="text-[11px] text-[#6E6E73] truncate m-0">{s.location.split('-')[0].trim()}</p>
                      </div>
                      {isChecked && <SigreIcon name="check" size={16} className="text-[#f75142] shrink-0" />}
                    </button>
                  );
                })}
              </div>

              <div className="mt-2 pt-2.5 border-t border-[#E8E8ED] flex items-center justify-between">
                <span className="text-[11px] text-[#6E6E73] tabular-nums">
                  {filters.schools.includes('all') ? 'Todas seleccionadas' : `${filters.schools.length} seleccionada(s)`}
                </span>
                <button
                  type="button"
                  onClick={() => setIsSchoolDropdownOpen(false)}
                  className="px-3.5 py-1.5 bg-[#f75142] hover:brightness-95 text-white rounded-full text-[11px] font-semibold cursor-pointer border-0"
                >
                  Concluir
                </button>
              </div>
            </div>
          )}
        </div>

        <div>
          <label className="block text-xs font-medium text-[#6E6E73] mb-1.5">
            Ano lectivo
          </label>
          <select
            value={filters.academicYear}
            onChange={(e) => handleUpdate('academicYear', e.target.value)}
            className={SELECT_CLS}
          >
            <option value="2026/2027">2026 / 2027</option>
            <option value="2025/2026">2025 / 2026</option>
            <option value="2024/2025">2024 / 2025</option>
            <option value="2023/2024">2023 / 2024</option>
          </select>
        </div>

        <div>
          <label className="block text-xs font-medium text-[#6E6E73] mb-1.5">
            Período
          </label>
          <select
            value={`${filters.periodType}|${filters.periodDetail}`}
            onChange={(e) => {
              const [pType, pDetail] = e.target.value.split('|');
              onFilterChange({
                ...filters,
                periodType: pType as any,
                periodDetail: pDetail,
              });
            }}
            className={SELECT_CLS}
          >
            <option value="anual|Ano Completo">Ano completo</option>
            <option value="trimestre|1º Trimestre">1º Trimestre</option>
            <option value="trimestre|2º Trimestre">2º Trimestre</option>
            <option value="trimestre|3º Trimestre">3º Trimestre</option>
            <option value="semestre|1º Semestre">1º Semestre</option>
            <option value="semestre|2º Semestre">2º Semestre</option>
            <option value="intervalo|Datas Personalizadas">Datas personalizadas</option>
          </select>
        </div>

        <div>
          <label className="block text-xs font-medium text-[#6E6E73] mb-1.5">
            Classe
          </label>
          <select
            value={filters.gradeClass}
            onChange={(e) => handleUpdate('gradeClass', e.target.value)}
            className={SELECT_CLS}
          >
            <option value="all">Todas as classes</option>
            {availableClasses.map((cls) => (
              <option key={cls} value={cls}>
                {cls}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-xs font-medium text-[#6E6E73] mb-1.5">
            Turma
          </label>
          <select
            value={filters.turma}
            onChange={(e) => handleUpdate('turma', e.target.value)}
            className={SELECT_CLS}
          >
            <option value="all">Todas as turmas</option>
            {availableTurmas.map((tur) => (
              <option key={tur} value={tur}>
                {tur}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-xs font-medium text-[#6E6E73] mb-1.5">
            Turno
          </label>
          <select
            value={filters.shift}
            onChange={(e) => handleUpdate('shift', e.target.value as any)}
            className={SELECT_CLS}
          >
            <option value="all">Todos os turnos</option>
            <option value="Manhã">Manhã</option>
            <option value="Tarde">Tarde</option>
            <option value="Noite">Noite</option>
          </select>
        </div>
      </div>

      {/* Expandable secondary filters */}
      {isMoreFiltersOpen && (
        <div className="px-5 sm:px-6 py-5 border-t border-[#E8E8ED] grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div>
            <label className="block text-xs font-medium text-[#6E6E73] mb-1.5">
              Utilizadores
            </label>
            <select
              value={filters.userType}
              onChange={(e) => handleUpdate('userType', e.target.value as any)}
              className={SUB_SELECT_CLS}
            >
              <option value="all">Todos</option>
              <option value="alunos">Alunos</option>
              <option value="professores">Professores</option>
              <option value="diretores">Directores</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#6E6E73] mb-1.5">
              Género
            </label>
            <select
              value={filters.gender}
              onChange={(e) => handleUpdate('gender', e.target.value as any)}
              className={SUB_SELECT_CLS}
            >
              <option value="all">Todos</option>
              <option value="F">Feminino</option>
              <option value="M">Masculino</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#6E6E73] mb-1.5">
              Faixa etária
            </label>
            <select
              value={filters.ageRange}
              onChange={(e) => handleUpdate('ageRange', e.target.value as any)}
              className={SUB_SELECT_CLS}
            >
              <option value="all">Todas</option>
              <option value="<6">Menor de 6 anos</option>
              <option value="6-11">6 a 11 anos</option>
              <option value="12-14">12 a 14 anos</option>
              <option value="15-17">15 a 17 anos</option>
              <option value="18+">18+ anos</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#6E6E73] mb-1.5">
              Estado da matrícula
            </label>
            <select
              value={filters.enrollmentStatus}
              onChange={(e) => handleUpdate('enrollmentStatus', e.target.value as any)}
              className={SUB_SELECT_CLS}
            >
              <option value="all">Todos</option>
              <option value="ativo">Activo</option>
              <option value="transferido">Transferido</option>
              <option value="concluido">Concluído</option>
              <option value="inativo">Inactivo</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#6E6E73] mb-1.5">
              Documentação
            </label>
            <select
              value={filters.documentStatus}
              onChange={(e) => handleUpdate('documentStatus', e.target.value as any)}
              className={SUB_SELECT_CLS}
            >
              <option value="all">Todos</option>
              <option value="com_documento">Com documento</option>
              <option value="sem_documento">Sem documento</option>
              <option value="pendente">Pendente</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#6E6E73] mb-1.5">
              Desempenho
            </label>
            <select
              value={filters.performanceStatus}
              onChange={(e) => handleUpdate('performanceStatus', e.target.value as any)}
              className={SUB_SELECT_CLS}
            >
              <option value="all">Todas as faixas</option>
              <option value="aprovacao">Aprovação</option>
              <option value="em_risco">Em risco</option>
              <option value="reprovacao">Reprovação</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#6E6E73] mb-1.5">
              Assiduidade
            </label>
            <select
              value={filters.attendanceRange}
              onChange={(e) => handleUpdate('attendanceRange', e.target.value as any)}
              className={SUB_SELECT_CLS}
            >
              <option value="all">Todas as frequências</option>
              <option value="95-100">95% a 100%</option>
              <option value="85-94">85% a 94%</option>
              <option value="75-84">75% a 84%</option>
              <option value="<75">Abaixo de 75%</option>
            </select>
          </div>

          <div className="flex items-end">
            <button
              type="button"
              onClick={() => {
                onFilterChange({
                  ...filters,
                  userType: 'all',
                  gender: 'all',
                  ageRange: 'all',
                  enrollmentStatus: 'all',
                  documentStatus: 'all',
                  performanceStatus: 'all',
                  attendanceRange: 'all',
                });
              }}
              className="w-full h-9 px-3 rounded-[12px] bg-transparent hover:bg-[#F2F2F7] text-[#6E6E73] hover:text-[#232529] text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer border-0"
            >
              <SigreIcon name="restart_alt" size={16} />
              <span>Repor avançados</span>
            </button>
          </div>
        </div>
      )}

      {/* Quiet bottom bar with active removable tags & live summary */}
      <div className="px-5 sm:px-6 py-3.5 border-t border-[#E8E8ED] flex flex-wrap items-center justify-between gap-3 text-xs">
        <span className="text-[#383B42] font-medium tabular-nums">{feedbackText}</span>

        {activeChips.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            {activeChips.map((chip) => (
              <button
                key={chip.key}
                type="button"
                onClick={() => onRemoveChip(chip.key)}
                className="inline-flex items-center gap-1 text-[11px] text-[#383B42] hover:text-[#f75142] bg-[#F2F2F7] hover:bg-[#f75142]/10 px-2.5 py-1 rounded-full transition-colors cursor-pointer border-0"
                title={`Remover filtro ${chip.label}`}
              >
                <span className="text-[#6E6E73]">{chip.label}:</span>
                <span className="font-semibold">{chip.value}</span>
                <SigreIcon name="close" size={13} />
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
