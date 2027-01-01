import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

// Mock localStorage & window for Node test execution
const memStore = new Map<string, string>();
(globalThis as any).localStorage = {
  getItem: (k: string) => (memStore.has(k) ? memStore.get(k)! : null),
  setItem: (k: string, v: string) => {
    memStore.set(k, String(v));
  },
  removeItem: (k: string) => {
    memStore.delete(k);
  },
  clear: () => {
    memStore.clear();
  },
};

import {
  ABSENCE_REPORTS_STORAGE_KEY,
  compileSchoolAbsenceReport,
  getStoredAbsenceReports,
  reviewAbsenceReportByAdmin,
  submitAbsenceReportToAdmin,
} from '../utils/absenceReportStorage';
import { OFFICIAL_ACT_TABLES } from '../utils/writeNoOpGuard';

test('compileSchoolAbsenceReport aggregates real teacher & student absences scoped by school and month', () => {
  memStore.clear();

  const report = compileSchoolAbsenceReport({
    schoolId: 'esc-quessua-1',
    schoolName: 'Complexo Escolar do Quêssua',
    directorName: 'Director João Manuel',
    periodMonth: '2026-04',
    teachers: [
      { id: 't1', name: 'Prof. Carlos Mendes', shift: 'Manhã', schoolName: 'Complexo Escolar do Quêssua' },
      { id: 't2', name: 'Prof. Ana Paulo', shift: 'Tarde', schoolName: 'Complexo Escolar do Quêssua' },
    ],
    teacherAttendanceRecords: [
      {
        id: 'att-t1-2026-04-02',
        teacherId: 't1',
        teacherName: 'Prof. Carlos Mendes',
        schoolId: 'esc-quessua-1',
        schoolName: 'Complexo Escolar do Quêssua',
        date: '2026-04-02',
        status: 'falta',
        observacao: 'Atestado médico entregue na secretaria',
        shift: 'Manhã',
        recordedAt: '2026-04-02T08:00:00.000Z',
        recordedBy: 'Director João Manuel',
        isLocked: true,
      },
      {
        id: 'att-t1-2026-04-03',
        teacherId: 't1',
        teacherName: 'Prof. Carlos Mendes',
        schoolId: 'esc-quessua-1',
        schoolName: 'Complexo Escolar do Quêssua',
        date: '2026-04-03',
        status: 'presente',
        shift: 'Manhã',
        recordedAt: '2026-04-03T08:00:00.000Z',
        recordedBy: 'Director João Manuel',
        isLocked: true,
      },
      {
        id: 'att-t2-2026-04-05',
        teacherId: 't2',
        teacherName: 'Prof. Ana Paulo',
        schoolId: 'esc-quessua-1',
        schoolName: 'Complexo Escolar do Quêssua',
        date: '2026-04-05',
        status: 'falta',
        shift: 'Tarde',
        recordedAt: '2026-04-05T14:00:00.000Z',
        recordedBy: 'Director João Manuel',
        isLocked: true,
      },
      // Fora do mês — deve ser ignorado
      {
        id: 'att-t2-2026-03-10',
        teacherId: 't2',
        teacherName: 'Prof. Ana Paulo',
        schoolId: 'esc-quessua-1',
        schoolName: 'Complexo Escolar do Quêssua',
        date: '2026-03-10',
        status: 'falta',
        shift: 'Tarde',
        recordedAt: '2026-03-10T14:00:00.000Z',
        recordedBy: 'Director João Manuel',
        isLocked: true,
      },
      // Outra escola — deve ser ignorado
      {
        id: 'att-other-2026-04-05',
        teacherId: 't99',
        teacherName: 'Prof. Externo',
        schoolId: 'esc-outra',
        schoolName: 'Escola Primária Outra',
        date: '2026-04-05',
        status: 'falta',
        shift: 'Manhã',
        recordedAt: '2026-04-05T08:00:00.000Z',
        recordedBy: 'Outro Director',
        isLocked: true,
      },
    ],
    studentAttendanceRecords: [
      {
        id: 'att-s1-2026-04-02',
        studentId: 's1',
        studentName: 'Mateus António',
        turma: '7ª Classe · Turma A',
        schoolId: 'esc-quessua-1',
        schoolName: 'Complexo Escolar do Quêssua',
        date: '2026-04-02',
        status: 'falta',
        recordedAt: '2026-04-02T09:00:00.000Z',
        recordedBy: 'Prof. Carlos Mendes',
        isLocked: true,
      },
      {
        id: 'att-s1-2026-04-03',
        studentId: 's1',
        studentName: 'Mateus António',
        turma: '7ª Classe · Turma A',
        schoolId: 'esc-quessua-1',
        schoolName: 'Complexo Escolar do Quêssua',
        date: '2026-04-03',
        status: 'presente',
        recordedAt: '2026-04-03T09:00:00.000Z',
        recordedBy: 'Prof. Carlos Mendes',
        isLocked: true,
      },
    ],
    directorObservations: 'Falta de Carlos Mendes devidamente comprovada.',
  });

  assert.match(report.protocolo, /^RF-202604-\d{4}$/);
  assert.equal(report.recordType, 'relatorio_faltas');
  assert.equal(report.status, 'submetido');
  assert.equal(report.periodLabel, 'Abril de 2026');
  assert.equal(report.summary.totalRegistosDocentes, 3);
  assert.equal(report.summary.presencasDocentes, 1);
  assert.equal(report.summary.faltasDocentes, 2);
  assert.equal(report.summary.faltasDocentesJustificadas, 1);
  assert.equal(report.summary.faltasDocentesInjustificadas, 1);
  assert.equal(report.teacherAbsenceRows.length, 2);
  assert.equal(report.summary.totalRegistosDiscentes, 2);
  assert.equal(report.summary.faltasDiscentes, 1);
  assert.equal(report.summary.taxaAssiduidadeDiscente, 50);
  assert.equal(report.studentTurmaSummaries.length, 1);
  assert.equal(report.studentAbsenceAlerts.length, 1);
  assert.equal(report.studentAbsenceAlerts[0].studentName, 'Mateus António');
});

