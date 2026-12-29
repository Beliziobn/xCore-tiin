import type {
  AdminStaffRole,
  RoleType,
  SchoolStaffRole,
  SessionCard,
  SessionProfile,
  SessionSettings,
  UserAccount,
} from '../types';

export const OFFICIAL_DME_ADMIN_EMAIL = 'dmedoquessua@gmail.com';

export interface CargoCapabilities {
  canApproveAccounts: boolean;
  canManageSchools: boolean;
  canDeleteData: boolean;
  canManageDmeStaff: boolean;
  canManageHrDocs: boolean;
  canEvaluatePerformance: boolean;
  canManageNotices: boolean;
  canExportStats: boolean;
  canInspectNetwork: boolean;
  canViewAuditLogs: boolean;
  canManageBackups: boolean;
  canManageVacancies: boolean;
}

export interface AdminCargoProfile {
  id: AdminStaffRole;
  label: string;
  shortLabel: string;
  badge: string;
  prefix: string;
  department: string;
  accessScope: string;
  allowedActions: string[];
  allowedViews: string[];
  relevantCardIds: string[];
  pages: { id: string; title: string; desc: string }[];
  capabilities: CargoCapabilities;
}

export interface SchoolCargoCapabilities {
  canApproveRegistrations: boolean;
  canManageRooms: boolean;
  canManageClasses: boolean;
  canApprovePautas: boolean;
  canManageTeachers: boolean;
  canManageStudents: boolean;
  canManageAttendance: boolean;
  canEvaluateTeachers: boolean;
  canManageQuickServices: boolean;
  canViewStats: boolean;
  canExportStats: boolean;
  canDeleteSchoolRecords: boolean;
}

export interface SchoolCargoProfile {
  id: SchoolStaffRole;
  baseRole: 'diretor' | 'professor';
  label: string;
  shortLabel: string;
  badge: string;
  prefix: string;
  accessScope: string;
  allowedActions: string[];
  relevantCardIds?: string[];
  pages: { id: string; title: string; desc: string }[];
  capabilities: SchoolCargoCapabilities;
}

const PUBLIC_AND_SHARED_VIEWS = [
  'home',
  'admin-dashboard',
  'admin-perfil',
  'reunioes',
  'reunioes-salas',
  'sobre',
  'termos',
  'privacidade',
  'seguranca',
  'cases',
  'casos',
  'casos-de-sucesso',
  'obrigado',
  'thank-you',
  'faq',
  'perguntas',
  'mapas',
  'rotas',
  'mapa',
  'servicos-rapidos',
  'pedidos-rapidos',
  'materiais-programas',
  'acervo-inide',
  'inide',
  '404',
  'not-found',
];

const ALL_ADMIN_VIEWS = Array.from(
  new Set([
    ...PUBLIC_AND_SHARED_VIEWS,
    'admin-estatisticas',
    'admin-escolas',
    'admin-directores',
    'admin-professores',
    'admin-alunos',
    'admin-aprovacoes',
    'admin-inscricoes',
    'admin-anuncios',
    'admin-servicos-rapidos',
    'declaracao-efectividade',
    'servicos-sigre',
    'sigre-servicos',
    'declaracao-servico',
    'declaracao-de-servico',
    'efectividade',
    'efectividade-branco',
    'servico',
    'mapa-efectividade',
    'guia-ferias',
    'guia-de-ferias',
    'guia-colocacao',
    'ficha-avaliacao',
    'cadastro-docente',
    'pedido-vaga',
    'pedidos-vaga',
  ])
);

