import React, { useState, useMemo, useEffect, useRef } from 'react';
import { Calendar as CalendarIcon, Search, CheckCircle2, XCircle, Lock, AlertTriangle, Users, ShieldCheck, CheckCheck, Clock, Briefcase, ChevronDown, FileText } from 'lucide-react';
import { ptBR } from 'date-fns/locale';
import { Calendar as CalendarPicker } from '@/components/ui/calendar-range-select-utils/calendar';
import { Textarea } from '@/components/ui/textarea';
import { DirectorTeacher, UserAccount } from '../../../types';
import { getSchoolCargoProfile, hasSchoolCargoCapability } from '../../../utils/roleCargoService';
import { CargoReadOnlyBanner } from '../../common/CargoReadOnlyBanner';
import { directorTeachersData } from '../../../data/directorData';
import {
  TeacherAttendanceRecord,
  TEACHER_ATTENDANCE_STORAGE_KEY,
  formatLocalDateYMD,
  getStoredTeacherAttendance,
  saveTeacherAttendanceRecord,
  saveBatchTeacherAttendance,
  revertTeacherAttendanceRecords,
} from '../../../utils/attendanceStorage';
import { getStoredTeachers } from '../../../utils/teacherStorage';
import { areSameCanonicalSchool, isPlaceholderSchoolName } from '../../../utils/schoolMatcher';
import { ModalShell } from '../../ui/SigrePrimitives';
import { useSaveFeedback } from '../../ui/SaveFeedbackProvider';
import { MobileFilterChips, NativeBottomSheet } from '../../mobile-native';
import { safeArray } from '../../../utils/gradeDataSanitizer';
import { AbsenceReportDirectorModal } from '../../attendance/AbsenceReportDirectorModal';

interface DirectorAttendancePageProps {
  onBackToTeachers?: () => void;
  onNavigateToDashboard?: () => void;
  teachers?: DirectorTeacher[];
  directorName?: string;
  schoolName?: string;
  schoolId?: string;
  currentUser?: UserAccount | null;
}

