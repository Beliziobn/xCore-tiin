import React, { useState } from 'react';
import { ArrowRight, UserCheck, FileText, CheckCircle2, AlertTriangle, TrendingUp, Users } from 'lucide-react';
import { StudentProfile, TeacherData, computeClassStats } from '../../data/teacherData';
import type { TeacherTurmaAssignment } from '../../types';
import { StatCardItem } from '../StatCardItem';
import { GenderDonutChart } from '../charts/GenderDonutChart';
import { PerformanceBarChart } from '../charts/PerformanceBarChart';
import { AttendanceAreaChart } from '../charts/AttendanceAreaChart';
import { DocumentStatusChart } from '../charts/DocumentStatusChart';
import { ChartDrillDownModal, DrillDownFilter } from '../charts/ChartDrillDownModal';
import { SchoolAnnouncementsBanner } from '../announcements/SchoolAnnouncementsBanner';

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
  const [dataView, setDataView] = useState<'turma' | 'global'>('turma');
  const [drillDownFilter, setDrillDownFilter] = useState<DrillDownFilter | null>(null);
  const [isDrillDownOpen, setIsDrillDownOpen] = useState(false);

  const effectiveStudents = Array.isArray(students) ? students : [];
  const classStats = computeClassStats(effectiveStudents);

  const openFilter = (filter: DrillDownFilter) => {
    setDrillDownFilter(filter);
    setIsDrillDownOpen(true);
  };

  const globalCounts = {
    total: classStats.total,
    meninas: classStats.meninas,
    meninos: classStats.meninos,
    semDocMeninas: classStats.meninasSemDoc,
    semDocMeninos: classStats.meninosSemDoc,
    comDocMeninas: classStats.meninasComDoc,
    comDocMeninos: classStats.meninosComDoc,
  };

  const isGlobal = dataView === 'global';
  const hasAssignedTurmas = Array.isArray(assignedTurmas) && assignedTurmas.length > 0;
  const primaryAsg = hasAssignedTurmas ? assignedTurmas[0] : undefined;
  const uniqueClassesLabel = hasAssignedTurmas
    ? Array.from(new Set(assignedTurmas.map((a) => a.gradeClass).filter(Boolean))).join(', ')
    : 'Sem classe';
  const turmasListLabel = hasAssignedTurmas
    ? assignedTurmas.map((a) => a.turma).filter(Boolean).join(', ')
    : 'Sem turma';
  const headerAssignmentLabel = hasAssignedTurmas
    ? assignedTurmas
        .map((a) => `${a.gradeClass} • ${a.turma} (${a.room || 'Sala 01'} • ${a.shift || 'Manhã'})`)
        .join(' | ')
    : 'Sem turma atribuída • Aguardando atribuição pela Direção da Escola';

  return (
    <div className="w-full max-w-6xl mx-auto px-4 sm:px-6 pt-6 pb-24 font-sans">
      {/* Drill Down Inspection Modal */}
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

      {/* Top Header & Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-4 mb-8 pb-4 border-b border-slate-100">
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-[10px] uppercase font-black tracking-[0.2em] bg-[#fef2f1] text-[#f75142] border border-[#fee4e2] px-3 py-1 rounded-full">
            Painel do Professor
          </span>
          <span className={`text-xs font-bold ${hasAssignedTurmas ? 'text-emerald-700 bg-emerald-50 border border-emerald-200 px-3 py-1 rounded-full' : 'text-amber-700 bg-amber-50 border border-amber-200 px-3 py-1 rounded-full'}`}>
            {headerAssignmentLabel}
          </span>
          {teacher?.escola && (
            <span className="text-xs font-semibold text-slate-500">
              • {teacher.escola}
            </span>
          )}
        </div>

        {/* View mode toggle */}
        <div className="flex items-center gap-2 bg-slate-100 p-1 rounded-full border border-slate-200 text-xs font-bold">
          <button
            onClick={() => setDataView('global')}
            className={`px-3 py-1 rounded-full transition-all cursor-pointer ${
              isGlobal
                ? 'bg-[#f75142] text-white shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Rede ({effectiveStudents.length} Alunos)
          </button>
          <button
            onClick={() => setDataView('turma')}
            className={`px-3 py-1 rounded-full transition-all cursor-pointer ${
              !isGlobal
                ? 'bg-[#f75142] text-white shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Minha Turma ({effectiveStudents.length} Alunos)
          </button>
        </div>
      </div>

      {/* Pedagogical Announcements Banner for Teachers */}
      <SchoolAnnouncementsBanner
        filterType="notas"
        title="Editais, Prazos & Demandas Pedagógicas em Vigor"
        className="mb-8 shadow-xs"
        onActionClick={() => {
          onNavigateToClass();
        }}
      />

      {/* Metric Cards featuring harmonious equal-height cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6 sm:gap-8 max-w-5xl mx-auto mb-14 items-stretch">
        <StatCardItem
          id="teacher-stat-card-alunos"
          card={{
            id: 'alunos',
            title: 'Nº Alunos',
            value: String(effectiveStudents.length),
            icon: 'users',
            isClickable: true,
            actionText: 'Ver mais',
            subtitle: hasAssignedTurmas ? 'Alunos matriculados nas suas turmas' : 'Sem alunos (aguardando turma)',
          }}
          onSelect={onNavigateToClass}
        />
        <StatCardItem
          id="teacher-stat-card-turmas"
          card={{
            id: 'turmas',
            title: 'Nº Turmas',
            value: String(assignedTurmas.length),
            icon: 'home',
            isClickable: true,
            actionText: 'Ver mais',
            subtitle: hasAssignedTurmas
              ? `${assignedTurmas.length} ${assignedTurmas.length === 1 ? 'turma atribuída pela Direção' : 'turmas atribuídas pela Direção'}`
              : 'Nenhuma turma atribuída',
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
            actionText: 'Ver mais',
            subtitle: primaryAsg
              ? `${primaryAsg.room || 'Sala 01'} • Turno ${primaryAsg.shift || 'Manhã'}`
              : 'Aguardando atribuição pela Direção',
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
            actionText: 'Ver mais',
            subtitle: primaryAsg
              ? primaryAsg.subject || 'Regente de Turma'
              : 'Aguardando atribuição pela Direção',
          }}
          onSelect={onNavigateToClass}
        />
      </div>

      {/* Analytics & Statistical Charts Grid with Animated Interactive Charts */}
      <div className="space-y-12">
        {/* Row 1: Alunos + Desempenho dos alunos + Presença */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
          {/* Chart 1: Alunos (Gênero) */}
          <GenderDonutChart
            femaleCount={isGlobal ? globalCounts.meninas : classStats.meninas}
            maleCount={isGlobal ? globalCounts.meninos : classStats.meninos}
            totalCount={isGlobal ? globalCounts.total : classStats.total}
            title={isGlobal ? 'Alunos da Rede Escolar' : 'Alunos da Turma'}
            badgeText="Alunos"
            subtitle={isGlobal ? 'Distribuição global por gênero' : 'Distribuição de alunos da turma por gênero'}
            onSelectGender={(gender) => {
              openFilter({
                type: 'gender',
                value: gender,
                title: `Alunos do Gênero ${gender}`,
                subtitle: `Visualização individual dos alunos do gênero ${gender.toLowerCase()} com aproveitamento e assiduidade`,
              });
            }}
          />

          {/* Chart 2: Desempenho dos alunos (Semestres) */}
          {(() => {
            const evaluated = effectiveStudents.filter(
              (s) => Array.isArray(s.grades) && s.grades.some((g) => (g.media || 0) > 0)
            );
            const totalAvaliados = evaluated.length;
            let passCount = 0;
            let distCount = 0;
            let recCount = 0;
            evaluated.forEach((s) => {
              const valid = (s.grades || []).filter((g) => (g.media || 0) > 0);
              const avg = valid.length > 0 ? valid.reduce((a, g) => a + g.media, 0) / valid.length : 0;
              const is20Scale = /7|8|9|10|11|12|13|m[óo]dulo/i.test(s.classe || '');
              const minPass = is20Scale ? 10 : 5;
              const honorCut = is20Scale ? 16 : 8;
              if (avg >= minPass) {
                passCount++;
                if (avg >= honorCut) distCount++;
              } else {
                recCount++;
              }
            });
            const aprovRate = totalAvaliados > 0 ? Math.round((passCount / totalAvaliados) * 100) : 0;
            const reprovRate = totalAvaliados > 0 ? 100 - aprovRate : 0;
            const distRate = totalAvaliados > 0 ? Math.round((distCount / totalAvaliados) * 100) : 0;
            const regRate = Math.max(0, aprovRate - distRate);
            const recRate = reprovRate;
            return (
              <PerformanceBarChart
                data={[
                  { period: '2022.1', aprovacao: 0, reprovacao: 0, distincao: 0, regular: 0, recuperacao: 0, totalAvaliados: 0 },
                  { period: '2023.1', aprovacao: 0, reprovacao: 0, distincao: 0, regular: 0, recuperacao: 0, totalAvaliados: 0 },
                  { period: '2024.1', aprovacao: 0, reprovacao: 0, distincao: 0, regular: 0, recuperacao: 0, totalAvaliados: 0 },
                  { period: '2025.1', aprovacao: 0, reprovacao: 0, distincao: 0, regular: 0, recuperacao: 0, totalAvaliados: 0 },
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
                title="Desempenho Acadêmico"
                badgeText="Desempenho dos alunos"
                subtitle="Taxa de aprovação e reprovação por período letivo"
                targetRate={80}
                onOpenDrillDown={(period) => {
                  openFilter({
                    type: 'performance',
                    value: 'aprovados',
                    title: `Desempenho Acadêmico • ${period}`,
                    subtitle: `Alunos da turma avaliados com notas de aproveitamento curricular`,
                  });
                }}
              />
            );
          })()}

          {/* Chart 3: Presença (EAD vs Presencial) */}
          <AttendanceAreaChart
            data={[
              { year: '2022', presencial: 0, ead: 0, totalPresentes: 0, totalFaltas: 0, detalhe: '0 alunos frequentes' },
              { year: '2023', presencial: 0, ead: 0, totalPresentes: 0, totalFaltas: 0, detalhe: '0 alunos frequentes' },
              { year: '2024', presencial: 0, ead: 0, totalPresentes: 0, totalFaltas: 0, detalhe: '0 alunos frequentes' },
              { year: '2025', presencial: 0, ead: 0, totalPresentes: 0, totalFaltas: 0, detalhe: '0 alunos frequentes' },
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
                title: `Frequência Escolar • ${period}`,
                subtitle: `Detalhamento de presença e assiduidade dos estudantes`,
              });
            }}
          />
        </div>

        {/* Row 2: Alunos sem documentos & Alunos com documentos matching 7.png */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-8">
          {/* Chart 4: Alunos sem documentos */}
          <DocumentStatusChart
            totalWithDocs={isGlobal ? globalCounts.comDocMeninas + globalCounts.comDocMeninos : classStats.comDocs}
            totalWithoutDocs={isGlobal ? globalCounts.semDocMeninas + globalCounts.semDocMeninos : classStats.semDocs}
            femaleWithDocs={isGlobal ? globalCounts.comDocMeninas : classStats.meninasComDoc}
            maleWithDocs={isGlobal ? globalCounts.comDocMeninos : classStats.meninosComDoc}
            femaleWithoutDocs={isGlobal ? globalCounts.semDocMeninas : classStats.meninasSemDoc}
            maleWithoutDocs={isGlobal ? globalCounts.semDocMeninos : classStats.meninosSemDoc}
            title="Alunos com Pendência de Registo"
            badgeText="Alunos sem documentos"
            subtitle="Estudantes em processo de obtenção de cédula ou BI"
            isFocusWithoutDocs={true}
            onSelectDocStatus={(status) => {
              openFilter({
                type: 'docs',
                value: status,
                title: status === 'sem_docs' ? 'Alunos com Pendência de Documentos' : 'Alunos com Documentos Regulares',
                subtitle: 'Estudantes identificados com ou sem documentação de registro civil',
              });
            }}
          />

          {/* Chart 5: Alunos com documentos */}
          <DocumentStatusChart
            totalWithDocs={isGlobal ? globalCounts.comDocMeninas + globalCounts.comDocMeninos : classStats.comDocs}
            totalWithoutDocs={isGlobal ? globalCounts.semDocMeninas + globalCounts.semDocMeninos : classStats.semDocs}
            femaleWithDocs={isGlobal ? globalCounts.comDocMeninas : classStats.meninasComDoc}
            maleWithDocs={isGlobal ? globalCounts.comDocMeninos : classStats.meninosComDoc}
            femaleWithoutDocs={isGlobal ? globalCounts.semDocMeninas : classStats.meninasSemDoc}
            maleWithoutDocs={isGlobal ? globalCounts.semDocMeninos : classStats.meninosSemDoc}
            title="Alunos Regularizados"
            badgeText="Alunos com documentos"
            subtitle="Estudantes com certidão de nascimento ou bilhete regular"
            isFocusWithoutDocs={false}
            onSelectDocStatus={(status) => {
              openFilter({
                type: 'docs',
                value: status,
                title: status === 'com_docs' ? 'Alunos Regularizados' : 'Alunos com Pendência',
                subtitle: 'Estudantes com registro civil confirmado pela secretaria',
              });
            }}
          />
        </div>
      </div>

      {/* Quick Navigation Footer */}
      <div className="mt-14 pt-8 border-t border-slate-200 flex flex-wrap items-center justify-between gap-4">
        <button
          onClick={onNavigateToTeacherProfile}
          className="inline-flex items-center gap-2 text-xs font-bold text-slate-700 hover:text-[#f75142] bg-slate-50 hover:bg-slate-100 border border-slate-200 px-4 py-2 rounded-full transition-all cursor-pointer"
        >
          <Users className="w-4 h-4 text-[#f75142]" />
          <span>Abrir Meu Perfil Docente</span>
        </button>

        <button
          onClick={onNavigateToClass}
          className="inline-flex items-center gap-2 text-xs font-bold text-white bg-[#f75142] hover:bg-[#e04436] px-5 py-2.5 rounded-full transition-all shadow-md cursor-pointer active:scale-95"
        >
          <span>Gerir Alunos da Minha Turma</span>
          <ArrowRight className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};