export const ADMIN_CARGO_PROFILES: Record<AdminStaffRole, AdminCargoProfile> = {
  diretor_municipal: {
    id: 'diretor_municipal',
    label: 'Director(a) Municipal da Educação',
    shortLabel: 'Director Municipal',
    badge: 'Titular DME',
    prefix: 'Dr.',
    department: 'Gabinete do Director Municipal da Educação de Quêssua',
    accessScope: 'Direcção Municipal da Educação de Quêssua (Controlo Integral)',
    allowedActions: [
      'Homologação de directores, quadros da DME e docentes da rede',
      'Criação, supervisão e auditoria de todas as escolas municipais',
      'Atribuição e redistribuição de cargos na DME e direcções escolares',
      'Emissão oficial de declarações de efectividade, serviço e guias SIGRE',
      'Acesso completo a backups, auditoria e estatísticas para o MED Angola',
    ],
    allowedViews: ALL_ADMIN_VIEWS,
    relevantCardIds: [
      'admin-alunos',
      'admin-turmas',
      'admin-escolas',
      'admin-professores',
      'admin-desempenho-escolas',
      'admin-menor-desempenho',
    ],
    pages: [
      { id: 'p-escolas', title: 'Gestão da Rede Escolar', desc: 'Visão consolidada de todas as instituições de Quêssua' },
      { id: 'p-aprovacoes', title: 'Homologações & Cargos', desc: 'Validação de contas e atribuição de funções' },
      { id: 'p-rh-sigre', title: 'Serviços SIGRE & RH', desc: 'Efectividade, guias de férias e colocações' },
      { id: 'p-censo', title: 'Exportação Estatística', desc: 'Mapas oficiais e auditoria municipal' },
    ],
    capabilities: {
      canApproveAccounts: true,
      canManageSchools: true,
      canDeleteData: true,
      canManageDmeStaff: true,
      canManageHrDocs: true,
      canEvaluatePerformance: true,
      canManageNotices: true,
      canExportStats: true,
      canInspectNetwork: true,
      canViewAuditLogs: true,
      canManageBackups: true,
      canManageVacancies: true,
    },
  },
  admin_sistema: {
    id: 'admin_sistema',
    label: 'Administrador(a) Geral do Sistema Sigre',
    shortLabel: 'Administrador Geral',
    badge: 'Administração Central',
    prefix: 'Admin.',
    department: 'Administração Central do Sistema Sigre — Quêssua',
    accessScope: 'Administração Central da Rede Municipal Sigre',
    allowedActions: [
      'Governação integral do sistema, homologações e segurança institucional',
      'Atribuição e alteração de cargos municipais e escolares em tempo real',
      'Supervisão de escolas, directores, docentes e processos discentes',
      'Emissão de documentos oficiais SIGRE e gestão de backups',
      'Auditoria completa e exportação estatística municipal',
    ],
    allowedViews: ALL_ADMIN_VIEWS,
    relevantCardIds: [
      'admin-alunos',
      'admin-turmas',
      'admin-escolas',
      'admin-professores',
      'admin-desempenho-escolas',
      'admin-menor-desempenho',
    ],
    pages: [
      { id: 'p-escolas', title: 'Gestão da Rede Escolar', desc: 'Visão consolidada de todas as instituições de Quêssua' },
      { id: 'p-aprovacoes', title: 'Homologações & Cargos', desc: 'Validação de contas e atribuição de funções' },
      { id: 'p-rh-sigre', title: 'Serviços SIGRE & RH', desc: 'Efectividade, guias de férias e colocações' },
      { id: 'p-auditoria', title: 'Auditoria & Segurança', desc: 'Logs, backups e governação de acessos' },
    ],
    capabilities: {
      canApproveAccounts: true,
      canManageSchools: true,
      canDeleteData: true,
      canManageDmeStaff: true,
      canManageHrDocs: true,
      canEvaluatePerformance: true,
      canManageNotices: true,
      canExportStats: true,
      canInspectNetwork: true,
      canViewAuditLogs: true,
      canManageBackups: true,
      canManageVacancies: true,
    },
  },
  chefe_reparticao: {
    id: 'chefe_reparticao',
    label: 'Chefe de Repartição / Ensino Geral',
    shortLabel: 'Chefe de Repartição',
    badge: 'Repartição de Ensino',
    prefix: 'Chefe',
    department: 'Repartição Municipal de Educação e Ensino Geral',
    accessScope: 'Repartição de Ensino Geral — Rede Escolar Municipal',
    allowedActions: [
      'Supervisão pedagógica das escolas, directores, docentes e turmas',
      'Análise de aproveitamento académico e avaliação de desempenho docente',
      'Parecer técnico sobre pedidos de vaga docente e supervisão escolar',
      'Publicação de demandas curriculares, orientações e editais municipais',
    ],
    allowedViews: [
      ...PUBLIC_AND_SHARED_VIEWS,
      'admin-estatisticas',
      'admin-escolas',
      'admin-directores',
      'admin-professores',
      'admin-alunos',
      'admin-anuncios',
      'ficha-avaliacao',
      'cadastro-docente',
      'pedido-vaga',
      'pedidos-vaga',
    ],
    relevantCardIds: [
      'admin-escolas',
      'admin-professores',
      'admin-alunos',
      'admin-turmas',
      'admin-desempenho-escolas',
      'admin-menor-desempenho',
    ],
    pages: [
      { id: 'p-escolas', title: 'Supervisão das Escolas', desc: 'Acompanhamento das unidades do Ensino Geral' },
      { id: 'p-docentes', title: 'Quadro Docente & Vagas', desc: 'Distribuição docente e avaliação pedagógica' },
      { id: 'p-editais', title: 'Demandas & Editais', desc: 'Orientações curriculares e comunicados' },
      { id: 'p-censo', title: 'Indicadores & Relatórios', desc: 'Monitorização de aproveitamento escolar' },
    ],
    capabilities: {
      canApproveAccounts: false,
      canManageSchools: true,
      canDeleteData: false,
      canManageDmeStaff: false,
      canManageHrDocs: false,
      canEvaluatePerformance: true,
      canManageNotices: true,
      canExportStats: true,
      canInspectNetwork: true,
      canViewAuditLogs: false,
      canManageBackups: false,
      canManageVacancies: true,
    },
  },
  inspetor_escolar: {
    id: 'inspetor_escolar',
    label: 'Inspector(a) Escolar Municipal',
    shortLabel: 'Inspector Escolar',
    badge: 'Inspecção & Auditoria',
    prefix: 'Inspector(a)',
    department: 'Gabinete Municipal de Inspecção e Supervisão Escolar',
    accessScope: 'Inspecção Escolar, Auditoria Pedagógica e Conformidade',
    allowedActions: [
      'Fiscalização técnica e pedagógica das unidades escolares da rede',
      'Auditoria de registos académicos, livros de ponto e fichas de avaliação',
      'Monitorização de escolas em alerta de desempenho e assiduidade',
      'Emissão de recomendações e editais de conformidade inspectiva',
    ],
    allowedViews: [
      ...PUBLIC_AND_SHARED_VIEWS,
      'admin-estatisticas',
      'admin-escolas',
      'admin-directores',
      'admin-professores',
      'admin-alunos',
      'admin-anuncios',
      'ficha-avaliacao',
    ],
    relevantCardIds: [
      'admin-escolas',
      'admin-professores',
      'admin-turmas',
      'admin-desempenho-escolas',
      'admin-menor-desempenho',
    ],
    pages: [
      { id: 'p-inspecao', title: 'Escolas & Conformidade', desc: 'Verificação presencial e documental das escolas' },
      { id: 'p-auditoria', title: 'Auditoria & Registos', desc: 'Consulta de registos e histórico de alterações' },
      { id: 'p-desempenho', title: 'Indicadores & Alertas', desc: 'Acompanhamento de rendimento e faltas' },
      { id: 'p-avaliacao', title: 'Fichas de Avaliação', desc: 'Supervisão do desempenho docente' },
    ],
    capabilities: {
      canApproveAccounts: false,
      canManageSchools: false,
      canDeleteData: false,
      canManageDmeStaff: false,
      canManageHrDocs: false,
      canEvaluatePerformance: true,
      canManageNotices: true,
      canExportStats: true,
      canInspectNetwork: true,
      canViewAuditLogs: true,
      canManageBackups: false,
      canManageVacancies: false,
    },
  },
  tecnico_estatistica: {
    id: 'tecnico_estatistica',
    label: 'Técnico(a) de Planeamento & Estatística',
    shortLabel: 'Técnico de Estatística',
    badge: 'Planeamento & Dados',
    prefix: 'Técnico(a)',
    department: 'Secção Municipal de Planeamento e Estatística (SIGE)',
    accessScope: 'Planeamento Municipal, Censo Escolar, Estatísticas SIGE & Serviços Rápidos',
    allowedActions: [
      'Consolidação de indicadores do Censo Escolar municipal',
      'Análise de taxas de aprovação, matrículas, turmas e salas',
      'Exportação oficial de mapas estatísticos para Excel',
      'Consulta da rede de escolas, alunos e efectivo docente para planeamento',
      'Emissão de Declarações de Efectividade, Declarações de Serviço, Guias de Férias e Guias de Colocação',
      'Gestão de Fichas de Avaliação, Registo Docente e atendimento a Serviços Rápidos',
    ],
    allowedViews: [
      ...PUBLIC_AND_SHARED_VIEWS,
      'admin-estatisticas',
      'admin-escolas',
      'admin-professores',
      'admin-alunos',
      'declaracao-efectividade',
      'servicos-sigre',
      'sigre-servicos',
      'declaracao-servico',
      'declaracao-de-servico',
      'efectividade',
      'efectividade-branco',
      'servico',
      'mapa-efectividade',
      'guia-ferias',
      'guia-de-ferias',
      'guia-colocacao',
      'ficha-avaliacao',
      'cadastro-docente',
      'pedido-vaga',
      'pedidos-vaga',
      'admin-servicos-rapidos',
    ],
    relevantCardIds: [
      'admin-alunos',
      'admin-turmas',
      'admin-escolas',
      'admin-professores',
      'admin-desempenho-escolas',
      'admin-menor-desempenho',
    ],
    pages: [
      { id: 'p-censo', title: 'Painel de Estatísticas', desc: 'Indicadores municipais e rendimento escolar' },
      { id: 'p-escolas', title: 'Cadastro & Rede SIGE', desc: 'Dados de infraestrutura, salas e turmas' },
      { id: 'p-alunos', title: 'Censo Discente', desc: 'Matrículas e situação documental dos alunos' },
      { id: 'p-efectividade', title: 'Declarações & Guias SIGRE', desc: 'Efectividade, Serviço, Férias e Colocação' },
      { id: 'p-rapidos', title: 'Serviços Rápidos & Registo', desc: 'Ficha de Avaliação, Registo Docente e pedidos' },
    ],
    capabilities: {
      canApproveAccounts: false,
      canManageSchools: false,
      canDeleteData: false,
      canManageDmeStaff: false,
      canManageHrDocs: true,
      canEvaluatePerformance: true,
      canManageNotices: false,
      canExportStats: true,
      canInspectNetwork: false,
      canViewAuditLogs: false,
      canManageBackups: false,
      canManageVacancies: false,
    },
  },
  tecnico_recursos_humanos: {
    id: 'tecnico_recursos_humanos',
    label: 'Técnico(a) de Recursos Humanos / Secretaria',
    shortLabel: 'Técnico de RH',
    badge: 'Recursos Humanos DME',
    prefix: 'Técnico(a) RH',
    department: 'Secção Municipal de Recursos Humanos e Secretaria Geral',
    accessScope: 'Recursos Humanos Municipais, Efectividade & Expediente SIGRE',
    allowedActions: [
      'Emissão de Declarações de Efectividade e Declarações de Serviço',
      'Processamento de Guias de Férias e Guias de Colocação do pessoal',
      'Gestão de pedidos de vaga docente, fichas de avaliação e expediente',
      'Atendimento aos despachos e solicitações rápidas de Recursos Humanos',
    ],
    allowedViews: [
      ...PUBLIC_AND_SHARED_VIEWS,
      'declaracao-efectividade',
      'servicos-sigre',
      'sigre-servicos',
      'declaracao-servico',
      'declaracao-de-servico',
      'efectividade',
      'efectividade-branco',
      'servico',
      'mapa-efectividade',
      'guia-ferias',
      'guia-de-ferias',
      'guia-colocacao',
      'ficha-avaliacao',
      'cadastro-docente',
      'pedido-vaga',
      'pedidos-vaga',
      'admin-servicos-rapidos',
      'admin-directores',
      'admin-professores',
      'admin-anuncios',
    ],
    relevantCardIds: [
      'admin-professores',
      'admin-escolas',
      'admin-turmas',
    ],
    pages: [
      { id: 'p-efectividade', title: 'Declarações de Efectividade', desc: 'Emissão mensal e gestão de registos' },
      { id: 'p-guias', title: 'Guias de Férias & Colocação', desc: 'Expediente oficial de mobilidade e licenças' },
      { id: 'p-vagas', title: 'Cadastro Docente & Vagas', desc: 'Análise de candidaturas e processos RH' },
      { id: 'p-rapidos', title: 'Serviços Rápidos DME', desc: 'Despachos administrativos solicitados' },
    ],
    capabilities: {
      canApproveAccounts: false,
      canManageSchools: false,
      canDeleteData: false,
      canManageDmeStaff: false,
      canManageHrDocs: true,
      canEvaluatePerformance: true,
      canManageNotices: true,
      canExportStats: false,
      canInspectNetwork: false,
      canViewAuditLogs: false,
      canManageBackups: false,
      canManageVacancies: true,
    },
  },
};

