import React, { Suspense, useState, useMemo, useEffect } from 'react';
import { Search, Plus, RotateCcw, SlidersHorizontal, X, LayoutGrid, List } from 'lucide-react';
import { Hero } from '../../Hero';
import { QuessuaMunicipalitiesMap } from './QuessuaMunicipalitiesMap';
import { computeMunicipalitySummaries, getZoneFromSchoolLocation } from '../../../data/municipalitiesData';
import type { AdminDirector, AdminSchool, AdminStudent, AdminTeacher, UserAccount } from '../../../types';
import { getAdminCargoProfile, hasCargoCapability } from '../../../utils/roleCargoService';
import { CargoReadOnlyBanner } from '../../common/CargoReadOnlyBanner';
import { VariableRadiusSemiDonut } from '../../charts/SigreCharts';
import { SigreIcon } from '../../ui/SigreIcon';
import { ConfirmDestructiveAction } from '../../ui/SigrePrimitives';
import { PaginationControls } from '../../PaginationControls';
import { MobileFilterChips } from '../../mobile-native';
import { safeArray } from '../../../utils/gradeDataSanitizer';
import { lazyWithChunkRetry } from '../../../utils/runtimeRecovery';
import {
  loadSchoolDetailModal,
  loadSchoolRegistrationModal,
  loadSchoolAdvancedFilterDrawer,
} from '../../../utils/routePrefetch';
import { ModalLoadingSkeleton } from '../../common/ViewSkeletons';
import type { AdvancedSchoolFilterCriteria } from '../../../types/schoolFilterTypes';

const SchoolDetailModal = lazyWithChunkRetry(loadSchoolDetailModal);
const SchoolRegistrationModal = lazyWithChunkRetry(loadSchoolRegistrationModal);
const SchoolAdvancedFilterDrawer = lazyWithChunkRetry(loadSchoolAdvancedFilterDrawer);
import { defaultSchoolFilterCriteria } from '../../../types/schoolFilterTypes';
import { filterSchoolsWithCriteria } from '../../../utils/schoolFilterHelper';
import { getSchoolRegistrationData, deleteSchoolAndRelatedData, type SchoolCascadeReport } from '../../../utils/schoolStorage';
import { getSchoolTeacherQuotaStatus } from '../../../utils/teacherStorage';
import { getSchoolStudentQuotaStatus } from '../../../utils/studentStorage';
import { sanitizeSvgMarkup } from '../../../utils/svgSanitizer';
import { getUnifiedSystemDataset } from '../../../utils/systemDataset';
import { doesStudentBelongToSchool, doesTeacherBelongToSchool } from '../../../utils/schoolMatcher';
import {
  countRealActiveTurmas,
  countRealActiveTeachers,
  countRealStudentDocuments,
  computeRealApprovalRate,
  computeRealAttendanceRate,
  countCanonicalDirectors,
} from '../../../utils/networkCounts';

interface AdminSchoolsPageProps {
  onOpenGetStarted: () => void;
  schools: AdminSchool[];
  teachers?: AdminTeacher[];
  students?: AdminStudent[];
  directors?: AdminDirector[];
  onOpenRegisterModal: () => void;
  onUpdateSchool?: (
    school: AdminSchool,
    meta?: { alreadyPersisted?: boolean; cascadeReport?: SchoolCascadeReport }
  ) => void;
  onDeleteSchool?: (schoolId: string, schoolName: string) => void;
  isLoggedIn?: boolean;
  currentUser?: UserAccount | null;
}

