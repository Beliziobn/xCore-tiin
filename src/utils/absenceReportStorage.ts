/**
 * Camada de Persistência, Compilação e Fluxo Oficial do Relatório de Faltas
 * (Direcção Escolar → Direcção Municipal da Educação / Administrador Central).
 *
 * Reutiliza a tabela já provisionada `public.attendance_notes` no Supabase
 * (com RLS e Realtime activos) e o espelho local `ucore_attendance_diary_notes`,
 * aplicando `recordType: 'relatorio_faltas'` sem exigir migração SQL adicional.
 */

import {
  getStoredTeacherAttendance,
  getStoredStudentAttendance,
  formatLocalDateYMD,
  type TeacherAttendanceRecord,
  type StudentAttendanceRecord,
} from './attendanceStorage';
import { areSameCanonicalSchool } from './schoolMatcher';
import { isSupabaseConfigured } from '../supabase';
import {
  fetchAllRows,
  fetchIncrementalRowsSince,
  supabaseSetDocDetailed,
} from './supabaseSync';
import { createOperationalNotificationConfirmed } from '../services/miniPautaWorkflowService';
import { AuditLogger } from '../services/auditLogger';
import { isExpressApiAvailable } from './apiAvailability';
import { buildSigreAuthHeaders } from './authHeaders';
import {
  computeCollectionReceiptEtag,
  extractMaxUpdatedAtIso,
  getSyncReceipt,
  isSyncReceiptFresh,
  markSyncReceiptAfterWrite,
  recordSyncReceipt,
} from './syncReceiptStore';

export const ABSENCE_REPORTS_STORAGE_KEY = 'ucore_attendance_diary_notes';
export const ABSENCE_REPORTS_UPDATED_EVENT = 'sigre-absence-reports-updated';

export type AbsenceReportStatus = 'submetido' | 'homologado' | 'devolvido';

export interface TeacherAbsenceReportRow {
  teacherId: string;
  teacherName: string;
  shift: string;
  date: string; // YYYY-MM-DD
  justified: boolean;
  observacao: string;
  recordedBy: string;
  recordedAt: string;
}

export interface TeacherAbsenceSummaryRow {
  teacherId: string;
  teacherName: string;
  shift: string;
  totalRegistos: number;
  presencas: number;
  faltas: number;
  faltasJustificadas: number;
  faltasInjustificadas: number;
  taxaAssiduidade: number | null;
}

export interface StudentTurmaAbsenceSummary {
  turma: string;
  totalAlunosComRegisto: number;
  totalRegistos: number;
  presencas: number;
  faltas: number;
  taxaAssiduidade: number | null;
}

export interface StudentAbsenceAlertRow {
  studentId: string;
  studentName: string;
  turma: string;
  totalRegistos: number;
  faltas: number;
  datasFaltas: string[];
  taxaAssiduidade: number | null;
}

export interface AbsenceReportSummaryMetrics {
  totalDocentesEscola: number;
  docentesComRegisto: number;
  totalRegistosDocentes: number;
  presencasDocentes: number;
  faltasDocentes: number;
  faltasDocentesJustificadas: number;
  faltasDocentesInjustificadas: number;
  taxaAssiduidadeDocente: number | null;
  totalTurmasAvaliadas: number;
  totalRegistosDiscentes: number;
  presencasDiscentes: number;
  faltasDiscentes: number;
  taxaAssiduidadeDiscente: number | null;
  alunosComFaltas: number;
}

export interface AbsenceReportDispatchEntry {
  id: string;
  data: string; // ISO
  autor: string;
  cargo: string;
  acao: 'submetido' | 'reenviado' | 'homologado' | 'devolvido';
  despacho?: string;
}