export const SCHOOL_CARGO_PROFILES: Record<SchoolStaffRole, SchoolCargoProfile> = {
  diretor_geral: {
    id: 'diretor_geral',
    baseRole: 'diretor',
    label: 'Director(a) Geral da Unidade Escolar',
    shortLabel: 'Director Geral',
    badge: 'Direcção Máxima',
    prefix: 'Director Geral',
    accessScope: 'Gestão Integral da Unidade Escolar',
    allowedActions: [
      'Direcção executiva e representação institucional da escola',
      'Gestão do corpo docente, turmas, salas e matrículas da sua escola',
      'Controlo do livro de ponto, estatísticas e atendimento escolar',
      'Validação de pautas finais e fichas de avaliação docente',
    ],
    pages: [
      { id: 'p-salas', title: 'Infraestrutura: Salas de Aula', desc: 'Mapa de ocupação e turnos' },
      { id: 'p-docentes-escola', title: 'Corpo Docente Local', desc: 'Livro de ponto e atribuição de turmas' },
      { id: 'p-alunos-unidade', title: 'Matrículas & Alunos', desc: 'Processos discentes e pautas' },
      { id: 'p-meta-escola', title: 'Desempenho & Estatísticas', desc: 'Rendimento global da unidade' },
    ],
    capabilities: {
      canApproveRegistrations: false,
      canManageRooms: true,
      canManageClasses: true,
      canApprovePautas: true,
      canManageTeachers: true,
      canManageStudents: true,
      canManageAttendance: true,
      canEvaluateTeachers: true,
      canManageQuickServices: true,
      canViewStats: true,
      canExportStats: true,
      canDeleteSchoolRecords: true,
    },
  },
  subdiretor_pedagogico: {
    id: 'subdiretor_pedagogico',
    baseRole: 'diretor',
    label: 'Subdirector(a) Pedagógico(a)',
    shortLabel: 'Subdirector Pedagógico',
    badge: 'Área Pedagógica',
    prefix: 'Subdirector Pedagógico',
    accessScope: 'Supervisão Pedagógica, Turmas, Pautas e Avaliações',
    allowedActions: [
      'Distribuição de turmas, classes e disciplinas pelos professores',
      'Supervisão das mini-pautas trimestrais e consolidação da pauta final',
      'Controlo da assiduidade docente (Livro de Ponto) e rendimento discente',
      'Avaliação de desempenho pedagógico do corpo docente (SIGRE)',
    ],
    relevantCardIds: ['diretor-professores', 'diretor-turmas', 'diretor-alunos', 'diretor-desempenho-escola'],
    pages: [
      { id: 'p-pautas', title: 'Mini-Pautas & Pauta Final', desc: 'Conselho de notas por turma e trimestre' },
      { id: 'p-classes', title: 'Classes, Turnos & Turmas', desc: 'Alocação pedagógica dos docentes' },
      { id: 'p-docentes', title: 'Livro de Ponto & Docentes', desc: 'Assiduidade e supervisão lectiva' },
      { id: 'p-estatisticas', title: 'Rendimento Escolar', desc: 'Taxas de aprovação e reforço' },
    ],
    capabilities: {
      canApproveRegistrations: false,
      canManageRooms: false,
      canManageClasses: true,
      canApprovePautas: true,
      canManageTeachers: false,
      canManageStudents: false,
      canManageAttendance: true,
      canEvaluateTeachers: true,
      canManageQuickServices: false,
      canViewStats: true,
      canExportStats: true,
      canDeleteSchoolRecords: false,
    },
  },
  subdiretor_administrativo: {
    id: 'subdiretor_administrativo',
    baseRole: 'diretor',
    label: 'Director(a) / Subdirector(a) Administrativo(a)',
    shortLabel: 'Subdirector Administrativo',
    badge: 'Área Administrativa',
    prefix: 'Director Adm.',
    accessScope: 'Administração Escolar, Património, RH Local e Secretaria',
    allowedActions: [
      'Gestão administrativa do pessoal docente e não docente da escola',
      'Controlo de efectividade local (Livro de Ponto) e cadastro de infraestruturas',
      'Organização de salas de aula, património escolar e expediente rápido',
      'Supervisão das matrículas e documentação administrativa dos alunos',
    ],
    relevantCardIds: ['diretor-salas', 'diretor-professores', 'diretor-alunos', 'diretor-desempenho-escola'],
    pages: [
      { id: 'p-salas', title: 'Património & Salas', desc: 'Inventário e ocupação das salas' },
      { id: 'p-ponto', title: 'Assiduidade & RH Local', desc: 'Livro de ponto e quadro de pessoal' },
      { id: 'p-secretaria', title: 'Matrículas & Expediente', desc: 'Documentação escolar e declarações' },
    ],
    capabilities: {
      canApproveRegistrations: false,
      canManageRooms: true,
      canManageClasses: false,
      canApprovePautas: false,
      canManageTeachers: true,
      canManageStudents: true,
      canManageAttendance: true,
      canEvaluateTeachers: false,
      canManageQuickServices: true,
      canViewStats: true,
      canExportStats: true,
      canDeleteSchoolRecords: false,
    },
  },
  secretario_escolar: {
    id: 'secretario_escolar',
    baseRole: 'diretor',
    label: 'Secretário(a) Escolar',
    shortLabel: 'Secretário Escolar',
    badge: 'Secretaria Escolar',
    prefix: 'Secretário(a)',
    accessScope: 'Secretaria Escolar, Matrículas e Emissão de Documentos',
    allowedActions: [
      'Registo de matrículas, processos individuais e conferência documental dos alunos',
      'Emissão de declarações de matrícula, frequência, transferência e boletins',
      'Consulta e impressão de pautas e registos académicos para expediente',
      'Atendimento directo aos pedidos rápidos de cidadãos e encarregados',
    ],
    relevantCardIds: ['diretor-alunos'],
    pages: [
      { id: 'p-alunos', title: 'Secretaria & Matrículas', desc: 'Cadastramento e processos individuais' },
      { id: 'p-rapidos', title: 'Expediente & Declarações', desc: 'Emissão de boletins e guias escolares' },
      { id: 'p-pautas', title: 'Arquivo de Pautas', desc: 'Consulta e impressão oficial de pautas' },
    ],
    capabilities: {
      canApproveRegistrations: false,
      canManageRooms: false,
      canManageClasses: false,
      canApprovePautas: false,
      canManageTeachers: false,
      canManageStudents: true,
      canManageAttendance: false,
      canEvaluateTeachers: false,
      canManageQuickServices: true,
      canViewStats: false,
      canExportStats: false,
      canDeleteSchoolRecords: false,
    },
  },
  coordenador_pedagogico: {
    id: 'coordenador_pedagogico',
    baseRole: 'diretor',
    label: 'Coordenador(a) Pedagógico(a) / de Turno',
    shortLabel: 'Coordenador Pedagógico',
    badge: 'Coordenação Pedagógica',
    prefix: 'Coord. Pedagógico',
    accessScope: 'Coordenação Pedagógica de Turno (Somente Consulta em Turmas e Pautas)',
    allowedActions: [
      'Consulta pedagógica de classes, turnos e turmas da escola',
      'Acompanhamento de leitura das mini-pautas e pauta final',
      'Monitorização do aproveitamento dos alunos e recuperação escolar',
      'Consulta de indicadores pedagógicos da unidade escolar',
    ],
    relevantCardIds: ['diretor-turmas', 'diretor-professores', 'diretor-alunos', 'diretor-desempenho-escola'],
    pages: [
      { id: 'p-classes', title: 'Coordenação de Classes', desc: 'Consulta por turno e classe' },
      { id: 'p-pautas', title: 'Consulta de Pautas', desc: 'Acompanhamento trimestral (somente leitura)' },
      { id: 'p-docentes', title: 'Equipa Docente', desc: 'Consulta pedagógica dos professores' },
    ],
    capabilities: {
      canApproveRegistrations: false,
      canManageRooms: false,
      canManageClasses: false,
      canApprovePautas: false,
      canManageTeachers: false,
      canManageStudents: false,
      canManageAttendance: false,
      canEvaluateTeachers: false,
      canManageQuickServices: false,
      canViewStats: true,
      canExportStats: false,
      canDeleteSchoolRecords: false,
    },
  },
  professor: {
    id: 'professor',
    baseRole: 'professor',
    label: 'Professor(a) / Docente',
    shortLabel: 'Professor(a)',
    badge: 'Docência',
    prefix: 'Prof.',
    accessScope: 'Turmas de Regência Atribuídas',
    allowedActions: [
      'Registo diário de presenças e faltas no Livro de Chamada da turma',
      'Lançamento e sincronização de notas (MAC, NT) nas mini-pautas',
      'Acompanhamento individual do rendimento e plano de recuperação',
      'Submissão de pedidos de vaga e processos de colocação docente',
    ],
    pages: [
      { id: 'p-turma', title: 'Minhas Turmas', desc: 'Lista oficial de alunos atribuídos e mini-pautas' },
      { id: 'p-chamada', title: 'Livro de Chamada', desc: 'Frequência diária dos estudantes' },
      { id: 'p-estatisticas', title: 'Rendimento da Turma', desc: 'Estatísticas de aproveitamento' },
    ],
    capabilities: {
      canApproveRegistrations: false,
      canManageRooms: false,
      canManageClasses: false,
      canApprovePautas: false,
      canManageTeachers: false,
      canManageStudents: false,
      canManageAttendance: false,
      canEvaluateTeachers: false,
      canManageQuickServices: false,
      canViewStats: false,
      canExportStats: false,
      canDeleteSchoolRecords: false,
    },
  },
};

