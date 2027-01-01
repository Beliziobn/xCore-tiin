import React, { useState, useMemo, useEffect } from 'react';
import { Calendar, Search, CheckCircle2, XCircle, Lock, ArrowLeft, AlertTriangle, Users, ShieldCheck, CheckCheck, Clock } from 'lucide-react';
import { StudentProfile } from '../../data/teacherData';
import { Textarea } from '@/components/ui/textarea';
import {
  StudentAttendanceRecord,
  STUDENT_ATTENDANCE_STORAGE_KEY,
  formatLocalDateYMD,
  getStoredStudentAttendance,
  saveStudentAttendanceRecord,
  saveBatchStudentAttendance,
  revertStudentAttendanceRecords,
} from '../../utils/attendanceStorage';
import { SigreDatePicker } from '../ui/SigreDatePicker';
import { ModalShell } from '../ui/SigrePrimitives';
import { SigreIcon } from '../ui/SigreIcon';
import { useSaveFeedback } from '../ui/SaveFeedbackProvider';

interface TeacherAttendancePageProps {
  onBackToClass: () => void;
  onNavigateToStudent?: (studentId: string) => void;
  students: StudentProfile[];
  teacherName?: string;
  turmaName?: string;
  schoolName?: string;
  schoolId?: string;
}