export const AdminSchoolsPage: React.FC<AdminSchoolsPageProps> = React.memo(({
  schools,
  teachers: teachersProp,
  students: studentsProp,
  directors: directorsProp = [],
  onOpenRegisterModal,
  onUpdateSchool,
  onDeleteSchool,
  onOpenGetStarted,
  isLoggedIn,
  currentUser = null,
}) => {
  const canManageSchools = !currentUser || hasCargoCapability(currentUser, 'canManageSchools');
  const canDeleteSchools = !currentUser || hasCargoCapability(currentUser, 'canDeleteData');
  const cargoLabel = currentUser ? (currentUser.cargoTitle || getAdminCargoProfile(currentUser).shortLabel) : undefined;
  const unifiedLive = useMemo(
    () =>
      teachersProp !== undefined && studentsProp !== undefined
        ? null
        : getUnifiedSystemDataset({ schools, teachers: teachersProp, students: studentsProp }),
    [schools, teachersProp, studentsProp]
  );
  const allLiveTeachers = teachersProp !== undefined ? teachersProp : unifiedLive!.teachers;
  const allLiveStudents = studentsProp !== undefined ? studentsProp : unifiedLive!.students;
  const [isFilterDrawerOpen, setIsFilterDrawerOpen] = useState(false);
  const [advancedFilters, setAdvancedFilters] = useState<AdvancedSchoolFilterCriteria>(defaultSchoolFilterCriteria);
  const [selectedMunicipality, setSelectedMunicipality] = useState<string>('Todas as Escolas');
  const [selectedSchoolId, setSelectedSchoolId] = useState<string | null>(null);
  const [detailSchool, setDetailSchool] = useState<AdminSchool | null>(null);
  const [editingSchool, setEditingSchool] = useState<AdminSchool | null>(null);
  const [schoolToDelete, setSchoolToDelete] = useState<{ id: string; name: string } | null>(null);
  const [openCardMenuId, setOpenCardMenuId] = useState<string | null>(null);

  const handleConfirmDeleteSchool = () => {
    if (!schoolToDelete || !canDeleteSchools) return;
    if (onDeleteSchool) {
      onDeleteSchool(schoolToDelete.id, schoolToDelete.name);
    } else {
      deleteSchoolAndRelatedData(schoolToDelete.id, schoolToDelete.name);
    }
    if (selectedSchoolId === schoolToDelete.id) {
      setSelectedSchoolId(null);
    }
    setSchoolToDelete(null);
  };

  // Compute aggregated summaries for all Quêssua zones for the map base reference
  const summaries = useMemo(() => computeMunicipalitySummaries(schools), [schools]);

  // Compute filtered schools using the advanced operational criteria
  const filterResult = useMemo(() => {
    return filterSchoolsWithCriteria(schools, advancedFilters);
  }, [schools, advancedFilters]);

  // Determine schools to display in the grid and indicators:
  // If user selected a zone in the filter, it drives the list.
  // If user tapped a zone on the map, it restricts to that zone unless 'Todas as Escolas' is selected.
  const schoolsToDisplay = useMemo(() => {
    let list = filterResult.filteredSchools;
    if (advancedFilters.zone === 'all' && selectedMunicipality !== 'Todas as Escolas') {
      list = list.filter((s) => getZoneFromSchoolLocation(s.location) === selectedMunicipality);
    }
    return list;
  }, [filterResult.filteredSchools, advancedFilters.zone, selectedMunicipality]);

  // View mode, search, and sorting controls for the schools catalog
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [sortBy, setSortBy] = useState<'name' | 'performance' | 'students' | 'teachers'>('name');
  const [quickNatureFilter, setQuickNatureFilter] = useState<string>('all');

  // Sorted and filtered schools for the catalog display
  const processedSchools = useMemo(() => {
    let list = [...schoolsToDisplay];
    if (quickNatureFilter !== 'all') {
      list = list.filter((s) => {
        const reg = getSchoolRegistrationData(s);
        return reg.natureza === quickNatureFilter;
      });
    }
    list.sort((a, b) => {
      if (sortBy === 'name') return a.name.localeCompare(b.name, 'pt');
      if (sortBy === 'performance') return b.performanceRate - a.performanceRate;
      if (sortBy === 'students') {
        const totA = (a.studentsWithDocs || 0) + (a.studentsWithoutDocs || 0);
        const totB = (b.studentsWithDocs || 0) + (b.studentsWithoutDocs || 0);
        return totB - totA;
      }
      if (sortBy === 'teachers') return (b.teachersCount || 0) - (a.teachersCount || 0);
      return 0;
    });
    return list;
  }, [schoolsToDisplay, quickNatureFilter, sortBy]);

  const SCHOOLS_PAGE_SIZE = 18;
  const [schoolsPage, setSchoolsPage] = useState(1);

  useEffect(() => {
    setSchoolsPage(1);
  }, [quickNatureFilter, sortBy, selectedMunicipality, advancedFilters]);

  const totalSchoolPages = Math.max(1, Math.ceil(processedSchools.length / SCHOOLS_PAGE_SIZE));
  const safeSchoolsPage = Math.min(schoolsPage, totalSchoolPages);
  const schoolsPageStart = (safeSchoolsPage - 1) * SCHOOLS_PAGE_SIZE;
  const paginatedSchools = useMemo(
    () => processedSchools.slice(schoolsPageStart, schoolsPageStart + SCHOOLS_PAGE_SIZE),
    [processedSchools, schoolsPageStart]
  );

  // Active individual school if selected by click
  const activeSchool = useMemo(() => {
    if (!selectedSchoolId) return null;
    return schools.find((s) => s.id === selectedSchoolId) || null;
  }, [selectedSchoolId, schools]);

  const handleRemoveFilterChip = (key: keyof AdvancedSchoolFilterCriteria) => {
    setAdvancedFilters((prev) => ({
      ...prev,
      [key]: defaultSchoolFilterCriteria[key],
    }));
    if (key === 'zone') {
      setSelectedMunicipality('Todas as Escolas');
    }
  };

  const handleClearAllFilters = () => {
    setAdvancedFilters(defaultSchoolFilterCriteria);
    setSelectedMunicipality('Todas as Escolas');
    setSelectedSchoolId(null);
  };

  // Real operational students/teachers scoped to the active selection (either single school or filtered schools)
  const scopedEntities = useMemo(() => {
    const targetSchools = activeSchool ? [activeSchool] : schoolsToDisplay;
    const isFullNetwork = !activeSchool && targetSchools.length === schools.length;

    const scopedTeachers = isFullNetwork
      ? allLiveTeachers
      : allLiveTeachers.filter((t) =>
          targetSchools.some((sc) => doesTeacherBelongToSchool(t as any, sc, schools))
        );
    const scopedStudents = isFullNetwork
      ? allLiveStudents
      : allLiveStudents.filter((st) =>
          targetSchools.some((sc) => doesStudentBelongToSchool(st as any, sc, schools))
        );

    const turmasInfo = countRealActiveTurmas(scopedTeachers, scopedStudents, {
      schools: targetSchools,
      allKnownSchools: schools,
    });
    const docsInfo = countRealStudentDocuments(scopedStudents);
    const activeTeachers = countRealActiveTeachers(scopedTeachers);
    const declaredTeachers = targetSchools.reduce(
      (acc, s) =>
        acc +
        (Number(s.registrationData?.pessoal?.totalDocentesProfessores) ||
          Number(s.teachersCount) ||
          0),
      0
    );

    return {
      targetSchools,
      scopedTeachers,
      scopedStudents,
      turmasInfo,
      docsInfo,
      activeTeachers,
      declaredTeachers,
    };
  }, [activeSchool, schoolsToDisplay, schools, allLiveTeachers, allLiveStudents]);

  // Per-school real active turmas map for paginated cards/rows
  const schoolRealTurmasMap = useMemo(() => {
    const map = new Map<string, number>();
    paginatedSchools.forEach((sc) => {
      const scTeachers = allLiveTeachers.filter((t) => doesTeacherBelongToSchool(t as any, sc, schools));
      const scStudents = allLiveStudents.filter((st) => doesStudentBelongToSchool(st as any, sc, schools));
      const info = countRealActiveTurmas(scTeachers, scStudents, {
        schools: [sc],
        allKnownSchools: schools,
      });
      map.set(sc.id, info.activeTurmasCount);
    });
    return map;
  }, [paginatedSchools, allLiveTeachers, allLiveStudents, schools]);

  // Values to display in the cards (real registered/active metrics + declared SIGE capacity as transparent reference)
  const displayValues = useMemo(() => {
    const {
      targetSchools,
      scopedStudents,
      turmasInfo,
      docsInfo,
      activeTeachers,
      declaredTeachers,
    } = scopedEntities;

    const avgPerf = computeRealApprovalRate(scopedStudents, targetSchools);
    const avgAtt = computeRealAttendanceRate(scopedStudents, targetSchools);

    if (activeSchool) {
      const directorName = activeSchool.directorName?.trim() || '';
      return {
        name: activeSchool.name,
        subtitle: activeSchool.category,
        schoolsCount: '1',
        directorsCount: directorName ? '1' : '0',
        activeDirectorName: directorName,
        classesCount: turmasInfo.activeClassesCount,
        declaredClassesCount: Number(activeSchool.classesCount) || 0,
        teachersCount: activeTeachers,
        declaredTeachersCount: declaredTeachers,
        roomsCount: Number(activeSchool.roomsCount) || 0,
        turmasCount: turmasInfo.activeTurmasCount,
        declaredTurmasCount: turmasInfo.declaredTurmasCount,
        location: activeSchool.location,
        performanceRate: `${avgPerf}%`,
        studentsWithDocs: docsInfo.withDocs.toLocaleString('pt-AO'),
        studentsWithoutDocs: docsInfo.withoutDocs.toLocaleString('pt-AO'),
        attendanceRate: `${avgAtt}%`,
        isIndividualSchool: true,
      };
    }

    const count = targetSchools.length;
    const totalRooms = targetSchools.reduce((acc, s) => acc + (Number(s.roomsCount) || 0), 0);
    const isFullNetwork = targetSchools.length === schools.length;
    const directorsCount = isFullNetwork
      ? countCanonicalDirectors(directorsProp, targetSchools)
      : targetSchools.filter((s) => !!s.directorName).length;

    let locLabel = 'Município do Quêssua, Malanje';
    let nameLabel = 'Rede Municipal do Quêssua';
    if (advancedFilters.zone !== 'all') {
      nameLabel = `Zona de ${advancedFilters.zone}`;
      locLabel = 'Município do Quêssua, Malanje';
    } else if (selectedMunicipality !== 'Todas as Escolas') {
      nameLabel = `Zona de ${selectedMunicipality}`;
      locLabel = 'Município do Quêssua, Malanje';
    }

    if (filterResult.activeChips.length > 0) {
      nameLabel = `${count} ${count === 1 ? 'Escola Filtrada' : 'Escolas Filtradas'}`;
    }

    return {
      name: nameLabel,
      subtitle: `${count} ${count === 1 ? 'escola correspondente' : 'escolas correspondentes'} aos filtros`,
      schoolsCount: `${count}`,
      directorsCount: `${directorsCount}`,
      activeDirectorName: '',
      classesCount: turmasInfo.activeClassesCount,
      declaredClassesCount: 0,
      teachersCount: activeTeachers,
      declaredTeachersCount: declaredTeachers,
      roomsCount: totalRooms,
      turmasCount: turmasInfo.activeTurmasCount,
      declaredTurmasCount: turmasInfo.declaredTurmasCount,
      location: locLabel,
      performanceRate: `${avgPerf}%`,
      studentsWithDocs: docsInfo.withDocs.toLocaleString('pt-AO'),
      studentsWithoutDocs: docsInfo.withoutDocs.toLocaleString('pt-AO'),
      attendanceRate: `${avgAtt}%`,
      isIndividualSchool: false,
    };
  }, [activeSchool, scopedEntities, directorsProp, schools.length, advancedFilters.zone, selectedMunicipality, filterResult.activeChips.length]);

  // Document regularization calculation from REAL registered students
  const docsStats = useMemo(() => {
    const { docsInfo } = scopedEntities;
    return {
      withDocs: docsInfo.withDocs,
      withoutDocs: docsInfo.withoutDocs,
      total: docsInfo.total,
      rate: docsInfo.rate,
    };
  }, [scopedEntities]);

  // Real school nature distribution (Pública / Privada / Público-Privada)
  const natureSegments = useMemo(() => {
    let pub = 0;
    let priv = 0;
    let pubPriv = 0;
    schoolsToDisplay.forEach((s) => {
      const nat = (getSchoolRegistrationData(s).natureza || '').toLowerCase();
      if (nat.includes('privada') && nat.includes('púb')) pubPriv++;
      else if (nat.includes('privada')) priv++;
      else pub++;
    });
    return [
      { label: 'Pública', value: pub, count: pub, color: '#E05A4F' },
      { label: 'Privada', value: priv, count: priv, color: '#232529' },
      { label: 'Púb.-Priv.', value: pubPriv, count: pubPriv, color: '#6E6E73' },
    ].filter((seg) => seg.count > 0);
  }, [schoolsToDisplay]);

  return (
    <div id="admin-schools-page" className="w-full min-h-screen bg-[#FFFFFF]">
      <Hero
        onOpenGetStarted={onOpenGetStarted}
        isLoggedIn={isLoggedIn}
        customTitle="Minhas Escolas"
        customSubtitle=""
      />

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-5">
        {/* Single Unified Toolbar */}
        <div className="bg-white rounded-[28px] shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] p-3 sm:p-3.5 space-y-3">
          <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <button
                id="admin-btn-filtros-avancados"
                onClick={() => setIsFilterDrawerOpen(true)}
                className="flex-1 sm:flex-initial flex items-center justify-center gap-2 px-4 h-10 bg-[#F3F5F8] hover:bg-[#E8E8ED] border-0 text-[#232529] rounded-full text-xs font-semibold transition-all cursor-pointer whitespace-nowrap active:scale-[0.97]"
              >
                <SlidersHorizontal className="w-4 h-4 text-[#E05A4F]" />
                <span>Filtros avançados</span>
                {filterResult.activeFilterCount > 0 && (
                  <span className="w-[22px] h-[22px] rounded-full bg-[#E05A4F] text-white text-[11px] font-semibold flex items-center justify-center tabular-nums shrink-0">
                    {filterResult.activeFilterCount}
                  </span>
                )}
              </button>

              <div className="relative flex-1 sm:flex-initial min-w-[155px]">
                <select
                  value={advancedFilters.institutionType}
                  onChange={(e) => setAdvancedFilters((prev) => ({ ...prev, institutionType: e.target.value as any }))}
                  className="no-soft-select w-full appearance-none bg-[#F3F5F8] hover:bg-[#E8E8ED] text-[#232529] text-xs font-medium h-10 pl-4 pr-9 rounded-full border-0 focus:outline-none focus:ring-2 focus:ring-[#232529]/10 cursor-pointer"
                >
                  <option value="all">Todos os Tipos</option>
                  <option value="regular">Escola Regular</option>
                  <option value="complexo">Complexo Escolar</option>
                  <option value="sede">Escola Sede</option>
                  <option value="especial">Ensino Especial</option>
                </select>
                <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-[#6E6E73]">
                  <SigreIcon name="expand_more" size={16} />
                </span>
              </div>
            </div>

            <div className="relative flex-1 sm:max-w-md min-w-0">
              <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-[#6E6E73] pointer-events-none" />
              <input
                type="text"
                value={advancedFilters.search}
                onChange={(e) => setAdvancedFilters((prev) => ({ ...prev, search: e.target.value }))}
                placeholder="Pesquisar escola, código ou director"
                className="w-full pl-10 pr-9 h-10 bg-[#F3F5F8] border-0 rounded-full text-xs font-medium text-[#232529] placeholder:text-[#6E6E73] focus:outline-none focus:bg-white focus:ring-2 focus:ring-[#232529]/10 transition-colors"
              />
              {advancedFilters.search && (
                <button
                  onClick={() => setAdvancedFilters((prev) => ({ ...prev, search: '' }))}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-[#6E6E73] hover:text-[#232529] cursor-pointer"
                  title="Limpar pesquisa"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {canManageSchools && (
              <div className="flex items-center gap-2">
                <button
                  id="admin-btn-cadastrar-escola"
                  onClick={onOpenRegisterModal}
                  className="w-full sm:w-auto flex items-center justify-center gap-2 bg-[#E05A4F] hover:brightness-95 text-white text-xs font-semibold px-5 h-10 rounded-full shadow-[var(--shadow-soft-cta)] transition-all cursor-pointer whitespace-nowrap border-0 active:scale-[0.97]"
                >
                  <Plus className="w-4 h-4" />
                  <span>Nova Escola</span>
                </button>
              </div>
            )}
          </div>

          {!canManageSchools && (
            <CargoReadOnlyBanner
              cargoLabel={cargoLabel}
              sectionLabel="as escolas da rede municipal"
            />
          )}

          {/* Active Filter Chips & Results Count Bar */}
          {(filterResult.activeFilterCount > 0 || advancedFilters.search.trim() !== '' || selectedSchoolId) && (
            <div className="bg-[#F8F9FA] rounded-[20px] ring-1 ring-[#E8E8ED] p-3.5 sm:p-4 space-y-3">
              {/* Active tags line */}
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-semibold text-[#6E6E73] whitespace-nowrap">
                  Filtros activos:
                </span>
                {advancedFilters.search.trim() !== '' && (
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-[#F3F5F8] text-[#232529]">
                    Pesquisa: &quot;{advancedFilters.search}&quot;
                    <button
                      type="button"
                      onClick={() => setAdvancedFilters((prev) => ({ ...prev, search: '' }))}
                      aria-label="Limpar pesquisa"
                      className="text-[#6E6E73] hover:text-[#E05A4F] cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                )}
                {filterResult.activeChips.map((chip) => (
                  <span
                    key={chip.key}
                    className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-[#F3F5F8] text-[#232529]"
                  >
                    <span>{chip.displayValue}</span>
                    <button
                      type="button"
                      onClick={() => handleRemoveFilterChip(chip.key)}
                      className="text-[#6E6E73] hover:text-[#E05A4F] cursor-pointer p-0.5"
                      title="Remover filtro"
                      aria-label="Remover filtro"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                ))}
                {selectedSchoolId && (
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-[#E05A4F]/10 text-[#E05A4F]">
                    <span>Escola Seleccionada</span>
                    <button
                      type="button"
                      onClick={() => setSelectedSchoolId(null)}
                      className="hover:opacity-75 cursor-pointer"
                      aria-label="Limpar escola seleccionada"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                )}
              </div>

              {/* Results and Clear Button */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-2.5 border-t border-[#E8E8ED] text-xs font-semibold text-[#6E6E73]">
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  <span className="text-[#232529] font-semibold text-sm tabular-nums">
                    {schoolsToDisplay.length} {schoolsToDisplay.length === 1 ? 'escola encontrada' : 'escolas encontradas'}
                  </span>
                  <span className="text-[#6E6E73] font-normal">
                    {filterResult.matchingZones.size > 0 && (
                      <>em {filterResult.matchingZones.size} {filterResult.matchingZones.size === 1 ? 'zona' : 'zonas'} de Quêssua</>
                    )}
                  </span>
                </div>

                <button
                  type="button"
                  onClick={handleClearAllFilters}
                  className="text-xs font-semibold text-[#E05A4F] hover:brightness-95 flex items-center gap-1 cursor-pointer transition-opacity"
                >
                  <RotateCcw className="w-3 h-3" />
                  Limpar filtros
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Row 1 Bento: 8/4 (Interactive Map | Zone + VariableRadiusSemiDonut Nature) */}
        <div id="admin-overview-section" className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
          <div className="lg:col-span-8 bg-white rounded-[28px] shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] p-5 sm:p-6 flex items-center justify-center">
            <QuessuaMunicipalitiesMap
              selectedMunicipality={selectedMunicipality}
              onSelectMunicipality={(zone) => {
                setSelectedMunicipality(zone);
                setSelectedSchoolId(null);
                setAdvancedFilters((prev) => ({ ...prev, zone }));
              }}
              municipalitiesSummary={summaries}
              schoolsPerZone={filterResult.schoolsPerZone}
              highlightedZones={filterResult.matchingZones}
            />
          </div>

          <div className="lg:col-span-4 flex flex-col gap-5">
            <div className="bg-white rounded-[28px] shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] p-6 space-y-4">
              <div className="min-w-0">
                <div className="inline-flex items-center gap-1.5 text-xs font-medium text-[#6E6E73] mb-1">
                  <SigreIcon name="location_on" size={14} filled className="text-[#E05A4F]" />
                  <span className="truncate">{selectedMunicipality === 'Todas as Escolas' ? 'Quêssua' : selectedMunicipality}</span>
                </div>
                <h2 className="text-xl sm:text-2xl font-semibold text-[#232529] tracking-tight leading-tight break-words m-0">
                  {displayValues.name}
                </h2>
                {activeSchool && displayValues.activeDirectorName && (
                  <p className="mt-1.5 text-[13px] font-medium text-[#383B42] flex items-center gap-1.5 min-w-0">
                    <SigreIcon name="person" size={15} filled className="text-[#E05A4F] shrink-0" />
                    <span className="truncate">Director(a): {displayValues.activeDirectorName}</span>
                  </p>
                )}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-[20px] bg-[#F8F9FA] p-3.5">
                  <span className="text-[11px] font-medium text-[#6E6E73] block">
                    {activeSchool ? 'Escola' : 'Escolas'}
                  </span>
                  <span className="text-2xl font-semibold text-[#232529] tabular-nums">{displayValues.schoolsCount}</span>
                </div>
                <div className="rounded-[20px] bg-[#F8F9FA] p-3.5">
                  <span className="text-[11px] font-medium text-[#6E6E73] block">
                    {activeSchool ? 'Director' : 'Directores'}
                  </span>
                  <span className="text-2xl font-semibold text-[#232529] tabular-nums">{displayValues.directorsCount}</span>
                </div>
              </div>

              {activeSchool && (
                <button
                  type="button"
                  onClick={() => setSelectedSchoolId(null)}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-full text-xs font-semibold bg-[#E05A4F] hover:brightness-95 text-white transition-all cursor-pointer border-0 active:scale-[0.97]"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Voltar à Zona</span>
                </button>
              )}
            </div>

            <div className="bg-white rounded-[28px] shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] p-6 flex-1 flex flex-col justify-between">
              <h3 className="text-[15px] font-semibold text-[#232529] m-0 mb-2">
                Natureza da Rede
              </h3>
              <VariableRadiusSemiDonut
                segments={natureSegments}
                height={155}
                centerValue={schoolsToDisplay.length}
                centerLabel={schoolsToDisplay.length === 1 ? 'Escola' : 'Escolas'}
              />
            </div>
          </div>
        </div>

        {/* 6 Tonal Tiles (zero heavy borders, neutral 0) */}
        <div id="admin-metrics-strip" className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 sm:gap-4">
          <div className="bg-white rounded-[24px] p-4 shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] min-w-0">
            <span className="text-[11px] font-medium text-[#6E6E73] block mb-1 truncate">Classes</span>
            <span className="text-xl sm:text-2xl font-semibold text-[#232529] tabular-nums">{displayValues.classesCount}</span>
          </div>
          <div
            onClick={() => document.getElementById('admin-schools-explorer')?.scrollIntoView({ behavior: 'smooth' })}
            className="bg-white rounded-[24px] p-4 shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] hover:shadow-[var(--shadow-soft-hover)] transition-all cursor-pointer group min-w-0"
          >
            <div className="flex items-center justify-between gap-1 mb-1">
              <span className="text-[11px] font-medium text-[#6E6E73] group-hover:text-[#E05A4F] truncate">Docentes</span>
              <SigreIcon name="arrow_outward" size={14} hoverEffect="nudge" className="text-[#6E6E73] group-hover:text-[#E05A4F] shrink-0" />
            </div>
            <span className="text-xl sm:text-2xl font-semibold text-[#232529] tabular-nums">{displayValues.teachersCount}</span>
          </div>
          <div className="bg-white rounded-[24px] p-4 shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] min-w-0">
            <span className="text-[11px] font-medium text-[#6E6E73] block mb-1 truncate">Salas / Turmas</span>
            <span className="text-xl sm:text-2xl font-semibold text-[#232529] tabular-nums">
              {displayValues.roomsCount} <span className="text-sm font-medium text-[#6E6E73]">/ {displayValues.turmasCount}</span>
            </span>
          </div>
          <div className="bg-white rounded-[24px] p-4 shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] min-w-0">
            <span className="text-[11px] font-medium text-[#6E6E73] block mb-1 truncate">Alunos c/ Docs</span>
            <span className="text-xl sm:text-2xl font-semibold text-[#232529] tabular-nums">
              {displayValues.studentsWithDocs} <span className="text-xs font-medium text-[#6E6E73]">({docsStats.rate}%)</span>
            </span>
          </div>
          <div className="bg-white rounded-[24px] p-4 shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] min-w-0">
            <span className="text-[11px] font-medium text-[#6E6E73] block mb-1 truncate">Alunos s/ Docs</span>
            <span className={`text-xl sm:text-2xl font-semibold tabular-nums ${docsStats.withoutDocs > 0 ? 'text-[#E05A4F]' : 'text-[#6E6E73]'}`}>
              {displayValues.studentsWithoutDocs}
            </span>
          </div>
          <div className="bg-white rounded-[24px] p-4 shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] min-w-0">
            <span className="text-[11px] font-medium text-[#6E6E73] block mb-1 truncate">Aproveitamento</span>
            <span className={`text-xl sm:text-2xl font-semibold tabular-nums ${displayValues.performanceRate === '0%' ? 'text-[#6E6E73]' : 'text-[#232529]'}`}>
              {displayValues.performanceRate}
            </span>
          </div>
        </div>

        {/* 4. Rede de Escolas */}
        <div id="admin-schools-explorer" className="mt-8 pt-6 border-t border-[#E8E8ED]">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 mb-6 border-b border-[#E8E8ED]">
            <div className="flex items-baseline gap-2.5">
              <h3 className="text-xl font-semibold text-[#232529] tracking-tight leading-tight">
                Escolas
              </h3>
              <span className="text-xs font-semibold text-[#6E6E73] tabular-nums">
                {processedSchools.length}
              </span>
            </div>

            {/* Desktop Minimalist Controls Bar */}
            <div className="hidden md:flex flex-wrap items-center gap-2">

              {/* Quick Nature Filter */}
              <div className="flex items-center flex-wrap bg-[#F3F5F8] rounded-full p-1">
                {[
                  { key: 'all', label: 'Todas' },
                  { key: 'Pública', label: 'Pública' },
                  { key: 'Público-Privada', label: 'Público-Privada' },
                  { key: 'Privada', label: 'Privada' },
                ].map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => setQuickNatureFilter(item.key)}
                    className={`px-3.5 py-1.5 rounded-full text-xs font-semibold transition-all cursor-pointer ${
                      quickNatureFilter === item.key
                        ? 'bg-white text-[#232529] shadow-[var(--shadow-soft-pill)]'
                        : 'text-[#6E6E73] hover:text-[#232529]'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>

              {/* Sort Dropdown (Single Chevron via soft-toolbar-select) */}
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as any)}
                aria-label="Ordenar escolas"
                className="soft-toolbar-select text-xs font-semibold cursor-pointer"
              >
                <option value="name">Nome (A–Z)</option>
                <option value="performance">Maior Desempenho</option>
                <option value="students">Mais Alunos</option>
                <option value="teachers">Mais Docentes</option>
              </select>

              {/* View Mode Switcher: Grid vs List */}
              <div className="flex items-center bg-[#F3F5F8] rounded-full p-1">
                <button
                  type="button"
                  onClick={() => setViewMode('grid')}
                  className={`p-2 rounded-full transition-all cursor-pointer ${
                    viewMode === 'grid'
                      ? 'bg-white text-[#232529] shadow-[var(--shadow-soft-pill)]'
                      : 'text-[#6E6E73] hover:text-[#232529]'
                  }`}
                  title="Visualização em Grelha"
                  aria-label="Visualização em Grelha"
                >
                  <LayoutGrid className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('list')}
                  className={`p-2 rounded-full transition-all cursor-pointer ${
                    viewMode === 'list'
                      ? 'bg-white text-[#232529] shadow-[var(--shadow-soft-pill)]'
                      : 'text-[#6E6E73] hover:text-[#232529]'
                  }`}
                  title="Visualização em Lista"
                  aria-label="Visualização em Lista"
                >
                  <List className="w-4 h-4" />
                </button>
              </div>

              {activeSchool && (
                <button
                  type="button"
                  onClick={() => setSelectedSchoolId(null)}
                  className="text-[13px] font-medium text-[#232529] hover:underline flex items-center gap-1 cursor-pointer pl-1"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Ver Média</span>
                </button>
              )}
            </div>

            {/* Mobile Quick Filter Chips */}
            <div className="md:hidden w-full">
              <MobileFilterChips
                activeId={quickNatureFilter}
                onChange={setQuickNatureFilter}
                onOpenFilters={() => setIsFilterDrawerOpen(true)}
                activeFilterCount={filterResult.activeFilterCount}
                chips={[
                  { id: 'all', label: 'Todas', count: schoolsToDisplay.length },
                  { id: 'Pública', label: 'Pública' },
                  { id: 'Público-Privada', label: 'Púb.-Priv.' },
                  { id: 'Privada', label: 'Privada' },
                ]}
              />
            </div>
          </div>

          {/* Mobile Compact Native Cards (< 768px) */}
          {processedSchools.length > 0 && (
            <div className="md:hidden space-y-3 mb-4">
              {safeArray(paginatedSchools).map((school) => {
                const regData = getSchoolRegistrationData(school);
                const q = getSchoolTeacherQuotaStatus(school);
                const sq = getSchoolStudentQuotaStatus(school);
                const isSelected = school?.id === selectedSchoolId;
                const natureza = regData?.natureza || 'Pública';

                return (
                  <article
                    key={school?.id}
                    className={`rounded-[16px] bg-[#FFFFFF] border p-4 space-y-3 transition-colors ${
                      isSelected ? 'border-[#E05A4F]' : 'border-[#E1E3E8]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2.5">
                      <button
                        type="button"
                        onClick={() => setDetailSchool(school)}
                        className="min-w-0 flex-1 text-left cursor-pointer bg-transparent border-0 p-0"
                      >
                        <h4 className="text-[16px] font-semibold text-[#1F1F1F] leading-snug line-clamp-2 break-words">
                          {school?.name || 'Unidade Escolar'}
                        </h4>
                      </button>
                      <span
                        className={`shrink-0 inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-semibold ${
                          natureza === 'Pública'
                            ? 'bg-[#FDECEB] text-[#C94237]'
                            : 'bg-[#F3F5F8] text-[#5F6368]'
                        }`}
                      >
                        {natureza}
                      </span>
                    </div>

                    <div className="space-y-1 text-[13px] text-[#5F6368] leading-snug">
                      <p className="truncate font-medium text-[#1F1F1F]/80">
                        Dir.: {school?.directorName || 'Não atribuído'}
                      </p>
                      <p className="truncate">{school?.location || 'Quêssua, Malanje'}</p>
                      <p className="tabular-nums">
                        Docentes {q.registeredCount}/{q.declaredTotal}, Turmas {schoolRealTurmasMap.get(school?.id) ?? 0}/{school?.turmasCount || 0}, Alunos {sq.registeredCount}/{sq.declaredTotal}
                      </p>
                    </div>

                    <div className="flex items-center gap-2 pt-2 border-t border-[#E1E3E8]/70">
                      <button
                        type="button"
                        onClick={() => setDetailSchool(school)}
                        className="flex-1 min-h-[44px] px-3 rounded-[12px] bg-[#F3F5F8] hover:bg-[#E1E3E8] text-[13px] font-semibold text-[#1F1F1F] inline-flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <SigreIcon name="visibility" size={16} hoverEffect="none" />
                        <span>Ver ficha</span>
                      </button>
                      {canManageSchools && (
                        <button
                          type="button"
                          onClick={() => setEditingSchool(school)}
                          className="min-h-[44px] px-3.5 rounded-[12px] bg-[#F3F5F8] hover:bg-[#E1E3E8] text-[13px] font-semibold text-[#1F1F1F] inline-flex items-center justify-center gap-1.5 cursor-pointer"
                          aria-label={`Editar ${school?.name}`}
                        >
                          <SigreIcon name="edit" size={16} hoverEffect="none" />
                          <span>Editar</span>
                        </button>
                      )}
                      {canDeleteSchools && (
                        <button
                          type="button"
                          onClick={() => setSchoolToDelete({ id: school.id, name: school.name })}
                          className="min-h-[44px] min-w-[44px] rounded-[12px] bg-[#FDECEB] hover:bg-[#FDECEB]/80 text-[#C94237] inline-flex items-center justify-center cursor-pointer"
                          aria-label={`Apagar ${school?.name}`}
                        >
                          <SigreIcon name="delete" size={18} hoverEffect="none" />
                        </button>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}

          {processedSchools.length === 0 ? (
            <div className="bg-white rounded-[28px] p-12 text-center shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04]">
              <p className="text-[15px] font-semibold text-[#232529]">
                Nenhuma escola encontrada para os filtros actuais.
              </p>
              <button
                type="button"
                onClick={() => {
                  setQuickNatureFilter('all');
                  handleClearAllFilters();
                }}
                className="mt-4 px-5 py-2 rounded-full bg-[#F3F5F8] hover:bg-[#E8E8ED] text-[#232529] text-[13px] font-semibold cursor-pointer transition-colors"
              >
                Limpar todos os filtros
              </button>
            </div>
          ) : viewMode === 'grid' ? (
            /* Desktop Simplified Grid View */
            <div className="hidden md:grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {paginatedSchools.map((school) => {
                const isSelected = school.id === selectedSchoolId;
                const regData = getSchoolRegistrationData(school);
                const q = getSchoolTeacherQuotaStatus(school);
                const sq = getSchoolStudentQuotaStatus(school);

                return (
                  <article
                    key={school.id}
                    onClick={() => {
                      setOpenCardMenuId(null);
                      setDetailSchool(school);
                    }}
                    className={`relative rounded-[24px] p-5 flex flex-col justify-between gap-4 transition-all cursor-pointer min-w-0 shadow-[var(--shadow-soft-card)] hover:shadow-[var(--shadow-soft-hover)] ${
                      isSelected
                        ? 'bg-[#F8F9FA] ring-2 ring-[#E05A4F]'
                        : 'bg-white ring-1 ring-[#232529]/[0.04]'
                    }`}
                  >
                    <div className="min-w-0 space-y-2">
                      <div className="flex items-start justify-between gap-2 min-w-0">
                        <div className="flex items-start gap-2.5 min-w-0 flex-1">
                          {school.logoSvg && (
                            <div
                              className="w-8 h-8 shrink-0 rounded-lg p-0.5 bg-[#F8F9FA] ring-1 ring-[#E8E8ED] flex items-center justify-center overflow-hidden mt-0.5"
                              dangerouslySetInnerHTML={{ __html: sanitizeSvgMarkup(school.logoSvg) }}
                            />
                          )}
                          <h4
                            className="text-[15px] font-semibold text-[#232529] leading-snug line-clamp-2 break-words min-w-0"
                            title={school.name}
                          >
                            {school.name}
                          </h4>
                        </div>
                        {(canManageSchools || canDeleteSchools) && (
                        <div className="relative shrink-0">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setOpenCardMenuId((prev) => (prev === school.id ? null : school.id));
                            }}
                            aria-label="Mais acções"
                            className="w-8 h-8 rounded-full hover:bg-[#F3F5F8] text-[#6E6E73] hover:text-[#232529] flex items-center justify-center transition-colors cursor-pointer"
                          >
                            <SigreIcon name="more_horiz" size={18} hoverEffect="none" />
                          </button>
                          {openCardMenuId === school.id && (
                            <div
                              className="absolute right-0 top-9 z-20 min-w-[140px] bg-white rounded-[16px] shadow-[0_12px_32px_rgba(35,37,41,0.14)] ring-1 ring-[#E8E8ED] p-1.5 space-y-0.5"
                              onClick={(e) => e.stopPropagation()}
                            >
                              {canManageSchools && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setOpenCardMenuId(null);
                                    setEditingSchool(school);
                                  }}
                                  className="w-full px-3 py-2 rounded-[10px] text-left text-[12.5px] font-medium text-[#232529] hover:bg-[#F3F5F8] flex items-center gap-2 cursor-pointer"
                                >
                                  <SigreIcon name="edit" size={15} hoverEffect="none" />
                                  <span>Editar</span>
                                </button>
                              )}
                              {canDeleteSchools && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setOpenCardMenuId(null);
                                    setSchoolToDelete({ id: school.id, name: school.name });
                                  }}
                                  className="w-full px-3 py-2 rounded-[10px] text-left text-[12.5px] font-medium text-[#E05A4F] hover:bg-[#E05A4F]/[0.06] flex items-center gap-2 cursor-pointer"
                                >
                                  <SigreIcon name="delete" size={15} hoverEffect="none" />
                                  <span>Apagar</span>
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                        )}
                      </div>

                      <div className="space-y-0.5 text-xs text-[#6E6E73] min-w-0 leading-relaxed">
                        <p className="font-medium text-[#383B42] break-words">{school.directorName || '—'}</p>
                        <p className="text-[#6E6E73] break-words">
                          {school.location || '—'}, {regData.natureza}
                        </p>
                      </div>
                    </div>

                    <div className="min-w-0 space-y-3 pt-3 border-t border-[#E8E8ED]">
                      <div className="grid grid-cols-3 gap-2 tabular-nums">
                        <div className="min-w-0">
                          <span className="block text-[11px] text-[#6E6E73] truncate">Docentes</span>
                          <span className="block text-sm font-semibold text-[#232529] truncate">
                            {q.registeredCount}/{q.declaredTotal}
                          </span>
                        </div>
                        <div className="min-w-0">
                          <span className="block text-[11px] text-[#6E6E73] truncate">Turmas</span>
                          <span className="block text-sm font-semibold text-[#232529] truncate">
                            {schoolRealTurmasMap.get(school.id) ?? 0}/{school.turmasCount || 0}
                          </span>
                        </div>
                        <div className="min-w-0">
                          <span className="block text-[11px] text-[#6E6E73] truncate">Alunos</span>
                          <span className="block text-sm font-semibold text-[#232529] truncate">
                            {sq.registeredCount}/{sq.declaredTotal}
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-2.5 border-t border-[#E8E8ED] text-xs">
                        <span className="font-semibold text-[#232529] inline-flex items-center gap-1 whitespace-nowrap">
                          <span>Ver ficha</span>
                          <SigreIcon name="arrow_forward" size={14} hoverEffect="none" className="text-[#E05A4F]" />
                        </span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedSchoolId(school.id);
                            document.getElementById('admin-overview-section')?.scrollIntoView({ behavior: 'smooth' });
                          }}
                          className="text-[11.5px] font-medium text-[#6E6E73] hover:text-[#232529] cursor-pointer whitespace-nowrap"
                        >
                          Focar no mapa
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          ) : (
            /* Desktop Simplified List View */
            <div className="hidden md:block bg-white rounded-[28px] shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] overflow-hidden divide-y divide-[#E8E8ED]">
              {paginatedSchools.map((school) => {
                const isSelected = school.id === selectedSchoolId;
                const regData = getSchoolRegistrationData(school);
                const q = getSchoolTeacherQuotaStatus(school);
                const sq = getSchoolStudentQuotaStatus(school);

                return (
                  <article
                    key={school.id}
                    onClick={() => {
                      setSelectedSchoolId(school.id);
                      document.getElementById('admin-overview-section')?.scrollIntoView({ behavior: 'smooth' });
                    }}
                    className={`px-4 sm:px-5 py-3.5 flex flex-col md:flex-row md:items-center justify-between gap-3 transition-colors cursor-pointer min-w-0 overflow-hidden ${
                      isSelected ? 'bg-[#F8F9FA]' : 'hover:bg-[#F8F9FA]'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0 md:w-5/12">
                      {school.logoSvg && (
                        <div
                          className="w-8 h-8 shrink-0 rounded-lg p-0.5 bg-[#F8F9FA] ring-1 ring-[#E8E8ED] flex items-center justify-center overflow-hidden"
                          dangerouslySetInnerHTML={{ __html: sanitizeSvgMarkup(school.logoSvg) }}
                        />
                      )}
                      <div className="min-w-0 flex-1">
                        <h4 className="text-sm font-semibold text-[#232529] truncate" title={school.name}>
                          {school.name}
                        </h4>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-[#6E6E73] mt-0.5 min-w-0">
                          <span className="truncate">{regData.natureza}</span>
                          {school.directorName && (
                            <span className="truncate text-[#383B42]">{school.directorName}</span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-3 w-full md:w-4/12 text-left md:text-center tabular-nums min-w-0">
                      <div className="min-w-0">
                        <span className="block text-[11px] text-[#6E6E73] truncate">Docentes</span>
                        <span className="block text-sm font-semibold text-[#232529] truncate">
                          {q.registeredCount}/{q.declaredTotal}
                        </span>
                      </div>
                      <div className="min-w-0">
                        <span className="block text-[11px] text-[#6E6E73] truncate">Turmas</span>
                        <span className="block text-sm font-semibold text-[#232529] truncate">
                          {schoolRealTurmasMap.get(school.id) ?? 0}/{school.turmasCount || 0}
                        </span>
                      </div>
                      <div className="min-w-0">
                        <span className="block text-[11px] text-[#6E6E73] truncate">Alunos</span>
                        <span className="block text-sm font-semibold text-[#232529] truncate">
                          {sq.registeredCount}/{sq.declaredTotal}
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-start md:justify-end gap-4 w-full md:w-3/12 text-xs pt-2 md:pt-0 border-t md:border-t-0 border-[#E8E8ED]">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setDetailSchool(school);
                        }}
                        className="sigre-icon-btn font-semibold text-[#232529] hover:text-[#E05A4F] cursor-pointer bg-transparent border-0 p-0 whitespace-nowrap transition-colors"
                      >
                        Ver ficha →
                      </button>
                      {canManageSchools && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setEditingSchool(school);
                          }}
                          className="font-medium text-[#6E6E73] hover:text-[#232529] transition-colors cursor-pointer bg-transparent border-0 p-0"
                        >
                          Editar
                        </button>
                      )}
                      {canDeleteSchools && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSchoolToDelete({ id: school.id, name: school.name });
                          }}
                          className="font-medium text-[#6E6E73] hover:text-[#E05A4F] transition-colors cursor-pointer bg-transparent border-0 p-0"
                        >
                          Apagar
                        </button>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}

          <PaginationControls
            currentPage={safeSchoolsPage}
            totalItems={processedSchools.length}
            pageSize={SCHOOLS_PAGE_SIZE}
            onPageChange={(page) => {
              setSchoolsPage(page);
              document.getElementById('admin-schools-explorer')?.scrollIntoView({ behavior: 'smooth' });
            }}
            itemLabel="escolas"
          />
        </div>
      </div>

      {/* Modal de Confirmação para Apagar Escola e Todos os Dados Relacionados */}
      <ConfirmDestructiveAction
        isOpen={!!schoolToDelete}
        onClose={() => setSchoolToDelete(null)}
        onConfirm={handleConfirmDeleteSchool}
        title="Apagar Escola e Dados Relacionados"
        description={
          schoolToDelete
            ? `Tem a certeza que deseja apagar a escola "${schoolToDelete.name}" e todos os dados relacionados a ela (alunos, professores, directores, salas, turmas e registos na planilha)?`
            : ''
        }
        confirmLabel="Confirmar Eliminação"
      />

      {/* School Detail Modal (Ficha Institucional SIGE) */}
      {detailSchool && (
        <Suspense fallback={<ModalLoadingSkeleton label="A abrir ficha escolar..." />}>
          <SchoolDetailModal
            isOpen={!!detailSchool}
            onClose={() => setDetailSchool(null)}
            school={detailSchool}
            onEdit={(sch) => {
              setDetailSchool(null);
              setEditingSchool(sch);
            }}
          />
        </Suspense>
      )}

      {/* School Registration & Edit Modal */}
      {editingSchool && (
        <Suspense fallback={<ModalLoadingSkeleton label="A abrir formulário escolar..." />}>
          <SchoolRegistrationModal
            isOpen={!!editingSchool}
            onClose={() => setEditingSchool(null)}
            existingSchool={editingSchool}
            defaultMunicipality="Quêssua"
            defaultProvince="Malanje"
            onSuccess={(updated, meta) => {
              onUpdateSchool?.(updated, meta);
              setEditingSchool(null);
            }}
          />
        </Suspense>
      )}

      {/* Advanced Filter Drawer */}
      {isFilterDrawerOpen && (
        <Suspense fallback={<ModalLoadingSkeleton label="A abrir filtros..." />}>
          <SchoolAdvancedFilterDrawer
            isOpen={isFilterDrawerOpen}
            onClose={() => setIsFilterDrawerOpen(false)}
            filters={advancedFilters}
            onFilterChange={setAdvancedFilters}
            schools={schools}
          />
        </Suspense>
      )}
    </div>
  );
});