export interface AbsenceReportRecord {
  id: string;
  recordType: 'relatorio_faltas';
  protocolo: string;
  schoolId?: string;
  schoolName: string;
  municipio: string;
  provincia: string;
  anoLectivo: string;
  periodMonth: string; // YYYY-MM
  periodLabel: string; // e.g. "Abril de 2026"
  periodStart: string; // YYYY-MM-DD
  periodEnd: string; // YYYY-MM-DD
  date: string; // YYYY-MM-DD (mapeado na coluna attendance_notes.date)
  authorId?: string;
  submittedBy: string;
  submittedByRole: string;
  submittedAt: string;
  status: AbsenceReportStatus;
  summary: AbsenceReportSummaryMetrics;
  teacherAbsenceRows: TeacherAbsenceReportRow[];
  teacherSummaries: TeacherAbsenceSummaryRow[];
  studentTurmaSummaries: StudentTurmaAbsenceSummary[];
  studentAbsenceAlerts: StudentAbsenceAlertRow[];
  directorObservations: string;
  dmeDespacho?: string;
  dmeReviewedBy?: string;
  dmeReviewedAt?: string;
  historico: AbsenceReportDispatchEntry[];
  updatedAt: string;
  _updatedAt: number;
}

export interface CompileAbsenceReportInput {
  schoolId?: string;
  schoolName: string;
  directorName: string;
  directorRole?: string;
  authorId?: string;
  periodMonth: string; // YYYY-MM
  teachers?: Array<{ id: string; name?: string; nomeCompleto?: string; shift?: string; schoolId?: string; schoolName?: string }>;
  students?: Array<{ id: string; name?: string; nomeCompleto?: string; turma?: string; schoolId?: string; schoolName?: string }>;
  directorObservations?: string;
  teacherAttendanceRecords?: TeacherAttendanceRecord[];
  studentAttendanceRecords?: StudentAttendanceRecord[];
  municipio?: string;
  provincia?: string;
  anoLectivo?: string;
}

const PT_MONTHS = [
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro',
];