export function inferAdminStaffRole(input?: {
  email?: string;
  adminRole?: string;
  adminStaffRole?: string;
  cargoTitle?: string;
  roleRequested?: string;
  roleTitle?: string;
}): AdminStaffRole {
  const emailLow = String(input?.email || '').trim().toLowerCase();
  if (emailLow === OFFICIAL_DME_ADMIN_EMAIL.toLowerCase()) return 'diretor_municipal';

  const candidates = [input?.adminRole, input?.adminStaffRole];
  for (const raw of candidates) {
    const clean = String(raw || '').trim().toLowerCase();
    if (
      clean === 'diretor_municipal' ||
      clean === 'chefe_reparticao' ||
      clean === 'inspetor_escolar' ||
      clean === 'tecnico_estatistica' ||
      clean === 'tecnico_recursos_humanos' ||
      clean === 'admin_sistema'
    ) {
      return clean;
    }
  }

  const text = `${input?.cargoTitle || ''} ${input?.roleRequested || ''} ${input?.roleTitle || ''}`
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

  if (text.includes('diretor municipal') || text.includes('director municipal')) return 'diretor_municipal';
  if (text.includes('admin') && text.includes('sistema')) return 'admin_sistema';
  if (text.includes('inspetor') || text.includes('inspector')) return 'inspetor_escolar';
  if (text.includes('estatistic') || text.includes('planeamento')) return 'tecnico_estatistica';
  if (text.includes('recursos humanos') || text.includes('secretaria') || text.includes('efectividade')) {
    return 'tecnico_recursos_humanos';
  }
  return 'chefe_reparticao';
}

