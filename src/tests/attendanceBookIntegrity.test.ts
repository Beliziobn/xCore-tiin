import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

// Polyfill minimal localStorage & window for Node test runtime
const store = new Map<string, string>();
const dispatchedEvents: string[] = [];

(globalThis as any).localStorage = {
  getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
  setItem: (k: string, v: string) => {
    store.set(k, String(v));
  },
  removeItem: (k: string) => {
    store.delete(k);
  },
  clear: () => store.clear(),
  key: (i: number) => Array.from(store.keys())[i] ?? null,
  get length() {
    return store.size;
  },
};

(globalThis as any).window = {
  dispatchEvent: (ev: any) => {
    dispatchedEvents.push(String(ev?.type || ''));
    return true;
  },
  addEventListener: () => {},
  removeEventListener: () => {},
  location: { origin: 'http://localhost:3000', hostname: 'localhost', pathname: '/' },
};

if (typeof (globalThis as any).CustomEvent === 'undefined') {
  (globalThis as any).CustomEvent = class CustomEvent {
    type: string;
    detail: any;
    constructor(type: string, init?: { detail?: any }) {
      this.type = type;
      this.detail = init?.detail;
    }
  };
}

import {
  formatLocalDateYMD,
  saveStudentAttendanceRecord,
  saveBatchStudentAttendance,
  getStoredStudentAttendance,
  saveTeacherAttendanceRecord,
  saveBatchTeacherAttendance,
  getStoredTeacherAttendance,
  computeStudentAttendanceStats,
  computeTeacherAttendanceStats,
} from '../utils/attendanceStorage';
import { computeRealAttendanceRate } from '../utils/networkCounts';
import { OFFICIAL_ACT_TABLES } from '../utils/writeNoOpGuard';

