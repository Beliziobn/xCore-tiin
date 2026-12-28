import type { TeacherScheduleItem } from '../types';

export type { TeacherScheduleItem };

export const SCHEDULE_DAYS = [
  'Segunda',
  'Terça',
  'Quarta',
  'Quinta',
  'Sexta',
  'Sábado',
] as const;

export type ScheduleDay = (typeof SCHEDULE_DAYS)[number];

export interface SchedulePeriodPreset {
  label: string;
  value: string;
  shift: 'Manhã' | 'Tarde' | 'Noite';
}

export const SCHEDULE_PERIOD_PRESETS: SchedulePeriodPreset[] = [
  { label: '07h30 - 09h10 (Manhã)', value: '07h30 - 09h10', shift: 'Manhã' },
  { label: '09h20 - 11h00 (Manhã)', value: '09h20 - 11h00', shift: 'Manhã' },
  { label: '11h10 - 12h50 (Manhã)', value: '11h10 - 12h50', shift: 'Manhã' },
  { label: '13h00 - 14h40 (Tarde)', value: '13h00 - 14h40', shift: 'Tarde' },
  { label: '14h50 - 16h30 (Tarde)', value: '14h50 - 16h30', shift: 'Tarde' },
  { label: '16h40 - 18h20 (Tarde)', value: '16h40 - 18h20', shift: 'Tarde' },
  { label: '18h30 - 20h10 (Noite)', value: '18h30 - 20h10', shift: 'Noite' },
  { label: '20h20 - 22h00 (Noite)', value: '20h20 - 22h00', shift: 'Noite' },
];

const DAY_INDEX_MAP = new Map<string, number>([
  ['segunda', 0],
  ['terca', 1],
  ['quarta', 2],
  ['quinta', 3],
  ['sexta', 4],
  ['sabado', 5],
  ['domingo', 6],
]);

function stripDiacritics(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

function normToken(value: string | undefined | null): string {
  return stripDiacritics(String(value || '').trim().toLowerCase()).replace(/\s+/g, ' ');
}

export function normalizeScheduleDay(day: string | undefined | null): string {
  const raw = String(day || '').trim();
  if (!raw) return '';
  const cleaned = normToken(raw);
  if (cleaned.includes('segunda a sexta') || cleaned.includes('segunda-a-sexta')) {
    return 'Segunda a Sexta';
  }
  if (cleaned.startsWith('seg')) return 'Segunda';
  if (cleaned.startsWith('ter')) return 'Terça';
  if (cleaned.startsWith('qua')) return 'Quarta';
  if (cleaned.startsWith('qui')) return 'Quinta';
  if (cleaned.startsWith('sex')) return 'Sexta';
  if (cleaned.startsWith('sab')) return 'Sábado';
  if (cleaned.startsWith('dom')) return 'Domingo';
  return raw;
}

export function formatScheduleDayFull(day: string): string {
  const norm = normalizeScheduleDay(day);
  if (norm === 'Segunda') return 'Segunda-feira';
  if (norm === 'Terça') return 'Terça-feira';
  if (norm === 'Quarta') return 'Quarta-feira';
  if (norm === 'Quinta') return 'Quinta-feira';
  if (norm === 'Sexta') return 'Sexta-feira';
  return norm;
}

export function parseTimeTokenMinutes(token: string): number | null {
  const match = String(token || '')
    .trim()
    .match(/^(\d{1,2})\s*[:hH]\s*(\d{2})$/);
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return null;
  if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) return null;
  return hours * 60 + minutes;
}

export function parsePeriodMinutes(period: string | undefined | null): { start: number; end: number } | null {
  const raw = String(period || '').trim();
  if (!raw) return null;
  const normalized = raw.replace(/\s+(às|as|ate|até|a)\s+/gi, ' - ').replace(/[–—]/g, '-');
  const parts = normalized.split('-').map((p) => p.trim()).filter(Boolean);
  if (parts.length !== 2) return null;
  const start = parseTimeTokenMinutes(parts[0]);
  const end = parseTimeTokenMinutes(parts[1]);
  if (start === null || end === null || end <= start) return null;
  return { start, end };
}

export function formatMinutesAsClock(totalMinutes: number): string {
  const safe = Math.max(0, Math.round(totalMinutes));
  const h = Math.floor(safe / 60) % 24;
  const m = safe % 60;
  return `${String(h).padStart(2, '0')}h${String(m).padStart(2, '0')}`;
}

