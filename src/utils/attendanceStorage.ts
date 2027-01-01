import {
  saveAttendanceToFirestore,
  saveBatchAttendanceToFirestore,
  deleteAttendanceFromFirestore,
} from './firestoreSync';

export interface StudentAttendanceRecord {
  id: string;
  studentId: string;
  studentName: string;
  turma: string;
  schoolId?: string;
  schoolName?: string;
  date: string; // YYYY-MM-DD (local)
  status: 'presente' | 'falta';
  justified?: boolean;
  observacao?: string;
  recordedAt: string; // ISO string
  recordedBy: string; // e.g. "Prof. Santar Goes"
  isLocked: boolean; // Permanent lock
  _updatedAt?: number;
  updatedAt?: string;
}

export interface TeacherAttendanceRecord {
  id: string;
  teacherId: string;
  teacherName: string;
  schoolId?: string;
  schoolName: string;
  date: string; // YYYY-MM-DD (local)
  status: 'presente' | 'falta';
  justified?: boolean;
  observacao?: string;
  shift: string;
  recordedAt: string;
  recordedBy: string; // e.g. "Diretor Fert Horlan"
  isLocked: boolean; // Permanent lock
  _updatedAt?: number;
  updatedAt?: string;
}

export interface AttendanceSummaryStats {
  total: number;
  presentes: number;
  faltas: number;
  rate: number | null;
  lastDate?: string;
}

export const STUDENT_ATTENDANCE_STORAGE_KEY = 'ucore_student_attendance_records_v2';
export const TEACHER_ATTENDANCE_STORAGE_KEY = 'ucore_teacher_attendance_records_v2';

/**
 * Formats a Date into local YYYY-MM-DD (avoids UTC midnight shift from toISOString()).
 */
export function formatLocalDateYMD(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function normalizeNameKey(raw?: string): string {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ');
}

function emitAttendanceUpdated(kind: 'student' | 'teacher'): void {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(new CustomEvent('sigre-attendance-updated', { detail: { kind } }));
    window.dispatchEvent(new CustomEvent('sigre-data-synced'));
  } catch {
    // ignore
  }
}

