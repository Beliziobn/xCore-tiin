import React from 'react';
import type { EducationalModule } from '../types';
import { SigreIcon } from './ui/SigreIcon';
import { prefetchRoute } from '../utils/routePrefetch';

interface CyanCardsSectionProps {
  onSelectModule: (module: EducationalModule) => void;
  isLoggedIn?: boolean;
  onRequireAuth?: (actionName: string) => void;
}

const MODULE_ICON_MAP: Record<string, string> = {
  'gestao-academica': 'school',
  'corpo-docente': 'menu_book',
  'frequencia-notas': 'fact_check',
  'portal-aluno': 'family_restroom',
  'indicadores-bi': 'bar_chart',
};

export const modulesData: EducationalModule[] = [
  {
    id: 'gestao-academica',
    title: 'Gestão Escolar',
    subtitle: 'Estrutura e Turmas',
    icon: 'GraduationCap',
    description: 'Organização de turmas, matrizes curriculares e períodos lectivos.',
    features: [
      'Alocação de salas e turmas',
      'Registo de unidades escolares',
      'Gestão de vagas e transferências',
      'Integração com o Censo Escolar',
    ],
    status: 'Ativo',
  },
  {
    id: 'corpo-docente',
    title: 'Professores e Aulas',
    subtitle: 'Diário e Planificação',
    icon: 'BookOpenCheck',
    description: 'Diário electrónico, planos de aula e registo de conteúdos.',
    features: [
      'Chamada digital diária',
      'Registo de avaliações e notas',
      'Planos de aula partilháveis',
      'Cumprimento da carga horária',
    ],
    status: 'Ativo',
  },
  {
    id: 'frequencia-notas',
    title: 'Notas e Presença',
    subtitle: 'Acompanhamento Diário',
    icon: 'ClipboardCheck',
    description: 'Controlo de assiduidade e fecho automático de médias.',
    features: [
      'Cálculo automático de médias',
      'Alertas de faltas consecutivas',
      'Justificativas digitalizadas',
      'Boletins trimestrais imediatos',
    ],
    status: 'Ativo',
  },
  {
    id: 'portal-aluno',
    title: 'Alunos e Família',
    subtitle: 'Comunicação e Tarefas',
    icon: 'CalendarDays',
    description: 'Acesso a desempenho escolar, avisos e datas de provas.',
    features: [
      'Comunicação escola-família',
      'Entrega de trabalhos',
      'Avisos e eventos escolares',
      'Histórico e declarações',
    ],
    status: 'Ativo',
  },
  {
    id: 'indicadores-bi',
    title: 'Relatórios e BI',
    subtitle: 'Estatísticas e Censo',
    icon: 'BarChart3',
    description: 'Indicadores de rendimento escolar e taxas de aprovação.',
    features: [
      'Evolução do aproveitamento escolar',
      'Mapeamento por classe e escola',
      'Exportação para mapas oficiais',
      'Filtros por ano e disciplina',
    ],
    status: 'Disponível',
  },
];