export function inferShiftFromPeriod(
  period: string | undefined | null,
  fallback?: 'Manhã' | 'Tarde' | 'Noite' | 'Integral'
): 'Manhã' | 'Tarde' | 'Noite' | 'Integral' {
  const parsed = parsePeriodMinutes(period);
  if (parsed) {
    if (parsed.start < 12 * 60 + 30) return 'Manhã';
    if (parsed.start < 18 * 60) return 'Tarde';
    return 'Noite';
  }
  return fallback || 'Manhã';
}

export function doPeriodsOverlap(a: string, b: string): boolean {
  const parsedA = parsePeriodMinutes(a);
  const parsedB = parsePeriodMinutes(b);
  if (parsedA && parsedB) {
    return parsedA.start < parsedB.end && parsedB.start < parsedA.end;
  }
  return normToken(a) === normToken(b) && normToken(a).length > 0;
}

export function computeScheduleDurationHours(
  period: string | undefined | null,
  explicitDuration?: number
): number {
  if (typeof explicitDuration === 'number' && Number.isFinite(explicitDuration) && explicitDuration > 0) {
    return explicitDuration;
  }
  const parsed = parsePeriodMinutes(period);
  if (parsed) {
    return (parsed.end - parsed.start) / 60;
  }
  return 0;
}

export function computeTotalWeeklyHours(schedule: TeacherScheduleItem[] | undefined | null): number {
  if (!Array.isArray(schedule) || schedule.length === 0) return 0;
  const totalMinutes = schedule.reduce((acc, item) => {
    const parsed = parsePeriodMinutes(item?.period);
    if (parsed) {
      return acc + (parsed.end - parsed.start);
    }
    if (typeof item?.durationHours === 'number' && Number.isFinite(item.durationHours) && item.durationHours > 0) {
      return acc + item.durationHours * 60;
    }
    return acc;
  }, 0);
  return Math.round((totalMinutes / 60) * 100) / 100;
}

export function formatWeeklyHours(hours: number): string {
  if (!Number.isFinite(hours) || hours <= 0) return '0h/sem';
  const totalMinutes = Math.round(hours * 60);
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  if (m === 0) return `${h}h/sem`;
  return `${h}h${String(m).padStart(2, '0')}/sem`;
}

export function createScheduleItemId(item: Pick<TeacherScheduleItem, 'day' | 'period' | 'subject' | 'room' | 'gradeClass' | 'turma'>): string {
  const base = [
    normToken(normalizeScheduleDay(item.day)),
    normToken(item.period).replace(/[^a-z0-9]/g, ''),
    normToken(item.room).replace(/[^a-z0-9]/g, ''),
    normToken(item.gradeClass).replace(/[^a-z0-9]/g, ''),
    normToken(item.turma).replace(/[^a-z0-9]/g, ''),
    normToken(item.subject).replace(/[^a-z0-9]/g, '').slice(0, 16),
  ]
    .filter(Boolean)
    .join('-');
  return `sch-${base || 'slot'}-${Math.random().toString(36).slice(2, 7)}`;
}

export function sortScheduleItems(items: TeacherScheduleItem[]): TeacherScheduleItem[] {
  return [...items].sort((a, b) => {
    const dayA = normToken(normalizeScheduleDay(a.day));
    const dayB = normToken(normalizeScheduleDay(b.day));
    const idxA = DAY_INDEX_MAP.has(dayA) ? (DAY_INDEX_MAP.get(dayA) as number) : 99;
    const idxB = DAY_INDEX_MAP.has(dayB) ? (DAY_INDEX_MAP.get(dayB) as number) : 99;
    if (idxA !== idxB) return idxA - idxB;

    const pA = parsePeriodMinutes(a.period);
    const pB = parsePeriodMinutes(b.period);
    if (pA && pB && pA.start !== pB.start) return pA.start - pB.start;
    if (pA && !pB) return -1;
    if (!pA && pB) return 1;

    return String(a.period || '').localeCompare(String(b.period || ''), 'pt');
  });
}

