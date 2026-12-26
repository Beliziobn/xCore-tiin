import React, { useState, useMemo, useEffect, useRef } from 'react';
import { Calendar as CalendarIcon, Search, CheckCircle2, XCircle, Lock, AlertTriangle, Users, ShieldCheck, CheckCheck, Clock, Briefcase, ChevronDown } from 'lucide-react';
import { type DateRange } from 'react-day-picker';
import { ptBR } from 'date-fns/locale';
import { Calendar as CalendarPicker } from '@/components/ui/calendar-range-select-utils/calendar';
import { Textarea } from '@/components/ui/textarea';
import { DirectorTeacher } from '../../../types';
import { directorTeachersData } from '../../../data/directorData';
import {
  TeacherAttendanceRecord,
  getStoredTeacherAttendance,
  saveTeacherAttendanceRecord,
  saveBatchTeacherAttendance,
} from '../../../utils/attendanceStorage';
import { getStoredTeachers } from '../../../utils/teacherStorage';
import { areSameCanonicalSchool, isPlaceholderSchoolName } from '../../../utils/schoolMatcher';
import { ModalShell } from '../../ui/SigrePrimitives';

interface DirectorAttendancePageProps {
  onBackToTeachers?: () => void;
  onNavigateToDashboard?: () => void;
  teachers?: DirectorTeacher[];
  directorName?: string;
  schoolName?: string;
}