export const CyanCardsSection: React.FC<CyanCardsSectionProps> = ({
  onSelectModule,
  isLoggedIn,
  onRequireAuth,
}) => {
  const handleModuleClick = (module: EducationalModule) => {
    if (!isLoggedIn) {
      onRequireAuth?.(`Módulo ${module.title}`);
      return;
    }
    onSelectModule(module);
  };

  const [featured, docente, frequencia, familia, bi] = modulesData;

  const prefetchModuleTarget = (moduleId: string) => {
    if (!isLoggedIn) {
      prefetchRoute('login');
      return;
    }
    if (moduleId === 'gestao-academica') prefetchRoute('admin-escolas');
    else if (moduleId === 'corpo-docente') prefetchRoute('admin-professores');
    else if (moduleId === 'frequencia-notas') prefetchRoute('diretor-pautas');
    else if (moduleId === 'portal-aluno') prefetchRoute('admin-alunos');
    else if (moduleId === 'indicadores-bi') prefetchRoute('admin-estatisticas');
  };

  const renderModuleCard = (module: EducationalModule, isPrimary = false) => {
    const iconName = MODULE_ICON_MAP[module.id] || 'widgets';
    return (
      <div
        key={module.id}
        id={`cyan-card-${module.id}`}
        role="button"
        tabIndex={0}
        onMouseEnter={() => prefetchModuleTarget(module.id)}
        onTouchStart={() => prefetchModuleTarget(module.id)}
        onClick={() => handleModuleClick(module)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            handleModuleClick(module);
          }
        }}
        className={`group h-full bg-white rounded-[28px] ${
          isPrimary ? 'p-6 sm:p-7 justify-between' : 'p-5 justify-between'
        } border-0 shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] hover:shadow-[var(--shadow-soft-hover)] hover:-translate-y-0.5 active:scale-[0.99] transition-all duration-200 cursor-pointer flex flex-col relative select-none text-left`}
      >
        <div>
          <div className="w-full mb-4 flex items-center justify-between gap-2">
            <div
              className={`${
                isPrimary ? 'w-12 h-12' : 'w-10 h-10'
              } rounded-full flex items-center justify-center transition-colors duration-200 ${
                isPrimary
                  ? 'bg-[#f75142]/10 text-[#f75142] group-hover:bg-[#f75142] group-hover:text-white'
                  : 'bg-[#F2F2F7] text-[#232529] group-hover:bg-[#f75142]/10 group-hover:text-[#f75142]'
              }`}
            >
              <SigreIcon name={iconName} size={isPrimary ? 22 : 19} hoverEffect="pop" />
            </div>

            {!isLoggedIn ? (
              <span
                className="w-8 h-8 rounded-full bg-[#F2F2F7] flex items-center justify-center text-[#6E6E73]"
                title="Requer início de sessão"
              >
                <SigreIcon name="lock" size={15} />
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold px-2.5 py-1 rounded-full bg-[#F2F2F7] text-[#383B42]">
                {module.status === 'Ativo' ? 'Activo' : module.status}
              </span>
            )}
          </div>

          <h3
            className={`font-semibold text-[#232529] tracking-[-0.02em] leading-snug ${
              isPrimary ? 'text-xl sm:text-2xl' : 'text-[15px]'
            }`}
          >
            {module.title}
          </h3>

          {isPrimary && (
            <p className="mt-2 text-sm text-[#6E6E73] leading-relaxed max-w-md">
              {module.description}
            </p>
          )}

          {isPrimary && (
            <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 gap-2">
              {module.features.map((feat) => (
                <div
                  key={feat}
                  className="flex items-center gap-2 rounded-[14px] bg-[#FBFBFD] px-3 py-2 text-xs font-medium text-[#383B42]"
                >
                  <SigreIcon name="check_circle" size={15} className="text-[#f75142] shrink-0" />
                  <span className="leading-snug">{feat}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className={isPrimary ? 'pt-6' : 'pt-4'}>
          <div className="w-full bg-[#F2F2F7] group-hover:bg-[#f75142] text-[#232529] group-hover:text-white rounded-full py-2 px-4 text-xs font-semibold flex items-center justify-between transition-all duration-200">
            <span>Aceder</span>
            <SigreIcon name="arrow_outward" size={15} hoverEffect="nudge" />
          </div>
        </div>
      </div>
    );
  };

  return (
    <section
      id="cyan-modules-section"
      className="reveal-up w-full pt-6 sm:pt-10 pb-10 sm:pb-14 px-4 sm:px-6 lg:px-8 max-w-7xl mx-auto"
    >
      <div className="mb-5 text-left flex items-end justify-between gap-4">
        <h2 className="text-xl sm:text-2xl font-semibold tracking-[-0.02em] text-[#232529] m-0">
          Módulos da Rede
        </h2>
        <span className="text-xs font-medium text-[#6E6E73] tabular-nums">
          {modulesData.length} módulos
        </span>
      </div>

      {/* Asymmetric Row 3 Bento: 5 / 4 / 3 */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-5 items-stretch">
        <div className="lg:col-span-5">{renderModuleCard(featured, true)}</div>
        <div className="lg:col-span-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-4 sm:gap-5">
          {renderModuleCard(docente)}
          {renderModuleCard(frequencia)}
        </div>
        <div className="lg:col-span-3 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-4 sm:gap-5">
          {renderModuleCard(familia)}
          {renderModuleCard(bi)}
        </div>
      </div>
    </section>
  );
};