export function inferSchoolStaffRole(input?: {
  role?: string;
  schoolRole?: string;
  cargoTitle?: string;
  roleRequested?: string;
  roleTitle?: string;
  cargo?: string;
}): SchoolStaffRole {
  const rawDirect = String(input?.schoolRole || '').trim().toLowerCase();
  if (
    rawDirect === 'diretor_geral' ||
    rawDirect === 'subdiretor_pedagogico' ||
    rawDirect === 'subdiretor_administrativo' ||
    rawDirect === 'secretario_escolar' ||
    rawDirect === 'coordenador_pedagogico' ||
    rawDirect === 'professor'
  ) {
    return rawDirect;
  }

  const text = `${input?.cargoTitle || ''} ${input?.roleRequested || ''} ${input?.roleTitle || ''} ${input?.cargo || ''}`
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

  if (text.includes('subdiret') && text.includes('pedagog')) return 'subdiretor_pedagogico';
  if (text.includes('subdirect') && text.includes('pedagog')) return 'subdiretor_pedagogico';
  if (text.includes('pedagog') && text.includes('coordenad')) return 'coordenador_pedagogico';
  if (text.includes('coordenad')) return 'coordenador_pedagogico';
  if (text.includes('administrativ') || text.includes('financeir')) return 'subdiretor_administrativo';
  if (text.includes('secretari')) return 'secretario_escolar';
  if (text.includes('pedagog')) return 'subdiretor_pedagogico';
  if (text.includes('professor') || text.includes('docente')) return 'professor';
  if ((input?.role || '').toLowerCase() === 'professor') return 'professor';
  return 'diretor_geral';
}