export const DirectorAttendancePage: React.FC<DirectorAttendancePageProps> = ({
  onBackToTeachers,
  onNavigateToDashboard,
  teachers: propTeachers,
  directorName = '',
  schoolName = '',
}) => {
  const teachers = useMemo(() => {
    const mergedMap = new Map<string, DirectorTeacher>();
    const rawList: DirectorTeacher[] = Array.isArray(propTeachers) && propTeachers.length > 0
      ? propTeachers
      : (() => {
          try {
            const raw = localStorage.getItem('ucore_director_teachers_v1');
            if (raw) {
              const parsed = JSON.parse(raw);
              if (Array.isArray(parsed) && parsed.length > 0) return parsed;
            }
          } catch {}
          return directorTeachersData;
        })();

    rawList.forEach((t) => {
      if (t && t.id) mergedMap.set(t.id, t);
    });
    try {
      getStoredTeachers().forEach((dt) => {
        if (!dt || !dt.id) return;
        if (!mergedMap.has(dt.id)) {
          const firstAssigned = Array.isArray(dt.assignedTurmas) ? dt.assignedTurmas[0] : undefined;
          mergedMap.set(dt.id, {
            id: dt.id,
            name: dt.nomeCompleto,
            schoolName: dt.nomeEscola,
            gradeClass: firstAssigned?.gradeClass || 'Sem turma atribuída',
            room: firstAssigned?.room || 'A definir',
            turma: firstAssigned?.turma || '---',
            directorName,
            location: dt.municipioEscola || 'Quêssua',
            subject: firstAssigned?.subject || dt.disciplinas || 'Ensino Geral',
            presenceRate: 99,
            shift: firstAssigned?.shift || dt.primaryShift || 'Manhã',
            assignedTurmas: Array.isArray(dt.assignedTurmas) ? dt.assignedTurmas : [],
            registrationData: dt,
            schedule: [],
          });
        }
      });
    } catch {}

    const allCandidates = Array.from(mergedMap.values());
    const targetSchoolName = (schoolName || '').trim();
    if (!targetSchoolName || isPlaceholderSchoolName(targetSchoolName)) return [];

    return allCandidates.filter((t) => {
      const tSchool = (t.schoolName || t.registrationData?.nomeEscola || '').trim();
      if (!tSchool || isPlaceholderSchoolName(tSchool)) return false;
      return areSameCanonicalSchool({ name: tSchool }, { name: targetSchoolName });
    });
  }, [propTeachers, schoolName]);
  // Default date: 2026-09-07 or today
  const [selectedDate, setSelectedDate] = useState<string>('2026-09-07');
  const [calendarOpen, setCalendarOpen] = useState(false);
  const calendarContainerRef = useRef<HTMLDivElement>(null);
  const [dateRange, setDateRange] = useState<DateRange | undefined>(() => {
    return {
      from: new Date(2026, 8, 7),
      to: new Date(2026, 8, 11),
    };
  });

  const formatYMD = (d: Date) => {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  };

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (calendarContainerRef.current && !calendarContainerRef.current.contains(event.target as Node)) {
        setCalendarOpen(false);
      }
    }
    if (calendarOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [calendarOpen]);

  const [records, setRecords] = useState<TeacherAttendanceRecord[]>(() => getStoredTeacherAttendance());
  const [pendingMarks, setPendingMarks] = useState<Record<string, { status: 'presente' | 'falta'; observacao?: string }>>({});
  const [searchQuery, setSearchQuery] = useState('');
  const [shiftFilter, setShiftFilter] = useState<'all' | 'Manhã' | 'Tarde' | 'Noite'>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'presente' | 'falta'>('all');
  const [confirmModalOpen, setConfirmModalOpen] = useState(false);
  const [justificationModalTeacher, setJustificationModalTeacher] = useState<DirectorTeacher | null>(null);
  const [tempObservation, setTempObservation] = useState('');
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // Sync records on load
  useEffect(() => {
    setRecords(getStoredTeacherAttendance());
  }, []);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 4000);
  };

  // Map of locked records for selected date
  const lockedRecordsMap = useMemo(() => {
    const map = new Map<string, TeacherAttendanceRecord>();
    records
      .filter((r) => r.date === selectedDate)
      .forEach((r) => map.set(r.teacherId, r));
    return map;
  }, [records, selectedDate]);

  // Combined status of each teacher for selected date
  const teachersWithStatus = useMemo(() => {
    return teachers.map((teacher) => {
      const locked = lockedRecordsMap.get(teacher.id);
      const pending = pendingMarks[teacher.id];

      const currentStatus = locked ? locked.status : pending ? pending.status : null;
      const isLocked = Boolean(locked?.isLocked);
      const observacao = locked?.observacao || pending?.observacao;
      const recordedAt = locked?.recordedAt;
      const recordedBy = locked?.recordedBy;

      return {
        teacher,
        currentStatus,
        isLocked,
        observacao,
        recordedAt,
        recordedBy,
      };
    });
  }, [teachers, lockedRecordsMap, pendingMarks]);

  // Filtered teachers
  const filteredTeachers = useMemo(() => {
    return teachersWithStatus.filter(({ teacher, currentStatus, isLocked }) => {
      const matchesSearch =
        teacher.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        teacher.subject.toLowerCase().includes(searchQuery.toLowerCase()) ||
        teacher.room.toLowerCase().includes(searchQuery.toLowerCase()) ||
        teacher.gradeClass.toLowerCase().includes(searchQuery.toLowerCase());

      const matchesShift = shiftFilter === 'all' || teacher.shift === shiftFilter;

      let matchesStatus = true;
      if (statusFilter === 'pending') {
        matchesStatus = !isLocked && !currentStatus;
      } else if (statusFilter === 'presente') {
        matchesStatus = currentStatus === 'presente';
      } else if (statusFilter === 'falta') {
        matchesStatus = currentStatus === 'falta';
      }

      return matchesSearch && matchesShift && matchesStatus;
    });
  }, [teachersWithStatus, searchQuery, shiftFilter, statusFilter]);

  // Metrics for selected date
  const metrics = useMemo(() => {
    const total = teachers.length;
    let presentes = 0;
    let faltas = 0;
    let pendentes = 0;

    teachersWithStatus.forEach(({ currentStatus }) => {
      if (currentStatus === 'presente') presentes++;
      else if (currentStatus === 'falta') faltas++;
      else pendentes++;
    });

    const recordedCount = presentes + faltas;
    const assiduidadeRate = recordedCount > 0 ? Math.round((presentes / recordedCount) * 100) : 0;
    const isDayFullyClosed = pendentes === 0 && total > 0;

    return {
      total,
      presentes,
      faltas,
      pendentes,
      assiduidadeRate,
      isDayFullyClosed,
    };
  }, [teachers, teachersWithStatus]);

  // Handle temporary mark (only if NOT locked)
  const handleSelectStatus = (teacherId: string, status: 'presente' | 'falta') => {
    const locked = lockedRecordsMap.get(teacherId);
    if (locked?.isLocked) {
      showToast('Este registro já foi homologado e não pode ser alterado.');
      return;
    }

    setPendingMarks((prev) => ({
      ...prev,
      [teacherId]: {
        status,
        observacao: prev[teacherId]?.observacao,
      },
    }));
  };

  // Mark all unrecorded teachers as Presente
  const handleMarkAllPresent = () => {
    const newPending = { ...pendingMarks };
    teachers.forEach((t) => {
      if (!lockedRecordsMap.has(t.id)) {
        newPending[t.id] = { status: 'presente' };
      }
    });
    setPendingMarks(newPending);
    showToast('Docentes pendentes marcados como Presente.');
  };

  // Confirm and permanently lock a single teacher record
  const handleLockSingleRecord = (teacher: DirectorTeacher) => {
    const mark = pendingMarks[teacher.id];
    if (!mark) {
      showToast('Selecione Presente ou Falta antes de homologar.');
      return;
    }

    const newRecord: TeacherAttendanceRecord = {
      id: `att-tch-${teacher.id}-${selectedDate}`,
      teacherId: teacher.id,
      teacherName: teacher.name,
      schoolName: schoolName,
      shift: teacher.shift,
      date: selectedDate,
      status: mark.status,
      observacao: mark.observacao,
      recordedAt: new Date().toISOString(),
      recordedBy: `Director ${directorName}`,
      isLocked: true,
    };

    const updated = saveTeacherAttendanceRecord(newRecord);
    setRecords(updated);
    setPendingMarks((prev) => {
      const copy = { ...prev };
      delete copy[teacher.id];
      return copy;
    });

    showToast(`Ponto do(a) Prof.(a) "${teacher.name}" homologado e trancado permanentemente!`);
  };

  // Confirm and permanently lock all pending filled records
  const handleBatchLockAll = () => {
    const newRecordsToSave: TeacherAttendanceRecord[] = [];

    Object.entries(pendingMarks).forEach(([teacherId, markVal]) => {
      const mark = markVal as { status: 'presente' | 'falta'; observacao?: string };
      if (!mark) return;
      if (lockedRecordsMap.has(teacherId)) return;
      const teacher = teachers.find((t) => t.id === teacherId);
      if (!teacher) return;

      newRecordsToSave.push({
        id: `att-tch-${teacher.id}-${selectedDate}`,
        teacherId: teacher.id,
        teacherName: teacher.name,
        schoolName: schoolName,
        shift: teacher.shift,
        date: selectedDate,
        status: mark.status,
        observacao: mark.observacao,
        recordedAt: new Date().toISOString(),
        recordedBy: `Director ${directorName}`,
        isLocked: true,
      });
    });

    if (newRecordsToSave.length === 0) {
      showToast('Nenhum novo docente marcado para homologação.');
      setConfirmModalOpen(false);
      return;
    }

    const updated = saveBatchTeacherAttendance(newRecordsToSave);
    setRecords(updated);
    setPendingMarks({});
    setConfirmModalOpen(false);
    showToast(`${newRecordsToSave.length} registos docentes homologados e trancados permanentemente!`);
  };

  const formattedDateFriendly = useMemo(() => {
    try {
      const [y, m, d] = selectedDate.split('-').map(Number);
      const dateObj = new Date(y, m - 1, d);
      return dateObj.toLocaleDateString('pt-BR', {
        weekday: 'long',
        year: 'numeric',
        month: 'long',
        day: 'numeric',
      });
    } catch {
      return selectedDate;
    }
  }, [selectedDate]);

  return (
    <div id="director-attendance-page" className="w-full max-w-7xl mx-auto px-4 sm:px-6 pt-6 pb-24 font-sans">
      {/* Toast message */}
      {toastMessage && (
        <div className="fixed bottom-[88px] left-3 right-3 sm:left-auto sm:bottom-6 sm:right-6 z-50 bg-white/95 backdrop-blur-md text-[#232529] text-xs font-semibold px-4 py-3 rounded-[16px] shadow-[0_12px_32px_rgba(35,37,41,0.14)] border border-[#E8E8ED] flex items-center gap-2.5 animate-in fade-in slide-in-from-bottom-2">
          <ShieldCheck className="w-4 h-4 text-[#f75142] shrink-0" />
          <span className="break-words">{toastMessage}</span>
        </div>
      )}

      {/* Top Breadcrumb & Title */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-end gap-4 mb-6 pb-4 border-b border-[#E8E8ED]">

        {/* Date Selector */}
        <div ref={calendarContainerRef} className="relative w-full sm:w-auto">
          <div className="flex items-center gap-2 bg-white px-4 py-2 rounded-full shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] w-full sm:w-auto">
            <button
              type="button"
              onClick={() => setCalendarOpen((prev) => !prev)}
              className="w-full sm:w-auto flex items-center justify-between sm:justify-start gap-2 text-xs font-semibold text-[#383B42] hover:text-[#f75142] transition-colors cursor-pointer"
            >
              <span className="inline-flex items-center gap-2 min-w-0">
                <CalendarIcon className="w-4 h-4 text-[#f75142] shrink-0" />
                <span className="shrink-0">Data Lectiva:</span>
                <span className="text-[#232529] bg-[#F2F2F7] hover:bg-[#E8E8ED] px-3 py-1 rounded-full font-semibold transition-colors truncate">
                  {dateRange?.from
                    ? dateRange.from.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' })
                    : selectedDate}
                  {dateRange?.to && dateRange.to.getTime() !== dateRange.from?.getTime()
                    ? ` – ${dateRange.to.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' })}`
                    : ''}
                </span>
              </span>
              <ChevronDown className={`w-3.5 h-3.5 text-[#6E6E73] shrink-0 transition-transform duration-200 ${calendarOpen ? 'rotate-180' : ''}`} />
            </button>
          </div>

          {/* Popover with Custom Range Select Calendar styled as reference */}
          {calendarOpen && (
            <div className="absolute right-0 top-full mt-2 z-50 bg-white rounded-[24px] ring-1 ring-[#232529]/[0.06] shadow-[0_18px_48px_rgba(35,37,41,0.16)] p-4 w-[330px] sm:w-[350px] max-w-[calc(100vw-2rem)] select-none">
              <div className="flex items-center justify-between pb-2.5 mb-1.5 border-b border-[#E8E8ED]">
                <div className="flex items-center gap-1.5">
                  <CalendarIcon className="w-3.5 h-3.5 text-[#f75142]" />
                  <span className="text-xs font-bold text-[#232529]">Período Lectivo / Frequência</span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const d = new Date(2026, 8, 7);
                    setDateRange({ from: d, to: d });
                    setSelectedDate('2026-09-07');
                  }}
                  className="text-[11px] font-semibold text-[#232529] hover:text-[#f75142] transition-colors cursor-pointer px-2 py-0.5 rounded-full hover:bg-[#F2F2F7]"
                >
                  7 Set 2026
                </button>
              </div>

              <div className="w-full flex justify-center">
                <CalendarPicker
                  mode="range"
                  locale={ptBR}
                  defaultMonth={dateRange?.from || new Date(2026, 8, 1)}
                  selected={dateRange}
                  onSelect={(range) => {
                    setDateRange(range);
                    if (range?.from) {
                      setSelectedDate(formatYMD(range.from));
                    }
                  }}
                  className="w-full p-0"
                  classNames={{
                    range_start: "bg-[#F2F2F7] rounded-l-full",
                    range_end: "bg-[#F2F2F7] rounded-r-full",
                    day_button:
                      "data-[range-end=true]:rounded-full! data-[range-start=true]:rounded-full! data-[range-start=true]:bg-[#f75142]! data-[range-start=true]:text-white! data-[range-start=true]:group-data-[focused=true]/day:ring-[#f75142]/25 data-[range-end=true]:bg-[#f75142]! data-[range-end=true]:text-white! data-[range-end=true]:group-data-[focused=true]/day:ring-[#f75142]/25 data-[range-middle=true]:rounded-none data-[range-middle=true]:bg-[#F2F2F7] hover:rounded-full",
                    today:
                      "data-[selected=true]:rounded-l-none! rounded-full bg-accent! data-[selected=true]:bg-[#F2F2F7]! [&_button[data-range-middle=true]]:bg-transparent!",
                  }}
                />
              </div>

              <div className="mt-2.5 pt-2.5 border-t border-[#E8E8ED] flex items-center justify-between gap-2">
                <div className="text-[11px] text-[#6E6E73] font-medium truncate">
                  {dateRange?.from ? (
                    <span>
                      {dateRange.from.toLocaleDateString('pt-BR')}
                      {dateRange?.to && dateRange.to.getTime() !== dateRange.from.getTime()
                        ? ` – ${dateRange.to.toLocaleDateString('pt-BR')}`
                        : ''}
                    </span>
                  ) : (
                    <span>Período</span>
                  )}
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      const today = new Date();
                      setDateRange({ from: today, to: today });
                      setSelectedDate(formatYMD(today));
                    }}
                    className="px-3 py-1 text-[11px] font-semibold text-[#383B42] hover:text-[#232529] bg-[#F2F2F7] hover:bg-[#E8E8ED] rounded-full transition-colors cursor-pointer"
                  >
                    Hoje
                  </button>
                  <button
                    type="button"
                    onClick={() => setCalendarOpen(false)}
                    className="px-3.5 py-1 bg-[#f75142] hover:brightness-95 text-white rounded-full text-xs font-semibold transition-all cursor-pointer"
                  >
                    Confirmar
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Metric Summary Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5 sm:gap-4 mb-6">
        <div className="bg-white p-5 rounded-[28px] shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04]">
          <div className="flex items-center justify-between mb-1">
            <span className="text-[11px] font-semibold text-[#6E6E73]">Total de Professores</span>
            <Users className="w-4 h-4 text-[#6E6E73]" />
          </div>
          <p className="text-2xl font-bold text-[#232529] tabular-nums">{metrics.total}</p>
        </div>

        <div className="bg-white p-5 rounded-[28px] shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04]">
          <div className="flex items-center justify-between mb-1">
            <span className="text-[11px] font-semibold text-[#6E6E73]">Presentes em Aula</span>
            <CheckCircle2 className="w-4 h-4 text-[#232529]" />
          </div>
          <p className="text-2xl font-bold text-[#232529] tabular-nums">{metrics.presentes}</p>
        </div>

        <div className="bg-white p-5 rounded-[28px] shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04]">
          <div className="flex items-center justify-between mb-1">
            <span className="text-[11px] font-semibold text-[#6E6E73]">Ausências / Faltas</span>
            <XCircle className={`w-4 h-4 ${metrics.faltas > 0 ? 'text-[#f75142]' : 'text-[#6E6E73]'}`} />
          </div>
          <p className={`text-2xl font-bold tabular-nums ${metrics.faltas > 0 ? 'text-[#f75142]' : 'text-[#232529]'}`}>{metrics.faltas}</p>
        </div>

        <div className="bg-white p-5 rounded-[28px] shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04]">
          <div className="flex items-center justify-between mb-1">
            <span className="text-[11px] font-semibold text-[#6E6E73]">Pendentes</span>
            <Clock className="w-4 h-4 text-[#6E6E73]" />
          </div>
          <p className={`text-2xl font-bold tabular-nums ${metrics.pendentes > 0 ? 'text-[#f75142]' : 'text-[#232529]'}`}>
            {metrics.pendentes}
          </p>
        </div>
      </div>

      {/* Control Bar: Date Info, Quick Actions, Search & Shift Filter */}
      <div className="bg-white rounded-[28px] p-5 sm:p-6 shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] mb-6">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2.5">
              <span className="text-sm font-bold text-[#232529] capitalize">
                {formattedDateFriendly}
              </span>
              {metrics.isDayFullyClosed ? (
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-[#f75142] text-white">
                  <Lock className="w-3 h-3" />
                  <span>Livro Homologado</span>
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-[#F2F2F7] text-[#232529]">
                  <Clock className="w-3 h-3" />
                  <span>Ponto Aberto</span>
                </span>
              )}
            </div>
            <p className="text-xs text-[#6E6E73] mt-0.5 tabular-nums">
              Assiduidade docente do dia: <strong className="text-[#232529]">{metrics.assiduidadeRate}%</strong>
            </p>
          </div>

          {/* Quick Action Buttons */}
          <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2 w-full lg:w-auto">
            {!metrics.isDayFullyClosed && (
              <>
                <button
                  onClick={handleMarkAllPresent}
                  className="w-full sm:w-auto min-h-[40px] inline-flex items-center justify-center gap-1.5 text-xs font-semibold text-[#232529] bg-[#F2F2F7] hover:bg-[#E8E8ED] px-4 py-2 rounded-full transition-colors cursor-pointer"
                >
                  <CheckCheck className="w-4 h-4 text-[#6E6E73] shrink-0" />
                  <span>Marcar Pendentes Presentes</span>
                </button>
                <button
                  onClick={() => setConfirmModalOpen(true)}
                  disabled={Object.keys(pendingMarks).length === 0}
                  className={`w-full sm:w-auto min-h-[40px] inline-flex items-center justify-center gap-1.5 text-xs font-semibold px-5 py-2 rounded-full transition-all ${
                    Object.keys(pendingMarks).length > 0
                      ? 'bg-[#f75142] hover:brightness-95 text-white cursor-pointer active:scale-95'
                      : 'bg-[#E8E8ED] text-[#6E6E73] cursor-not-allowed'
                  }`}
                >
                  <Lock className="w-3.5 h-3.5 shrink-0" />
                  <span>Homologar Livro de Ponto ({Object.keys(pendingMarks).length})</span>
                </button>
              </>
            )}
          </div>
        </div>

        {/* Search & Shift/Status Filters */}
        <div className="mt-4 pt-4 border-t border-[#E8E8ED] flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-[#6E6E73]" />
            <input
              type="text"
              placeholder="Pesquisar por professor, disciplina, sala ou turma..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full h-10 pl-10 pr-4 bg-[#F2F2F7] border-0 rounded-full text-xs font-medium text-[#232529] placeholder:text-[#6E6E73] focus:outline-none focus:ring-2 focus:ring-[#f75142]/25"
            />
          </div>

          <div className="flex flex-wrap items-center gap-1.5 text-xs font-semibold">
            {/* Shift Filter */}
            <span className="text-[11px] text-[#6E6E73] font-semibold mr-1">Turno:</span>
            {(['all', 'Manhã', 'Tarde', 'Noite'] as const).map((shift) => (
              <button
                key={shift}
                onClick={() => setShiftFilter(shift)}
                className={`px-3 py-1.5 rounded-full transition-all cursor-pointer font-semibold ${
                  shiftFilter === shift
                    ? 'bg-[#f75142] text-white shadow-[0_4px_12px_-3px_rgba(247,81,66,0.3)]'
                    : 'bg-[#F2F2F7] text-[#383B42] hover:bg-[#E8E8ED]'
                }`}
              >
                {shift === 'all' ? 'Todos' : shift}
              </button>
            ))}

            <div className="h-4 w-[1px] bg-[#E8E8ED] mx-1 hidden sm:block" />

            {/* Status Filter */}
            {(['all', 'pending', 'presente', 'falta'] as const).map((status) => (
              <button
                key={status}
                onClick={() => setStatusFilter(status)}
                className={`px-3 py-1.5 rounded-full transition-colors cursor-pointer tabular-nums ${
                  statusFilter === status
                    ? 'bg-[#f75142] text-white'
                    : 'bg-[#F2F2F7] text-[#383B42] hover:bg-[#E8E8ED]'
                }`}
              >
                {status === 'all'
                  ? 'Todos'
                  : status === 'pending'
                  ? `Pendentes (${metrics.pendentes})`
                  : status === 'presente'
                  ? `Presentes (${metrics.presentes})`
                  : `Faltas (${metrics.faltas})`}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Teacher Attendance List */}
      <div className="bg-white rounded-[28px] shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] overflow-hidden mb-6">
        <div className="divide-y divide-[#E8E8ED]">
          {filteredTeachers.length === 0 ? (
            <div className="p-12 text-center">
              <Briefcase className="w-10 h-10 text-[#E8E8ED] mx-auto mb-2" />
              <p className="text-sm font-bold text-[#232529]">Nenhum professor encontrado</p>
              <p className="text-xs text-[#6E6E73] mt-0.5">Tente alterar os termos de pesquisa ou filtros.</p>
            </div>
          ) : (
            filteredTeachers.map(({ teacher, currentStatus, isLocked, observacao, recordedAt, recordedBy }) => {
              const isMarkedPresent = currentStatus === 'presente';
              const isMarkedFalta = currentStatus === 'falta';

              return (
                <div
                  key={teacher.id}
                  className="p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-4 transition-colors bg-white hover:bg-[#FBFBFD]"
                >
                  {/* Teacher Info */}
                  <div className="flex items-center gap-3.5 min-w-0">
                    <div className="relative">
                      <div className="w-11 h-11 rounded-full bg-[#f75142] text-white flex items-center justify-center font-bold text-sm shrink-0">
                        {teacher.name.charAt(0)}
                      </div>
                      {isLocked && (
                        <div
                          className="absolute -bottom-1 -right-1 w-4.5 h-4.5 rounded-full bg-[#F2F2F7] text-[#232529] flex items-center justify-center"
                          title="Ponto homologado e trancado pela Direcção"
                        >
                          <Lock className="w-2.5 h-2.5 text-[#f75142]" />
                        </div>
                      )}
                    </div>

                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-bold text-sm text-[#232529]">
                          {teacher.name}
                        </span>
                        <span className="text-xs text-[#6E6E73]">, {teacher.shift}, {teacher.gradeClass}, {teacher.room}
                        </span>
                      </div>
                      <p className="text-xs text-[#383B42] truncate mt-0.5">
                        {teacher.subject}, Turma {teacher.turma}
                      </p>
                      {observacao && (
                        <p className="text-[11px] text-[#232529] bg-[#F2F2F7] px-2.5 py-0.5 rounded-full mt-1 inline-block">
                          Obs: {observacao}
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Attendance Controls & Permanent Lock Status */}
                  <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 sm:gap-3 shrink-0 self-stretch md:self-center">
                    {isLocked ? (
                      /* LOCKED STATE: READ-ONLY & UNALTERABLE */
                      <div className="flex flex-col items-start md:items-end gap-1">
                        <div className="flex flex-wrap items-center gap-2">
                          {isMarkedPresent ? (
                            <span className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-full bg-[#f75142] text-white">
                              <CheckCircle2 className="w-4 h-4 text-white" />
                              <span>PRESENÇA</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-full bg-[#f75142]/10 text-[#f75142]">
                              <XCircle className="w-4 h-4 text-[#f75142]" />
                              <span>FALTA</span>
                            </span>
                          )}

                          <div
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[#F2F2F7] text-[#383B42] text-xs font-semibold cursor-not-allowed select-none"
                            title="Ponto trancado e auditado pela direcção."
                          >
                            <Lock className="w-3.5 h-3.5 text-[#6E6E73]" />
                            <span>Homologado</span>
                          </div>
                        </div>

                        <span className="text-[11px] text-[#6E6E73] font-mono">
                          {recordedAt
                            ? `Selado às ${new Date(recordedAt).toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' })} · ${recordedBy || 'Direcção'}`
                            : 'Registo definitivo'}
                        </span>
                      </div>
                    ) : (
                      /* UNLOCKED STATE: PENDING SELECTION AND HOMOLOGATION */
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          onClick={() => handleSelectStatus(teacher.id, 'presente')}
                          className={`min-h-[38px] px-3.5 py-1.5 rounded-full text-xs font-semibold transition-all cursor-pointer flex items-center gap-1.5 ${
                            isMarkedPresent
                              ? 'bg-[#f75142] text-white'
                              : 'bg-[#F2F2F7] text-[#232529] hover:bg-[#E8E8ED]'
                          }`}
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Presente</span>
                        </button>

                        <button
                          onClick={() => handleSelectStatus(teacher.id, 'falta')}
                          className={`min-h-[38px] px-3.5 py-1.5 rounded-full text-xs font-semibold transition-all cursor-pointer flex items-center gap-1.5 ${
                            isMarkedFalta
                              ? 'bg-[#f75142] text-white'
                              : 'bg-[#F2F2F7] text-[#383B42] hover:bg-[#E8E8ED]'
                          }`}
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          <span>Falta</span>
                        </button>

                        {/* Justification / Note if Falta */}
                        {isMarkedFalta && (
                          <button
                            onClick={() => {
                              setJustificationModalTeacher(teacher);
                              setTempObservation(observacao || '');
                            }}
                            className="text-[11px] font-semibold text-[#383B42] hover:text-[#232529] underline px-1 cursor-pointer"
                          >
                            {observacao ? 'Editar Motivo' : '+ Justificativa'}
                          </button>
                        )}

                        {/* Quick single-homologate button */}
                        {(isMarkedPresent || isMarkedFalta) && (
                          <button
                            onClick={() => handleLockSingleRecord(teacher)}
                            className="min-h-[38px] px-3 py-1.5 rounded-full text-xs font-semibold bg-[#F2F2F7] hover:bg-[#E8E8ED] text-[#232529] transition-all cursor-pointer flex items-center gap-1"
                            title="Homologar este registo definitivamente e trancar"
                          >
                            <Lock className="w-3 h-3 text-[#f75142]" />
                            <span>Homologar</span>
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Confirmation Modal to permanently seal the teacher attendance sheet */}
      <ModalShell
        isOpen={confirmModalOpen}
        onClose={() => setConfirmModalOpen(false)}
        title="Homologar Livro de Ponto Definitivo?"
        subtitle={`Ponto docente de ${formattedDateFriendly}`}
        icon="lock"
        size="sm"
        footer={
          <>
            <button
              type="button"
              onClick={() => setConfirmModalOpen(false)}
              className="h-10 px-5 rounded-full bg-[#F2F2F7] text-[#232529] text-[13px] font-semibold hover:bg-[#E8E8ED] transition-colors cursor-pointer"
            >
              Voltar e Revisar
            </button>
            <button
              type="button"
              onClick={handleBatchLockAll}
              className="h-10 px-5 rounded-full bg-[#f75142] hover:brightness-95 text-white text-[13px] font-semibold transition-all cursor-pointer inline-flex items-center gap-1.5"
            >
              <Lock className="w-3.5 h-3.5 text-white" />
              <span>Sim, Homologar e Trancar</span>
            </button>
          </>
        }
      >
        <div className="space-y-4">
          <p className="text-xs text-[#383B42] leading-relaxed">
            Está prestes a selar o ponto docente do dia <strong>{formattedDateFriendly}</strong> para{' '}
            <strong>{Object.keys(pendingMarks).length}</strong> professor(es).
          </p>

          <div className="p-3.5 rounded-[20px] bg-[#FBFBFD] ring-1 ring-[#232529]/[0.04] text-left">
            <p className="text-xs font-bold text-[#f75142] flex items-center gap-1.5">
              <AlertTriangle className="w-4 h-4 text-[#f75142] shrink-0" />
              <span>Regra Inalterável do Livro de Ponto</span>
            </p>
            <p className="text-[11px] text-[#383B42] mt-1 leading-relaxed">
              Uma vez homologados, estes registos serão <strong>trancados permanentemente</strong>. 
              Não será possível reverter ou editar as presenças e faltas gravadas.
            </p>
          </div>
        </div>
      </ModalShell>

      {/* Justification note modal */}
      <ModalShell
        isOpen={Boolean(justificationModalTeacher)}
        onClose={() => setJustificationModalTeacher(null)}
        title="Justificativa de Falta Docente"
        subtitle={justificationModalTeacher ? `Professor(a): ${justificationModalTeacher.name}` : undefined}
        icon="edit_note"
        maxWidthClass="max-w-md"
        footer={
          <>
            <button
              type="button"
              onClick={() => setJustificationModalTeacher(null)}
              className="h-10 px-5 rounded-full bg-[#F2F2F7] text-[#232529] text-[13px] font-semibold hover:bg-[#E8E8ED] transition-colors cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={() => {
                if (!justificationModalTeacher) return;
                setPendingMarks((prev) => ({
                  ...prev,
                  [justificationModalTeacher.id]: {
                    status: 'falta',
                    observacao: tempObservation,
                  },
                }));
                setJustificationModalTeacher(null);
                showToast('Justificativa anotada. Não se esqueça de homologar o ponto.');
              }}
              className="h-10 px-5 rounded-full bg-[#f75142] hover:brightness-95 text-white text-[13px] font-semibold transition-all cursor-pointer"
            >
              Guardar Nota
            </button>
          </>
        }
      >
        <Textarea
          rows={3}
          value={tempObservation}
          onChange={(e) => setTempObservation(e.target.value)}
          placeholder="Ex: Atestado médico entregue na secretaria, comissão externa pelo MED, etc."
          className="w-full rounded-[14px] bg-[#F2F2F7] border-0 text-xs text-[#232529] placeholder:text-[#6E6E73] p-3.5 focus-visible:ring-2 focus-visible:ring-[#f75142]/25 resize-none"
        />
      </ModalShell>
    </div>
  );
};
