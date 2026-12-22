import React from 'react';
import { Lock, ArrowUpRight } from 'lucide-react';
import type { EducationalModule } from '../types';
import { ComposablesLucideIcon } from './common/ComposablesLucideIcon';

interface CyanCardsSectionProps {
  onSelectModule: (module: EducationalModule) => void;
  isLoggedIn?: boolean;
  onRequireAuth?: (actionName: string) => void;
}

export const modulesData: EducationalModule[] = [
  {
    id: 'gestao-academica',
    title: 'Gestão Escolar',
    subtitle: 'Estrutura & Turmas',
    icon: 'GraduationCap',
    description: 'Organização de turmas, matrizes curriculares e períodos lectivos.',
    features: [
      'Alocação de salas e turmas',
      'Cadastro de unidades escolares',
      'Gestão de vagas e transferências',
      'Integração com o Censo Escolar'
    ],
    status: 'Ativo'
  },
  {
    id: 'corpo-docente',
    title: 'Professores & Aulas',
    subtitle: 'Diário & Planificação',
    icon: 'BookOpenCheck',
    description: 'Diário eletrónico, planos de aula e registo de conteúdos.',
    features: [
      'Chamada digital diária',
      'Registo de avaliações e notas',
      'Planos de aula partilháveis',
      'Cumprimento da carga horária'
    ],
    status: 'Ativo'
  },
  {
    id: 'frequencia-notas',
    title: 'Notas & Presença',
    subtitle: 'Acompanhamento Diário',
    icon: 'ClipboardCheck',
    description: 'Controlo de assiduidade e fecho automático de médias.',
    features: [
      'Cálculo automático de médias',
      'Alertas de faltas consecutivas',
      'Justificativas digitalizadas',
      'Boletins trimestrais imediatos'
    ],
    status: 'Ativo'
  },
  {
    id: 'portal-aluno',
    title: 'Alunos & Família',
    subtitle: 'Comunicação & Tarefas',
    icon: 'CalendarDays',
    description: 'Acesso a desempenho escolar, avisos e datas de provas.',
    features: [
      'Comunicação escola-família',
      'Entrega de trabalhos',
      'Avisos e eventos escolares',
      'Histórico e declarações'
    ],
    status: 'Ativo'
  },
  {
    id: 'indicadores-bi',
    title: 'Relatórios & BI',
    subtitle: 'Estatísticas & Censo',
    icon: 'BarChart3',
    description: 'Indicadores de rendimento escolar e taxas de aprovação.',
    features: [
      'Evolução do aproveitamento escolar',
      'Mapeamento por classe e escola',
      'Exportação para mapas oficiais',
      'Filtros por ano e disciplina'
    ],
    status: 'Disponível'
  }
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

  return (
    <section id="cyan-modules-section" className="reveal-up w-full pt-10 sm:pt-16 pb-16 sm:pb-24 px-4 sm:px-8 max-w-6xl mx-auto">
      {/* Header */}
      <div className="mb-6 sm:mb-10 pb-4 sm:pb-6 border-b border-[#E5E5EA]">
        <span className="rams-badge-clean">
          Módulos
        </span>
        <h2 className="mt-2 text-2xl sm:text-4xl font-bold tracking-tight text-[#1D1D1F] text-balance">
          Tudo o que a sua escola precisa
        </h2>
      </div>

      {/* Grid of Cards — Política Visual Dieter Rams / Apple HIG (.rams-card) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-3 sm:gap-4 items-stretch">
        {modulesData.map((module, idx) => (
          <div
            key={module.id}
            id={`cyan-card-${module.id}`}
            onClick={() => handleModuleClick(module)}
            data-reveal-delay={(idx * 0.08).toFixed(2)}
            className="rams-card reveal-up min-h-[172px] sm:min-h-[210px] h-full hover:border-[#1D1D1F]/30 transition-colors duration-200 cursor-pointer flex flex-col justify-between group relative select-none"
          >
            <div>
              <div className="w-full pb-3 mb-3 border-b border-[#E5E5EA] flex items-center justify-between">
                <div className="w-10 h-10 rounded-[10px] bg-[#F5F5F7] group-hover:bg-[#1D1D1F] border border-[#E5E5EA] group-hover:border-[#1D1D1F] flex items-center justify-center text-[#1D1D1F] group-hover:text-white transition-colors duration-200">
                  <ComposablesLucideIcon
                    name={module.icon}
                    titleFallback={module.title}
                    size={18}
                    strokeWidth={2}
                  />
                </div>
                {!isLoggedIn ? (
                  <div className="w-8 h-8 rounded-[10px] bg-[#F5F5F7] border border-[#E5E5EA] flex items-center justify-center text-[#6E6E73]" title="Requer início de sessão">
                    <Lock className="w-3.5 h-3.5" strokeWidth={2} />
                  </div>
                ) : (
                  <span className="rams-badge-clean">
                    {module.status}
                  </span>
                )}
              </div>

              <div>
                <h3
                  style={{ letterSpacing: '-0.02em' }}
                  className="font-semibold text-base text-[#002133] tracking-[-0.02em] leading-snug"
                >
                  {module.title}
                </h3>
                <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                  {module.subtitle}
                </p>
              </div>
            </div>

            {/* Bottom Action Button */}
            <div className="pt-3 mt-3 border-t border-[#E5E5EA]">
              <div className="w-full bg-white group-hover:bg-[#1D1D1F] text-[#1D1D1F] group-hover:text-white border border-[#E5E5EA] group-hover:border-[#1D1D1F] rounded-[10px] py-2 px-3.5 text-xs font-semibold flex items-center justify-between transition-colors duration-200">
                <span>Aceder</span>
                <ArrowUpRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
              </div>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
};

