import React, { useState, useMemo, useEffect } from 'react';
import { Search, Plus, School as SchoolIcon, ChevronRight, Check, MapPin, Phone, Mail, UserCheck, Award, RotateCcw, Layers, FileCheck, ArrowUpRight, BarChart3, FileText, Edit3, ShieldCheck, Sparkles, SlidersHorizontal, X, LayoutGrid, List, ArrowUpDown, Trash2 } from 'lucide-react';
import { Hero } from '../../Hero';
import { QuessuaMunicipalitiesMap } from './QuessuaMunicipalitiesMap';
import {
  QUESSUA_ZONES_LIST,
  computeMunicipalitySummaries,
  getZoneFromSchoolLocation,
  MunicipalitySummary,
} from '../../../data/municipalitiesData';
import type { AdminDirector, AdminSchool, AdminStudent, AdminTeacher, SchoolNatureza } from '../../../types';
import { StatCardItem } from '../../StatCardItem';
import { VariableRadiusSemiDonut } from '../../charts/SigreCharts';
import { SigreIcon } from '../../ui/SigreIcon';
import { SchoolDetailModal } from '../../modals/SchoolDetailModal';
import { SchoolRegistrationModal } from '../../modals/SchoolRegistrationModal';
import { SchoolAdvancedFilterDrawer } from './SchoolAdvancedFilterDrawer';
import type { AdvancedSchoolFilterCriteria } from '../../../types/schoolFilterTypes';
import { defaultSchoolFilterCriteria } from '../../../types/schoolFilterTypes';
import { filterSchoolsWithCriteria } from '../../../utils/schoolFilterHelper';
import { getSchoolRegistrationData, deleteSchoolAndRelatedData } from '../../../utils/schoolStorage';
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
  onUpdateSchool?: (school: AdminSchool) => void;
  onDeleteSchool?: (schoolId: string, schoolName: string) => void;
  isLoggedIn?: boolean;
}