export function getStoredStudentAttendance(): StudentAttendanceRecord[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const data = localStorage.getItem(STUDENT_ATTENDANCE_STORAGE_KEY);
    if (data) {
      const parsed = JSON.parse(data);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch (err) {
    console.warn('Erro ao carregar registros de presença de alunos:', err);
  }
  return [];
}

export function saveStudentAttendanceRecord(record: StudentAttendanceRecord): StudentAttendanceRecord[] {
  const current = getStoredStudentAttendance();

  // Rule: Once locked, it cannot be modified!
  const existing = current.find(
    (r) => r.studentId === record.studentId && r.date === record.date
  );

  if (existing && existing.isLocked) {
    console.warn('Atenção: Registro já homologado e trancado permanentemente. Alteração negada.');
    return current;
  }

  const nowTs = Date.now();
  const nowIso = new Date(nowTs).toISOString();

  // Force isLocked = true permanently
  const lockedRecord: StudentAttendanceRecord = {
    ...record,
    isLocked: true,
    recordedAt: record.recordedAt || nowIso,
    _updatedAt: nowTs,
    updatedAt: nowIso,
  };

  const updated = [
    ...current.filter((r) => !(r.studentId === record.studentId && r.date === record.date)),
    lockedRecord,
  ];

  try {
    localStorage.setItem(STUDENT_ATTENDANCE_STORAGE_KEY, JSON.stringify(updated));
    saveAttendanceToFirestore(lockedRecord, 'student').catch(() => {});
    emitAttendanceUpdated('student');
  } catch (err) {
    console.warn('Erro ao persistir presença do aluno:', err);
  }

  return updated;
}

export function saveBatchStudentAttendance(records: StudentAttendanceRecord[]): StudentAttendanceRecord[] {
  const current = getStoredStudentAttendance();
  const currentMap = new Map<string, StudentAttendanceRecord>();

  for (const r of current) {
    if (!r || !r.studentId || !r.date) continue;
    currentMap.set(`${r.studentId}_${r.date}`, r);
  }

  const nowTs = Date.now();
  const nowIso = new Date(nowTs).toISOString();
  const acceptedLocked: StudentAttendanceRecord[] = [];

  // Add new records ONLY if not already locked
  for (const newRec of records) {
    if (!newRec || !newRec.studentId || !newRec.date) continue;
    const key = `${newRec.studentId}_${newRec.date}`;
    const existing = currentMap.get(key);
    if (!existing || !existing.isLocked) {
      const locked: StudentAttendanceRecord = {
        ...newRec,
        isLocked: true,
        recordedAt: newRec.recordedAt || nowIso,
        _updatedAt: nowTs,
        updatedAt: nowIso,
      };
      currentMap.set(key, locked);
      acceptedLocked.push(locked);
    }
  }

  if (acceptedLocked.length === 0) {
    return current;
  }

  const updated = Array.from(currentMap.values());
  try {
    localStorage.setItem(STUDENT_ATTENDANCE_STORAGE_KEY, JSON.stringify(updated));
    saveBatchAttendanceToFirestore(acceptedLocked, 'student').catch(() => {});
    emitAttendanceUpdated('student');
  } catch (err) {
    console.warn('Erro ao persistir lote de presenças de alunos:', err);
  }
  return updated;
}

/**
 * Reverte registos de assiduidade de alunos dentro da janela de segurança ("Desfazer").
 */
export function revertStudentAttendanceRecords(
  studentIds: string[],
  date: string
): StudentAttendanceRecord[] {
  const idSet = new Set(studentIds.filter(Boolean));
  if (idSet.size === 0 || !date) return getStoredStudentAttendance();
  const current = getStoredStudentAttendance();
  const updated = current.filter((r) => !(r.date === date && idSet.has(r.studentId)));
  try {
    localStorage.setItem(STUDENT_ATTENDANCE_STORAGE_KEY, JSON.stringify(updated));
    idSet.forEach((studentId) => {
      void deleteAttendanceFromFirestore(studentId, date, 'student').catch(() => {});
    });
    emitAttendanceUpdated('student');
  } catch (err) {
    console.warn('Erro ao reverter presença de alunos:', err);
  }
  return updated;
}

export function getStoredTeacherAttendance(): TeacherAttendanceRecord[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const data = localStorage.getItem(TEACHER_ATTENDANCE_STORAGE_KEY);
    if (data) {
      const parsed = JSON.parse(data);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch (err) {
    console.warn('Erro ao carregar registros de presença de professores:', err);
  }
  return [];
}

export function saveTeacherAttendanceRecord(record: TeacherAttendanceRecord): TeacherAttendanceRecord[] {
  const current = getStoredTeacherAttendance();

  // Rule: Once locked, it cannot be modified!
  const existing = current.find(
    (r) => r.teacherId === record.teacherId && r.date === record.date
  );

  if (existing && existing.isLocked) {
    console.warn('Atenção: Registro de professor já homologado e trancado permanentemente. Alteração negada.');
    return current;
  }

  const nowTs = Date.now();
  const nowIso = new Date(nowTs).toISOString();

  // Force isLocked = true permanently
  const lockedRecord: TeacherAttendanceRecord = {
    ...record,
    isLocked: true,
    recordedAt: record.recordedAt || nowIso,
    _updatedAt: nowTs,
    updatedAt: nowIso,
  };

  const updated = [
    ...current.filter((r) => !(r.teacherId === record.teacherId && r.date === record.date)),
    lockedRecord,
  ];

  try {
    localStorage.setItem(TEACHER_ATTENDANCE_STORAGE_KEY, JSON.stringify(updated));
    saveAttendanceToFirestore(lockedRecord, 'teacher').catch(() => {});
    emitAttendanceUpdated('teacher');
  } catch (err) {
    console.warn('Erro ao persistir presença do professor:', err);
  }

  return updated;
}

export function saveBatchTeacherAttendance(records: TeacherAttendanceRecord[]): TeacherAttendanceRecord[] {
  const current = getStoredTeacherAttendance();
  const currentMap = new Map<string, TeacherAttendanceRecord>();

  for (const r of current) {
    if (!r || !r.teacherId || !r.date) continue;
    currentMap.set(`${r.teacherId}_${r.date}`, r);
  }

  const nowTs = Date.now();
  const nowIso = new Date(nowTs).toISOString();
  const acceptedLocked: TeacherAttendanceRecord[] = [];

  for (const newRec of records) {
    if (!newRec || !newRec.teacherId || !newRec.date) continue;
    const key = `${newRec.teacherId}_${newRec.date}`;
    const existing = currentMap.get(key);
    if (!existing || !existing.isLocked) {
      const locked: TeacherAttendanceRecord = {
        ...newRec,
        isLocked: true,
        recordedAt: newRec.recordedAt || nowIso,
        _updatedAt: nowTs,
        updatedAt: nowIso,
      };
      currentMap.set(key, locked);
      acceptedLocked.push(locked);
    }
  }

  if (acceptedLocked.length === 0) {
    return current;
  }

  const updated = Array.from(currentMap.values());
  try {
    localStorage.setItem(TEACHER_ATTENDANCE_STORAGE_KEY, JSON.stringify(updated));
    saveBatchAttendanceToFirestore(acceptedLocked, 'teacher').catch(() => {});
    emitAttendanceUpdated('teacher');
  } catch (err) {
    console.warn('Erro ao persistir lote de presenças de professores:', err);
  }
  return updated;
}

/**
 * Reverte registos de assiduidade docente dentro da janela de segurança ("Desfazer").
 */
export function revertTeacherAttendanceRecords(
  teacherIds: string[],
  date: string
): TeacherAttendanceRecord[] {
  const idSet = new Set(teacherIds.filter(Boolean));
  if (idSet.size === 0 || !date) return getStoredTeacherAttendance();
  const current = getStoredTeacherAttendance();
  const updated = current.filter((r) => !(r.date === date && idSet.has(r.teacherId)));
  try {
    localStorage.setItem(TEACHER_ATTENDANCE_STORAGE_KEY, JSON.stringify(updated));
    idSet.forEach((teacherId) => {
      void deleteAttendanceFromFirestore(teacherId, date, 'teacher').catch(() => {});
    });
    emitAttendanceUpdated('teacher');
  } catch (err) {
    console.warn('Erro ao reverter presença de docentes:', err);
  }
  return updated;
}

/**
 * Computes real attendance stats for a single student from stored daily roll calls.
 */
export function computeStudentAttendanceStats(
  studentId?: string,
  studentName?: string,
  records?: StudentAttendanceRecord[]
): AttendanceSummaryStats {
  const all = records ?? getStoredStudentAttendance();
  if (!all.length) return { total: 0, presentes: 0, faltas: 0, rate: null };

  const idKey = String(studentId || '').trim();
  const nameKey = normalizeNameKey(studentName);
  const byDate = new Map<string, StudentAttendanceRecord>();

  for (const rec of all) {
    if (!rec || !rec.date) continue;
    const matchesId = Boolean(idKey && rec.studentId === idKey);
    const matchesName = Boolean(!matchesId && nameKey && normalizeNameKey(rec.studentName) === nameKey);
    if (!matchesId && !matchesName) continue;
    // Prefer direct ID match if both exist for the same date
    const prev = byDate.get(rec.date);
    if (!prev || matchesId) {
      byDate.set(rec.date, rec);
    }
  }

  if (byDate.size === 0) return { total: 0, presentes: 0, faltas: 0, rate: null };

  let presentes = 0;
  let faltas = 0;
  let lastDate = '';
  for (const rec of byDate.values()) {
    if (rec.status === 'presente') presentes++;
    else faltas++;
    if (rec.date > lastDate) lastDate = rec.date;
  }
  const total = presentes + faltas;
  return {
    total,
    presentes,
    faltas,
    rate: total > 0 ? Math.round((presentes / total) * 100) : null,
    lastDate: lastDate || undefined,
  };
}

/**
 * Builds an indexed lookup of real student attendance stats (by studentId and normalized studentName).
 */
export function buildStudentAttendanceStatsMap(
  records?: StudentAttendanceRecord[]
): {
  byId: Map<string, AttendanceSummaryStats>;
  byName: Map<string, AttendanceSummaryStats>;
} {
  const all = records ?? getStoredStudentAttendance();
  const idBuckets = new Map<string, Map<string, StudentAttendanceRecord>>();
  const nameBuckets = new Map<string, Map<string, StudentAttendanceRecord>>();

  for (const rec of all) {
    if (!rec || !rec.date) continue;
    if (rec.studentId) {
      let m = idBuckets.get(rec.studentId);
      if (!m) {
        m = new Map();
        idBuckets.set(rec.studentId, m);
      }
      m.set(rec.date, rec);
    }
    const nk = normalizeNameKey(rec.studentName);
    if (nk) {
      let m = nameBuckets.get(nk);
      if (!m) {
        m = new Map();
        nameBuckets.set(nk, m);
      }
      m.set(rec.date, rec);
    }
  }

  const summarize = (bucket: Map<string, StudentAttendanceRecord>): AttendanceSummaryStats => {
    let presentes = 0;
    let faltas = 0;
    let lastDate = '';
    for (const rec of bucket.values()) {
      if (rec.status === 'presente') presentes++;
      else faltas++;
      if (rec.date > lastDate) lastDate = rec.date;
    }
    const total = presentes + faltas;
    return {
      total,
      presentes,
      faltas,
      rate: total > 0 ? Math.round((presentes / total) * 100) : null,
      lastDate: lastDate || undefined,
    };
  };

  const byId = new Map<string, AttendanceSummaryStats>();
  for (const [k, b] of idBuckets.entries()) byId.set(k, summarize(b));

  const byName = new Map<string, AttendanceSummaryStats>();
  for (const [k, b] of nameBuckets.entries()) byName.set(k, summarize(b));

  return { byId, byName };
}

/**
 * Computes real attendance stats for a single teacher from the school's Livro de Ponto Docente.
 * Optional `monthPrefix` (e.g. "2026-12") filters to a specific month.
 */
export function computeTeacherAttendanceStats(
  teacherId?: string,
  teacherName?: string,
  monthPrefix?: string,
  records?: TeacherAttendanceRecord[]
): AttendanceSummaryStats {
  const all = records ?? getStoredTeacherAttendance();
  if (!all.length) return { total: 0, presentes: 0, faltas: 0, rate: null };

  const idKey = String(teacherId || '').trim();
  const nameKey = normalizeNameKey(teacherName);
  const byDate = new Map<string, TeacherAttendanceRecord>();

  for (const rec of all) {
    if (!rec || !rec.date) continue;
    if (monthPrefix && !rec.date.startsWith(monthPrefix)) continue;
    const matchesId = Boolean(idKey && rec.teacherId === idKey);
    const matchesName = Boolean(!matchesId && nameKey && normalizeNameKey(rec.teacherName) === nameKey);
    if (!matchesId && !matchesName) continue;
    const prev = byDate.get(rec.date);
    if (!prev || matchesId) {
      byDate.set(rec.date, rec);
    }
  }

  if (byDate.size === 0) return { total: 0, presentes: 0, faltas: 0, rate: null };

  let presentes = 0;
  let faltas = 0;
  let lastDate = '';
  for (const rec of byDate.values()) {
    if (rec.status === 'presente') presentes++;
    else faltas++;
    if (rec.date > lastDate) lastDate = rec.date;
  }
  const total = presentes + faltas;
  return {
    total,
    presentes,
    faltas,
    rate: total > 0 ? Math.round((presentes / total) * 100) : null,
    lastDate: lastDate || undefined,
  };
}