export function getCurrentPeriodMonth(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

export function formatMonthLabelPt(periodMonth: string): string {
  const match = String(periodMonth || '').match(/^(\d{4})-(\d{2})$/);
  if (!match) return periodMonth || 'Período Actual';
  const year = Number(match[1]);
  const monthIdx = Number(match[2]) - 1;
  const monthName = PT_MONTHS[monthIdx] || match[2];
  return `${monthName} de ${year}`;
}

export function getMonthDateBounds(periodMonth: string): { start: string; end: string } {
  const match = String(periodMonth || '').match(/^(\d{4})-(\d{2})$/);
  if (!match) {
    const today = formatLocalDateYMD();
    return { start: `${today.slice(0, 7)}-01`, end: today };
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const lastDay = new Date(year, month, 0).getDate();
  return {
    start: `${year}-${String(month).padStart(2, '0')}-01`,
    end: `${year}-${String(month).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`,
  };
}

export function formatDatePtShort(ymd?: string): string {
  const raw = String(ymd || '').trim();
  const m = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[3]}/${m[2]}/${m[1]}`;
  return raw || '—';
}

export function resolveAcademicYearLabel(periodMonth: string): string {
  const m = String(periodMonth || '').match(/^(\d{4})-(\d{2})$/);
  if (!m) return '2025/2026';
  const year = Number(m[1]);
  const month = Number(m[2]);
  // Calendário escolar angolano inicia habitualmente em Setembro
  return month >= 9 ? `${year}/${year + 1}` : `${year - 1}/${year}`;
}

function slugifyIdPart(raw: string): string {
  return String(raw || 'escola')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 36) || 'escola';
}

export function generateAbsenceReportProtocol(periodMonth: string, existing?: AbsenceReportRecord[]): string {
  const compactMonth = String(periodMonth || getCurrentPeriodMonth()).replace(/[^0-9]/g, '').slice(0, 6) || '202601';
  const existingSet = new Set((existing || []).map((r) => r.protocolo));
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const token = Math.floor(1000 + Math.random() * 9000);
    const code = `RF-${compactMonth}-${token}`;
    if (!existingSet.has(code)) return code;
  }
  return `RF-${compactMonth}-${Date.now().toString().slice(-4)}`;
}

function isAbsenceReportRecord(item: unknown): item is AbsenceReportRecord {
  if (!item || typeof item !== 'object') return false;
  const rec = item as Record<string, unknown>;
  return (
    rec.recordType === 'relatorio_faltas' &&
    typeof rec.id === 'string' &&
    typeof rec.schoolName === 'string' &&
    typeof rec.periodMonth === 'string'
  );
}

function readRawAttendanceNotesArray(): any[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(ABSENCE_REPORTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeRawAttendanceNotesArray(items: any[]): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(ABSENCE_REPORTS_STORAGE_KEY, JSON.stringify(items));
  } catch (err) {
    console.warn('[absenceReportStorage] Falha ao gravar em localStorage:', err);
  }
}

function emitAbsenceReportsUpdated(detail?: unknown): void {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(new CustomEvent(ABSENCE_REPORTS_UPDATED_EVENT, detail ? { detail } : undefined));
    window.dispatchEvent(new CustomEvent('sigre-data-synced'));
  } catch {
    // ignore
  }
}

export function getStoredAbsenceReports(schoolName?: string): AbsenceReportRecord[] {
  const reports = readRawAttendanceNotesArray()
    .filter(isAbsenceReportRecord)
    .sort((a, b) => (b._updatedAt || 0) - (a._updatedAt || 0));

  if (schoolName && schoolName.trim()) {
    return reports.filter((r) => areSameCanonicalSchool({ name: r.schoolName }, { name: schoolName }));
  }
  return reports;
}

function upsertAbsenceReportLocal(report: AbsenceReportRecord): AbsenceReportRecord[] {
  const rawAll = readRawAttendanceNotesArray();
  const nonReportNotes = rawAll.filter((item) => !isAbsenceReportRecord(item));
  const existingReports = rawAll.filter(isAbsenceReportRecord);
  const nextReports = [report, ...existingReports.filter((r) => r.id !== report.id)].sort(
    (a, b) => (b._updatedAt || 0) - (a._updatedAt || 0)
  );
  writeRawAttendanceNotesArray([...nextReports, ...nonReportNotes]);
  return nextReports;
}

function inferJustifiedFlag(rec: { justified?: boolean; observacao?: string }): boolean {
  if (typeof rec.justified === 'boolean') return rec.justified;
  const obs = String(rec.observacao || '').trim();
  if (!obs) return false;
  return !/injustificad/i.test(obs);
}

/**
 * Compila o Mapa Oficial de Assiduidade e Faltas de uma escola para um mês/período,
 * usando estritamente os registos reais do Livro de Ponto Docente e Discente.
 */
export function compileSchoolAbsenceReport(input: CompileAbsenceReportInput): AbsenceReportRecord {
  const {
    schoolId,
    schoolName,
    directorName,
    directorRole = 'Director(a) Escolar',
    authorId,
    periodMonth,
    teachers = [],
    students = [],
    directorObservations = '',
    municipio = 'Quêssua',
    provincia = 'Malanje',
  } = input;

  const bounds = getMonthDateBounds(periodMonth);
  const teacherRecordsAll = input.teacherAttendanceRecords ?? getStoredTeacherAttendance();
  const studentRecordsAll = input.studentAttendanceRecords ?? getStoredStudentAttendance();

  const knownTeacherIds = new Set(teachers.map((t) => String(t.id)));
  const knownStudentIds = new Set(students.map((s) => String(s.id)));

  const matchesSchool = (rec: { schoolId?: string; schoolName?: string }, fallbackIdMatch: boolean): boolean => {
    if (schoolId && rec.schoolId && rec.schoolId === schoolId) return true;
    if (rec.schoolName && schoolName && areSameCanonicalSchool({ name: rec.schoolName }, { name: schoolName })) {
      return true;
    }
    return fallbackIdMatch;
  };

  const inPeriod = (dateStr?: string): boolean => {
    const d = String(dateStr || '').slice(0, 10);
    if (!d) return false;
    return d >= bounds.start && d <= bounds.end;
  };

  // 1. Filtrar registos docentes do período
  const schoolTeacherRecords = teacherRecordsAll
    .filter((r) => inPeriod(r.date) && matchesSchool(r, knownTeacherIds.has(String(r.teacherId))))
    .sort((a, b) => a.date.localeCompare(b.date) || a.teacherName.localeCompare(b.teacherName));

  const teacherAbsenceRows: TeacherAbsenceReportRow[] = schoolTeacherRecords
    .filter((r) => r.status === 'falta')
    .map((r) => ({
      teacherId: r.teacherId,
      teacherName: r.teacherName || 'Docente',
      shift: r.shift || 'Manhã',
      date: r.date,
      justified: inferJustifiedFlag(r),
      observacao: String(r.observacao || '').trim() || 'Sem justificativa registada no ponto',
      recordedBy: r.recordedBy || directorName,
      recordedAt: r.recordedAt || new Date().toISOString(),
    }));

  // Agregação por docente
  const teacherMap = new Map<string, TeacherAbsenceSummaryRow>();
  schoolTeacherRecords.forEach((r) => {
    const key = String(r.teacherId || r.teacherName);
    const prev = teacherMap.get(key) || {
      teacherId: r.teacherId,
      teacherName: r.teacherName || 'Docente',
      shift: r.shift || 'Manhã',
      totalRegistos: 0,
      presencas: 0,
      faltas: 0,
      faltasJustificadas: 0,
      faltasInjustificadas: 0,
      taxaAssiduidade: null,
    };
    prev.totalRegistos += 1;
    if (r.status === 'presente') {
      prev.presencas += 1;
    } else {
      prev.faltas += 1;
      if (inferJustifiedFlag(r)) prev.faltasJustificadas += 1;
      else prev.faltasInjustificadas += 1;
    }
    prev.taxaAssiduidade =
      prev.totalRegistos > 0 ? Math.round((prev.presencas / prev.totalRegistos) * 100) : null;
    teacherMap.set(key, prev);
  });

  const teacherSummaries = Array.from(teacherMap.values()).sort(
    (a, b) => b.faltas - a.faltas || a.teacherName.localeCompare(b.teacherName)
  );

  // 2. Filtrar registos discentes do período
  const schoolStudentRecords = studentRecordsAll
    .filter((r) => inPeriod(r.date) && matchesSchool(r, knownStudentIds.has(String(r.studentId))))
    .sort((a, b) => a.date.localeCompare(b.date) || a.studentName.localeCompare(b.studentName));

  const turmaMap = new Map<
    string,
    { turma: string; studentIds: Set<string>; totalRegistos: number; presencas: number; faltas: number }
  >();
  const studentAlertMap = new Map<
    string,
    { studentId: string; studentName: string; turma: string; totalRegistos: number; faltas: number; datasFaltas: string[] }
  >();

  schoolStudentRecords.forEach((r) => {
    const turmaLabel = String(r.turma || 'Turma Geral').trim() || 'Turma Geral';
    const tEntry = turmaMap.get(turmaLabel) || {
      turma: turmaLabel,
      studentIds: new Set<string>(),
      totalRegistos: 0,
      presencas: 0,
      faltas: 0,
    };
    tEntry.studentIds.add(String(r.studentId || r.studentName));
    tEntry.totalRegistos += 1;
    if (r.status === 'presente') tEntry.presencas += 1;
    else tEntry.faltas += 1;
    turmaMap.set(turmaLabel, tEntry);

    const sKey = `${r.studentId || r.studentName}::${turmaLabel}`;
    const sEntry = studentAlertMap.get(sKey) || {
      studentId: r.studentId,
      studentName: r.studentName || 'Aluno',
      turma: turmaLabel,
      totalRegistos: 0,
      faltas: 0,
      datasFaltas: [],
    };
    sEntry.totalRegistos += 1;
    if (r.status === 'falta') {
      sEntry.faltas += 1;
      if (!sEntry.datasFaltas.includes(r.date)) sEntry.datasFaltas.push(r.date);
    }
    studentAlertMap.set(sKey, sEntry);
  });

  const studentTurmaSummaries: StudentTurmaAbsenceSummary[] = Array.from(turmaMap.values())
    .map((t) => ({
      turma: t.turma,
      totalAlunosComRegisto: t.studentIds.size,
      totalRegistos: t.totalRegistos,
      presencas: t.presencas,
      faltas: t.faltas,
      taxaAssiduidade: t.totalRegistos > 0 ? Math.round((t.presencas / t.totalRegistos) * 100) : null,
    }))
    .sort((a, b) => b.faltas - a.faltas || a.turma.localeCompare(b.turma));

  const studentAbsenceAlerts: StudentAbsenceAlertRow[] = Array.from(studentAlertMap.values())
    .filter((s) => s.faltas > 0)
    .map((s) => ({
      studentId: s.studentId,
      studentName: s.studentName,
      turma: s.turma,
      totalRegistos: s.totalRegistos,
      faltas: s.faltas,
      datasFaltas: s.datasFaltas.sort(),
      taxaAssiduidade:
        s.totalRegistos > 0 ? Math.round(((s.totalRegistos - s.faltas) / s.totalRegistos) * 100) : null,
    }))
    .sort((a, b) => b.faltas - a.faltas || a.studentName.localeCompare(b.studentName));

  // 3. Métricas globais
  const presencasDocentes = schoolTeacherRecords.filter((r) => r.status === 'presente').length;
  const faltasDocentes = teacherAbsenceRows.length;
  const faltasDocentesJustificadas = teacherAbsenceRows.filter((r) => r.justified).length;
  const faltasDocentesInjustificadas = faltasDocentes - faltasDocentesJustificadas;
  const totalRegistosDocentes = schoolTeacherRecords.length;
  const taxaAssiduidadeDocente =
    totalRegistosDocentes > 0 ? Math.round((presencasDocentes / totalRegistosDocentes) * 100) : null;

  const presencasDiscentes = schoolStudentRecords.filter((r) => r.status === 'presente').length;
  const faltasDiscentes = schoolStudentRecords.filter((r) => r.status === 'falta').length;
  const totalRegistosDiscentes = schoolStudentRecords.length;
  const taxaAssiduidadeDiscente =
    totalRegistosDiscentes > 0 ? Math.round((presencasDiscentes / totalRegistosDiscentes) * 100) : null;

  const nowIso = new Date().toISOString();
  const nowMs = Date.now();
  const existing = getStoredAbsenceReports();
  const protocolo = generateAbsenceReportProtocol(periodMonth, existing);
  const reportId = `rel-faltas-${slugifyIdPart(schoolName)}-${periodMonth}-${nowMs.toString(36).slice(-4)}`;

  return {
    id: reportId,
    recordType: 'relatorio_faltas',
    protocolo,
    ...(schoolId ? { schoolId } : {}),
    schoolName: schoolName.trim() || 'Unidade Escolar',
    municipio,
    provincia,
    anoLectivo: input.anoLectivo || resolveAcademicYearLabel(periodMonth),
    periodMonth,
    periodLabel: formatMonthLabelPt(periodMonth),
    periodStart: bounds.start,
    periodEnd: bounds.end,
    date: formatLocalDateYMD(),
    ...(authorId ? { authorId } : {}),
    submittedBy: directorName.trim() || 'Direcção Escolar',
    submittedByRole: directorRole,
    submittedAt: nowIso,
    status: 'submetido',
    summary: {
      totalDocentesEscola: Math.max(teachers.length, teacherMap.size),
      docentesComRegisto: teacherMap.size,
      totalRegistosDocentes,
      presencasDocentes,
      faltasDocentes,
      faltasDocentesJustificadas,
      faltasDocentesInjustificadas,
      taxaAssiduidadeDocente,
      totalTurmasAvaliadas: studentTurmaSummaries.length,
      totalRegistosDiscentes,
      presencasDiscentes,
      faltasDiscentes,
      taxaAssiduidadeDiscente,
      alunosComFaltas: studentAbsenceAlerts.length,
    },
    teacherAbsenceRows,
    teacherSummaries,
    studentTurmaSummaries,
    studentAbsenceAlerts,
    directorObservations: directorObservations.trim(),
    historico: [
      {
        id: `hist-${nowMs}`,
        data: nowIso,
        autor: directorName.trim() || 'Direcção Escolar',
        cargo: directorRole,
        acao: 'submetido',
        despacho: directorObservations.trim() || 'Relatório oficial remetido à Direcção Municipal da Educação.',
      },
    ],
    updatedAt: nowIso,
    _updatedAt: nowMs,
  };
}

let inFlightSyncPromise: Promise<AbsenceReportRecord[]> | null = null;
const ABSENCE_REPORT_RECEIPT_SCOPE = 'relatorio_faltas';

/**
 * Sincroniza relatórios de faltas da tabela `attendance_notes` (Supabase + Express)
 * usando recibo leve no localStorage + busca incremental (`updated_at > cursor`)
 * com fusão cirúrgica não-destrutiva por `id` (ZERO reset / ZERO tela vazia).
 */
export async function syncAbsenceReportsFromCloud(options?: {
  force?: boolean;
  schoolName?: string;
}): Promise<AbsenceReportRecord[]> {
  const filterBySchool = (list: AbsenceReportRecord[]) =>
    options?.schoolName
      ? list.filter((r) => areSameCanonicalSchool({ name: r.schoolName }, { name: options.schoolName! }))
      : list;

  if (!options?.force && inFlightSyncPromise) {
    return filterBySchool(await inFlightSyncPromise);
  }

  const localReports = getStoredAbsenceReports();
  if (!options?.force && localReports.length > 0 && isSyncReceiptFresh('attendance_notes', ABSENCE_REPORT_RECEIPT_SCOPE)) {
    return filterBySchool(localReports);
  }

  const run = (async (): Promise<AbsenceReportRecord[]> => {
    const localRaw = readRawAttendanceNotesArray();
    const nonReports = localRaw.filter((item) => !isAbsenceReportRecord(item));
    const mergedMap = new Map<string, AbsenceReportRecord>();
    localRaw.filter(isAbsenceReportRecord).forEach((r) => mergedMap.set(r.id, r));

    const ingestRows = (rows: any[]) => {
      rows.forEach((row) => {
        if (!row) return;
        if (row.deleted_at || row.deletedAt) {
          if (row.id) mergedMap.delete(String(row.id));
          return;
        }
        if (!isAbsenceReportRecord(row)) return;
        const prev = mergedMap.get(row.id);
        const rowTs = Number(row._updatedAt || Date.parse(row.updatedAt || '') || 0);
        const prevTs = prev ? Number(prev._updatedAt || Date.parse(prev.updatedAt || '') || 0) : -1;
        if (!prev || rowTs >= prevTs) {
          mergedMap.set(row.id, row);
        }
      });
    };

    const existingReceipt = getSyncReceipt('attendance_notes', ABSENCE_REPORT_RECEIPT_SCOPE);
    let cursorIso = existingReceipt?.cursorUpdatedAt || '';
    let syncedSuccessfully = false;

    if (isSupabaseConfigured()) {
      try {
        if (mergedMap.size > 0 && cursorIso) {
          const delta = await fetchIncrementalRowsSince<any>('attendance_notes', cursorIso, { limit: 150 });
          if (delta.ok) {
            ingestRows(delta.items);
            if (delta.maxUpdatedAtIso) cursorIso = delta.maxUpdatedAtIso;
            syncedSuccessfully = true;
          }
        } else {
          const remote = await fetchAllRows<any>('attendance_notes');
          if (Array.isArray(remote)) {
            ingestRows(remote);
            cursorIso = extractMaxUpdatedAtIso(remote, cursorIso) || new Date().toISOString();
            syncedSuccessfully = true;
          }
        }
      } catch (err) {
        console.warn('[absenceReportStorage] Falha ao sincronizar attendance_notes do Supabase:', err);
      }
    }

    if (!syncedSuccessfully && typeof fetch === 'function' && isExpressApiAvailable()) {
      try {
        const headers = await buildSigreAuthHeaders();
        const resp = await fetch('/api/sync-data', { headers });
        if (resp.ok) {
          const payload = await resp.json();
          const serverNotes = payload?.data?.attendanceNotes || payload?.attendanceNotes;
          if (Array.isArray(serverNotes)) {
            ingestRows(serverNotes);
            cursorIso = extractMaxUpdatedAtIso(serverNotes, cursorIso) || new Date().toISOString();
            syncedSuccessfully = true;
          }
        }
      } catch {
        // fallback silencioso
      }
    }

    const mergedReports = Array.from(mergedMap.values()).sort(
      (a, b) => (b._updatedAt || 0) - (a._updatedAt || 0)
    );
    writeRawAttendanceNotesArray([...mergedReports, ...nonReports]);
    if (syncedSuccessfully) {
      recordSyncReceipt('attendance_notes', {
        scopeId: ABSENCE_REPORT_RECEIPT_SCOPE,
        cursorUpdatedAt: cursorIso || extractMaxUpdatedAtIso(mergedReports as any[]) || new Date().toISOString(),
        etag: computeCollectionReceiptEtag(mergedReports as any[], cursorIso),
        count: mergedReports.length,
      });
    }
    emitAbsenceReportsUpdated();
    return mergedReports;
  })();

  inFlightSyncPromise = run;
  try {
    return filterBySchool(await run);
  } finally {
    inFlightSyncPromise = null;
  }
}

async function persistAbsenceReportEverywhere(report: AbsenceReportRecord): Promise<{ cloudSaved: boolean; error?: string }> {
  upsertAbsenceReportLocal(report);
  let cloudSaved = false;
  let errorMsg: string | undefined;

  if (isSupabaseConfigured()) {
    try {
      const res = await supabaseSetDocDetailed('attendance_notes', report.id, report as any, true);
      if (res.ok) {
        cloudSaved = true;
      } else {
        errorMsg = res.error || 'Erro ao persistir na nuvem';
      }
    } catch (err: any) {
      console.warn('[SIGRE AbsenceReport] Falha técnica ao sincronizar relatório de faltas:', err);
      errorMsg = 'Não foi possível confirmar o envio para o servidor central agora — o relatório permanece protegido localmente.';
    }
  }

  if (typeof fetch === 'function' && isExpressApiAvailable()) {
    try {
      const headers = await buildSigreAuthHeaders({ 'Content-Type': 'application/json' });
      const resp = await fetch('/api/sync-data', {
        method: 'POST',
        headers,
        body: JSON.stringify({ attendanceNotes: [report] }),
      });
      if (resp.ok) cloudSaved = true;
    } catch {
      // ignore local express fallback error
    }
  }

  if (cloudSaved) {
    markSyncReceiptAfterWrite('attendance_notes', {
      updatedAtIso: report.updatedAt,
      docId: report.id,
      scopeId: ABSENCE_REPORT_RECEIPT_SCOPE,
    });
  }

  emitAbsenceReportsUpdated(report);
  return { cloudSaved, error: errorMsg };
}

/**
 * Reencaminha oficialmente um Relatório de Faltas da Escola para o Administrador (DME).
 * Acto oficial imediato: persiste na tabela `attendance_notes`, gera notificação operacional
 * para a DME e grava na trilha de auditoria.
 */
export async function submitAbsenceReportToAdmin(
  report: AbsenceReportRecord
): Promise<{ ok: boolean; report: AbsenceReportRecord; cloudSaved: boolean; error?: string }> {
  const nowIso = new Date().toISOString();
  const nowMs = Date.now();
  const officialRecord: AbsenceReportRecord = {
    ...report,
    recordType: 'relatorio_faltas',
    status: 'submetido',
    submittedAt: report.submittedAt || nowIso,
    updatedAt: nowIso,
    _updatedAt: nowMs,
  };

  const persist = await persistAbsenceReportEverywhere(officialRecord);

  // Notificar Administrador (DME)
  void createOperationalNotificationConfirmed({
    roleDestino: 'admin',
    schoolId: officialRecord.schoolId,
    schoolName: officialRecord.schoolName,
    tipo: 'relatorio_faltas_submetido',
    entidadeId: officialRecord.id,
    titulo: `Relatório de Faltas Recebido, ${officialRecord.schoolName}`,
    mensagem: `Protocolo ${officialRecord.protocolo} (${officialRecord.periodLabel}): ${officialRecord.summary.faltasDocentes} falta(s) docente(s) e ${officialRecord.summary.faltasDiscentes} falta(s) discente(s). Enviado por ${officialRecord.submittedBy}.`,
    classe: officialRecord.periodLabel,
    turma: officialRecord.protocolo,
    disciplina: 'Livro de Ponto',
    trimestre: 'I',
  }).catch(() => {});

  // Auditoria institucional
  void AuditLogger.log({
    action: 'ATTENDANCE_RECORDED',
    severity: 'INFO',
    actorId: officialRecord.authorId,
    actorRole: 'diretor',
    targetId: officialRecord.id,
    targetType: 'relatorio_faltas',
    schoolId: officialRecord.schoolId,
    details: `Relatório Oficial de Faltas (${officialRecord.protocolo}, ${officialRecord.periodLabel}) reencaminhado à DME pela escola ${officialRecord.schoolName}.`,
    metadata: {
      protocolo: officialRecord.protocolo,
      periodMonth: officialRecord.periodMonth,
      faltasDocentes: officialRecord.summary.faltasDocentes,
      faltasDiscentes: officialRecord.summary.faltasDiscentes,
    },
  }).catch(() => {});

  return {
    ok: true,
    report: officialRecord,
    cloudSaved: persist.cloudSaved,
    error: persist.error,
  };
}

/**
 * Despacho da Administração / DME sobre um Relatório de Faltas recebido:
 * - 'homologado': Visto / Homologação oficial da DME
 * - 'devolvido': Devolução à Direcção Escolar para esclarecimento/rectificação
 */
export async function reviewAbsenceReportByAdmin(params: {
  reportId: string;
  decision: 'homologado' | 'devolvido';
  despacho: string;
  adminName: string;
  adminId?: string;
}): Promise<{ ok: boolean; report?: AbsenceReportRecord; cloudSaved: boolean; error?: string }> {
  const existing = getStoredAbsenceReports().find((r) => r.id === params.reportId);
  if (!existing) {
    return { ok: false, cloudSaved: false, error: 'Relatório de faltas não encontrado.' };
  }

  const nowIso = new Date().toISOString();
  const nowMs = Date.now();
  const cleanDespacho =
    params.despacho.trim() ||
    (params.decision === 'homologado'
      ? 'Visto e homologado pela Direcção Municipal da Educação do Quêssua.'
      : 'Devolvido à Direcção Escolar para esclarecimento complementar.');

  const updated: AbsenceReportRecord = {
    ...existing,
    status: params.decision,
    dmeDespacho: cleanDespacho,
    dmeReviewedBy: params.adminName.trim() || 'Administrador Central (DME)',
    dmeReviewedAt: nowIso,
    historico: [
      {
        id: `hist-${nowMs}`,
        data: nowIso,
        autor: params.adminName.trim() || 'Administrador Central (DME)',
        cargo: 'Direcção Municipal da Educação (DME)',
        acao: params.decision,
        despacho: cleanDespacho,
      },
      ...(existing.historico || []),
    ],
    updatedAt: nowIso,
    _updatedAt: nowMs,
  };

  const persist = await persistAbsenceReportEverywhere(updated);

  // Notificar a Direcção Escolar sobre o despacho da DME
  void createOperationalNotificationConfirmed({
    roleDestino: 'diretor',
    schoolId: updated.schoolId,
    schoolName: updated.schoolName,
    tipo: params.decision === 'homologado' ? 'relatorio_faltas_homologado' : 'relatorio_faltas_devolvido',
    entidadeId: updated.id,
    titulo:
      params.decision === 'homologado'
        ? `Relatório de Faltas Homologado (${updated.protocolo})`
        : `Relatório de Faltas Devolvido (${updated.protocolo})`,
    mensagem: `${updated.periodLabel}: ${cleanDespacho}`,
    classe: updated.periodLabel,
    turma: updated.protocolo,
    disciplina: 'Livro de Ponto',
    trimestre: 'I',
  }).catch(() => {});

  // Auditoria institucional
  void AuditLogger.log({
    action: 'ATTENDANCE_RECORDED',
    severity: params.decision === 'devolvido' ? 'WARNING' : 'INFO',
    actorId: params.adminId,
    actorRole: 'admin',
    targetId: updated.id,
    targetType: 'relatorio_faltas',
    schoolId: updated.schoolId,
    details: `Despacho DME (${params.decision.toUpperCase()}) no Relatório de Faltas ${updated.protocolo} (${updated.schoolName}, ${updated.periodLabel}).`,
    metadata: {
      protocolo: updated.protocolo,
      decision: params.decision,
      despacho: cleanDespacho,
    },
  }).catch(() => {});

  return {
    ok: true,
    report: updated,
    cloudSaved: persist.cloudSaved,
    error: persist.error,
  };
}