export const AdminSchoolsPage: React.FC<AdminSchoolsPageProps> = ({
  schools,
  teachers: teachersProp,
  students: studentsProp,
  directors: directorsProp = [],
  onOpenRegisterModal,
  onUpdateSchool,
  onDeleteSchool,
  onOpenGetStarted,
  isLoggedIn,
}) => {
  const unifiedLive = useMemo(
    () => getUnifiedSystemDataset({ schools, teachers: teachersProp, students: studentsProp }),
    [schools, teachersProp, studentsProp]
  );
  const allLiveTeachers = unifiedLive.teachers;
  const allLiveStudents = unifiedLive.students;
  const [isFilterDrawerOpen, setIsFilterDrawerOpen] = useState(false);
  const [advancedFilters, setAdvancedFilters] = useState<AdvancedSchoolFilterCriteria>(defaultSchoolFilterCriteria);
  const [selectedMunicipality, setSelectedMunicipality] = useState<string>('Todas as Escolas');
  const [selectedSchoolId, setSelectedSchoolId] = useState<string | null>(null);
  const [detailSchool, setDetailSchool] = useState<AdminSchool | null>(null);
  const [editingSchool, setEditingSchool] = useState<AdminSchool | null>(null);
  const [schoolToDelete, setSchoolToDelete] = useState<{ id: string; name: string } | null>(null);

  const handleConfirmDeleteSchool = () => {
    if (!schoolToDelete) return;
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
      return {
        name: activeSchool.name,
        subtitle: activeSchool.category,
        schoolsCount: '1 Escola',
        directorsCount: activeSchool.directorName || '1 Director',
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
      { label: 'Pública', value: pub, count: pub, color: '#f75142' },
      { label: 'Privada', value: priv, count: priv, color: '#232529' },
      { label: 'Púb.-Priv.', value: pubPriv, count: pubPriv, color: '#6E6E73' },
    ].filter((seg) => seg.count > 0);
  }, [schoolsToDisplay]);

  return (
    <div id="admin-schools-page" className="w-full min-h-screen bg-[#F2F2F7]">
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
                className="flex-1 sm:flex-initial flex items-center justify-center gap-2 px-4 h-10 bg-[#F2F2F7] hover:bg-[#E8E8ED] border-0 text-[#232529] rounded-full text-xs font-semibold transition-all cursor-pointer whitespace-nowrap active:scale-[0.97]"
              >
                <SlidersHorizontal className="w-4 h-4 text-[#f75142]" />
                <span>Filtros avançados</span>
                {filterResult.activeFilterCount > 0 && (
                  <span className="w-5 h-5 rounded-full bg-[#f75142] text-white text-[11px] font-semibold flex items-center justify-center tabular-nums">
                    {filterResult.activeFilterCount}
                  </span>
                )}
              </button>

              <div className="relative flex-1 sm:flex-initial min-w-[155px]">
                <select
                  value={advancedFilters.institutionType}
                  onChange={(e) => setAdvancedFilters((prev) => ({ ...prev, institutionType: e.target.value as any }))}
                  className="w-full appearance-none bg-[#F2F2F7] hover:bg-[#E8E8ED] text-[#232529] text-xs font-medium h-10 pl-4 pr-9 rounded-full border-0 focus:outline-none focus:ring-2 focus:ring-[#232529]/10 cursor-pointer"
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
                className="w-full pl-10 pr-9 h-10 bg-[#F2F2F7] border-0 rounded-full text-xs font-medium text-[#232529] placeholder:text-[#6E6E73] focus:outline-none focus:bg-white focus:ring-2 focus:ring-[#232529]/10 transition-colors"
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

            <div className="flex items-center gap-2">
              <button
                id="admin-btn-cadastrar-escola"
                onClick={onOpenRegisterModal}
                className="w-full sm:w-auto flex items-center justify-center gap-2 bg-[#f75142] hover:brightness-95 text-white text-xs font-semibold px-5 h-10 rounded-full shadow-[var(--shadow-soft-cta)] transition-all cursor-pointer whitespace-nowrap border-0 active:scale-[0.97]"
              >
                <Plus className="w-4 h-4" />
                <span>Nova Escola</span>
              </button>
            </div>
          </div>

          {/* Active Filter Chips & Results Count Bar */}
          {(filterResult.activeFilterCount > 0 || advancedFilters.search.trim() !== '' || selectedSchoolId) && (
            <div className="bg-white rounded-[24px] shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] p-3.5 sm:p-4 shadow-xs space-y-3">
              {/* Active tags line */}
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-bold text-slate-500 whitespace-nowrap">
                  Filtros activos:
                </span>
                {advancedFilters.search.trim() !== '' && (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold bg-slate-100 text-slate-800 border border-slate-200">
                    Busca: &quot;{advancedFilters.search}&quot;
                    <button
                      onClick={() => setAdvancedFilters((prev) => ({ ...prev, search: '' }))}
                      className="hover:text-rose-700 cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                )}
                {filterResult.activeChips.map((chip) => (
                  <span
                    key={chip.key}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold bg-slate-100 text-slate-800 border border-slate-200"
                  >
                    <span>{chip.displayValue}</span>
                    <button
                      onClick={() => handleRemoveFilterChip(chip.key)}
                      className="hover:text-rose-700 cursor-pointer p-0.5"
                      title="Remover filtro"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                ))}
                {selectedSchoolId && (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold bg-slate-100 text-slate-800 border border-slate-200">
                    <span>Escola Selecionada</span>
                    <button
                      onClick={() => setSelectedSchoolId(null)}
                      className="hover:text-rose-700 cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                )}
              </div>

              {/* Results and Clear Button */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-2.5 border-t border-slate-100 text-xs font-bold text-slate-600">
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  <span className="text-slate-900 font-bold text-sm">
                    {schoolsToDisplay.length} {schoolsToDisplay.length === 1 ? 'escola encontrada' : 'escolas encontradas'}
                  </span>
                  <span className="text-slate-400 font-normal">
                    {filterResult.matchingZones.size > 0 && (
                      <>em {filterResult.matchingZones.size} {filterResult.matchingZones.size === 1 ? 'zona' : 'zonas'} de Quêssua</>
                    )}
                  </span>
                </div>

                <button
                  onClick={handleClearAllFilters}
                  className="text-xs font-bold text-[#f75142] hover:text-[#c9372a] hover:underline flex items-center gap-1 cursor-pointer"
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
                  <SigreIcon name="location_on" size={14} filled className="text-[#f75142]" />
                  <span className="truncate">{selectedMunicipality === 'Todas as Escolas' ? 'Quêssua' : selectedMunicipality}</span>
                </div>
                <h2 className="text-xl sm:text-2xl font-semibold text-[#232529] tracking-tight leading-tight break-words m-0">
                  {displayValues.name}
                </h2>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-[20px] bg-[#FBFBFD] p-3.5">
                  <span className="text-[11px] font-medium text-[#6E6E73] block">Escolas</span>
                  <span className="text-2xl font-semibold text-[#232529] tabular-nums">{displayValues.schoolsCount}</span>
                </div>
                <div className="rounded-[20px] bg-[#FBFBFD] p-3.5">
                  <span className="text-[11px] font-medium text-[#6E6E73] block">Directores</span>
                  <span className="text-2xl font-semibold text-[#232529] tabular-nums">{displayValues.directorsCount}</span>
                </div>
              </div>

              {activeSchool ? (
                <button
                  onClick={() => setSelectedSchoolId(null)}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-full text-xs font-semibold bg-[#f75142] hover:brightness-95 text-white transition-all cursor-pointer border-0 active:scale-[0.97]"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Voltar à Zona</span>
                </button>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {['Todas as Escolas', 'Quêssua', 'Cangandala', 'Capunda'].map((zone) => (
                    <button
                      key={zone}
                      onClick={() => {
                        setSelectedMunicipality(zone);
                        setAdvancedFilters((prev) => ({ ...prev, zone }));
                      }}
                      className={`text-xs px-3 py-1.5 rounded-full font-semibold transition-all cursor-pointer border-0 active:scale-[0.97] ${
                        selectedMunicipality === zone
                          ? 'bg-[#f75142] text-white'
                          : 'bg-[#F2F2F7] hover:bg-[#E8E8ED] text-[#383B42]'
                      }`}
                    >
                      {zone === 'Todas as Escolas' ? 'Todas' : zone}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="bg-white rounded-[28px] shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] p-6 flex-1 flex flex-col justify-between">
              <h3 className="text-[15px] font-semibold text-[#232529] m-0 mb-2">
                Natureza da Rede
              </h3>
              <VariableRadiusSemiDonut segments={natureSegments} height={155} />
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
            <div className="flex items-center justify-between mb-1">
              <span className="text-[11px] font-medium text-[#6E6E73] group-hover:text-[#f75142] truncate">Docentes</span>
              <SigreIcon name="arrow_outward" size={14} hoverEffect="nudge" className="text-[#6E6E73] group-hover:text-[#f75142]" />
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
            <span className="text-[11px] font-medium text-[#6E6E73] block mb-1 truncate">Com Docs</span>
            <span className="text-xl sm:text-2xl font-semibold text-[#232529] tabular-nums">
              {displayValues.studentsWithDocs} <span className="text-xs font-medium text-[#6E6E73]">({docsStats.rate}%)</span>
            </span>
          </div>
          <div className="bg-white rounded-[24px] p-4 shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] min-w-0">
            <span className="text-[11px] font-medium text-[#6E6E73] block mb-1 truncate">Sem Docs</span>
            <span className={`text-xl sm:text-2xl font-semibold tabular-nums ${docsStats.withoutDocs > 0 ? 'text-[#f75142]' : 'text-[#6E6E73]'}`}>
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
        <div id="admin-schools-explorer" className="mt-8 pt-6 border-t border-slate-200">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 mb-6 border-b border-slate-200">
            <div className="flex items-baseline gap-2.5">
              <h3 className="text-xl font-semibold text-[#232529] tracking-tight leading-tight">
                Escolas
              </h3>
              <span className="text-xs font-semibold text-slate-500 tabular-nums">
                {processedSchools.length}
              </span>
            </div>

            {/* Minimalist Controls Bar: Nature filter, Sort dropdown, and Grid/List toggle */}
            <div className="flex flex-wrap items-center gap-2">

              {/* Quick Nature Filter */}
              <div className="flex items-center bg-[#F2F2F7] rounded-full p-1">
                {[
                  { key: 'all', label: 'Todas' },
                  { key: 'Pública', label: 'Pública' },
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
              <div className="flex items-center bg-[#F2F2F7] rounded-full p-1">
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
          </div>

          {processedSchools.length === 0 ? (
            <div className="bg-white rounded-[14px] p-12 text-center border border-slate-200">
              <p className="text-[15px] font-semibold text-[#232529]">
                Nenhuma escola encontrada para os filtros atuais.
              </p>
              <button
                type="button"
                onClick={() => {
                  setQuickNatureFilter('all');
                  handleClearAllFilters();
                }}
                className="mt-4 px-4 py-2 text-[#232529] hover:underline text-[13px] font-medium cursor-pointer"
              >
                Limpar todos os filtros
              </button>
            </div>
          ) : viewMode === 'grid' ? (
            /* Simplified Grid View */
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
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
                    className={`rounded-[24px] p-5 flex flex-col justify-between gap-4 transition-all cursor-pointer min-w-0 overflow-hidden shadow-[var(--shadow-soft-card)] hover:shadow-[var(--shadow-soft-hover)] ${
                      isSelected
                        ? 'bg-[#FBFBFD] ring-2 ring-[#f75142]'
                        : 'bg-white ring-1 ring-[#232529]/[0.04]'
                    }`}
                  >
                    <div className="min-w-0 space-y-2">
                      <div className="flex items-start justify-between gap-2 min-w-0">
                        <div className="flex items-start gap-2.5 min-w-0 flex-1">
                          {school.logoSvg && (
                            <div
                              className="w-8 h-8 shrink-0 rounded-lg p-0.5 bg-slate-50 border border-slate-200 flex items-center justify-center overflow-hidden mt-0.5"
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
                        <span className="text-[11px] font-medium text-slate-500 shrink-0 pt-0.5 max-w-[42%] truncate" title={regData.natureza}>
                          {regData.natureza}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-slate-500 min-w-0" title={`${school.directorName}, ${school.location}`}>
                        <span className="truncate">{school.directorName}</span>
                        {school.location && (
                          <span className="truncate text-slate-400">{school.location}</span>
                        )}
                      </div>
                    </div>

                    <div className="min-w-0 space-y-3 pt-3 border-t border-slate-100">
                      <div className="grid grid-cols-3 gap-2 tabular-nums">
                        <div className="min-w-0">
                          <span className="block text-[11px] text-slate-500 truncate">Docentes</span>
                          <span className="block text-sm font-semibold text-[#232529] truncate">
                            {q.registeredCount}/{q.declaredTotal}
                          </span>
                        </div>
                        <div className="min-w-0">
                          <span className="block text-[11px] text-slate-500 truncate">Turmas</span>
                          <span className="block text-sm font-semibold text-[#232529] truncate">
                            {schoolRealTurmasMap.get(school.id) ?? 0}/{school.turmasCount || 0}
                          </span>
                        </div>
                        <div className="min-w-0">
                          <span className="block text-[11px] text-slate-500 truncate">Alunos</span>
                          <span className="block text-sm font-semibold text-[#232529] truncate">
                            {sq.registeredCount}/{sq.declaredTotal}
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-2.5 border-t border-slate-100 text-xs">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setDetailSchool(school);
                          }}
                          className="sigre-icon-btn font-semibold text-[#232529] hover:text-[#f75142] cursor-pointer bg-transparent border-0 p-0 whitespace-nowrap transition-colors"
                        >
                          Ver ficha →
                        </button>

                        <div className="flex items-center gap-3 shrink-0">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setEditingSchool(school);
                            }}
                            className="bg-transparent border-0 p-0 font-medium text-slate-500 hover:text-[#232529] transition-colors cursor-pointer"
                            title="Editar"
                          >
                            Editar
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setSchoolToDelete({ id: school.id, name: school.name });
                            }}
                            className="bg-transparent border-0 p-0 font-medium text-slate-500 hover:text-rose-700 transition-colors cursor-pointer"
                            title="Apagar"
                          >
                            Apagar
                          </button>
                        </div>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          ) : (
            /* Simplified List View */
            <div className="bg-white rounded-[20px] shadow-[0_6px_20px_-14px_rgba(35,37,41,0.14)] ring-1 ring-[#232529]/[0.04] overflow-hidden divide-y divide-slate-100">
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
                      isSelected ? 'bg-slate-50' : 'hover:bg-slate-50/70'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0 md:w-5/12">
                      {school.logoSvg && (
                        <div
                          className="w-8 h-8 shrink-0 rounded-lg p-0.5 bg-slate-50 border border-slate-200 flex items-center justify-center overflow-hidden"
                          dangerouslySetInnerHTML={{ __html: sanitizeSvgMarkup(school.logoSvg) }}
                        />
                      )}
                      <div className="min-w-0 flex-1">
                        <h4 className="text-sm font-semibold text-[#232529] truncate" title={school.name}>
                          {school.name}
                        </h4>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-slate-500 mt-0.5 min-w-0">
                          <span className="truncate">{regData.natureza}</span>
                          {school.directorName && (
                            <span className="truncate text-slate-400">{school.directorName}</span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-3 w-full md:w-4/12 text-left md:text-center tabular-nums min-w-0">
                      <div className="min-w-0">
                        <span className="block text-[11px] text-slate-500 truncate">Docentes</span>
                        <span className="block text-sm font-semibold text-[#232529] truncate">
                          {q.registeredCount}/{q.declaredTotal}
                        </span>
                      </div>
                      <div className="min-w-0">
                        <span className="block text-[11px] text-slate-500 truncate">Turmas</span>
                        <span className="block text-sm font-semibold text-[#232529] truncate">
                          {schoolRealTurmasMap.get(school.id) ?? 0}/{school.turmasCount || 0}
                        </span>
                      </div>
                      <div className="min-w-0">
                        <span className="block text-[11px] text-slate-500 truncate">Alunos</span>
                        <span className="block text-sm font-semibold text-[#232529] truncate">
                          {sq.registeredCount}/{sq.declaredTotal}
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-start md:justify-end gap-4 w-full md:w-3/12 text-xs pt-2 md:pt-0 border-t md:border-t-0 border-slate-100">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setDetailSchool(school);
                        }}
                        className="sigre-icon-btn font-semibold text-[#232529] hover:text-[#f75142] cursor-pointer bg-transparent border-0 p-0 whitespace-nowrap transition-colors"
                      >
                        Ver ficha →
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setEditingSchool(school);
                        }}
                        className="font-medium text-slate-500 hover:text-[#232529] transition-colors cursor-pointer bg-transparent border-0 p-0"
                      >
                        Editar
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSchoolToDelete({ id: school.id, name: school.name });
                        }}
                        className="font-medium text-slate-500 hover:text-rose-700 transition-colors cursor-pointer bg-transparent border-0 p-0"
                      >
                        Apagar
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}

          {totalSchoolPages > 1 && (
            <div className="mt-6 flex flex-wrap items-center justify-between gap-3 bg-white border border-[#E5E5EA] rounded-[12px] px-4 py-3 text-[13px] text-[#6E6E73]">
              <span>
                A mostrar <strong className="text-[#232529]">{schoolsPageStart + 1}–{Math.min(schoolsPageStart + SCHOOLS_PAGE_SIZE, processedSchools.length)}</strong> de <strong className="text-[#232529]">{processedSchools.length}</strong> escolas
              </span>
              <div className="inline-flex items-center gap-2">
                <button
                  type="button"
                  disabled={safeSchoolsPage <= 1}
                  onClick={() => {
                    setSchoolsPage((p) => Math.max(1, p - 1));
                    document.getElementById('admin-schools-explorer')?.scrollIntoView({ behavior: 'smooth' });
                  }}
                  className="px-3.5 py-1.5 rounded-[8px] border border-[#E5E5EA] bg-white text-[#232529] font-medium hover:bg-[#F5F5F7] disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed transition-colors"
                >
                  Anterior
                </button>
                <span className="px-2 font-semibold text-[#232529] tabular-nums">
                  {safeSchoolsPage} / {totalSchoolPages}
                </span>
                <button
                  type="button"
                  disabled={safeSchoolsPage >= totalSchoolPages}
                  onClick={() => {
                    setSchoolsPage((p) => Math.min(totalSchoolPages, p + 1));
                    document.getElementById('admin-schools-explorer')?.scrollIntoView({ behavior: 'smooth' });
                  }}
                  className="px-3.5 py-1.5 rounded-[8px] border border-[#E5E5EA] bg-white text-[#232529] font-medium hover:bg-[#F5F5F7] disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed transition-colors"
                >
                  Próxima
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Modal de Confirmação para Apagar Escola e Todos os Dados Relacionados */}
      {schoolToDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-white w-full max-w-md rounded-[24px] shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] shadow-lg p-6 space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-50 text-rose-700 border border-rose-200 flex items-center justify-center shrink-0">
                <Trash2 className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-semibold text-[#232529]">Apagar Escola e Dados Relacionados</h3>
              </div>
            </div>
            <p className="text-xs text-slate-700 leading-relaxed bg-rose-50 p-3 rounded-xl border border-rose-200">
              Tem a certeza que deseja apagar a escola <strong className="text-slate-900">{schoolToDelete.name}</strong> e todos os dados relacionados a ela (alunos, professores, directores, salas, turmas e registos na planilha)?
            </p>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setSchoolToDelete(null)}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold cursor-pointer transition-colors"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleConfirmDeleteSchool}
                className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-bold cursor-pointer transition-colors flex items-center gap-1.5"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Sim, Apagar Tudo</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* School Detail Modal (Ficha Institucional SIGE) */}
      <SchoolDetailModal
        isOpen={!!detailSchool}
        onClose={() => setDetailSchool(null)}
        school={detailSchool}
        onEdit={(sch) => {
          setDetailSchool(null);
          setEditingSchool(sch);
        }}
      />

      {/* School Registration & Edit Modal */}
      {editingSchool && (
        <SchoolRegistrationModal
          isOpen={!!editingSchool}
          onClose={() => setEditingSchool(null)}
          existingSchool={editingSchool}
          defaultMunicipality="Quêssua"
          defaultProvince="Malanje"
          onSuccess={(updated) => {
            onUpdateSchool?.(updated);
            setEditingSchool(null);
          }}
        />
      )}

      {/* Advanced Filter Drawer */}
      <SchoolAdvancedFilterDrawer
        isOpen={isFilterDrawerOpen}
        onClose={() => setIsFilterDrawerOpen(false)}
        filters={advancedFilters}
        onFilterChange={setAdvancedFilters}
        schools={schools}
      />
    </div>
  );
};