test('Director submit -> Admin DME homologation & return lifecycle persists cleanly', async () => {
  memStore.clear();

  const compiled = compileSchoolAbsenceReport({
    schoolId: 'esc-quessua-2',
    schoolName: 'Escola Primária N.º 12',
    directorName: 'Directora Maria Luísa',
    periodMonth: '2026-04',
    teacherAttendanceRecords: [],
    studentAttendanceRecords: [],
    directorObservations: 'Assiduidade regular em toda a escola.',
  });

  const submitRes = await submitAbsenceReportToAdmin(compiled);
  assert.equal(submitRes.ok, true);

  const stored = getStoredAbsenceReports('Escola Primária N.º 12');
  assert.equal(stored.length, 1);
  assert.equal(stored[0].status, 'submetido');
  assert.equal(stored[0].protocolo, compiled.protocolo);

  const reviewRes = await reviewAbsenceReportByAdmin({
    reportId: compiled.id,
    decision: 'homologado',
    despacho: 'Visto concedido pela Direcção Municipal da Educação.',
    adminName: 'DME Quêssua (Administrador Central)',
  });
  assert.equal(reviewRes.ok, true);
  assert.equal(reviewRes.report?.status, 'homologado');
  assert.equal(reviewRes.report?.dmeDespacho, 'Visto concedido pela Direcção Municipal da Educação.');
  assert.equal(reviewRes.report?.historico.length, 2);

  // Confirm raw storage retains the record cleanly
  const raw = JSON.parse(localStorage.getItem(ABSENCE_REPORTS_STORAGE_KEY) || '[]');
  assert.equal(raw.length, 1);
  assert.equal(raw[0].status, 'homologado');
});

test('Official-act guard, institutional PDF structure, and UI wiring are intact', () => {
  assert.equal(OFFICIAL_ACT_TABLES.has('attendance_notes'), true);

  const root = process.cwd();
  const pdfSrc = fs.readFileSync(path.join(root, 'src/utils/absenceReportPdfGenerator.ts'), 'utf8');
  assert.match(pdfSrc, /ANGOLA_EMBLEM_ASSET_URL/);
  assert.match(pdfSrc, /loadEmblemPngDataUrl/);
  assert.match(pdfSrc, /loadJsPdfSafe\(\)|import\('jspdf'\)/);
  assert.match(pdfSrc, /REPÚBLICA DE ANGOLA/);
  assert.match(pdfSrc, /DIRECÇÃO MUNICIPAL DA EDUCAÇÃO/);
  assert.match(pdfSrc, /MAPA CONSOLIDADO E RELATÓRIO OFICIAL DE ASSIDUIDADE E FALTAS/);
  assert.match(pdfSrc, /O\(A\) DIRECTOR\(A\) DA ESCOLA/);
  assert.match(pdfSrc, /VISTO \/ HOMOLOGAÇÃO \(DME\)/);
  assert.match(pdfSrc, /Página \$\{pageNum\} de \$\{totalPages\}/);

  const directorPageSrc = fs.readFileSync(
    path.join(root, 'src/components/pages/director/DirectorAttendancePage.tsx'),
    'utf8'
  );
  assert.match(directorPageSrc, /AbsenceReportDirectorModal/);
  assert.match(directorPageSrc, /Relatório de Faltas → DME/);

  const adminPageSrc = fs.readFileSync(
    path.join(root, 'src/components/pages/admin/AdminApprovalsPage.tsx'),
    'utf8'
  );
  assert.match(adminPageSrc, /AdminAbsenceReportsPanel/);
  assert.match(adminPageSrc, /Relatórios de Faltas/);

  const appSrc = fs.readFileSync(path.join(root, 'src/App.tsx'), 'utf8');
  assert.match(appSrc, /attendance_notes:\s*\['ucore_attendance_diary_notes'\]/);
  assert.match(appSrc, /sigre-absence-reports-updated/);
});
