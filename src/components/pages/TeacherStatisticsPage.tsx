import React, { useState, useEffect, useMemo } from 'react';
import { ArrowRight, Users } from 'lucide-react';
import { StudentProfile, TeacherData, computeClassStats } from '../../data/teacherData';
import type { TeacherTurmaAssignment } from '../../types';
import { StatCardItem } from '../StatCardItem';
import { GenderDonutChart } from '../charts/GenderDonutChart';
import { PerformanceBarChart } from '../charts/PerformanceBarChart';
import { AttendanceAreaChart } from '../charts/AttendanceAreaChart';
import { DocumentStatusChart } from '../charts/DocumentStatusChart';
import { ChartDrillDownModal, DrillDownFilter } from '../charts/ChartDrillDownModal';
import { SchoolAnnouncementsBanner } from '../announcements/SchoolAnnouncementsBanner';
import { normalizeClasseName, normalizeTurmaName } from '../../utils/turmaStudentsService';
import { buildStudentAttendanceStatsMap } from '../../utils/attendanceStorage';

interface TeacherStatisticsPageProps {
  onNavigateToClass: () => void;
  onNavigateToTeacherProfile: () => void;
  onNavigateToStudent: (studentId?: string) => void;
  students?: StudentProfile[];
  assignedTurmas?: TeacherTurmaAssignment[];
  teacher?: TeacherData;
}

