import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  Calendar as CalendarIcon,
  Search,
  CheckCircle2,
  XCircle,
  Lock,
  ArrowLeft,
  AlertTriangle,
  Users,
  ShieldCheck,
  CheckCheck,
  Clock,
  Filter,
  GraduationCap,
  Briefcase,
  Building,
  FileCheck,
  ChevronDown,
  Sparkles,
} from 'lucide-react';
import { type DateRange } from 'react-day-picker';
import { ptBR } from 'date-fns/locale';
import { Calendar as CalendarPicker } from '@/components/ui/calendar-range-select-utils/calendar';
import { Textarea } from '@/components/ui/textarea';
import { AIInputWithLoading } from '@/components/ui/ai-input-with-loading';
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
  directorName = 'Fert Horlan',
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

  const [diaryNotes, setDiaryNotes] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('ucore_attendance_diary_notes');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  const handleAddDiaryNote = (text: string) => {
    if (!text.trim()) return;
    const updated = [text.trim(), ...diaryNotes];
    setDiaryNotes(updated);
    try {
      localStorage.setItem('ucore_attendance_diary_notes', JSON.stringify(updated));
    } catch {}
    showToast('Anotação registada com sucesso no Livro de Ponto!');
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
        <div className="fixed bottom-4 left-4 right-4 sm:left-auto sm:bottom-6 sm:right-6 z-50 bg-[#F2F2F7] text-[#232529] text-xs font-bold px-4 py-3 rounded-xl shadow-2xl border border-slate-700 flex items-center gap-2 animate-in fade-in slide-in-from-bottom-2">
          <ShieldCheck className="w-4 h-4 text-[#f75142] shrink-0" />
          <span className="break-words">{toastMessage}</span>
        </div>
      )}

      {/* Top Breadcrumb & Title */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-end gap-4 mb-6 pb-4 border-b border-slate-200/80">

        {/* Date Selector */}
        <div ref={calendarContainerRef} className="relative w-full sm:w-auto">
          <div className="flex items-center gap-2 bg-white px-3.5 py-2 rounded-[20px] shadow-[0_6px_20px_-14px_rgba(35,37,41,0.14)] ring-1 ring-[#232529]/[0.04] shadow-2xs w-full sm:w-auto">
            <button
              type="button"
              onClick={() => setCalendarOpen((prev) => !prev)}
              className="w-full sm:w-auto flex items-center justify-between sm:justify-start gap-2 text-xs font-bold text-slate-700 hover:text-[#f75142] transition-colors cursor-pointer"
            >
              <span className="inline-flex items-center gap-2 min-w-0">
                <CalendarIcon className="w-4 h-4 text-[#f75142] shrink-0" />
                <span className="shrink-0">Data Letiva:</span>
                <span className="text-slate-900 bg-slate-100 hover:bg-slate-200/80 px-2.5 py-1 rounded-lg border border-slate-200/60 font-semibold transition-colors truncate">
                  {dateRange?.from
                    ? dateRange.from.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' })
                    : selectedDate}
                  {dateRange?.to && dateRange.to.getTime() !== dateRange.from?.getTime()
                    ? ` – ${dateRange.to.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' })}`
                    : ''}
                </span>
              </span>
              <ChevronDown className={`w-3.5 h-3.5 text-slate-400 shrink-0 transition-transform duration-200 ${calendarOpen ? 'rotate-180' : ''}`} />
            </button>
            <input
              type="date"
              value={selectedDate}
              onChange={(e) => {
                setSelectedDate(e.target.value);
                const [y, m, d] = e.target.value.split('-').map(Number);
                if (y && m && d) {
                  const newD = new Date(y, m - 1, d);
                  setDateRange({ from: newD, to: newD });
                }
              }}
              className="sr-only"
              aria-label="Data letiva nativa"
            />
          </div>

          {/* Popover with Custom Range Select Calendar styled as reference */}
          {calendarOpen && (
            <div className="absolute right-0 top-full mt-2 z-50 bg-white rounded-2xl border border-slate-200/90 shadow-2xl p-3.5 sm:p-4 w-[330px] sm:w-[350px] max-w-[calc(100vw-2rem)] select-none">
              <div className="flex items-center justify-between pb-2.5 mb-1.5 border-b border-slate-100">
                <div className="flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-[#f75142]" />
                  <span className="text-xs font-bold text-slate-900">Período Lectivo / Frequência</span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const d = new Date(2026, 8, 7);
                    setDateRange({ from: d, to: d });
                    setSelectedDate('2026-09-07');
                  }}
                  className="text-[11px] font-bold text-[#232529] hover:text-[#f75142] transition-colors cursor-pointer px-1.5 py-0.5 rounded hover:bg-slate-100"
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

              <div className="mt-2.5 pt-2.5 border-t border-slate-100 flex items-center justify-between gap-2">
                <div className="text-[11px] text-slate-500 font-medium truncate">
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
                    className="px-2 py-1 text-[11px] font-semibold text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer"
                  >
                    Hoje
                  </button>
                  <button
                    type="button"
                    onClick={() => setCalendarOpen(false)}
                    className="px-3 py-1 bg-[#f75142] hover:bg-[#f75142]/90 text-white rounded-lg text-xs font-bold transition-colors cursor-pointer"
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
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4 mb-6">
        <div className="bg-white p-4 rounded-[20px] shadow-[0_6px_20px_-14px_rgba(35,37,41,0.14)] ring-1 ring-[#232529]/[0.04]">
          <div className="flex items-center justify-between mb-1">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Total de Professores</span>
            <Users className="w-4 h-4 text-slate-400" />
          </div>
          <p className="text-2xl font-bold text-slate-900 tabular-nums">{metrics.total}</p>
        </div>

        <div className="bg-white p-4 rounded-[20px] shadow-[0_6px_20px_-14px_rgba(35,37,41,0.14)] ring-1 ring-[#232529]/[0.04]">
          <div className="flex items-center justify-between mb-1">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Presentes em Aula</span>
            <CheckCircle2 className="w-4 h-4 text-[#232529]" />
          </div>
          <p className="text-2xl font-bold text-[#232529] tabular-nums">{metrics.presentes}</p>
        </div>

        <div className="bg-white p-4 rounded-[20px] shadow-[0_6px_20px_-14px_rgba(35,37,41,0.14)] ring-1 ring-[#232529]/[0.04]">
          <div className="flex items-center justify-between mb-1">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Ausências / Faltas</span>
            <XCircle className="w-4 h-4 text-rose-600" />
          </div>
          <p className="text-2xl font-bold text-rose-700 tabular-nums">{metrics.faltas}</p>
        </div>

        <div className="bg-white p-4 rounded-[20px] shadow-[0_6px_20px_-14px_rgba(35,37,41,0.14)] ring-1 ring-[#232529]/[0.04]">
          <div className="flex items-center justify-between mb-1">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Pendentes</span>
            <Clock className="w-4 h-4 text-slate-400" />
          </div>
          <p className={`text-2xl font-bold tabular-nums ${metrics.pendentes > 0 ? 'text-[#f75142]' : 'text-slate-900'}`}>
            {metrics.pendentes}
          </p>
        </div>
      </div>

      {/* Control Bar: Date Info, Quick Actions, Search & Shift Filter */}
      <div className="bg-white rounded-2xl p-4 sm:p-5 border border-slate-200 mb-6">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2.5">
              <span className="text-sm font-bold text-slate-900 capitalize">
                {formattedDateFriendly}
              </span>
              {metrics.isDayFullyClosed ? (
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-md bg-[#f75142] text-white border border-[#232529]">
                  <Lock className="w-3 h-3" />
                  <span>Livro Homologado</span>
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-md bg-slate-100 text-[#232529] border border-slate-200">
                  <Clock className="w-3 h-3" />
                  <span>Ponto Aberto</span>
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
              Assiduidade docente do dia: <strong className="text-slate-800">{metrics.assiduidadeRate}%</strong>
            </p>
          </div>

          {/* Quick Action Buttons */}
          <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2 w-full lg:w-auto">
            {!metrics.isDayFullyClosed && (
              <>
                <button
                  onClick={handleMarkAllPresent}
                  className="w-full sm:w-auto min-h-[42px] inline-flex items-center justify-center gap-1.5 text-xs font-bold text-slate-700 hover:text-slate-950 bg-slate-100 hover:bg-slate-200 px-3.5 py-2 rounded-xl transition-all cursor-pointer"
                >
                  <CheckCheck className="w-4 h-4 text-slate-600 shrink-0" />
                  <span>Marcar Pendentes Presentes</span>
                </button>
                <button
                  onClick={() => setConfirmModalOpen(true)}
                  disabled={Object.keys(pendingMarks).length === 0}
                  className={`w-full sm:w-auto min-h-[42px] inline-flex items-center justify-center gap-1.5 text-xs font-bold px-4 py-2 rounded-xl transition-all shadow-2xs ${
                    Object.keys(pendingMarks).length > 0
                      ? 'bg-[#f75142] hover:bg-[#f75142] text-white cursor-pointer active:scale-95'
                      : 'bg-slate-200 text-slate-400 cursor-not-allowed'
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
        <div className="mt-4 pt-4 border-t border-slate-100 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
            <input
              type="text"
              placeholder="Buscar por professor, disciplina, sala ou turma..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-9.5 pr-4 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium text-slate-800 placeholder-slate-400 focus:outline-none focus:border-[#f75142]"
            />
          </div>

          <div className="flex flex-wrap items-center gap-1.5 text-xs font-bold">
            {/* Shift Filter */}
            <span className="text-[11px] text-slate-400 font-semibold mr-1">Turno:</span>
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

            <div className="h-4 w-[1px] bg-slate-200 mx-1 hidden sm:block" />

            {/* Status Filter */}
            {(['all', 'pending', 'presente', 'falta'] as const).map((status) => (
              <button
                key={status}
                onClick={() => setStatusFilter(status)}
                className={`px-2.5 py-1 rounded-lg transition-colors cursor-pointer tabular-nums ${
                  statusFilter === status
                    ? 'bg-[#f75142] text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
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
      <div className="bg-white rounded-[24px] shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] shadow-2xs overflow-hidden mb-6">
        <div className="divide-y divide-slate-100">
          {filteredTeachers.length === 0 ? (
            <div className="p-12 text-center">
              <Briefcase className="w-10 h-10 text-slate-300 mx-auto mb-2" />
              <p className="text-sm font-bold text-slate-700">Nenhum professor encontrado</p>
              <p className="text-xs text-slate-400 mt-0.5">Tente alterar os termos de busca ou filtros.</p>
            </div>
          ) : (
            filteredTeachers.map(({ teacher, currentStatus, isLocked, observacao, recordedAt, recordedBy }) => {
              const isMarkedPresent = currentStatus === 'presente';
              const isMarkedFalta = currentStatus === 'falta';

              return (
                <div
                  key={teacher.id}
                  className="p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-4 transition-colors bg-white hover:bg-slate-50/70"
                >
                  {/* Teacher Info */}
                  <div className="flex items-center gap-3.5 min-w-0">
                    <div className="relative">
                      <div className="w-11 h-11 rounded-xl bg-[#f75142] text-white flex items-center justify-center font-bold text-sm border border-slate-200 shrink-0">
                        {teacher.name.charAt(0)}
                      </div>
                      {isLocked && (
                        <div
                          className="absolute -bottom-1 -right-1 w-4.5 h-4.5 rounded-full bg-[#F2F2F7] text-[#232529] flex items-center justify-center"
                          title="Ponto homologado e trancado pela Direção"
                        >
                          <Lock className="w-2.5 h-2.5 text-[#f75142]" />
                        </div>
                      )}
                    </div>

                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-bold text-sm text-slate-900">
                          {teacher.name}
                        </span>
                        <span className="text-xs text-slate-500">, {teacher.shift}, {teacher.gradeClass}, {teacher.room}
                        </span>
                      </div>
                      <p className="text-xs text-slate-600 truncate mt-0.5">
                        {teacher.subject}, Turma {teacher.turma}
                      </p>
                      {observacao && (
                        <p className="text-[11px] text-[#232529] bg-slate-100 px-2 py-0.5 rounded border border-slate-200 mt-1 inline-block">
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
                            <span className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-lg bg-[#f75142] text-white border border-[#232529]">
                              <CheckCircle2 className="w-4 h-4 text-[#f75142]" />
                              <span>PRESENÇA</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-lg bg-rose-50 text-rose-800 border border-rose-200">
                              <XCircle className="w-4 h-4 text-rose-700" />
                              <span>FALTA</span>
                            </span>
                          )}

                          <div
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 text-slate-600 text-xs font-semibold border border-slate-200 cursor-not-allowed select-none"
                            title="Ponto trancado e auditado pela direção."
                          >
                            <Lock className="w-3.5 h-3.5 text-slate-500" />
                            <span>Homologado</span>
                          </div>
                        </div>

                        <span className="text-[10px] text-slate-400 font-mono">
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
                          className={`min-h-[38px] px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer flex items-center gap-1.5 border ${
                            isMarkedPresent
                              ? 'bg-[#f75142] text-white border-[#232529]'
                              : 'bg-white text-slate-700 border-slate-200 hover:border-[#232529] hover:text-[#232529]'
                          }`}
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Presente</span>
                        </button>

                        <button
                          onClick={() => handleSelectStatus(teacher.id, 'falta')}
                          className={`min-h-[38px] px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 border ${
                            isMarkedFalta
                              ? 'bg-rose-600 text-white border-rose-600 shadow-2xs scale-102'
                              : 'bg-white text-slate-700 border-slate-200 hover:border-rose-500 hover:text-rose-700'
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
                            className="text-[11px] font-bold text-slate-600 hover:text-slate-900 underline px-1 cursor-pointer"
                          >
                            {observacao ? 'Editar Motivo' : '+ Justificativa'}
                          </button>
                        )}

                        {/* Quick single-homologate button */}
                        {(isMarkedPresent || isMarkedFalta) && (
                          <button
                            onClick={() => handleLockSingleRecord(teacher)}
                            className="min-h-[38px] px-2.5 py-1.5 rounded-xl text-xs font-bold bg-[#F2F2F7] hover:bg-[#E8E8ED] text-[#232529] transition-all shadow-2xs cursor-pointer flex items-center gap-1"
                            title="Homologar este registro definitivamente e trancar"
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

      {/* Caixa de Observação e Parecer Institucional com IA (posicionado antes do footer) */}
      <div id="director-attendance-ai-notes" className="bg-white rounded-2xl p-5 border border-slate-200 shadow-2xs mb-6">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-[#f75142] text-white flex items-center justify-center">
              <Sparkles className="w-4 h-4 text-[#f75142]" />
            </div>
            <div>
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-900">
                Parecer Institucional & Anotações do Livro de Ponto
              </h3>
              <p className="text-[11px] text-slate-500 font-medium">
                Registe despachos diários, ocorrências pedagógicas ou consulte a IA institucional:
              </p>
            </div>
          </div>
        </div>

        <div className="w-full flex justify-center">
          <AIInputWithLoading
            placeholder="Digite uma observação do livro de ponto ou peça à IA para gerar relatório..."
            onSubmit={handleAddDiaryNote}
          />
        </div>

        {diaryNotes.length > 0 && (
          <div className="mt-4 pt-3 border-t border-slate-100 flex flex-col gap-2">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Despachos & Ocorrências Registadas:
            </span>
            <div className="flex flex-col gap-1.5">
              {diaryNotes.slice(0, 3).map((note, idx) => (
                <div key={idx} className="bg-slate-50 rounded-[20px] shadow-[0_6px_20px_-14px_rgba(35,37,41,0.14)] ring-1 ring-[#232529]/[0.04] px-3.5 py-2 text-xs text-slate-700 flex items-start gap-2">
                  <span className="w-2 h-2 rounded-full bg-[#f75142] shrink-0 mt-1" />
                  <span className="font-medium">{note}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Confirmation Modal to permanently seal the teacher attendance sheet */}
      {confirmModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/60 backdrop-blur-xs animate-in fade-in">
          <div className="bg-white rounded-3xl p-5 sm:p-8 max-w-md w-full shadow-2xl border border-slate-200 text-center">
            <div className="w-12 h-12 rounded-xl bg-slate-100 text-[#232529] flex items-center justify-center mx-auto mb-4">
              <Lock className="w-6 h-6 text-[#232529]" />
            </div>

            <h3 className="text-lg font-bold text-slate-900 tracking-tight">
              Homologar Livro de Ponto Definitivo?
            </h3>
            <p className="text-xs text-slate-600 mt-2 leading-relaxed">
              Você está prestes a selar o ponto docente do dia <strong>{formattedDateFriendly}</strong> para{' '}
              <strong>{Object.keys(pendingMarks).length}</strong> professor(es).
            </p>

            <div className="p-3 my-4 rounded-xl bg-rose-50 border border-rose-200 text-left">
              <p className="text-xs font-bold text-rose-800 flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                <span>Regra Inalterável do Livro de Ponto</span>
              </p>
              <p className="text-[11px] text-rose-700 mt-1">
                Uma vez homologados, estes registos serão <strong>trancados permanentemente</strong>. 
                Não será possível reverter ou editar as presenças e faltas gravadas.
              </p>
            </div>

            <div className="flex flex-col-reverse sm:flex-row sm:items-center justify-end gap-2.5 sm:gap-3 mt-6">
              <button
                onClick={() => setConfirmModalOpen(false)}
                className="w-full sm:w-auto min-h-[42px] px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer"
              >
                Voltar e Revisar
              </button>
              <button
                onClick={handleBatchLockAll}
                className="w-full sm:w-auto min-h-[42px] px-5 py-2.5 rounded-xl text-xs font-bold bg-[#f75142] hover:bg-[#f75142] text-white transition-all shadow-xs cursor-pointer flex items-center justify-center gap-1.5"
              >
                <Lock className="w-3.5 h-3.5 text-white" />
                <span>Sim, Homologar e Trancar</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Justification note modal */}
      {justificationModalTeacher && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs animate-in fade-in">
          <div className="bg-white rounded-3xl p-6 max-w-sm w-full shadow-2xl border border-slate-200">
            <h3 className="text-sm font-bold text-slate-900 mb-1">
              Justificativa de Falta Docente
            </h3>
            <p className="text-xs text-slate-500 mb-3">
              Professor(a): <strong>{justificationModalTeacher.name}</strong>
            </p>

            <Textarea
              rows={3}
              value={tempObservation}
              onChange={(e) => setTempObservation(e.target.value)}
              placeholder="Ex: Atestado médico entregue na secretaria, comissão externa pelo MED, etc."
              className="w-full rounded-2xl bg-black/5 dark:bg-white/5 border-none text-xs p-3.5 focus-visible:ring-2 focus-visible:ring-black/20 resize-none"
            />

            <div className="flex justify-end gap-2 mt-4">
              <button
                onClick={() => setJustificationModalTeacher(null)}
                className="px-3 py-1.5 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-lg cursor-pointer"
              >
                Cancelar
              </button>
              <button
                onClick={() => {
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
                className="px-4 py-2 text-xs font-semibold bg-[#f75142] hover:brightness-95 text-white rounded-full cursor-pointer transition-all"
              >
                Guardar Nota
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