export const DirectorAttendancePage: React.FC<DirectorAttendancePageProps> = ({
  onBackToTeachers,
  onNavigateToDashboard,
  teachers: propTeachers,
  directorName = '',
  schoolName = '',
  schoolId,
  currentUser = null,
}) => {
  const canManageAttendance = !currentUser || hasSchoolCargoCapability(currentUser, 'canManageAttendance');
  const attendanceCargoLabel = currentUser
    ? currentUser.cargoTitle || getSchoolCargoProfile(currentUser).shortLabel
    : undefined;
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
  const [selectedDate, setSelectedDate] = useState<string>(() => formatLocalDateYMD());
  const [calendarOpen, setCalendarOpen] = useState(false);
  const calendarContainerRef = useRef<HTMLDivElement>(null);
  const selectedDateObj = useMemo(() => {
    const [y, m, d] = selectedDate.split('-').map(Number);
    if (y && m && d) return new Date(y, m - 1, d);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return today;
  }, [selectedDate]);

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
  const [isMobileFilterSheetOpen, setIsMobileFilterSheetOpen] = useState(false);
  const [confirmModalOpen, setConfirmModalOpen] = useState(false);
  const [absenceReportModalOpen, setAbsenceReportModalOpen] = useState(false);
  const [justificationModalTeacher, setJustificationModalTeacher] = useState<DirectorTeacher | null>(null);
  const [tempObservation, setTempObservation] = useState('');
  const { showFeedback, showToast } = useSaveFeedback();

  // Sync records on load and whenever cloud hydration or cross-tab writes update attendance
  useEffect(() => {
    const refresh = () => setRecords(getStoredTeacherAttendance());
    refresh();
    const onStorage = (e: StorageEvent) => {
      if (!e.key || e.key === TEACHER_ATTENDANCE_STORAGE_KEY) refresh();
    };
    window.addEventListener('sigre-attendance-updated', refresh);
    window.addEventListener('sigre-data-synced', refresh);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener('sigre-attendance-updated', refresh);
      window.removeEventListener('sigre-data-synced', refresh);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  // Clear uncommitted pending marks when changing date
  useEffect(() => {
    setPendingMarks({});
  }, [selectedDate]);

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
      showToast('Este registo já foi homologado e não pode ser alterado.');
      return;
    }

    const previousMark = pendingMarks[teacherId];
    const teacher = teachers.find((t) => t.id === teacherId);

    setPendingMarks((prev) => ({
      ...prev,
      [teacherId]: {
        status,
        observacao: prev[teacherId]?.observacao,
      },
    }));

    if (status === 'falta' || (previousMark && previousMark.status !== status)) {
      const teacherLabel = teacher?.name || 'Docente';
      showFeedback({
        variant: status === 'falta' ? 'warning' : 'info',
        title:
          status === 'falta'
            ? `Falta marcada para Prof. ${teacherLabel}`
            : `Ponto actualizado para Prof. ${teacherLabel}`,
        description: 'Alteração em rascunho no Livro de Ponto — pode reverter com 1 clique.',
        actionLabel: 'Desfazer',
        onAction: () => {
          setPendingMarks((prev) => {
            const copy = { ...prev };
            if (previousMark) {
              copy[teacherId] = previousMark;
            } else {
              delete copy[teacherId];
            }
            return copy;
          });
          showFeedback({
            variant: 'info',
            title: 'Alteração desfeita — marcação anterior restaurada.',
          });
        },
      });
    }
  };

  // Mark all unrecorded teachers as Presente
  const handleMarkAllPresent = () => {
    if (!canManageAttendance) return;
    const affectedIds: string[] = [];
    const previousByAffectedId: Record<string, { status: 'presente' | 'falta'; observacao?: string } | undefined> = {};
    const newPending = { ...pendingMarks };
    teachers.forEach((t) => {
      if (!lockedRecordsMap.has(t.id)) {
        affectedIds.push(t.id);
        previousByAffectedId[t.id] = pendingMarks[t.id];
        newPending[t.id] = { status: 'presente' };
      }
    });
    setPendingMarks(newPending);
    showFeedback({
      variant: 'info',
      title: 'Docentes pendentes marcados como Presente',
      description: 'Revise o Livro de Ponto antes de homologar.',
      actionLabel: 'Desfazer',
      onAction: () => {
        setPendingMarks((prev) => {
          const next = { ...prev };
          affectedIds.forEach((id) => {
            const prevVal = previousByAffectedId[id];
            if (prevVal) {
              next[id] = prevVal;
            } else {
              delete next[id];
            }
          });
          return next;
        });
        showFeedback({
          variant: 'info',
          title: 'Alteração desfeita — marcações anteriores restauradas.',
        });
      },
    });
  };

  // Confirm and permanently lock a single teacher record (with 8s Undo safety window)
  const handleLockSingleRecord = (teacher: DirectorTeacher) => {
    if (!canManageAttendance) return;
    const mark = pendingMarks[teacher.id];
    if (!mark) {
      showToast('Selecione Presente ou Falta antes de homologar.');
      return;
    }

    const newRecord: TeacherAttendanceRecord = {
      id: `att-tch-${teacher.id}-${selectedDate}`,
      teacherId: teacher.id,
      teacherName: teacher.name,
      ...(schoolId ? { schoolId } : {}),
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

    const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
    showFeedback({
      variant: isOffline ? 'offline' : 'success',
      title:
        mark.status === 'falta'
          ? `Falta homologada para Prof. ${teacher.name}`
          : `Ponto homologado para Prof. ${teacher.name}`,
      description: isOffline
        ? 'Guardado na Caderneta Offline — será sincronizado assim que a rede voltar.'
        : 'Registo protegido no Livro de Ponto da escola.',
      actionLabel: 'Desfazer',
      onAction: () => {
        const reverted = revertTeacherAttendanceRecords([teacher.id], selectedDate);
        setRecords(reverted);
        setPendingMarks((prev) => ({
          ...prev,
          [teacher.id]: mark,
        }));
        showFeedback({
          variant: 'info',
          title: `Alteração desfeita — ponto de Prof. ${teacher.name} restaurado.`,
        });
      },
    });
  };

  // Confirm and permanently lock all pending filled records (with 8s Undo safety window)
  const handleBatchLockAll = () => {
    if (!canManageAttendance) return;
    const newRecordsToSave: TeacherAttendanceRecord[] = [];
    const previousPendingSnapshot = { ...pendingMarks };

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
        ...(schoolId ? { schoolId } : {}),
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
    const savedIds = newRecordsToSave.map((r) => r.teacherId);
    setRecords(updated);
    setPendingMarks({});
    setConfirmModalOpen(false);
    const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
    showFeedback({
      variant: isOffline ? 'offline' : 'success',
      title: `${newRecordsToSave.length} registos docentes homologados`,
      description: isOffline
        ? 'Guardado na Caderneta Offline — subirá automaticamente assim que a rede voltar.'
        : 'Livro de Ponto protegido e sincronizado no SIGRE.',
      actionLabel: 'Desfazer',
      onAction: () => {
        const reverted = revertTeacherAttendanceRecords(savedIds, selectedDate);
        setRecords(reverted);
        setPendingMarks((prev) => {
          const next = { ...prev };
          savedIds.forEach((id) => {
            if (previousPendingSnapshot[id]) {
              next[id] = previousPendingSnapshot[id];
            }
          });
          return next;
        });
        showFeedback({
          variant: 'info',
          title: 'Alteração desfeita — lote do Livro de Ponto restaurado.',
        });
      },
    });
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
      {/* Top Breadcrumb & Title */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-6 pb-4 border-b border-[#E8E8ED]">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => setAbsenceReportModalOpen(true)}
            className="h-10 px-4 rounded-full bg-[#232529] hover:bg-[#111214] text-white text-xs font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer shadow-xs"
          >
            <FileText className="w-4 h-4" />
            Relatório de Faltas → DME
          </button>
        </div>

        {/* Date Selector */}
        <div ref={calendarContainerRef} className="relative w-full sm:w-auto">
          <div className="flex items-center gap-2 bg-white px-4 py-2 rounded-full shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] w-full sm:w-auto">
            <button
              type="button"
              onClick={() => setCalendarOpen((prev) => !prev)}
              className="w-full sm:w-auto flex items-center justify-between sm:justify-start gap-2 text-xs font-semibold text-[#383B42] hover:text-[#E05A4F] transition-colors cursor-pointer"
            >
              <span className="inline-flex items-center gap-2 min-w-0">
                <CalendarIcon className="w-4 h-4 text-[#E05A4F] shrink-0" />
                <span className="shrink-0">Data Lectiva:</span>
                <span className="text-[#232529] bg-[#F3F5F8] hover:bg-[#E8E8ED] px-3 py-1 rounded-full font-semibold transition-colors truncate">
                  {selectedDateObj.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' })}
                </span>
              </span>
              <ChevronDown className={`w-3.5 h-3.5 text-[#6E6E73] shrink-0 transition-transform duration-200 ${calendarOpen ? 'rotate-180' : ''}`} />
            </button>
          </div>

          {/* Popover with Single-Day Calendar matching the locked attendance sheet */}
          {calendarOpen && (
            <div className="absolute right-0 top-full mt-2 z-50 bg-white rounded-[24px] ring-1 ring-[#232529]/[0.06] shadow-[0_18px_48px_rgba(35,37,41,0.16)] p-4 w-[330px] sm:w-[350px] max-w-[calc(100vw-2rem)] select-none">
              <div className="flex items-center justify-between pb-2.5 mb-1.5 border-b border-[#E8E8ED]">
                <div className="flex items-center gap-1.5">
                  <CalendarIcon className="w-3.5 h-3.5 text-[#E05A4F]" />
                  <span className="text-xs font-bold text-[#232529]">Data Lectiva do Livro de Ponto</span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedDate(formatLocalDateYMD(new Date()));
                    setCalendarOpen(false);
                  }}
                  className="text-[11px] font-semibold text-[#232529] hover:text-[#E05A4F] transition-colors cursor-pointer px-2 py-0.5 rounded-full hover:bg-[#F3F5F8]"
                >
                  Hoje
                </button>
              </div>

              <div className="w-full flex justify-center">
                <CalendarPicker
                  mode="single"
                  locale={ptBR}
                  defaultMonth={selectedDateObj}
                  selected={selectedDateObj}
                  onSelect={(day) => {
                    if (day) {
                      setSelectedDate(formatLocalDateYMD(day));
                      setCalendarOpen(false);
                    }
                  }}
                  className="w-full p-0"
                  classNames={{
                    day_button:
                      "data-[selected-single=true]:rounded-full! data-[selected-single=true]:bg-[#E05A4F]! data-[selected-single=true]:text-white! hover:rounded-full",
                    today:
                      "rounded-full bg-[#F3F5F8] font-bold",
                  }}
                />
              </div>

              <div className="mt-2.5 pt-2.5 border-t border-[#E8E8ED] flex items-center justify-between gap-2">
                <div className="text-[11px] text-[#6E6E73] font-medium truncate">
                  <span>{selectedDateObj.toLocaleDateString('pt-BR')}</span>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedDate(formatLocalDateYMD(new Date()));
                      setCalendarOpen(false);
                    }}
                    className="px-3 py-1 text-[11px] font-semibold text-[#383B42] hover:text-[#232529] bg-[#F3F5F8] hover:bg-[#E8E8ED] rounded-full transition-colors cursor-pointer"
                  >
                    Hoje
                  </button>
                  <button
                    type="button"
                    onClick={() => setCalendarOpen(false)}
                    className="px-3.5 py-1 bg-[#E05A4F] hover:brightness-95 text-white rounded-full text-xs font-semibold transition-all cursor-pointer"
                  >
                    Fechar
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
            <XCircle className={`w-4 h-4 ${metrics.faltas > 0 ? 'text-[#E05A4F]' : 'text-[#6E6E73]'}`} />
          </div>
          <p className={`text-2xl font-bold tabular-nums ${metrics.faltas > 0 ? 'text-[#E05A4F]' : 'text-[#232529]'}`}>{metrics.faltas}</p>
        </div>

        <div className="bg-white p-5 rounded-[28px] shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04]">
          <div className="flex items-center justify-between mb-1">
            <span className="text-[11px] font-semibold text-[#6E6E73]">Pendentes</span>
            <Clock className="w-4 h-4 text-[#6E6E73]" />
          </div>
          <p className={`text-2xl font-bold tabular-nums ${metrics.pendentes > 0 ? 'text-[#E05A4F]' : 'text-[#232529]'}`}>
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
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-[#E05A4F] text-white">
                  <Lock className="w-3 h-3" />
                  <span>Livro Homologado</span>
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-[#F3F5F8] text-[#232529]">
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
            {canManageAttendance && !metrics.isDayFullyClosed && (
              <>
                <button
                  onClick={handleMarkAllPresent}
                  className="w-full sm:w-auto min-h-[40px] inline-flex items-center justify-center gap-1.5 text-xs font-semibold text-[#232529] bg-[#F3F5F8] hover:bg-[#E8E8ED] px-4 py-2 rounded-full transition-colors cursor-pointer"
                >
                  <CheckCheck className="w-4 h-4 text-[#6E6E73] shrink-0" />
                  <span>Marcar Pendentes Presentes</span>
                </button>
                <button
                  onClick={() => setConfirmModalOpen(true)}
                  disabled={Object.keys(pendingMarks).length === 0}
                  className={`w-full sm:w-auto min-h-[40px] inline-flex items-center justify-center gap-1.5 text-xs font-semibold px-5 py-2 rounded-full transition-all ${
                    Object.keys(pendingMarks).length > 0
                      ? 'bg-[#E05A4F] hover:brightness-95 text-white cursor-pointer active:scale-95'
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

        {!canManageAttendance && (
          <div className="mt-4">
            <CargoReadOnlyBanner
              cargoLabel={attendanceCargoLabel}
              sectionLabel="o livro de ponto docente"
            />
          </div>
        )}

        {/* Mobile Search + Quick Filter Chips (< 768px) */}
        <div className="md:hidden mt-4 pt-4 border-t border-[#E8E8ED] space-y-2.5">
          <div className="relative">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-[#5F6368]" />
            <input
              type="text"
              placeholder="Pesquisar professor, sala ou turma..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full min-h-[48px] pl-10 pr-4 rounded-[10px] border border-[#C4C7C5] bg-[#FFFFFF] text-[16px] text-[#1F1F1F] placeholder:text-[#5F6368] focus:outline-none focus:border-2 focus:border-[#E05A4F]"
            />
          </div>
          <MobileFilterChips
            activeId={statusFilter}
            onChange={(id) => setStatusFilter(id as 'all' | 'pending' | 'presente' | 'falta')}
            onOpenFilters={() => setIsMobileFilterSheetOpen(true)}
            activeFilterCount={shiftFilter !== 'all' ? 1 : 0}
            chips={[
              { id: 'all', label: 'Todos', count: metrics.total },
              { id: 'pending', label: 'Pendentes', count: metrics.pendentes },
              { id: 'presente', label: 'Presentes', count: metrics.presentes },
              { id: 'falta', label: 'Faltas', count: metrics.faltas },
            ]}
          />
        </div>

        {/* Search & Shift/Status Filters (Desktop >= 768px) */}
        <div className="hidden md:flex mt-4 pt-4 border-t border-[#E8E8ED] flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-[#6E6E73]" />
            <input
              type="text"
              placeholder="Pesquisar por professor, disciplina, sala ou turma..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full h-10 pl-10 pr-4 bg-[#F3F5F8] border-0 rounded-full text-xs font-medium text-[#232529] placeholder:text-[#6E6E73] focus:outline-none focus:ring-2 focus:ring-[#E05A4F]/25"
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
                    ? 'bg-[#E05A4F] text-white shadow-[0_4px_12px_-3px_rgba(224, 90, 79,0.3)]'
                    : 'bg-[#F3F5F8] text-[#383B42] hover:bg-[#E8E8ED]'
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
                    ? 'bg-[#E05A4F] text-white'
                    : 'bg-[#F3F5F8] text-[#383B42] hover:bg-[#E8E8ED]'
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

      {/* Mobile Native Attendance Cards (< 768px) */}
      <div className="md:hidden space-y-3 mb-6">
        {safeArray(filteredTeachers).length === 0 ? (
          <div className="rounded-[16px] bg-[#FFFFFF] border border-[#E1E3E8] p-8 text-center">
            <Briefcase className="w-9 h-9 text-[#E1E3E8] mx-auto mb-2" />
            <p className="text-[14px] font-semibold text-[#1F1F1F]">Nenhum professor encontrado</p>
            <p className="text-[13px] text-[#5F6368] mt-0.5">Tente alterar os termos de pesquisa ou filtros.</p>
          </div>
        ) : (
          safeArray(filteredTeachers).map(({ teacher, currentStatus, isLocked, observacao, recordedAt, recordedBy }) => {
            const isMarkedPresent = currentStatus === 'presente';
            const isMarkedFalta = currentStatus === 'falta';
            return (
              <article
                key={teacher?.id}
                className="rounded-[16px] bg-[#FFFFFF] border border-[#E1E3E8] p-4 space-y-3"
              >
                <div className="flex items-start justify-between gap-2.5">
                  <div className="min-w-0 flex-1">
                    <h4 className="text-[16px] font-semibold text-[#1F1F1F] leading-snug break-words">
                      {teacher?.name || 'Docente'}
                    </h4>
                  </div>
                  {isLocked ? (
                    <span
                      className={`shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold ${
                        isMarkedPresent
                          ? 'bg-[#E05A4F] text-white'
                          : 'bg-[#FDECEB] text-[#C94237]'
                      }`}
                    >
                      <Lock className="w-3 h-3" />
                      <span>{isMarkedPresent ? 'Presença' : 'Falta'}</span>
                    </span>
                  ) : isMarkedPresent ? (
                    <span className="shrink-0 inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-semibold bg-[#E05A4F] text-white">
                      Presente
                    </span>
                  ) : isMarkedFalta ? (
                    <span className="shrink-0 inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-semibold bg-[#FDECEB] text-[#C94237]">
                      Falta
                    </span>
                  ) : (
                    <span className="shrink-0 inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-semibold bg-[#F3F5F8] text-[#5F6368]">
                      Pendente
                    </span>
                  )}
                </div>

                <div className="space-y-1 text-[13px] text-[#5F6368] leading-snug">
                  <p className="font-medium text-[#1F1F1F]/80 truncate">
                    {teacher?.subject || 'Disciplina'}, Turma {teacher?.turma || '—'}
                  </p>
                  <p className="truncate">
                    Turno {teacher?.shift || 'Manhã'}, {teacher?.gradeClass || '—'}, {teacher?.room || '—'}
                  </p>
                  {observacao && <p className="text-[#1F1F1F] truncate">Obs: {observacao}</p>}
                  {isLocked && (
                    <p className="text-[11px] font-mono text-[#5F6368] truncate">
                      {recordedAt
                        ? `Selado às ${new Date(recordedAt).toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' })}, ${recordedBy || 'Direcção'}`
                        : 'Registo definitivo'}
                    </p>
                  )}
                </div>

                {!isLocked && !canManageAttendance && (
                  <div className="pt-2 border-t border-[#E1E3E8]/70">
                    <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#F5F5F7] text-[#6E6E73] text-xs font-medium">
                      <Clock className="w-3.5 h-3.5" />
                      <span>Aguardando registo</span>
                    </span>
                  </div>
                )}

                {!isLocked && canManageAttendance && (
                  <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#E1E3E8]/70">
                    <button
                      type="button"
                      onClick={() => handleSelectStatus(teacher.id, 'presente')}
                      className={`flex-1 min-h-[44px] px-3 rounded-[12px] text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                        isMarkedPresent
                          ? 'bg-[#E05A4F] text-white'
                          : 'bg-[#F3F5F8] text-[#1F1F1F]'
                      }`}
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      <span>Presente</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSelectStatus(teacher.id, 'falta')}
                      className={`flex-1 min-h-[44px] px-3 rounded-[12px] text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                        isMarkedFalta
                          ? 'bg-[#E05A4F] text-white'
                          : 'bg-[#F3F5F8] text-[#1F1F1F]'
                      }`}
                    >
                      <XCircle className="w-4 h-4" />
                      <span>Falta</span>
                    </button>
                    {isMarkedFalta && (
                      <button
                        type="button"
                        onClick={() => {
                          setJustificationModalTeacher(teacher);
                          setTempObservation(observacao || '');
                        }}
                        className="min-h-[44px] px-3 rounded-[12px] bg-[#F3F5F8] text-[13px] font-semibold text-[#1F1F1F] cursor-pointer"
                      >
                        {observacao ? 'Motivo' : '+ Motivo'}
                      </button>
                    )}
                    {(isMarkedPresent || isMarkedFalta) && (
                      <button
                        type="button"
                        onClick={() => handleLockSingleRecord(teacher)}
                        className="min-h-[44px] px-3.5 rounded-[12px] bg-[#FDECEB] text-[#C94237] text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <Lock className="w-3.5 h-3.5" />
                        <span>Homologar</span>
                      </button>
                    )}
                  </div>
                )}
              </article>
            );
          })
        )}
      </div>

      {/* Teacher Attendance List (Desktop >= 768px) */}
      <div className="hidden md:block bg-white rounded-[28px] shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] overflow-hidden mb-6">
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
                  className="p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-4 transition-colors bg-white hover:bg-[#F8F9FA]"
                >
                  {/* Teacher Info */}
                  <div className="flex items-center gap-3.5 min-w-0">
                    <div className="relative">
                      <div className="w-11 h-11 rounded-full bg-[#E05A4F] text-white flex items-center justify-center font-bold text-sm shrink-0">
                        {teacher.name.charAt(0)}
                      </div>
                      {isLocked && (
                        <div
                          className="absolute -bottom-1 -right-1 w-4.5 h-4.5 rounded-full bg-[#F3F5F8] text-[#232529] flex items-center justify-center"
                          title="Ponto homologado e trancado pela Direcção"
                        >
                          <Lock className="w-2.5 h-2.5 text-[#E05A4F]" />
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
                        <p className="text-[11px] text-[#232529] bg-[#F3F5F8] px-2.5 py-0.5 rounded-full mt-1 inline-block">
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
                            <span className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-full bg-[#E05A4F] text-white">
                              <CheckCircle2 className="w-4 h-4 text-white" />
                              <span>PRESENÇA</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-full bg-[#E05A4F]/10 text-[#E05A4F]">
                              <XCircle className="w-4 h-4 text-[#E05A4F]" />
                              <span>FALTA</span>
                            </span>
                          )}

                          <div
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[#F3F5F8] text-[#383B42] text-xs font-semibold cursor-not-allowed select-none"
                            title="Ponto trancado e auditado pela direcção."
                          >
                            <Lock className="w-3.5 h-3.5 text-[#6E6E73]" />
                            <span>Homologado</span>
                          </div>
                        </div>

                        <span className="text-[11px] text-[#6E6E73] font-mono">
                          {recordedAt
                            ? `Selado às ${new Date(recordedAt).toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' })}, ${recordedBy || 'Direcção'}`
                            : 'Registo definitivo'}
                        </span>
                      </div>
                    ) : !canManageAttendance ? (
                      <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#F5F5F7] text-[#6E6E73] text-xs font-medium">
                        <Clock className="w-3.5 h-3.5" />
                        <span>Aguardando registo</span>
                      </span>
                    ) : (
                      /* UNLOCKED STATE: PENDING SELECTION AND HOMOLOGATION */
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          onClick={() => handleSelectStatus(teacher.id, 'presente')}
                          className={`min-h-[38px] px-3.5 py-1.5 rounded-full text-xs font-semibold transition-all cursor-pointer flex items-center gap-1.5 ${
                            isMarkedPresent
                              ? 'bg-[#E05A4F] text-white'
                              : 'bg-[#F3F5F8] text-[#232529] hover:bg-[#E8E8ED]'
                          }`}
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Presente</span>
                        </button>

                        <button
                          onClick={() => handleSelectStatus(teacher.id, 'falta')}
                          className={`min-h-[38px] px-3.5 py-1.5 rounded-full text-xs font-semibold transition-all cursor-pointer flex items-center gap-1.5 ${
                            isMarkedFalta
                              ? 'bg-[#E05A4F] text-white'
                              : 'bg-[#F3F5F8] text-[#383B42] hover:bg-[#E8E8ED]'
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
                            className="min-h-[38px] px-3 py-1.5 rounded-full text-xs font-semibold bg-[#F3F5F8] hover:bg-[#E8E8ED] text-[#232529] transition-all cursor-pointer flex items-center gap-1"
                            title="Homologar este registo definitivamente e trancar"
                          >
                            <Lock className="w-3 h-3 text-[#E05A4F]" />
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
              className="h-10 px-5 rounded-full bg-[#F3F5F8] text-[#232529] text-[13px] font-semibold hover:bg-[#E8E8ED] transition-colors cursor-pointer"
            >
              Voltar e Revisar
            </button>
            <button
              type="button"
              onClick={handleBatchLockAll}
              className="h-10 px-5 rounded-full bg-[#E05A4F] hover:brightness-95 text-white text-[13px] font-semibold transition-all cursor-pointer inline-flex items-center gap-1.5"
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

          <div className="p-3.5 rounded-[20px] bg-[#F8F9FA] ring-1 ring-[#232529]/[0.04] text-left">
            <p className="text-xs font-bold text-[#E05A4F] flex items-center gap-1.5">
              <AlertTriangle className="w-4 h-4 text-[#E05A4F] shrink-0" />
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
              className="h-10 px-5 rounded-full bg-[#F3F5F8] text-[#232529] text-[13px] font-semibold hover:bg-[#E8E8ED] transition-colors cursor-pointer"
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
              className="h-10 px-5 rounded-full bg-[#E05A4F] hover:brightness-95 text-white text-[13px] font-semibold transition-all cursor-pointer"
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
          className="w-full rounded-[14px] bg-[#F3F5F8] border-0 text-xs text-[#232529] placeholder:text-[#6E6E73] p-3.5 focus-visible:ring-2 focus-visible:ring-[#E05A4F]/25 resize-none"
        />
      </ModalShell>

      {/* Mobile Shift Filter Sheet (< 768px) */}
      <NativeBottomSheet
        isOpen={isMobileFilterSheetOpen}
        onClose={() => setIsMobileFilterSheetOpen(false)}
        title="Filtrar por Turno"
      >
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-2">
            {(['all', 'Manhã', 'Tarde', 'Noite'] as const).map((shift) => (
              <button
                key={shift}
                type="button"
                onClick={() => {
                  setShiftFilter(shift);
                  setIsMobileFilterSheetOpen(false);
                }}
                className={`min-h-[44px] px-3 rounded-[12px] text-[13px] font-semibold border cursor-pointer ${
                  shiftFilter === shift
                    ? 'bg-[#FDECEB] border-[#E05A4F] text-[#C94237]'
                    : 'bg-[#FFFFFF] border-[#E1E3E8] text-[#1F1F1F]'
                }`}
              >
                {shift === 'all' ? 'Todos os Turnos' : `Turno ${shift}`}
              </button>
            ))}
          </div>
        </div>
      </NativeBottomSheet>

      <AbsenceReportDirectorModal
        isOpen={absenceReportModalOpen}
        onClose={() => setAbsenceReportModalOpen(false)}
        schoolId={schoolId}
        schoolName={schoolName}
        directorName={directorName}
        currentUser={currentUser}
        teachers={teachers}
        canManageAttendance={canManageAttendance}
        onToast={showToast}
      />
    </div>
  );
};