export function isMasterMunicipalAdmin(user: Partial<UserAccount> | null | undefined): boolean {
  if (!user) return false;
  const emailLow = String(user.email || '').trim().toLowerCase();
  if (emailLow === OFFICIAL_DME_ADMIN_EMAIL.toLowerCase()) {
    return true;
  }
  const resolvedAdminRole = user.adminRole || user.adminStaffRole;
  return resolvedAdminRole === 'diretor_municipal' || resolvedAdminRole === 'admin_sistema';
}

export function getAdminCargoProfile(userOrRole?: Partial<UserAccount> | AdminStaffRole | null): AdminCargoProfile {
  if (typeof userOrRole === 'string') {
    return ADMIN_CARGO_PROFILES[userOrRole] || ADMIN_CARGO_PROFILES.chefe_reparticao;
  }
  const roleKey = inferAdminStaffRole(userOrRole || undefined);
  return ADMIN_CARGO_PROFILES[roleKey] || ADMIN_CARGO_PROFILES.chefe_reparticao;
}

export function getSchoolCargoProfile(userOrRole?: Partial<UserAccount> | SchoolStaffRole | null): SchoolCargoProfile {
  if (typeof userOrRole === 'string') {
    return SCHOOL_CARGO_PROFILES[userOrRole] || SCHOOL_CARGO_PROFILES.diretor_geral;
  }
  const roleKey = inferSchoolStaffRole(userOrRole || undefined);
  return SCHOOL_CARGO_PROFILES[roleKey] || SCHOOL_CARGO_PROFILES.diretor_geral;
}