export function normalizeTeacherSchedule(raw: unknown): TeacherScheduleItem[] {
  if (!Array.isArray(raw)) return [];
  const normalized: TeacherScheduleItem[] = [];
  raw.forEach((entry, idx) => {
    if (!entry || typeof entry !== 'object') return;
    const obj = entry as Record<string, unknown>;
    const day = normalizeScheduleDay(String(obj.day ?? obj.dia ?? ''));
    const period = String(obj.period ?? obj.horario ?? '').trim();
    const subject = String(obj.subject ?? obj.disciplina ?? '').trim();
    const room = String(obj.room ?? obj.sala ?? '').trim() || 'A definir';
    if (!day || !period || !subject) return;

    const gradeClass = String(obj.gradeClass ?? obj.classe ?? '').trim() || undefined;
    const turma = String(obj.turma ?? '').trim() || undefined;
    const turmaId = String(obj.turmaId ?? '').trim() || undefined;
    const rawShift = String(obj.shift ?? obj.turno ?? '').trim();
    const shift: TeacherScheduleItem['shift'] =
      rawShift === 'Manhã' || rawShift === 'Tarde' || rawShift === 'Noite' || rawShift === 'Integral'
        ? rawShift
        : inferShiftFromPeriod(period);
    const durationHours =
      typeof obj.durationHours === 'number' && Number.isFinite(obj.durationHours) && obj.durationHours > 0
        ? obj.durationHours
        : computeScheduleDurationHours(period) || undefined;
    const id =
      typeof obj.id === 'string' && obj.id.trim()
        ? obj.id.trim()
        : `sch-${normToken(day)}-${idx}-${normToken(period).replace(/[^a-z0-9]/g, '')}`;

    normalized.push({
      id,
      day,
      period,
      subject,
      room,
      ...(gradeClass ? { gradeClass } : {}),
      ...(turma ? { turma } : {}),
      ...(turmaId ? { turmaId } : {}),
      shift,
      ...(durationHours ? { durationHours } : {}),
    });
  });

  return sortScheduleItems(normalized);
}

export function areSchedulesEqual(
  a: TeacherScheduleItem[] | undefined | null,
  b: TeacherScheduleItem[] | undefined | null
): boolean {
  const normA = Array.isArray(a) ? a : [];
  const normB = Array.isArray(b) ? b : [];
  if (normA.length !== normB.length) return false;
  return normA.every((itemA, idx) => {
    const itemB = normB[idx];
    return (
      normalizeScheduleDay(itemA.day) === normalizeScheduleDay(itemB.day) &&
      String(itemA.period || '').trim() === String(itemB.period || '').trim() &&
      String(itemA.subject || '').trim() === String(itemB.subject || '').trim() &&
      String(itemA.room || '').trim() === String(itemB.room || '').trim() &&
      String(itemA.gradeClass || '').trim() === String(itemB.gradeClass || '').trim() &&
      String(itemA.turma || '').trim() === String(itemB.turma || '').trim()
    );
  });
}

export interface ScheduleConflict {
  type: 'teacher' | 'room' | 'turma';
  message: string;
  conflictingTeacherName?: string;
  conflictingSlot?: TeacherScheduleItem;
}

export interface SchoolTeacherScheduleSource {
  id?: string;
  name?: string;
  schoolId?: string;
  schoolName?: string;
  schedule?: TeacherScheduleItem[];
  registrationData?: {
    id?: string;
    nomeCompleto?: string;
    schedule?: TeacherScheduleItem[];
  };
}

function isPlaceholderRoom(room: string | undefined): boolean {
  const n = normToken(room);
  return !n || n === 'a definir' || n === 'por definir' || n === 'sala por confirmar' || n === '---';
}

function isPlaceholderTurma(turma: string | undefined): boolean {
  const n = normToken(turma);
  return !n || n === '---' || n === 'a definir' || n === 'sem turma';
}

function doesDayOverlap(dayA: string, dayB: string): boolean {
  const a = normToken(normalizeScheduleDay(dayA));
  const b = normToken(normalizeScheduleDay(dayB));
  if (!a || !b) return false;
  if (a === b) return true;
  const weekdays = new Set(['segunda', 'terca', 'quarta', 'quinta', 'sexta']);
  if (a === 'segunda a sexta' && weekdays.has(b)) return true;
  if (b === 'segunda a sexta' && weekdays.has(a)) return true;
  return false;
}

