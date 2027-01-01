import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { sessionsData } from '../data/sessionsData';
import { resolveExplicitActionText } from '../components/StatCards';
import {
  buildAdminMissionSummary,
  buildDirectorMissionSummary,
  buildTeacherMissionSummary,
  formatOldestPendingAge,
  resolveCurrentAcademicTrimestre,
} from '../components/common/RoleMissionCockpit';
import { formatLocalDateYMD } from '../utils/attendanceStorage';

const ROOT = process.cwd();
const readSource = (relPath: string) => fs.readFileSync(path.join(ROOT, relPath), 'utf-8');

describe('Phase 4 — Missão por Cargo, Primeiro Minuto Sem Atrito & Fecho Anti-Frankenstein', () => {
  it('sessionsData não contém nenhum actionText "Ver mais" nem isClickable: false em nenhum cargo', () => {
    const roles = ['admin', 'diretor', 'professor'] as const;
    roles.forEach((role) => {
      const cards = sessionsData[role].cards;
      assert.ok(cards.length > 0, `expected cards for ${role}`);
      cards.forEach((card) => {
        assert.equal(card.isClickable, true, `card ${card.id} must be clickable`);
        assert.ok(card.actionText && card.actionText.trim().length > 0, `card ${card.id} must have explicit actionText`);
        assert.notEqual(
          card.actionText.trim().toLowerCase(),
          'ver mais',
          `card ${card.id} must not use blind CTA "Ver mais"`
        );
      });
    });
  });

  it('StatCards.tsx e App.tsx não mantêm cards mortos nem fallback "Ver mais"', () => {
    const statCardsSrc = readSource('src/components/StatCards.tsx');
    const appSrc = readSource('src/App.tsx');

    assert.doesNotMatch(statCardsSrc, /actionText\s*:\s*['"]Ver mais['"]/i);
    assert.doesNotMatch(statCardsSrc, /isClickable\s*:\s*false/);
    assert.equal(
      resolveExplicitActionText({ id: 'admin-menor-desempenho', title: 'Alerta', value: '2', icon: 'flag', actionText: 'Ver mais' }),
      'Ver escolas em atraso'
    );
    assert.ok(appSrc.includes('RoleMissionCockpit'));
    assert.ok(!appSrc.includes('if (card.isClickable === false) return;'));
  });

  it('buildTeacherMissionSummary calcula Integridade das Cadernetas e prioriza próxima turma pendente', () => {
    const summary = buildTeacherMissionSummary({
      activeTrimestre: 'I',
      assignments: [
        { id: 'asg-1', gradeClass: '8ª Classe', turma: 'Turma A', subject: 'Matemática', room: 'Sala 1', shift: 'Manhã' },
        { id: 'asg-2', gradeClass: '8ª Classe', turma: 'Turma B', subject: 'Matemática', room: 'Sala 2', shift: 'Manhã' },
        { id: 'asg-3', gradeClass: '9ª Classe', turma: 'Turma A', subject: 'Física', room: 'Sala 3', shift: 'Tarde' },
      ],
      studentsCountByTurma: new Map([
        ['8ª Classe::Turma A', 2],
        ['8ª Classe::Turma B', 2],
        ['9ª Classe::Turma A', 2],
      ]),
      miniPautas: [
        {
          id: 'mp-1',
          schoolName: 'Escola Primária N.º 166',
          classe: '8ª Classe',
          turma: 'Turma A',
          disciplina: 'Matemática',
          teacherId: 't-1',
          teacherName: 'Prof. Manuel',
          status: 'homologada',
          updatedAt: '2027-01-01T00:00:00Z',
          rows: [
            { studentId: 's1', studentName: 'Ana', t1: { mac: 14, npt: 15, mt: 15 } } as any,
            { studentId: 's2', studentName: 'João', t1: { mac: 12, npt: 13, mt: 13 } } as any,
          ],
        } as any,
        {
          id: 'mp-2',
          schoolName: 'Escola Primária N.º 166',
          classe: '8ª Classe',
          turma: 'Turma B',
          disciplina: 'Matemática',
          teacherId: 't-1',
          teacherName: 'Prof. Manuel',
          status: 'rascunho',
          updatedAt: '2027-01-01T00:00:00Z',
          rows: [
            { studentId: 's3', studentName: 'Carla', t1: { mac: 16, npt: 16, mt: 16 } } as any,
            { studentId: 's4', studentName: 'Pedro', t1: { mac: 11, npt: 12, mt: 12 } } as any,
          ],
        } as any,
        {
          id: 'mp-3',
          schoolName: 'Escola Primária N.º 166',
          classe: '9ª Classe',
          turma: 'Turma A',
          disciplina: 'Física',
          teacherId: 't-1',
          teacherName: 'Prof. Manuel',
          status: 'rascunho',
          updatedAt: '2027-01-01T00:00:00Z',
          rows: [
            { studentId: 's5', studentName: 'Luísa', t1: { mac: 0, npt: 0, mt: 0 } } as any,
            { studentId: 's6', studentName: 'Mateus', t1: { mac: 14, npt: 14, mt: 14 } } as any,
          ],
        } as any,
      ],
    });

    assert.equal(summary.items.length, 3);
    assert.equal(summary.sealedCount, 1);
    assert.equal(summary.readyCount, 1);
    assert.equal(summary.draftCount, 1);
    assert.equal(summary.nextTarget?.classe, '9ª Classe');
    assert.equal(summary.nextTarget?.disciplina, 'Física');
    assert.equal(summary.completionPercent, 50);
  });

  it('buildDirectorMissionSummary apura pautas a homologar, ponto de hoje, comunicados e fecho trimestral', () => {
    const today = formatLocalDateYMD();
    const summary = buildDirectorMissionSummary({
      schoolName: 'Complexo Escolar N.º 269',
      schoolTeachersCount: 10,
      schoolTurmaKeys: ['7ª Classe::Turma A', '8ª Classe::Turma B'],
      pendingDmeAnnouncementsCount: 2,
      todayAttendanceRecords: [
        {
          id: 'att-1',
          teacherId: 't-1',
          teacherName: 'Prof. Ana',
          schoolName: 'Complexo Escolar N.º 269',
          date: today,
          status: 'presente',
        } as any,
        {
          id: 'att-2',
          teacherId: 't-2',
          teacherName: 'Prof. Paulo',
          schoolName: 'Complexo Escolar N.º 269',
          date: today,
          status: 'presente',
        } as any,
      ],
      miniPautas: [
        {
          id: 'mp-dir-1',
          schoolName: 'Complexo Escolar N.º 269',
          classe: '7ª Classe',
          turma: 'Turma A',
          disciplina: 'Língua Portuguesa',
          teacherName: 'Prof. Ana',
          status: 'homologada',
          trimestresSubmetidos: ['I'],
          rows: [],
        } as any,
        {
          id: 'mp-dir-2',
          schoolName: 'Complexo Escolar N.º 269',
          classe: '8ª Classe',
          turma: 'Turma B',
          disciplina: 'Matemática',
          teacherName: 'Prof. Paulo',
          status: 'submetida',
          trimestresSubmetidos: ['I'],
          rows: [],
        } as any,
      ],
    });

    assert.equal(summary.pendingMiniPautasCount, 1);
    assert.equal(summary.nextPendingMiniPauta?.turma, 'Turma B');
    assert.equal(summary.attendanceRecordedToday, 2);
    assert.equal(summary.totalSchoolTeachers, 10);
    assert.equal(summary.pendingDmeAnnouncementsCount, 2);
    assert.equal(summary.homologatedTurmasCount, 1);
    assert.equal(summary.totalSchoolTurmasCount, 2);
    assert.equal(summary.closurePercent, 50);
  });

  it('buildAdminMissionSummary apura escolas em atraso, candidaturas com idade da mais antiga e cobertura', () => {
    const nowMs = Date.parse('2027-01-10T12:00:00Z');
    const summary = buildAdminMissionSummary({
      nowMs,
      schools: [
        { id: 'sch-1', name: 'Escola Primária N.º 166' } as any,
        { id: 'sch-2', name: 'Colégio Público N.º 314' } as any,
      ],
      miniPautas: [
        { id: 'mp-adm-1', schoolName: 'Escola Primária N.º 166', status: 'submetida', rows: [] } as any,
      ],
      pendingApplications: [
        { id: 'app-1', status: 'pendente', createdAt: '2027-01-08T12:00:00Z' } as any,
        { id: 'app-2', status: 'pendente', createdAt: '2027-01-10T10:00:00Z' } as any,
        { id: 'app-3', status: 'aprovado', createdAt: '2027-01-01T00:00:00Z' } as any,
      ],
      activeEditais: [{ title: 'Edital de Fecho do Iº Trimestre', status: 'aberto' }],
    });

    assert.equal(summary.totalSchoolsCount, 2);
    assert.equal(summary.activeSchoolsCount, 1);
    assert.equal(summary.lowLaunchSchoolsCount, 1);
    assert.equal(summary.pendingApprovalsCount, 2);
    assert.equal(summary.oldestPendingWaitLabel, 'há 2 dias');
    assert.equal(summary.activeEditalTitle, 'Edital de Fecho do Iº Trimestre');
    assert.equal(summary.coveragePercent, 50);
    assert.equal(formatOldestPendingAge('2027-01-10T09:00:00Z', nowMs), 'há 3 horas');
    assert.equal(resolveCurrentAcademicTrimestre(new Date(2027, 2, 15)), 'II');
  });

  it('RoleMissionCockpit.tsx usa exclusivamente SigreIcon e tokens --sigre-* (zero lucide-react)', () => {
    const src = readSource('src/components/common/RoleMissionCockpit.tsx');
    assert.ok(!src.includes('lucide-react'));
    assert.ok(src.includes('SigreIcon'));
    assert.ok(src.includes('var(--sigre-'));
  });

  it('TeacherClassPage abre directamente em "lancar-notas" para professor e usa Quick Switcher sem spinner bloqueante', () => {
    const src = readSource('src/components/pages/TeacherClassPage.tsx');
    assert.match(src, /currentUser\?\.role\s*===\s*['"]professor['"]\s*\?\s*['"]lancar-notas['"]/);
    assert.ok(src.includes('id="teacher-grade-quick-switcher"'));
    assert.ok(src.includes('const isGradeGridLoading = false;'));
  });

  it('PendingApprovalPage removeu espera artificial de 800ms e apresenta ecrã minimalista de análise', () => {
    const src = readSource('src/components/pages/PendingApprovalPage.tsx');
    assert.doesNotMatch(src, /setTimeout\s*\([^)]*800\s*\)/);
    assert.ok(src.includes('Conta em análise'));
    assert.ok(src.includes('Actualizar estado'));
    assert.ok(!src.includes('pending-role-prep-checklist'));
  });

  it('StudentProfilePage e QuickServicesPage usam SoftTableShell e zero ficheiros importam @/components/ui/button', () => {
    const studentSrc = readSource('src/components/pages/StudentProfilePage.tsx');
    const quickSrc = readSource('src/components/pages/QuickServicesPage.tsx');
    const calendarSrc = readSource('src/components/ui/calendar-range-select-utils/calendar.tsx');

    assert.ok(studentSrc.includes('<SoftTableShell'));
    assert.ok(studentSrc.includes('<ActionProgressButton'));
    assert.ok(quickSrc.includes('<SoftTableShell'));
    assert.ok(!calendarSrc.includes('@/components/ui/button'));
    assert.ok(!calendarSrc.includes('lucide-react'));
  });

  it('THE_GATE.md existe na raiz do repositório com tokens, primitivos, SaveFeedbackProvider, InstitutionalSealCard e 3 perguntas do Gate', () => {
    const gatePath = path.join(ROOT, 'THE_GATE.md');
    assert.equal(fs.existsSync(gatePath), true);
    const gateDoc = fs.readFileSync(gatePath, 'utf-8');

    assert.ok(gateDoc.includes('--sigre-accent'));
    assert.ok(gateDoc.includes('ActionProgressButton'));
    assert.ok(gateDoc.includes('SoftTableShell'));
    assert.ok(gateDoc.includes('SaveFeedbackProvider'));
    assert.ok(gateDoc.includes('InstitutionalSealCard'));
    assert.ok(gateDoc.includes('RoleMissionCockpit'));
    assert.ok(gateDoc.includes('Checklist Obrigatória "The Gate"'));
  });
});