export function hasCargoCapability(
  user: Partial<UserAccount> | null | undefined,
  capability: keyof CargoCapabilities
): boolean {
  if (!user) return false;
  if ((user.role || '').toLowerCase() !== 'admin') return false;
  if (isMasterMunicipalAdmin(user)) return true;
  const profile = getAdminCargoProfile(user);
  return Boolean(profile.capabilities[capability]);
}

export function hasSchoolCargoCapability(
  user: Partial<UserAccount> | null | undefined,
  capability: keyof SchoolCargoCapabilities
): boolean {
  if (!user) return false;
  const role = String(user.role || '').toLowerCase();
  if (capability === 'canApproveRegistrations') {
    // Homologações são exclusivas da Administração Municipal (Director Municipal / Admin do Sistema)
    return hasCargoCapability(user, 'canApproveAccounts');
  }
  if (role === 'admin') {
    if (isMasterMunicipalAdmin(user)) return true;
    const adminProfile = getAdminCargoProfile(user);
    if (capability === 'canViewStats') return true;
    if (capability === 'canExportStats') return Boolean(adminProfile.capabilities.canExportStats);
    if (capability === 'canDeleteSchoolRecords') return Boolean(adminProfile.capabilities.canDeleteData);
    if (capability === 'canEvaluateTeachers') return Boolean(adminProfile.capabilities.canEvaluatePerformance);
    if (capability === 'canManageQuickServices') return Boolean(adminProfile.capabilities.canManageHrDocs);
    return Boolean(adminProfile.capabilities.canManageSchools);
  }
  if (role === 'diretor') {
    const schoolRole = inferSchoolStaffRole(user);
    const profile = SCHOOL_CARGO_PROFILES[schoolRole] || SCHOOL_CARGO_PROFILES.coordenador_pedagogico;
    return Boolean(profile.capabilities[capability]);
  }
  return false;
}

/**
 * Normalizes a UserAccount so role, scope, adminRole, adminStaffRole, schoolRole,
 * cargoTitle, titlePrefix, and greeting are always mutually consistent.
 */
export function normalizeUserCargoFields(user: UserAccount): UserAccount {
  const emailLow = String(user.email || '').trim().toLowerCase();
  const isMaster = emailLow === OFFICIAL_DME_ADMIN_EMAIL.toLowerCase();
  const isExplicitSchoolScope = !isMaster && user.scope === 'escola' && user.role !== 'admin';
  const isDmeScope =
    isMaster ||
    (!isExplicitSchoolScope &&
      (user.scope === 'administracao' ||
        user.role === 'admin' ||
        Boolean(user.adminRole || user.adminStaffRole)));

  if (isDmeScope) {
    const resolvedAdminRole = inferAdminStaffRole(user);
    const cfg = ADMIN_CARGO_PROFILES[resolvedAdminRole];
    const resolvedPrefix = user.titlePrefix && isMaster ? user.titlePrefix : cfg.prefix;
    const resolvedCargoTitle =
      isMaster && user.cargoTitle
        ? user.cargoTitle
        : user.cargoTitle && !['Utilizador Institucional', 'Quadro Técnico da DME'].includes(user.cargoTitle)
        ? user.cargoTitle
        : cfg.label;
    const first = (user.firstName || 'Utilizador').trim();
    const normalizedDme: UserAccount & { roleTitle?: string } = {
      ...user,
      role: 'admin',
      scope: 'administracao',
      adminRole: resolvedAdminRole,
      adminStaffRole: resolvedAdminRole,
      schoolRole: undefined,
      schoolId: undefined,
      cargoTitle: resolvedCargoTitle,
      roleTitle: resolvedCargoTitle,
      schoolName: 'Direcção Municipal da Educação de Quêssua',
      titlePrefix: resolvedPrefix,
      greeting: `Olá ${resolvedPrefix ? resolvedPrefix + ' ' : ''}${first}`,
    };
    return normalizedDme;
  }

  const resolvedSchoolRole = inferSchoolStaffRole(user);
  const cfg = SCHOOL_CARGO_PROFILES[resolvedSchoolRole];
  const resolvedRole: RoleType = cfg.baseRole;
  const first = (user.firstName || 'Utilizador').trim();
  const resolvedCargoTitle =
    user.cargoTitle &&
    !['Utilizador Institucional', 'Funcionário', 'Quadro Escolar'].includes(user.cargoTitle)
      ? user.cargoTitle
      : cfg.label;

  const normalizedSchool: UserAccount & { roleTitle?: string } = {
    ...user,
    role: resolvedRole,
    scope: 'escola',
    schoolRole: resolvedSchoolRole,
    adminRole: undefined,
    adminStaffRole: undefined,
    cargoTitle: resolvedCargoTitle,
    roleTitle: resolvedCargoTitle,
    titlePrefix: cfg.prefix,
    greeting: `Olá ${cfg.prefix ? cfg.prefix + ' ' : ''}${first}`,
  };
  return normalizedSchool;
}