export function findScheduleConflict(params: {
  candidate: TeacherScheduleItem;
  teacherId?: string;
  teacherSchedule: TeacherScheduleItem[];
  otherSchoolTeachers?: SchoolTeacherScheduleSource[];
  excludeIndex?: number | null;
  excludeId?: string | null;
}): ScheduleConflict | null {
  const {
    candidate,
    teacherId,
    teacherSchedule,
    otherSchoolTeachers = [],
    excludeIndex = null,
    excludeId = null,
  } = params;

  const candDay = normalizeScheduleDay(candidate.day);
  const candPeriod = String(candidate.period || '').trim();
  const candRoom = normToken(candidate.room);
  const candGrade = normToken(candidate.gradeClass);
  const candTurma = normToken(candidate.turma);

  if (!candDay || !candPeriod) return null;

  // 1. Conflict with the same teacher's existing schedule
  for (let i = 0; i < teacherSchedule.length; i++) {
    if (excludeIndex !== null && excludeIndex === i) continue;
    const slot = teacherSchedule[i];
    if (excludeId && slot.id && slot.id === excludeId) continue;
    if (!doesDayOverlap(candDay, slot.day)) continue;
    if (!doPeriodsOverlap(candPeriod, slot.period)) continue;

    return {
      type: 'teacher',
      message: `O docente já tem aula em ${normalizeScheduleDay(slot.day)} (${slot.period}) — ${slot.subject}${slot.room ? `, ${slot.room}` : ''}.`,
      conflictingSlot: slot,
    };
  }

  // 2. Conflicts with other teachers in the same school (Room or Turma)
  for (const other of otherSchoolTeachers) {
    if (!other) continue;
    const otherId = String(other.id || other.registrationData?.id || '').trim();
    if (teacherId && otherId && otherId === String(teacherId).trim()) continue;

    const otherSlots = Array.isArray(other.schedule)
      ? other.schedule
      : Array.isArray(other.registrationData?.schedule)
        ? other.registrationData.schedule
        : [];
    const otherName = String(other.name || other.registrationData?.nomeCompleto || 'Outro docente').trim();

    for (const slot of otherSlots) {
      if (!slot || !doesDayOverlap(candDay, slot.day) || !doPeriodsOverlap(candPeriod, slot.period)) {
        continue;
      }

      // 2a. Room conflict
      if (!isPlaceholderRoom(candidate.room) && candRoom === normToken(slot.room)) {
        return {
          type: 'room',
          conflictingTeacherName: otherName,
          conflictingSlot: slot,
          message: `A ${candidate.room} já está ocupada em ${normalizeScheduleDay(slot.day)} (${slot.period}) por ${otherName} (${slot.subject}).`,
        };
      }

      // 2b. Turma/Class conflict (cannot have 2 teachers in the same turma at the same time)
      const slotGrade = normToken(slot.gradeClass);
      const slotTurma = normToken(slot.turma);
      if (
        candGrade &&
        candTurma &&
        !isPlaceholderTurma(candidate.turma) &&
        slotGrade &&
        slotTurma &&
        !isPlaceholderTurma(slot.turma) &&
        candGrade === slotGrade &&
        candTurma === slotTurma
      ) {
        return {
          type: 'turma',
          conflictingTeacherName: otherName,
          conflictingSlot: slot,
          message: `A ${candidate.gradeClass} (${candidate.turma}) já tem aula em ${normalizeScheduleDay(slot.day)} (${slot.period}) com ${otherName} (${slot.subject}).`,
        };
      }
    }
  }

  return null;
}

export function resolveTeacherScheduleFromRecords(
  ...sources: Array<{ schedule?: unknown; registrationData?: { schedule?: unknown } } | null | undefined>
): TeacherScheduleItem[] {
  for (const src of sources) {
    if (!src) continue;
    if (Array.isArray(src.schedule)) {
      return normalizeTeacherSchedule(src.schedule);
    }
    if (Array.isArray(src.registrationData?.schedule)) {
      return normalizeTeacherSchedule(src.registrationData.schedule);
    }
  }
  return [];
}

export function groupScheduleByDay(schedule: TeacherScheduleItem[]): Array<{
  day: string;
  items: TeacherScheduleItem[];
}> {
  const sorted = sortScheduleItems(normalizeTeacherSchedule(schedule));
  const groups = new Map<string, TeacherScheduleItem[]>();
  for (const item of sorted) {
    const key = normalizeScheduleDay(item.day);
    const arr = groups.get(key) || [];
    arr.push(item);
    groups.set(key, arr);
  }
  return Array.from(groups.entries()).map(([day, items]) => ({ day, items }));
}

export function deriveScheduleShiftSummary(
  schedule: TeacherScheduleItem[] | undefined | null,
  fallbackPeriodo?: string
): string {
  const normalized = normalizeTeacherSchedule(schedule);
  if (normalized.length === 0) {
    return fallbackPeriodo || 'Sem horário atribuído';
  }
  let minStart = Infinity;
  let maxEnd = -Infinity;
  const shifts = new Set<string>();

  for (const item of normalized) {
    if (item.shift) shifts.add(item.shift);
    const parsed = parsePeriodMinutes(item.period);
    if (parsed) {
      if (parsed.start < minStart) minStart = parsed.start;
      if (parsed.end > maxEnd) maxEnd = parsed.end;
    }
  }

  const shiftLabel = Array.from(shifts).join(' e ') || fallbackPeriodo || 'Regular';
  if (Number.isFinite(minStart) && Number.isFinite(maxEnd) && maxEnd > minStart) {
    return `${shiftLabel} · ${formatMinutesAsClock(minStart)} às ${formatMinutesAsClock(maxEnd)}`;
  }
  return shiftLabel;
}