describe('Livro de Ponto (Alunos & Professores) — Integridade End-to-End', () => {
  it('enforces immutable permanent lock and emits attendance sync events for students & teachers', () => {
    store.clear();
    dispatchedEvents.length = 0;

    saveStudentAttendanceRecord({
      id: 'att-stu-s1-2026-10-01',
      studentId: 's1',
      studentName: 'Ana Maria',
      turma: 'Turma A',
      schoolName: 'Escola 1',
      date: '2026-10-01',
      status: 'presente',
      recordedAt: '2026-10-01T08:00:00.000Z',
      recordedBy: 'Prof. João',
      isLocked: true,
    });

    // Attempt to overwrite locked student record -> must be denied
    saveStudentAttendanceRecord({
      id: 'att-stu-s1-2026-10-01',
      studentId: 's1',
      studentName: 'Ana Maria',
      turma: 'Turma A',
      date: '2026-10-01',
      status: 'falta',
      recordedAt: '2026-10-01T09:00:00.000Z',
      recordedBy: 'Prof. João',
      isLocked: true,
    });

    // Batch with 1 already-locked + 1 new date
    saveBatchStudentAttendance([
      {
        id: 'att-stu-s1-2026-10-01',
        studentId: 's1',
        studentName: 'Ana Maria',
        turma: 'Turma A',
        date: '2026-10-01',
        status: 'falta',
        recordedAt: '2026-10-01T10:00:00.000Z',
        recordedBy: 'Prof. João',
        isLocked: true,
      },
      {
        id: 'att-stu-s1-2026-10-02',
        studentId: 's1',
        studentName: 'Ana Maria',
        turma: 'Turma A',
        date: '2026-10-02',
        status: 'falta',
        recordedAt: '2026-10-02T08:00:00.000Z',
        recordedBy: 'Prof. João',
        isLocked: true,
      },
    ]);

    const stuList = getStoredStudentAttendance();
    assert.equal(stuList.length, 2);
    const day1 = stuList.find((r) => r.date === '2026-10-01');
    const day2 = stuList.find((r) => r.date === '2026-10-02');
    assert.equal(day1?.status, 'presente');
    assert.equal(day2?.status, 'falta');
    assert.ok(day1?._updatedAt && day1._updatedAt > 0);
    assert.ok(dispatchedEvents.includes('sigre-attendance-updated'));

    // Teacher lock test
    saveTeacherAttendanceRecord({
      id: 'att-tch-t1-2026-10-01',
      teacherId: 't1',
      teacherName: 'Prof. Carlos',
      schoolName: 'Escola 1',
      shift: 'Manhã',
      date: '2026-10-01',
      status: 'presente',
      recordedAt: '2026-10-01T07:30:00.000Z',
      recordedBy: 'Director Manuel',
      isLocked: true,
    });
    saveBatchTeacherAttendance([
      {
        id: 'att-tch-t1-2026-10-01',
        teacherId: 't1',
        teacherName: 'Prof. Carlos',
        schoolName: 'Escola 1',
        shift: 'Manhã',
        date: '2026-10-01',
        status: 'falta',
        recordedAt: '2026-10-01T09:00:00.000Z',
        recordedBy: 'Director Manuel',
        isLocked: true,
      },
      {
        id: 'att-tch-t1-2026-10-02',
        teacherId: 't1',
        teacherName: 'Prof. Carlos',
        schoolName: 'Escola 1',
        shift: 'Manhã',
        date: '2026-10-02',
        status: 'presente',
        recordedAt: '2026-10-02T07:30:00.000Z',
        recordedBy: 'Director Manuel',
        isLocked: true,
      },
    ]);

    const tchList = getStoredTeacherAttendance();
    assert.equal(tchList.length, 2);
    assert.equal(tchList.find((r) => r.date === '2026-10-01')?.status, 'presente');
    assert.equal(tchList.find((r) => r.date === '2026-10-02')?.status, 'presente');
  });

  it('computes real attendance rates for students, teachers, and networkCounts over static fallbacks', () => {
    const stuStats = computeStudentAttendanceStats('s1', 'Ana Maria');
    assert.equal(stuStats.total, 2);
    assert.equal(stuStats.presentes, 1);
    assert.equal(stuStats.faltas, 1);
    assert.equal(stuStats.rate, 50);

    const tchStats = computeTeacherAttendanceStats('t1', 'Prof. Carlos', '2026-10');
    assert.equal(tchStats.total, 2);
    assert.equal(tchStats.presentes, 2);
    assert.equal(tchStats.faltas, 0);
    assert.equal(tchStats.rate, 100);

    // networkCounts must prioritize real roll calls (50%) over stale static presenceRate (95%)
    const networkRate = computeRealAttendanceRate([
      { id: 's1', name: 'Ana Maria', presenceRate: 95 } as any,
    ]);
    assert.equal(networkRate, 50);

    // formatLocalDateYMD returns YYYY-MM-DD in local time
    const sampleDate = new Date(2026, 11, 29, 23, 45, 0);
    assert.equal(formatLocalDateYMD(sampleDate), '2026-12-29');
  });

  it('enforces cloud sync, official-act, and UI regression guards across attendance modules', () => {
    assert.ok(OFFICIAL_ACT_TABLES.has('attendance'));
    assert.ok(OFFICIAL_ACT_TABLES.has('student_attendance'));
    assert.ok(OFFICIAL_ACT_TABLES.has('teacher_attendance'));

    const fsSyncSrc = fs.readFileSync(path.resolve('src/utils/firestoreSync.ts'), 'utf8');
    assert.ok(fsSyncSrc.includes('fetchAttendanceFromFirestore(500)'), 'attendance hydration must fetch up to 500 records, not 25');
    assert.ok(
      fsSyncSrc.includes('Never overwrite an already-locked record with an unlocked cloud row'),
      'attendance cloud merge must preserve local locked history'
    );

    const teacherPageSrc = fs.readFileSync(path.resolve('src/components/pages/TeacherAttendancePage.tsx'), 'utf8');
    assert.ok(teacherPageSrc.includes("addEventListener('sigre-attendance-updated'"), 'TeacherAttendancePage must listen for cloud sync');
    assert.ok(teacherPageSrc.includes('formatLocalDateYMD'), 'TeacherAttendancePage must use local date');
    assert.ok(teacherPageSrc.includes('setPendingMarks({});'), 'TeacherAttendancePage must clear pendingMarks on date switch');

    const directorPageSrc = fs.readFileSync(path.resolve('src/components/pages/director/DirectorAttendancePage.tsx'), 'utf8');
    assert.ok(directorPageSrc.includes("addEventListener('sigre-attendance-updated'"), 'DirectorAttendancePage must listen for cloud sync');
    assert.ok(directorPageSrc.includes('mode="single"'), 'DirectorAttendancePage calendar must be single-day mode');
    assert.ok(directorPageSrc.includes('{!isLocked && canManageAttendance && ('), 'DirectorAttendancePage mobile cards must enforce canManageAttendance');
  });
});