/**
 * Projects dynamic cargo title, greeting, accessScope, allowedActions, relevant cards,
 * and pages onto the active SessionProfile so assigned cargos visibly transform the user's session.
 */
export function resolveEffectiveSessionConfig(
  baseSession: SessionProfile,
  user: UserAccount | null | undefined,
  activeRole: string
): SessionProfile {
  if (!user || user.role !== activeRole) {
    return baseSession;
  }

  const normalized = normalizeUserCargoFields(user);
  const fullName = `${normalized.firstName} ${normalized.lastName}`.trim() || baseSession.name;

  if (normalized.role === 'admin') {
    const cargoProf = getAdminCargoProfile(normalized);
    const filteredCards: SessionCard[] =
      cargoProf.relevantCardIds.length > 0
        ? baseSession.cards.filter((c) => cargoProf.relevantCardIds.includes(c.id))
        : baseSession.cards;

    return {
      ...baseSession,
      name: fullName,
      greeting: normalized.greeting || baseSession.greeting,
      title: normalized.cargoTitle || cargoProf.label,
      email: normalized.email || baseSession.email,
      unit: normalized.schoolName || cargoProf.department,
      cards: filteredCards.length > 0 ? filteredCards : baseSession.cards,
      settings: {
        ...baseSession.settings,
        accessScope: cargoProf.accessScope,
        allowedActions: cargoProf.allowedActions,
      },
      pages: cargoProf.pages,
    };
  }

  if (normalized.role === 'diretor') {
    const cargoProf = getSchoolCargoProfile(normalized);
    const filteredCards =
      cargoProf.relevantCardIds && cargoProf.relevantCardIds.length > 0
        ? baseSession.cards.filter((c) => cargoProf.relevantCardIds!.includes(c.id))
        : baseSession.cards;

    return {
      ...baseSession,
      name: fullName,
      greeting: normalized.greeting || baseSession.greeting,
      title: normalized.cargoTitle || cargoProf.label,
      email: normalized.email || baseSession.email,
      unit: normalized.schoolName || baseSession.unit,
      cards: filteredCards.length > 0 ? filteredCards : baseSession.cards,
      settings: {
        ...baseSession.settings,
        accessScope: `${cargoProf.accessScope}${normalized.schoolName ? ` — ${normalized.schoolName}` : ''}`,
        allowedActions: cargoProf.allowedActions,
      },
      pages: cargoProf.pages,
    };
  }

  if (normalized.role === 'professor') {
    const cargoProf = SCHOOL_CARGO_PROFILES.professor;
    return {
      ...baseSession,
      name: fullName,
      greeting: normalized.greeting || baseSession.greeting,
      title: normalized.cargoTitle || cargoProf.label,
      email: normalized.email || baseSession.email,
      unit: normalized.schoolName || baseSession.unit,
      settings: {
        ...baseSession.settings,
        accessScope: `${cargoProf.accessScope}${normalized.schoolName ? ` — ${normalized.schoolName}` : ''}`,
        allowedActions: cargoProf.allowedActions,
      },
      pages: cargoProf.pages,
    };
  }

  return {
    ...baseSession,
    name: fullName,
    greeting: normalized.greeting || baseSession.greeting,
    email: normalized.email || baseSession.email,
  };
}

export function mapDirectorCargoToSchoolRole(cargo?: string): SchoolStaffRole {
  const norm = String(cargo || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  if (norm.includes('subdirector') && norm.includes('pedagog')) return 'subdiretor_pedagogico';
  if (norm.includes('subdirect') && norm.includes('pedagog')) return 'subdiretor_pedagogico';
  if (norm.includes('subdiret') && norm.includes('pedagog')) return 'subdiretor_pedagogico';
  if (norm.includes('administrativ')) return 'subdiretor_administrativo';
  if (norm.includes('secretari')) return 'secretario_escolar';
  if (norm.includes('coordenad')) return 'coordenador_pedagogico';
  if (norm.includes('pedagog')) return 'subdiretor_pedagogico';
  return 'diretor_geral';
}

/**
 * Helper único de permissões usado na UI e espelhado no SQL/RLS (`sigre_can_manage_school_structure_and_pautas`):
 * Permite gerir salas/turmas, ajustar capacidade acima de 45 e rever/aprovar/devolver/reabrir mini-pautas.
 * Inclui Admin/DME, Director Geral, Subdirector Pedagógico e Subdirector Administrativo.
 */
export function canManageSchoolStructureAndPautas(
  user?: Partial<Pick<UserAccount, 'role' | 'schoolRole' | 'cargoTitle' | 'adminRole' | 'adminStaffRole' | 'email'>> | null
): boolean {
  if (!user) return false;
  const role = String(user.role || '').toLowerCase();
  if (role === 'admin') {
    return hasCargoCapability(user, 'canManageSchools');
  }
  if (role === 'diretor') {
    const sr = inferSchoolStaffRole(user);
    return (
      sr === 'diretor_geral' ||
      sr === 'subdiretor_pedagogico' ||
      sr === 'subdiretor_administrativo'
    );
  }
  return false;
}