export const TeacherStatisticsPage: React.FC<TeacherStatisticsPageProps> = ({
  onNavigateToClass,
  onNavigateToTeacherProfile,
  onNavigateToStudent,
  students = [],
  assignedTurmas = [],
  teacher,
}) => {
  const [drillDownFilter, setDrillDownFilter] = useState<DrillDownFilter | null>(null);
  const [isDrillDownOpen, setIsDrillDownOpen] = useState(false);
  const [attendanceTick, setAttendanceTick] = useState(0);

  useEffect(() => {
    const bump = () => setAttendanceTick((t) => t + 1);
    window.addEventListener('sigre-attendance-updated', bump);
    window.addEventListener('sigre-data-synced', bump);
    return () => {
      window.removeEventListener('sigre-attendance-updated', bump);
      window.removeEventListener('sigre-data-synced', bump);
    };
  }, []);

  const effectiveStudents = useMemo(() => {
    const base = Array.isArray(students) ? students : [];
    const attMap = buildStudentAttendanceStatsMap();
    return base.map((s) => {
      const byId = s.id ? attMap.byId.get(s.id) : undefined;
      const nk = String(s.name || '')
        .trim()
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/\s+/g, ' ');
      const stat = (byId && byId.rate !== null ? byId : undefined) || (nk ? attMap.byName.get(nk) : undefined);
      if (!stat || stat.rate === null) return s;
      return {
        ...s,
        presencaPercent: stat.rate,
        faltas: stat.faltas,
      };
    });
  }, [students, attendanceTick]);

  const classStats = computeClassStats(effectiveStudents);

  const openFilter = (filter: DrillDownFilter) => {
    setDrillDownFilter(filter);
    setIsDrillDownOpen(true);
  };

  const uniqueAssignedTurmas = React.useMemo(() => {
    if (!Array.isArray(assignedTurmas) || assignedTurmas.length === 0) return [];
    const map = new Map<string, TeacherTurmaAssignment & { subjectsMerged: string[] }>();
    for (const a of assignedTurmas) {
      const key = `${normalizeClasseName(a.gradeClass)}::${normalizeTurmaName(a.turma)}`;
      const existing = map.get(key);
      const subj = String(a.subject || '').trim();
      if (!existing) {
        map.set(key, {
          ...a,
          subjectsMerged: subj ? [subj] : [],
        });
      } else if (subj && !existing.subjectsMerged.includes(subj)) {
        existing.subjectsMerged.push(subj);
      }
    }
    return Array.from(map.values());
  }, [assignedTurmas]);

  const hasAssignedTurmas = uniqueAssignedTurmas.length > 0;
  const uniqueClassesLabel = hasAssignedTurmas
    ? Array.from(new Set(uniqueAssignedTurmas.map((a) => a.gradeClass).filter(Boolean))).join(', ')
    : 'Sem classe';
  const turmasListLabel = hasAssignedTurmas
    ? uniqueAssignedTurmas.map((a) => a.turma).filter(Boolean).join(', ')
    : 'Sem turma';
  const headerAssignmentLabel = hasAssignedTurmas
    ? uniqueAssignedTurmas
        .map((a) => {
          const discSuffix = a.subjectsMerged.length > 0 ? ` — ${a.subjectsMerged.join(', ')}` : '';
          return `${a.gradeClass}, ${a.turma} (${a.room || 'Sala 01'}, ${a.shift || 'Manhã'})${discSuffix}`;
        })
        .join(' | ')
    : 'Sem turma atribuída';

  const evaluated = effectiveStudents.filter(
    (s) => Array.isArray(s.grades) && s.grades.some((g) => (g.media || 0) > 0)
  );
  const totalAvaliados = evaluated.length;
  let passCount = 0;
  let distCount = 0;
  evaluated.forEach((s) => {
    const valid = (s.grades || []).filter((g) => (g.media || 0) > 0);
    const avg = valid.length > 0 ? valid.reduce((a, g) => a + g.media, 0) / valid.length : 0;
    const is20Scale = /7|8|9|10|11|12|13|m[óo]dulo/i.test(s.classe || '');
    const minPass = is20Scale ? 10 : 5;
    const honorCut = is20Scale ? 16 : 8;
    if (avg >= minPass) {
      passCount++;
      if (avg >= honorCut) distCount++;
    }
  });
  const aprovRate = totalAvaliados > 0 ? Math.round((passCount / totalAvaliados) * 100) : 0;
  const reprovRate = totalAvaliados > 0 ? 100 - aprovRate : 0;
  const distRate = totalAvaliados > 0 ? Math.round((distCount / totalAvaliados) * 100) : 0;
  const regRate = Math.max(0, aprovRate - distRate);
  const recRate = reprovRate;

  return (
    <div className="w-full max-w-6xl mx-auto px-4 sm:px-6 pt-5 sm:pt-6 pb-24 font-sans">
      <ChartDrillDownModal
        isOpen={isDrillDownOpen}
        onClose={() => setIsDrillDownOpen(false)}
        filter={drillDownFilter}
        students={effectiveStudents}
        onSelectStudent={(studentId) => {
          setIsDrillDownOpen(false);
          onNavigateToStudent(studentId);
        }}
      />

      {/* Top Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 sm:gap-4 mb-6 pb-4 border-b border-[#E8E8ED]">
        <div className="flex flex-wrap items-center gap-2 text-xs text-[#6E6E73]">
          <span className="font-semibold text-[#232529]">
            {hasAssignedTurmas ? headerAssignmentLabel : 'Sem turma atribuída'}
          </span>
          {teacher?.escola && <span className="text-[#6E6E73]">· {teacher.escola}</span>}
        </div>
      </div>

      {/* Pedagogical Announcements Banner */}
      <SchoolAnnouncementsBanner
        filterType="notas"
        title="Editais & Prazos"
        className="mb-6 sm:mb-8"
        onActionClick={() => {
          onNavigateToClass();
        }}
      />

      {/* Metric Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-5 mb-8 items-stretch">
        <StatCardItem
          id="teacher-stat-card-alunos"
          card={{
            id: 'alunos',
            title: 'N.º Alunos',
            value: String(effectiveStudents.length),
            icon: 'users',
            isClickable: true,
            actionText: 'Ver',
          }}
          onSelect={onNavigateToClass}
        />
        <StatCardItem
          id="teacher-stat-card-turmas"
          card={{
            id: 'turmas',
            title: 'N.º Turmas',
            value: String(uniqueAssignedTurmas.length),
            icon: 'home',
            isClickable: true,
            actionText: 'Ver',
          }}
          onSelect={onNavigateToClass}
        />
        <StatCardItem
          id="teacher-stat-card-minha-turma"
          card={{
            id: 'minha-turma',
            title: 'Minha Turma',
            value: turmasListLabel,
            icon: 'home',
            isClickable: true,
            actionText: 'Ver',
          }}
          onSelect={onNavigateToClass}
        />
        <StatCardItem
          id="teacher-stat-card-classe"
          card={{
            id: 'classe',
            title: 'Classe',
            value: uniqueClassesLabel,
            icon: 'flag',
            isClickable: true,
            actionText: 'Ver',
          }}
          onSelect={onNavigateToClass}
        />
      </div>

      {/* Bento Grid Analytics */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        <div className="lg:col-span-4">
          <GenderDonutChart
            femaleCount={classStats.meninas}
            maleCount={classStats.meninos}
            totalCount={classStats.total}
            title="Alunos da Turma"
            badgeText="Alunos"
            subtitle="Distribuição de alunos da turma por género"
            onSelectGender={(gender) => {
              openFilter({
                type: 'gender',
                value: gender,
                title: `Alunos do Género ${gender}`,
                subtitle: `Visualização individual dos alunos do género ${gender.toLowerCase()} com aproveitamento e assiduidade`,
              });
            }}
          />
        </div>

        <div className="lg:col-span-4">
          <PerformanceBarChart
            data={[
              {
                period: '2026.1',
                aprovacao: aprovRate,
                reprovacao: reprovRate,
                distincao: distRate,
                regular: regRate,
                recuperacao: recRate,
                totalAvaliados,
              },
            ]}
            title="Desempenho Académico"
            badgeText="Desempenho dos alunos"
            subtitle="Taxa de aprovação e reprovação por período lectivo"
            targetRate={80}
            onOpenDrillDown={(period) => {
              openFilter({
                type: 'performance',
                value: 'aprovados',
                title: `Desempenho Académico · ${period}`,
                subtitle: `Alunos da turma avaliados com notas de aproveitamento curricular`,
              });
            }}
          />
        </div>

        <div className="lg:col-span-4">
          <AttendanceAreaChart
            data={[
              {
                year: '2026',
                presencial: effectiveStudents.length > 0 ? classStats.avgPresenca : 0,
                ead: 0,
                totalPresentes: effectiveStudents.filter((s) => (s.presencaPercent ?? 100) >= 75).length,
                totalFaltas: effectiveStudents.filter((s) => (s.presencaPercent ?? 100) < 75).length,
                detalhe: `${effectiveStudents.length} ${effectiveStudents.length === 1 ? 'aluno matriculado' : 'alunos matriculados'}`,
              },
            ]}
            title="Frequência & Presença"
            badgeText="Presença"
            subtitle="Monitorização contínua de assiduidade escolar"
            averageRate={classStats.avgPresenca}
            onOpenDrillDown={(period) => {
              openFilter({
                type: 'attendance',
                value: 'alto',
                title: `Frequência Escolar · ${period}`,
                subtitle: `Detalhamento de presença e assiduidade dos estudantes`,
              });
            }}
          />
        </div>

        <div className="lg:col-span-12">
          <DocumentStatusChart
            totalWithDocs={classStats.comDocs}
            totalWithoutDocs={classStats.semDocs}
            femaleWithDocs={classStats.meninasComDoc}
            maleWithDocs={classStats.meninosComDoc}
            femaleWithoutDocs={classStats.meninasSemDoc}
            maleWithoutDocs={classStats.meninosSemDoc}
            title="Regularização Documental da Turma"
            badgeText="Documentos"
            subtitle="Estudantes regularizados e com pendência de cédula ou B.I."
            isFocusWithoutDocs={classStats.semDocs > classStats.comDocs}
            onSelectDocStatus={(status) => {
              openFilter({
                type: 'docs',
                value: status,
                title: status === 'sem_docs' ? 'Alunos com Pendência de Documentos' : 'Alunos com Documentos Regulares',
                subtitle: 'Estudantes identificados com ou sem documentação de registo civil',
              });
            }}
          />
        </div>
      </div>

      {/* Quick Navigation Footer */}
      <div className="mt-10 pt-6 border-t border-[#E8E8ED] flex flex-wrap items-center justify-between gap-4">
        <button
          type="button"
          onClick={onNavigateToTeacherProfile}
          className="inline-flex items-center gap-2 text-xs font-semibold text-[#383B42] hover:text-[#232529] bg-white hover:bg-[#F8F9FA] border border-[#E8E8ED] px-5 py-2.5 rounded-full transition-colors cursor-pointer"
        >
          <Users className="w-4 h-4 text-[#6E6E73]" />
          <span>Abrir Meu Perfil Docente</span>
        </button>

        <button
          type="button"
          onClick={onNavigateToClass}
          className="inline-flex items-center gap-2 text-xs font-semibold text-white bg-[#E05A4F] hover:brightness-95 px-5 py-2.5 rounded-full transition-all cursor-pointer border-0"
        >
          <span>Gerir Alunos da Minha Turma</span>
          <ArrowRight className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};
