import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeScheduleDay,
  parsePeriodMinutes,
  doPeriodsOverlap,
  computeTotalWeeklyHours,
  formatWeeklyHours,
  sortScheduleItems,
  normalizeTeacherSchedule,
  findScheduleConflict,
  groupScheduleByDay,
  deriveScheduleShiftSummary,
  areSchedulesEqual,
} from '../utils/teacherSchedule';
import type { TeacherScheduleItem } from '../types';

describe('teacherSchedule helpers', () => {
  it('normalizes weekday names consistently', () => {
    assert.equal(normalizeScheduleDay('Segunda-feira'), 'Segunda');
    assert.equal(normalizeScheduleDay('terca-feira'), 'Terça');
    assert.equal(normalizeScheduleDay('QUARTA'), 'Quarta');
    assert.equal(normalizeScheduleDay('Sexta-feira'), 'Sexta');
    assert.equal(normalizeScheduleDay('sabado'), 'Sábado');
    assert.equal(normalizeScheduleDay('Segunda a Sexta'), 'Segunda a Sexta');
  });

  it('parses period strings in multiple formats', () => {
    assert.deepEqual(parsePeriodMinutes('07h30 - 09h10'), { start: 450, end: 550 });
    assert.deepEqual(parsePeriodMinutes('07:30-09:10'), { start: 450, end: 550 });
    assert.deepEqual(parsePeriodMinutes('13h00 às 14h40'), { start: 780, end: 880 });
    assert.equal(parsePeriodMinutes('09h10 - 07h30'), null);
    assert.equal(parsePeriodMinutes('invalid'), null);
  });

  it('detects overlapping periods without flagging adjacent slots', () => {
    assert.equal(doPeriodsOverlap('07h30 - 09h10', '09h10 - 10h50'), false);
    assert.equal(doPeriodsOverlap('07h30 - 09h10', '08h30 - 10h00'), true);
    assert.equal(doPeriodsOverlap('07h30 - 09h10', '07:30 - 09:10'), true);
    assert.equal(doPeriodsOverlap('07h30 - 09h10', '13h00 - 14h40'), false);
  });

  it('calculates real weekly hours and formats cleanly', () => {
    const items: TeacherScheduleItem[] = [
      { day: 'Segunda', period: '07h30 - 09h10', subject: 'Matemática', room: 'Sala 01' }, // 100m
      { day: 'Quarta', period: '09h20 - 11h00', subject: 'Física', room: 'Sala 02' }, // 100m
    ];
    const hours = computeTotalWeeklyHours(items);
    assert.equal(hours, 3.33);
    assert.equal(formatWeeklyHours(hours), '3h20/sem');
    assert.equal(formatWeeklyHours(4), '4h/sem');
    assert.equal(formatWeeklyHours(0), '0h/sem');
  });

  it('sorts schedule items by weekday and start time', () => {
    const unsorted: TeacherScheduleItem[] = [
      { day: 'Quarta', period: '13h00 - 14h40', subject: 'História', room: 'Sala 03' },
      { day: 'Segunda', period: '09h20 - 11h00', subject: 'Português', room: 'Sala 01' },
      { day: 'Segunda', period: '07h30 - 09h10', subject: 'Matemática', room: 'Sala 01' },
      { day: 'Terça', period: '07h30 - 09h10', subject: 'Biologia', room: 'Sala 02' },
    ];
    const sorted = sortScheduleItems(unsorted);
    assert.deepEqual(
      sorted.map((s) => `${s.day} ${s.period}`),
      [
        'Segunda 07h30 - 09h10',
        'Segunda 09h20 - 11h00',
        'Terça 07h30 - 09h10',
        'Quarta 13h00 - 14h40',
      ]
    );
  });

  it('normalizes legacy keys and drops incomplete rows', () => {
    const raw = [
      { dia: 'Terça-feira', horario: '07:30 - 09:00', disciplina: 'Matemática', sala: 'Sala 04', classe: '7ª Classe', turma: 'Turma B' },
      { day: '', period: '07h30 - 09h10', subject: 'Sem Dia', room: 'Sala 01' },
    ];
    const normalized = normalizeTeacherSchedule(raw);
    assert.equal(normalized.length, 1);
    assert.equal(normalized[0].day, 'Terça');
    assert.equal(normalized[0].subject, 'Matemática');
    assert.equal(normalized[0].room, 'Sala 04');
    assert.equal(normalized[0].gradeClass, '7ª Classe');
    assert.equal(normalized[0].turma, 'Turma B');
    assert.equal(normalized[0].shift, 'Manhã');
    assert.equal(normalized[0].durationHours, 1.5);
  });

  it('detects teacher, room, and turma conflicts accurately', () => {
    const ownSchedule: TeacherScheduleItem[] = [
      { id: 'slot-1', day: 'Segunda', period: '07h30 - 09h10', subject: 'Matemática', room: 'Sala 01', gradeClass: '4ª Classe', turma: 'Turma A' },
    ];
    const otherTeachers = [
      {
        id: 'prof-2',
        name: 'Maria Silva',
        schedule: [
          { id: 'slot-2', day: 'Terça', period: '07h30 - 09h10', subject: 'Português', room: 'Sala 02', gradeClass: '5ª Classe', turma: 'Turma B' },
        ],
      },
    ];

    // Teacher overlap
    const teacherConflict = findScheduleConflict({
      candidate: { day: 'Segunda', period: '08h00 - 09h30', subject: 'Física', room: 'Sala 05' },
      teacherId: 'prof-1',
      teacherSchedule: ownSchedule,
      otherSchoolTeachers: otherTeachers,
    });
    assert.equal(teacherConflict?.type, 'teacher');

    // Editing self should NOT conflict with itself
    const selfEdit = findScheduleConflict({
      candidate: { id: 'slot-1', day: 'Segunda', period: '07h30 - 09h10', subject: 'Matemática', room: 'Sala 01' },
      teacherId: 'prof-1',
      teacherSchedule: ownSchedule,
      otherSchoolTeachers: otherTeachers,
      excludeId: 'slot-1',
    });
    assert.equal(selfEdit, null);

    // Adjacent slot should NOT conflict
    const adjacent = findScheduleConflict({
      candidate: { day: 'Segunda', period: '09h10 - 10h50', subject: 'Física', room: 'Sala 01' },
      teacherId: 'prof-1',
      teacherSchedule: ownSchedule,
      otherSchoolTeachers: otherTeachers,
    });
    assert.equal(adjacent, null);

    // Room overlap with another teacher
    const roomConflict = findScheduleConflict({
      candidate: { day: 'Terça', period: '07h30 - 09h10', subject: 'Ciências', room: 'Sala 02', gradeClass: '6ª Classe', turma: 'Turma C' },
      teacherId: 'prof-1',
      teacherSchedule: ownSchedule,
      otherSchoolTeachers: otherTeachers,
    });
    assert.equal(roomConflict?.type, 'room');
    assert.equal(roomConflict?.conflictingTeacherName, 'Maria Silva');

    // Turma overlap with another teacher in a different room
    const turmaConflict = findScheduleConflict({
      candidate: { day: 'Terça', period: '08h00 - 09h30', subject: 'Educação Física', room: 'Ginásio', gradeClass: '5ª Classe', turma: 'Turma B' },
      teacherId: 'prof-1',
      teacherSchedule: ownSchedule,
      otherSchoolTeachers: otherTeachers,
    });
    assert.equal(turmaConflict?.type, 'turma');
    assert.equal(turmaConflict?.conflictingTeacherName, 'Maria Silva');
  });

  it('groups schedule by day and derives shift summary', () => {
    const items: TeacherScheduleItem[] = [
      { day: 'Segunda', period: '07h30 - 09h10', subject: 'Matemática', room: 'Sala 01', shift: 'Manhã' },
      { day: 'Segunda', period: '09h20 - 11h00', subject: 'Física', room: 'Sala 01', shift: 'Manhã' },
      { day: 'Quarta', period: '13h00 - 14h40', subject: 'Química', room: 'Lab 1', shift: 'Tarde' },
    ];
    const grouped = groupScheduleByDay(items);
    assert.equal(grouped.length, 2);
    assert.equal(grouped[0].day, 'Segunda');
    assert.equal(grouped[0].items.length, 2);
    assert.equal(grouped[1].day, 'Quarta');

    const summary = deriveScheduleShiftSummary(items);
    assert.equal(summary, 'Manhã e Tarde · 07h30 às 14h40');
    assert.equal(deriveScheduleShiftSummary([], 'Tarde'), 'Tarde');
  });

  it('compares schedules accurately for reactive updates', () => {
    const a: TeacherScheduleItem[] = [
      { day: 'Segunda', period: '07h30 - 09h10', subject: 'Matemática', room: 'Sala 01' },
    ];
    const b: TeacherScheduleItem[] = [
      { day: 'Segunda-feira', period: '07h30 - 09h10', subject: 'Matemática', room: 'Sala 01' },
    ];
    const c: TeacherScheduleItem[] = [
      { day: 'Segunda', period: '09h20 - 11h00', subject: 'Matemática', room: 'Sala 01' },
    ];
    assert.equal(areSchedulesEqual(a, b), true);
    assert.equal(areSchedulesEqual(a, c), false);
  });
});