export const TeacherAttendancePage: React.FC<TeacherAttendancePageProps> = ({
  onBackToClass,
  onNavigateToStudent,
  students,
  teacherName = 'Professor(a)',
  turmaName = 'Turma Atribuída',
  schoolName,
  schoolId,
}) => {
  const [selectedDate, setSelectedDate] = useState<string>(() => formatLocalDateYMD());
  const [records, setRecords] = useState<StudentAttendanceRecord[]>(() => getStoredStudentAttendance());
  const [pendingMarks, setPendingMarks] = useState<Record<string, { status: 'presente' | 'falta'; observacao?: string }>>({});
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'presente' | 'falta'>('all');
  const [confirmModalOpen, setConfirmModalOpen] = useState(false);
  const [justificationModalStudent, setJustificationModalStudent] = useState<StudentProfile | null>(null);
  const [tempObservation, setTempObservation] = useState('');
  const { showFeedback, showToast } = useSaveFeedback();

  // Sync records from localStorage & live cloud hydration events
  useEffect(() => {
    const refresh = () => setRecords(getStoredStudentAttendance());
    refresh();
    const onStorage = (e: StorageEvent) => {
      if (!e.key || e.key === STUDENT_ATTENDANCE_STORAGE_KEY) refresh();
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

  // Clear uncommitted temporary marks when switching date so Day A marks never leak into Day B
  useEffect(() => {
    setPendingMarks({});
  }, [selectedDate]);

  // Map of locked records for selected date
  const lockedRecordsMap = useMemo(() => {
    const map = new Map<string, StudentAttendanceRecord>();
    records
      .filter((r) => r.date === selectedDate)
      .forEach((r) => map.set(r.studentId, r));
    return map;
  }, [records, selectedDate]);

  // Combined status of each student for selected date
  const studentsWithStatus = useMemo(() => {
    return students.map((student) => {
      const locked = lockedRecordsMap.get(student.id);
      const pending = pendingMarks[student.id];

      const currentStatus = locked ? locked.status : pending ? pending.status : null;
      const isLocked = Boolean(locked?.isLocked);
      const observacao = locked?.observacao || pending?.observacao;
      const recordedAt = locked?.recordedAt;
      const recordedBy = locked?.recordedBy;

      return {
        student,
        currentStatus,
        isLocked,
        observacao,
        recordedAt,
        recordedBy,
      };
    });
  }, [students, lockedRecordsMap, pendingMarks]);

  // Filtered students
  const filteredStudents = useMemo(() => {
    return studentsWithStatus.filter(({ student, currentStatus, isLocked }) => {
      const matchesSearch =
        student.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        String(student.numeroChamada).includes(searchQuery) ||
        student.encarregado.toLowerCase().includes(searchQuery.toLowerCase());

      let matchesFilter = true;
      if (statusFilter === 'pending') {
        matchesFilter = !isLocked && !currentStatus;
      } else if (statusFilter === 'presente') {
        matchesFilter = currentStatus === 'presente';
      } else if (statusFilter === 'falta') {
        matchesFilter = currentStatus === 'falta';
      }

      return matchesSearch && matchesFilter;
    });
  }, [studentsWithStatus, searchQuery, statusFilter]);

  // Metrics for selected date
  const metrics = useMemo(() => {
    const total = students.length;
    let presentes = 0;
    let faltas = 0;
    let pendentes = 0;

    studentsWithStatus.forEach(({ currentStatus }) => {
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
  }, [students, studentsWithStatus]);

  // Handle temporary mark (only if NOT locked)
  const handleSelectStatus = (studentId: string, status: 'presente' | 'falta') => {
    const locked = lockedRecordsMap.get(studentId);
    if (locked?.isLocked) {
      showToast('Este registo já foi homologado e não pode ser alterado.');
      return;
    }

    const previousMark = pendingMarks[studentId];
    const student = students.find((s) => s.id === studentId);

    setPendingMarks((prev) => ({
      ...prev,
      [studentId]: {
        status,
        observacao: prev[studentId]?.observacao,
      },
    }));

    if (status === 'falta' || (previousMark && previousMark.status !== status)) {
      const studentLabel = student?.name || 'Aluno';
      showFeedback({
        variant: status === 'falta' ? 'warning' : 'info',
        title:
          status === 'falta'
            ? `Falta marcada para ${studentLabel}`
            : `Presença actualizada para ${studentLabel}`,
        description: 'Alteração em rascunho na chamada diária — pode reverter com 1 clique.',
        actionLabel: 'Desfazer',
        onAction: () => {
          setPendingMarks((prev) => {
            const copy = { ...prev };
            if (previousMark) {
              copy[studentId] = previousMark;
            } else {
              delete copy[studentId];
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

  // Mark all unrecorded students as Presente
  const handleMarkAllPresent = () => {
    const affectedIds: string[] = [];
    const previousByAffectedId: Record<string, { status: 'presente' | 'falta'; observacao?: string } | undefined> = {};
    const newPending = { ...pendingMarks };
    students.forEach((s) => {
      if (!lockedRecordsMap.has(s.id)) {
        affectedIds.push(s.id);
        previousByAffectedId[s.id] = pendingMarks[s.id];
        newPending[s.id] = { status: 'presente' };
      }
    });
    setPendingMarks(newPending);
    showFeedback({
      variant: 'info',
      title: 'Alunos pendentes marcados como Presente',
      description: 'Revise a lista antes de selar a chamada diária.',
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

  // Confirm and permanently lock a single student record (with 8s Undo safety window)
  const handleLockSingleRecord = (student: StudentProfile) => {
    const mark = pendingMarks[student.id];
    if (!mark) {
      showToast('Selecione Presente ou Falta antes de gravar.');
      return;
    }

    const newRecord: StudentAttendanceRecord = {
      id: `att-stu-${student.id}-${selectedDate}`,
      studentId: student.id,
      studentName: student.name,
      turma: turmaName,
      ...(schoolId ? { schoolId } : {}),
      ...(schoolName ? { schoolName } : {}),
      date: selectedDate,
      status: mark.status,
      observacao: mark.observacao,
      recordedAt: new Date().toISOString(),
      recordedBy: `Prof. ${teacherName}`,
      isLocked: true,
    };

    const updated = saveStudentAttendanceRecord(newRecord);
    setRecords(updated);
    setPendingMarks((prev) => {
      const copy = { ...prev };
      delete copy[student.id];
      return copy;
    });

    const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
    showFeedback({
      variant: isOffline ? 'offline' : 'success',
      title:
        mark.status === 'falta'
          ? `Falta registada para ${student.name}`
          : `Presença registada para ${student.name}`,
      description: isOffline
        ? 'Guardado na Caderneta Offline — será sincronizado assim que a rede voltar.'
        : 'Registo protegido na chamada diária da turma.',
      actionLabel: 'Desfazer',
      onAction: () => {
        const reverted = revertStudentAttendanceRecords([student.id], selectedDate);
        setRecords(reverted);
        setPendingMarks((prev) => ({
          ...prev,
          [student.id]: mark,
        }));
        showFeedback({
          variant: 'info',
          title: `Alteração desfeita — chamada de ${student.name} restaurada.`,
        });
      },
    });
  };

  // Confirm and permanently lock all pending filled records (with 8s Undo safety window)
  const handleBatchLockAll = () => {
    const newRecordsToSave: StudentAttendanceRecord[] = [];
    const previousPendingSnapshot = { ...pendingMarks };

    Object.entries(pendingMarks).forEach(([studentId, markVal]) => {
      const mark = markVal as { status: 'presente' | 'falta'; observacao?: string };
      if (!mark) return;
      if (lockedRecordsMap.has(studentId)) return;
      const student = students.find((s) => s.id === studentId);
      if (!student) return;

      newRecordsToSave.push({
        id: `att-stu-${student.id}-${selectedDate}`,
        studentId: student.id,
        studentName: student.name,
        turma: turmaName,
        ...(schoolId ? { schoolId } : {}),
        ...(schoolName ? { schoolName } : {}),
        date: selectedDate,
        status: mark.status,
        observacao: mark.observacao,
        recordedAt: new Date().toISOString(),
        recordedBy: `Prof. ${teacherName}`,
        isLocked: true,
      });
    });

    if (newRecordsToSave.length === 0) {
      showToast('Nenhum novo aluno marcado para gravação.');
      setConfirmModalOpen(false);
      return;
    }

    const updated = saveBatchStudentAttendance(newRecordsToSave);
    const savedIds = newRecordsToSave.map((r) => r.studentId);
    setRecords(updated);
    setPendingMarks({});
    setConfirmModalOpen(false);
    const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
    showFeedback({
      variant: isOffline ? 'offline' : 'success',
      title: `${newRecordsToSave.length} registos de chamada selados`,
      description: isOffline
        ? 'Guardado na Caderneta Offline — subirá automaticamente assim que a rede voltar.'
        : 'Chamada diária protegida e registada no SIGRE.',
      actionLabel: 'Desfazer',
      onAction: () => {
        const reverted = revertStudentAttendanceRecords(savedIds, selectedDate);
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
          title: 'Alteração desfeita — lote de chamada restaurado.',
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
    <div id="teacher-attendance-page" className="attendance-page w-full min-h-screen bg-[var(--sigre-bg)] pb-24 md:pb-20 font-sans">
      <div className="attendance-content w-full max-w-[1180px] mx-auto px-3.5 sm:px-6 pt-5 sm:pt-8 pb-16 relative">
        {/* Page Context Bar: Voltar à Turma, Título, Docente e Data alinhada */}
        <div className="page-context flex flex-col sm:flex-row sm:items-center justify-between gap-3.5 sm:gap-4 mb-5 pb-1">
          <div className="flex flex-wrap sm:flex-nowrap items-start sm:items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={onBackToClass}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#383B42] hover:text-[#E05A4F] bg-white hover:bg-[#F8F9FA] ring-1 ring-[#E8E8ED] px-4 py-2.5 min-h-[40px] rounded-full transition-all shadow-2xs cursor-pointer shrink-0"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Turma</span>
            </button>
            <div className="min-w-0">
              <h1 className="text-lg sm:text-xl font-bold text-[#232529] tracking-tight flex items-center gap-2 break-words">
                <span>Chamada Diária</span>
              </h1>
              <p className="text-xs text-[#6E6E73] font-medium mt-0.5 break-words">
                {turmaName}, Docente: <strong className="text-[#383B42]">Prof. {teacherName}</strong>
              </p>
            </div>
          </div>

          {/* Date Selector aligned to the right */}
          <div className="flex items-center gap-2 w-full sm:w-auto sm:min-w-[200px]">
            <span className="text-xs font-semibold text-[#383B42] whitespace-nowrap">Data Lectiva:</span>
            <SigreDatePicker
              value={selectedDate}
              onChange={(val) => setSelectedDate(val)}
              aria-label="Data Lectiva"
            />
          </div>
        </div>

        {/* 4 Summary Cards */}
        <div className="summary-grid grid grid-cols-2 lg:grid-cols-4 gap-3.5 sm:gap-4 mb-5">
          {/* Total Card */}
          <div className="summary-card min-h-[112px] p-4 rounded-[20px] bg-white ring-1 ring-[#232529]/[0.04] shadow-[var(--shadow-soft-card)] flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-[#6E6E73]">Total de Alunos</span>
              <Users className="w-4 h-4 text-[#6E6E73]" />
            </div>
            <div className="my-0.5">
              <p className="text-2xl sm:text-3xl font-bold text-[#232529] leading-none tabular-nums">{metrics.total}</p>
              <span className="text-[11px] text-[#6E6E73] font-medium">Matriculados na turma</span>
            </div>
          </div>

          {/* Presentes Card */}
          <div className="summary-card min-h-[112px] p-4 rounded-[20px] bg-white ring-1 ring-[#232529]/[0.04] shadow-[var(--shadow-soft-card)] flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-[#232529]">Presentes</span>
              <CheckCircle2 className="w-4 h-4 text-[#232529]" />
            </div>
            <div className="my-0.5">
              <p className="text-2xl sm:text-3xl font-bold text-[#232529] leading-none tabular-nums">{metrics.presentes}</p>
              <span className="text-[11px] text-[#232529] font-semibold tabular-nums">
                {metrics.total > 0 ? Math.round((metrics.presentes / metrics.total) * 100) : 0}% da turma
              </span>
            </div>
            <div className="w-full bg-[#F3F5F8] rounded-full h-1.5 overflow-hidden">
              <div
                className="bg-[#232529] h-1.5 rounded-full transition-all duration-300"
                style={{ width: `${metrics.total > 0 ? Math.round((metrics.presentes / metrics.total) * 100) : 0}%` }}
              />
            </div>
          </div>

          {/* Faltas Card */}
          <div className="summary-card min-h-[112px] p-4 rounded-[20px] bg-white ring-1 ring-[#232529]/[0.04] shadow-[var(--shadow-soft-card)] flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-[#E05A4F]">Faltas</span>
              <XCircle className="w-4 h-4 text-[#E05A4F]" />
            </div>
            <div className="my-0.5">
              <p className={`text-2xl sm:text-3xl font-bold leading-none tabular-nums ${metrics.faltas > 0 ? 'text-[#E05A4F]' : 'text-[#232529]'}`}>{metrics.faltas}</p>
              <span className={`text-[11px] font-semibold tabular-nums ${metrics.faltas > 0 ? 'text-[#E05A4F]' : 'text-[#6E6E73]'}`}>
                {metrics.total > 0 ? Math.round((metrics.faltas / metrics.total) * 100) : 0}% ausências
              </span>
            </div>
            <div className="w-full bg-[#F3F5F8] rounded-full h-1.5 overflow-hidden">
              <div
                className="bg-[#E05A4F] h-1.5 rounded-full transition-all duration-300"
                style={{ width: `${metrics.total > 0 ? Math.round((metrics.faltas / metrics.total) * 100) : 0}%` }}
              />
            </div>
          </div>

          {/* Pendentes Card */}
          <div className="summary-card min-h-[112px] p-4 rounded-[20px] bg-white ring-1 ring-[#232529]/[0.04] shadow-[var(--shadow-soft-card)] flex flex-col justify-between min-w-0">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold text-[#232529] truncate">Pendentes</span>
              <Clock className={`w-4 h-4 shrink-0 ${metrics.pendentes > 0 ? 'text-[#E05A4F]' : 'text-[#6E6E73]'}`} />
            </div>
            <div className="my-0.5">
              <p className={`text-2xl sm:text-3xl font-bold leading-none tabular-nums ${metrics.pendentes > 0 ? 'text-[#E05A4F]' : 'text-[#232529]'}`}>{metrics.pendentes}</p>
            </div>
            <div className="w-full bg-[#F3F5F8] rounded-full h-1.5 overflow-hidden">
              <div
                className="bg-[#E05A4F] h-1.5 rounded-full transition-all duration-300"
                style={{ width: `${metrics.total > 0 ? Math.round((metrics.pendentes / metrics.total) * 100) : 0}%` }}
              />
            </div>
          </div>
        </div>

        {/* Attendance Panel */}
        <div className="attendance-panel overflow-hidden rounded-[28px] bg-white ring-1 ring-[#232529]/[0.04] shadow-[var(--shadow-soft-card)]">
          {/* Attendance Toolbar */}
          <div className="attendance-toolbar p-4 sm:p-6 border-b border-[#E8E8ED]">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-bold text-[#232529] capitalize">
                  {formattedDateFriendly}
                </span>
                {metrics.isDayFullyClosed ? (
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-3 py-1 rounded-full bg-[#F3F5F8] text-[#232529]">
                    <Lock className="w-3 h-3" />
                    <span>Diário Selado</span>
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-3 py-1 rounded-full bg-[#F3F5F8] text-[#383B42]">
                    <Clock className="w-3 h-3" />
                    <span>Em Preenchimento</span>
                  </span>
                )}
              </div>

              {/* Quick Action Buttons */}
              <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2.5 w-full lg:w-auto">
                {!metrics.isDayFullyClosed && (
                  <>
                    <button
                      type="button"
                      onClick={handleMarkAllPresent}
                      className="inline-flex items-center justify-center gap-1.5 text-xs font-semibold text-[#232529] bg-[#F3F5F8] hover:bg-[#E8E8ED] px-4 py-2.5 min-h-[40px] rounded-full transition-all cursor-pointer"
                    >
                      <CheckCheck className="w-4 h-4 text-[#383B42] shrink-0" />
                      <span>Todos presentes</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmModalOpen(true)}
                      disabled={Object.keys(pendingMarks).length === 0}
                      className={`inline-flex items-center justify-center gap-1.5 text-xs font-semibold px-5 py-2.5 min-h-[40px] rounded-full transition-all ${
                        Object.keys(pendingMarks).length > 0
                          ? 'bg-[#E05A4F] hover:brightness-95 text-white cursor-pointer shadow-[0_4px_14px_rgba(224, 90, 79,0.22)]'
                          : 'bg-[#F3F5F8] text-[#6E6E73] cursor-not-allowed'
                      }`}
                    >
                      <Lock className="w-3.5 h-3.5 shrink-0" />
                      <span>Gravar chamada ({Object.keys(pendingMarks).length})</span>
                    </button>
                  </>
                )}
              </div>
            </div>

            {/* Search & Status Filters */}
            <div className="mt-4 pt-4 border-t border-[#E8E8ED] flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
              <div className="relative flex-1 max-w-md">
                <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-[#6E6E73] pointer-events-none" />
                <input
                  type="text"
                  placeholder="Pesquisar por aluno, número ou encarregado..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full h-10 pl-10 pr-4 bg-[#F3F5F8] border-0 rounded-full text-xs font-medium text-[#232529] placeholder:text-[#6E6E73] focus:outline-none focus:ring-2 focus:ring-[#E05A4F]/25"
                />
              </div>

              <div className="inline-flex items-center gap-1 p-1 rounded-full bg-[#F3F5F8] overflow-x-auto text-xs font-semibold tabular-nums">
                <button
                  type="button"
                  onClick={() => setStatusFilter('all')}
                  className={`px-3.5 py-1.5 rounded-full transition-colors cursor-pointer whitespace-nowrap ${
                    statusFilter === 'all'
                      ? 'bg-white text-[#232529] shadow-2xs'
                      : 'text-[#6E6E73] hover:text-[#232529]'
                  }`}
                >
                  Todos ({students.length})
                </button>
                <button
                  type="button"
                  onClick={() => setStatusFilter('pending')}
                  className={`px-3.5 py-1.5 rounded-full transition-colors cursor-pointer whitespace-nowrap ${
                    statusFilter === 'pending'
                      ? 'bg-white text-[#232529] shadow-2xs'
                      : 'text-[#6E6E73] hover:text-[#232529]'
                  }`}
                >
                  Pendentes ({metrics.pendentes})
                </button>
                <button
                  type="button"
                  onClick={() => setStatusFilter('presente')}
                  className={`px-3.5 py-1.5 rounded-full transition-colors cursor-pointer whitespace-nowrap ${
                    statusFilter === 'presente'
                      ? 'bg-white text-[#232529] shadow-2xs'
                      : 'text-[#6E6E73] hover:text-[#232529]'
                  }`}
                >
                  Presentes ({metrics.presentes})
                </button>
                <button
                  type="button"
                  onClick={() => setStatusFilter('falta')}
                  className={`px-3.5 py-1.5 rounded-full transition-colors cursor-pointer whitespace-nowrap ${
                    statusFilter === 'falta'
                      ? 'bg-white text-[#E05A4F] shadow-2xs'
                      : 'text-[#6E6E73] hover:text-[#232529]'
                  }`}
                >
                  Faltas ({metrics.faltas})
                </button>
              </div>
            </div>
          </div>

          {/* Student List */}
          <div className="divide-y divide-[#E8E8ED]">
            {filteredStudents.length === 0 ? (
              <div className="p-12 text-center">
                <Users className="w-10 h-10 text-[#6E6E73] mx-auto mb-2" />
                <p className="text-sm font-bold text-[#232529]">Nenhum aluno encontrado</p>
                <p className="text-xs text-[#6E6E73] mt-0.5">Tente ajustar a pesquisa ou os filtros de estado.</p>
              </div>
            ) : (
              filteredStudents.map(({ student, currentStatus, isLocked, observacao, recordedAt, recordedBy }) => {
                const isMarkedPresent = currentStatus === 'presente';
                const isMarkedFalta = currentStatus === 'falta';

                return (
                  <div
                    key={student.id}
                    className="student-row flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-6 min-h-[78px] px-4 sm:px-6 py-3.5 transition-colors bg-white hover:bg-[#F8F9FA]"
                  >
                    {/* Student Identity */}
                    <div className="student-main flex items-center gap-3.5 min-w-0">
                      <span className="text-xs font-mono font-bold text-[#6E6E73] w-5 text-center shrink-0">
                        {String(student.numeroChamada).padStart(2, '0')}
                      </span>

                      <div className="student-avatar w-[42px] h-[42px] shrink-0 rounded-full flex items-center justify-center font-bold text-sm bg-[#E05A4F] text-white relative overflow-hidden">
                        {student.foto ? (
                          <img
                            src={student.foto}
                            alt={student.name}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <span>{student.name.charAt(0)}</span>
                        )}
                        {isLocked && (
                          <div
                            className="absolute -bottom-0.5 -right-0.5 w-4 h-4 rounded-full bg-[#F3F5F8] text-[#232529] flex items-center justify-center shadow-xs"
                            title="Registo trancado permanentemente"
                          >
                            <Lock className="w-2.5 h-2.5 text-[#383B42]" />
                          </div>
                        )}
                      </div>

                      <div className="student-info min-w-0">
                        <div className="student-name-line flex items-center flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() => onNavigateToStudent && onNavigateToStudent(student.id)}
                            className="font-bold text-sm text-[#232529] hover:text-[#E05A4F] transition-colors truncate text-left cursor-pointer"
                          >
                            {student.name}
                          </button>
                          <span className="text-xs text-[#6E6E73]">
                            {student.genero === 'F' ? 'Feminino' : 'Masculino'} ·{' '}
                            <span className="text-[#232529] font-medium">
                              {student.temDocumentos ? 'Doc OK' : 'Sem Doc'}
                            </span>
                          </span>
                        </div>

                        <div className="student-meta text-xs text-[#6E6E73] truncate mt-1">
                          Encarregado: {student.encarregado}, Tel: {student.telefone}
                        </div>

                        {observacao && (
                          <p className="text-[11px] text-[#383B42] bg-[#F8F9FA] px-2.5 py-0.5 rounded-full ring-1 ring-[#E8E8ED] mt-1 inline-block">
                            Obs: {observacao}
                          </p>
                        )}
                      </div>
                    </div>

                    {/* Attendance Controls */}
                    <div className="attendance-actions flex flex-wrap items-center gap-2 shrink-0 w-full sm:w-auto self-start sm:self-center">
                      {isLocked ? (
                        <div className="flex flex-col items-start sm:items-end gap-1 w-full sm:w-auto">
                          <div className="flex flex-wrap items-center gap-2">
                            {isMarkedPresent ? (
                              <span className="inline-flex items-center gap-1.5 text-xs font-semibold px-3.5 py-1.5 rounded-full bg-[#F3F5F8] text-[#232529]">
                                <CheckCircle2 className="w-3.5 h-3.5 text-[#232529]" />
                                <span>Presença confirmada</span>
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1.5 text-xs font-semibold px-3.5 py-1.5 rounded-full bg-[#E05A4F]/12 text-[#E05A4F]">
                                <XCircle className="w-3.5 h-3.5 text-[#E05A4F]" />
                                <span>Falta registada</span>
                              </span>
                            )}

                            <div
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[#F8F9FA] text-[#6E6E73] text-xs font-semibold ring-1 ring-[#E8E8ED] cursor-not-allowed select-none"
                              title="Campo selado no diário de classe. Não pode ser alterado."
                            >
                              <Lock className="w-3 h-3 text-[#6E6E73]" />
                              <span>Trancado</span>
                            </div>
                          </div>

                          <span className="text-[11px] text-[#6E6E73] font-mono">
                            {recordedAt
                              ? `Selado às ${new Date(recordedAt).toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' })}, ${recordedBy || 'Docente'}`
                              : 'Registo definitivo'}
                          </span>
                        </div>
                      ) : (
                        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
                          <button
                            type="button"
                            onClick={() => handleSelectStatus(student.id, 'presente')}
                            className={`attendance-button flex-1 sm:flex-initial min-w-[96px] min-h-[38px] px-4 rounded-full text-xs font-semibold transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                              isMarkedPresent
                                ? 'bg-[#232529] text-white'
                                : 'bg-[#F3F5F8] text-[#383B42] hover:bg-[#E8E8ED] hover:text-[#232529]'
                            }`}
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>Presente</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => handleSelectStatus(student.id, 'falta')}
                            className={`attendance-button flex-1 sm:flex-initial min-w-[96px] min-h-[38px] px-4 rounded-full text-xs font-semibold transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                              isMarkedFalta
                                ? 'bg-[#E05A4F] text-white'
                                : 'bg-[#F3F5F8] text-[#383B42] hover:bg-[#E05A4F]/12 hover:text-[#E05A4F]'
                            }`}
                          >
                            <XCircle className="w-3.5 h-3.5" />
                            <span>Falta</span>
                          </button>

                          {isMarkedFalta && (
                            <button
                              type="button"
                              onClick={() => {
                                setJustificationModalStudent(student);
                                setTempObservation(observacao || '');
                              }}
                              className="text-[11px] font-semibold text-[#383B42] hover:text-[#E05A4F] px-2 py-1.5 cursor-pointer"
                            >
                              {observacao ? 'Editar Nota' : '+ Justificação'}
                            </button>
                          )}

                          {(isMarkedPresent || isMarkedFalta) && (
                            <button
                              type="button"
                              onClick={() => handleLockSingleRecord(student)}
                              className="px-4 py-2 min-h-[38px] rounded-full text-xs font-semibold bg-[#E05A4F] hover:brightness-95 text-white transition-all cursor-pointer flex items-center gap-1.5"
                              title="Gravar este registo definitivamente e trancar"
                            >
                              <Lock className="w-3 h-3 text-white" />
                              <span>Gravar</span>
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
      </div>

      {/* Confirmation Modal */}
      <ModalShell
        isOpen={confirmModalOpen}
        onClose={() => setConfirmModalOpen(false)}
        title="Confirmar Gravação Definitiva"
        subtitle={`${formattedDateFriendly}, ${Object.keys(pendingMarks).length} aluno(s)`}
        icon="lock"
        maxWidthClass="max-w-md"
        footer={
          <>
            <button
              type="button"
              onClick={() => setConfirmModalOpen(false)}
              className="h-10 px-5 rounded-full bg-[#F3F5F8] text-[#232529] text-xs font-semibold hover:bg-[#E8E8ED] transition-colors cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={handleBatchLockAll}
              className="h-10 px-5 rounded-full bg-[#E05A4F] hover:brightness-95 text-white text-xs font-semibold transition-all cursor-pointer inline-flex items-center gap-1.5"
            >
              <SigreIcon name="lock" size={16} className="text-white" />
              <span>Gravar Chamada</span>
            </button>
          </>
        }
      >
        <div className="space-y-4">
          <p className="text-xs text-[#383B42] leading-relaxed">
            Está a gravar a chamada para o dia <strong>{formattedDateFriendly}</strong> com{' '}
            <strong>{Object.keys(pendingMarks).length}</strong> aluno(s).
          </p>
          <div className="p-3.5 rounded-[18px] bg-[#E05A4F]/10 text-[#E05A4F] flex items-center gap-2 text-xs font-semibold">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>Registo definitivo — não pode ser alterado após gravar.</span>
          </div>
        </div>
      </ModalShell>

      {/* Justification note modal */}
      <ModalShell
        isOpen={Boolean(justificationModalStudent)}
        onClose={() => setJustificationModalStudent(null)}
        title="Justificação de Falta"
        subtitle={justificationModalStudent ? `Aluno: ${justificationModalStudent.name}` : undefined}
        icon="edit_note"
        maxWidthClass="max-w-sm"
        footer={
          <>
            <button
              type="button"
              onClick={() => setJustificationModalStudent(null)}
              className="h-10 px-4 rounded-full bg-[#F3F5F8] text-[#232529] text-xs font-semibold hover:bg-[#E8E8ED] transition-colors cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={() => {
                if (!justificationModalStudent) return;
                setPendingMarks((prev) => ({
                  ...prev,
                  [justificationModalStudent.id]: {
                    status: 'falta',
                    observacao: tempObservation,
                  },
                }));
                setJustificationModalStudent(null);
                showToast('Justificação anotada. Não se esqueça de gravar a chamada.');
              }}
              className="h-10 px-5 rounded-full bg-[#E05A4F] hover:brightness-95 text-white text-xs font-semibold transition-all cursor-pointer"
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
          placeholder="Ex: Apresentou atestado médico, dispensa do encarregado, etc."
          className="w-full rounded-[14px] bg-[#F3F5F8] border-0"
        />
      </ModalShell>
    </div>
  );
};
