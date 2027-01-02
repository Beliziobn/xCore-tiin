import type { AdminStaffRole, UserAccount } from '../types';
import {
  getAdminCargoProfile,
  inferAdminStaffRole,
  inferSchoolStaffRole,
  isMasterMunicipalAdmin,
} from './roleCargoService';
import { isAplicativosPageEnabled } from './appEnvironment';

export type UserRole = 'admin' | 'diretor' | 'professor';

export interface ViewAccessCheck {
  allowed: boolean;
  reason?: string;
  targetRole?: UserRole;
  targetViewTitle?: string;
  userOwnProfileView?: string;
}

/**
 * Views that represent personal user profiles or individual student pedagogical dossiers.
 * Strict rule: A user can NEVER view or edit a profile belonging to another role/user.
 */
export const PROFILE_VIEWS: Record<string, { role: UserRole | 'aluno_ficha'; title: string }> = {
  'admin-perfil': { role: 'admin', title: 'Perfil da Administração Central' },
  'diretor-perfil': { role: 'diretor', title: 'Perfil da Direção Escolar' },
  'professor-perfil': { role: 'professor', title: 'Perfil do Professor Titular' },
  'perfil-professor': { role: 'professor', title: 'Perfil do Professor Titular' },
  'aluno-perfil': { role: 'aluno_ficha', title: 'Ficha Académica do Aluno' },
  'perfil-aluno': { role: 'aluno_ficha', title: 'Ficha Académica do Aluno' },
};

/**
 * Allowed view routes per role.
 */
export const ALLOWED_VIEWS_BY_ROLE: Record<UserRole, string[]> = {
  admin: [
    'home',
    'admin-dashboard',
    'admin-estatisticas',
    'admin-escolas',
    'admin-directores',
    'admin-professores',
    'admin-alunos',
    'admin-aprovacoes',
    'admin-inscricoes',
    'admin-anuncios',
    'admin-aplicativos',
    'aplicativos',
    'admin-perfil',
    'admin-auditoria',
    'auditoria',
    'secretaria-escolar',
    'admin-servicos-rapidos',
    'servicos-rapidos',
    'pedidos-rapidos',
    'reunioes',
    'reunioes-salas',
    'sobre',
    'termos',
    'privacidade',
    'seguranca',
    'declaracao-efectividade',
    'servicos-sigre',
    'sigre-servicos',
    'declaracao-servico',
    'declaracao-de-servico',
    'ficha-avaliacao',
    'cadastro-docente',
    'pedido-vaga',
    'pedidos-vaga',
    'efectividade',
    'efectividade-branco',
    'servico',
    'mapa-efectividade',
    'guia-ferias',
    'guia-de-ferias',
    'guia-colocacao',
    'materiais-programas',
    'acervo-inide',
    'inide',
    'cases',
    'casos',
    'casos-de-sucesso',
    'obrigado',
    'thank-you',
    '404',
    'not-found',
  ],
  diretor: [
    'home',
    'diretor-dashboard',
    'diretor-estatisticas',
    'diretor-professores',
    'diretor-alunos',
    'diretor-aprovacoes',
    'diretor-inscricoes',
    'diretor-salas',
    'diretor-classes',
    'diretor-pautas',
    'pautas',
    'mini-pautas',
    'pauta-final',
    'diretor-perfil',
    'diretor-secretaria',
    'secretaria-escolar',
    'diretor-auditoria',
    'auditoria',
    'diretor-presenca',
    'diretor-servicos-rapidos',
    'servicos-rapidos',
    'pedidos-rapidos',
    'ficha-avaliacao',
    'diretor-comunicados',
    'comunicados',
    'materiais-programas',
    'acervo-inide',
    'inide',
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
    '404',
    'not-found',
  ],
  professor: [
    'home',
    'professor-estatisticas',
    'estatisticas',
    'professor-turma',
    'minha-turma',
    'turma',
    'turmas',
    'alunos',
    'professor-presenca',
    'chamada',
    'presenca',
    'presenca-alunos',
    'professor-perfil',
    'perfil-professor',
    'professor-auditoria',
    'auditoria',
    'aluno-perfil', // Professor can access pedagogical file of class students
    'perfil-aluno',
    'servicos-rapidos',
    'pedidos-rapidos',
    'professor-comunicados',
    'comunicados',
    'materiais-programas',
    'acervo-inide',
    'inide',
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
    '404',
    'not-found',
  ],
};

export type NormalizedSchoolSubRole =
  | 'diretor_geral'
  | 'subdiretor_pedagogico'
  | 'subdiretor_administrativo'
  | 'secretario_escolar'
  | 'coordenador_pedagogico';

/**
 * Resolves the specific school management function for a 'diretor' role account.
 */
export function getSchoolSubRole(user: UserAccount | null): NormalizedSchoolSubRole | null {
  if (!user || (user.role || '').toLowerCase() !== 'diretor') return null;
  const inferred = inferSchoolStaffRole(user);
  if (inferred === 'professor') return 'diretor_geral';
  return inferred;
}

/**
 * Resolves the specific municipal function for an 'admin' role account.
 */
export function getAdminSubRole(user: UserAccount | null): AdminStaffRole | null {
  if (!user || (user.role || '').toLowerCase() !== 'admin') return null;
  return inferAdminStaffRole(user);
}

const FORBIDDEN_VIEWS_BY_SCHOOL_SUBROLE: Record<NormalizedSchoolSubRole, string[]> = {
  diretor_geral: [
    'diretor-aprovacoes',
    'diretor-inscricoes',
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
    'admin-servicos-rapidos',
  ],
  subdiretor_pedagogico: [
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
    'admin-servicos-rapidos',
    'diretor-salas',
    'diretor-aprovacoes',
    'diretor-inscricoes',
    'cadastro-docente',
    'pedido-vaga',
    'pedidos-vaga',
  ],
  subdiretor_administrativo: [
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
    'admin-servicos-rapidos',
    'diretor-classes',
    'diretor-pautas',
    'pautas',
    'mini-pautas',
    'pauta-final',
    'diretor-aprovacoes',
    'diretor-inscricoes',
    'cadastro-docente',
    'pedido-vaga',
    'pedidos-vaga',
  ],
  secretario_escolar: [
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
    'admin-servicos-rapidos',
    'diretor-estatisticas',
    'diretor-professores',
    'diretor-presenca',
    'diretor-salas',
    'diretor-classes',
    'diretor-aprovacoes',
    'diretor-inscricoes',
    'cadastro-docente',
    'pedido-vaga',
    'pedidos-vaga',
  ],
  coordenador_pedagogico: [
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
    'admin-servicos-rapidos',
    'diretor-salas',
    'diretor-aprovacoes',
    'diretor-inscricoes',
    'diretor-presenca',
    'diretor-servicos-rapidos',
    'cadastro-docente',
    'pedido-vaga',
    'pedidos-vaga',
    'ficha-avaliacao',
  ],
};

/**
 * Returns the exact authorized personal profile view for a given user.
 */
export function getOwnProfileViewForUser(user: UserAccount | null): string {
  if (!user) return 'home';
  switch (user.role) {
    case 'admin':
      return 'admin-perfil';
    case 'diretor':
      return 'diretor-perfil';
    case 'professor':
      return 'professor-perfil';
    default:
      return 'home';
  }
}

/**
 * Human readable title for views
 */
export function getViewTitle(view: string): string {
  const titles: Record<string, string> = {
    'admin-perfil': 'Perfil do Administrador',
    'diretor-perfil': 'Perfil do Diretor',
    'professor-perfil': 'Perfil do Professor',
    'perfil-professor': 'Perfil do Professor',
    'aluno-perfil': 'Ficha Académica do Aluno',
    'perfil-aluno': 'Ficha Académica do Aluno',
    'admin-estatisticas': 'Estatísticas da Rede (Admin)',
    'admin-escolas': 'Gestão de Escolas (Admin)',
    'admin-directores': 'Quadro de Diretores (Admin)',
    'admin-professores': 'Quadro Geral Docente (Admin)',
    'admin-alunos': 'Censo e Alunos da Rede (Admin)',
    'admin-aprovacoes': 'Central de Homologação & Inscrições (Admin)',
    'admin-inscricoes': 'Central de Homologação & Inscrições (Admin)',
    'admin-anuncios': 'Demandas & Editais Oficiais (Admin)',
    'admin-aplicativos': 'Aplicativos (Exclusivo Admin Principal)',
    'aplicativos': 'Aplicativos (Exclusivo Admin Principal)',
    'admin-servicos-rapidos': 'Serviços Rápidos & Despachos de Cidadãos (Admin)',
    'diretor-servicos-rapidos': 'Serviços Rápidos & Boletins (Direção)',
    'servicos-rapidos': 'Serviços Rápidos ao Cidadão',
    'pedidos-rapidos': 'Serviços Rápidos ao Cidadão',
    'diretor-estatisticas': 'Estatísticas Escolares (Direção)',
    'diretor-professores': 'Corpo Docente da Escola (Direção)',
    'diretor-alunos': 'Matrículas & Alunos (Direção)',
    'diretor-aprovacoes': 'Aprovação de Inscrições Escolares (Direção)',
    'diretor-inscricoes': 'Aprovação de Inscrições Escolares (Direção)',
    'diretor-salas': 'Salas de Aula (Direção)',
    'diretor-classes': 'Classes & Níveis (Direção)',
    'diretor-pautas': 'Mini-Pautas Docentes & Pauta Final (Direção)',
    'diretor-presenca': 'Livro de Ponto Docente (Direção)',
    'ficha-avaliacao': 'Ficha de Avaliação de Desempenho Docente (SIGRE)',
    'materiais-programas': 'Materiais e Programas (INIDE)',
    'acervo-inide': 'Acervo Curricular INIDE',
    'inide': 'Acervo Curricular INIDE',
    'cadastro-docente': 'Pedido de Vaga',
    'pedido-vaga': 'Pedido de Vaga',
    'professor-estatisticas': 'Rendimento da Turma (Professor)',
    'estatisticas': 'Estatísticas & Rendimento (Professor)',
    'professor-turma': 'Minha Turma & Alunos (Professor)',
    'minha-turma': 'Minha Turma (Professor)',
    'turma': 'Minha Turma (Professor)',
    'turmas': 'Minhas Turmas (Professor)',
    'alunos': 'Alunos da Turma (Professor)',
    'professor-presenca': 'Livro de Chamada (Professor)',
    'chamada': 'Livro de Chamada (Professor)',
    'presenca': 'Livro de Presença (Professor)',
    'sobre': 'Sobre a Plataforma Sigre',
    'termos': 'Termos de Utilização',
    'privacidade': 'Política de Privacidade',
    'seguranca': 'Segurança e Proteção de Dados',
    'cases': 'Casos de Sucesso Escolar',
    'casos': 'Casos de Sucesso Escolar',
    'casos-de-sucesso': 'Casos de Sucesso Escolar',
    'obrigado': 'Agradecimento & Confirmação',
    'thank-you': 'Agradecimento & Confirmação',
    'faq': 'Perguntas Frequentes (FAQ)',
    'perguntas': 'Perguntas Frequentes (FAQ)',
    'mapas': 'Mapa de Escolas & Rotas',
    'rotas': 'Mapa de Escolas & Rotas',
    'mapa': 'Mapa de Escolas & Rotas',
    '404': 'Página Não Encontrada (404)',
    'not-found': 'Página Não Encontrada (404)',
    'home': 'Página Inicial',
  };
  return titles[view] || view;
}

/**
 * Enforces the strict rule:
 * "um usuario nunca pode e nem deve mexer e nem entrar no perfil dos outros"
 */
export function canUserAccessView(user: UserAccount | null, view: string): ViewAccessCheck {
  const isHrServiceView =
    view === 'declaracao-efectividade' ||
    view === 'servicos-sigre' ||
    view === 'sigre-servicos' ||
    view === 'declaracao-servico' ||
    view === 'declaracao-de-servico' ||
    view === 'efectividade' ||
    view === 'efectividade-branco' ||
    view === 'servico' ||
    view === 'mapa-efectividade' ||
    view === 'guia-ferias' ||
    view === 'guia-de-ferias' ||
    view === 'guia-colocacao' ||
    view === 'admin-servicos-rapidos';

  const isDmeOnlyVagaView =
    view === 'cadastro-docente' ||
    view === 'pedido-vaga' ||
    view === 'pedidos-vaga';

  const isMasterAdminUser = isMasterMunicipalAdmin(user);
  const adminCargoProfile =
    user && (user.role || '').toLowerCase() === 'admin' ? getAdminCargoProfile(user) : null;

  if (isDmeOnlyVagaView && (!user || (user.role || '').toLowerCase() !== 'admin')) {
    return {
      allowed: false,
      reason:
        'Acesso restrito: a gestão, pré-visualização e emissão em PDF do Pedido de Vaga nos Serviços SIGRE são exclusivas do pessoal da Direcção Municipal da Educação (DME). Utilize os Serviços Rápidos para enviar o seu pedido.',
      targetViewTitle: getViewTitle(view),
      userOwnProfileView: getOwnProfileViewForUser(user),
    };
  }

  if (isHrServiceView && !(isMasterAdminUser || adminCargoProfile?.capabilities.canManageHrDocs)) {
    return {
      allowed: false,
      reason:
        user && (user.role || '').toLowerCase() === 'admin'
          ? `Exclusividade de Cargo DME: O cargo "${user.cargoTitle || adminCargoProfile?.label || 'Quadro da DME'}" não inclui competência de Serviços SIGRE / Recursos Humanos.`
          : 'Acesso restrito: os Serviços SIGRE (Declarações, Guias e emissão de documentos oficiais) são exclusivos do pessoal da Direcção Municipal da Educação (DME). Utilize os Serviços Rápidos para enviar o seu pedido.',
      targetViewTitle: getViewTitle(view),
      userOwnProfileView: getOwnProfileViewForUser(user),
    };
  }

  // Exclusividade absoluta: homologações de contas são realizadas apenas pelo Administrador Municipal / Director Municipal
  const isApprovalView =
    view === 'admin-aprovacoes' ||
    view === 'admin-inscricoes' ||
    view === 'diretor-aprovacoes' ||
    view === 'diretor-inscricoes';
  if (isApprovalView && user && !(isMasterAdminUser && String(user.role || '').toLowerCase() === 'admin')) {
    return {
      allowed: false,
      reason: 'Exclusividade Administrativa: As homologações de contas e inscrições são efectuadas apenas pelo Administrador / Director Municipal.',
      targetViewTitle: getViewTitle(view),
      userOwnProfileView: getOwnProfileViewForUser(user),
    };
  }

  // Public views
  if (
    view === 'home' ||
    view === 'public-landing' ||
    view === 'login' ||
    view === 'register' ||
    view === 'sobre' ||
    view === 'termos' ||
    view === 'privacidade' ||
    view === 'seguranca' ||
    view === 'cases' ||
    view === 'casos' ||
    view === 'casos-de-sucesso' ||
    view === 'obrigado' ||
    view === 'thank-you' ||
    view === 'agradecimento' ||
    view === 'faq' ||
    view === 'perguntas' ||
    view === 'mapas' ||
    view === 'rotas' ||
    view === 'mapa' ||
    view === '404' ||
    view === 'not-found' ||
    view === 'servicos-rapidos' ||
    view === 'servicos-sem-login' ||
    view === 'servicos-cidadao' ||
    view === 'balcao-rapido' ||
    view === 'pedidos-rapidos'
  ) {
    return { allowed: true, userOwnProfileView: getOwnProfileViewForUser(user) };
  }

  // If no user is authenticated, views requiring authentication are forbidden
  if (!user) {
    return {
      allowed: false,
      reason: 'Sessão não iniciada. Deve iniciar sessão com a sua conta autorizada.',
      targetViewTitle: getViewTitle(view),
      userOwnProfileView: 'home',
    };
  }

  const roleRaw = String(user.role || '').toLowerCase();
  if (roleRaw !== 'admin' && roleRaw !== 'diretor' && roleRaw !== 'professor') {
    return {
      allowed: false,
      reason: 'Acesso não autorizado: apenas contas institucionais da DME, Direcção Escolar ou Professores possuem sessão no sistema.',
      targetViewTitle: getViewTitle(view),
      userOwnProfileView: 'home',
    };
  }
  const role = roleRaw as UserRole;
  const userOwnProfile = getOwnProfileViewForUser(user);

  // Strict exclusivity: Aplicativos page is ONLY available on Site Web (never inside APK/EXE apps)
  // and ONLY for dmedoquessua@gmail.com (admin)
  if (view === 'admin-aplicativos' || view === 'aplicativos') {
    if (!isAplicativosPageEnabled()) {
      return {
        allowed: false,
        reason: 'A página Aplicativos está disponível apenas no site web no navegador.',
        targetRole: 'admin',
        targetViewTitle: 'Aplicativos',
        userOwnProfileView: userOwnProfile,
      };
    }
    const emailNorm = String(user.email || '').trim().toLowerCase();
    if (role === 'admin' && emailNorm === 'dmedoquessua@gmail.com') {
      return { allowed: true, userOwnProfileView: userOwnProfile };
    }
    return {
      allowed: false,
      reason:
        'Acesso Exclusivo: A página Aplicativos está disponível apenas para a conta administrativa principal dmedoquessua@gmail.com.',
      targetRole: 'admin',
      targetViewTitle: 'Aplicativos',
      userOwnProfileView: userOwnProfile,
    };
  }

  // Master Admin (Director Municipal / dmedoquessua@gmail.com) has full municipal access
  if (isMasterAdminUser && role === 'admin') {
    if (
      view === 'admin-servicos-rapidos' ||
      view === 'servicos-rapidos' ||
      view === 'pedidos-rapidos' ||
      view === 'efectividade' ||
      view === 'declaracao-efectividade' ||
      view === 'guia-ferias' ||
      view === 'guia-colocacao' ||
      view === 'declaracao-servico'
    ) {
      return { allowed: true, userOwnProfileView: userOwnProfile };
    }
  }

  // Check if target is a personal profile view
  const profileInfo = PROFILE_VIEWS[view];
  if (profileInfo) {
    if (profileInfo.role === 'aluno_ficha') {
      if (role === 'professor' || role === 'diretor') {
        return { allowed: true, userOwnProfileView: userOwnProfile };
      }
      return {
        allowed: false,
        reason: `Acesso Restrito: A Ficha Académica do Aluno apenas pode ser consultada pelo Professor Titular ou pela Direcção da Escola.`,
        targetViewTitle: profileInfo.title,
        userOwnProfileView: userOwnProfile,
      };
    }

    // If the profile belongs to another role/user
    if (profileInfo.role !== role) {
      return {
        allowed: false,
        reason: `Política de Privacidade Sigre: Um utilizador nunca pode entrar nem alterar o perfil de outros utilizadores. Está autenticado como ${user.firstName} (${role.toUpperCase()}) e tentou aceder ao ${profileInfo.title}.`,
        targetRole: profileInfo.role,
        targetViewTitle: profileInfo.title,
        userOwnProfileView: userOwnProfile,
      };
    }

    // User is accessing their own role's profile view
    return { allowed: true, userOwnProfileView: userOwnProfile };
  }

  // Check general view authorization
  let normalizedView = view;
  if (role === 'professor') {
    if (view === 'minha-turma' || view === 'turma' || view === 'turmas' || view === 'alunos') {
      normalizedView = 'professor-turma';
    } else if (view === 'estatisticas') {
      normalizedView = 'professor-estatisticas';
    } else if (view === 'chamada' || view === 'presenca' || view === 'presenca-alunos') {
      normalizedView = 'professor-presenca';
    }
  }

  const allowedViews = ALLOWED_VIEWS_BY_ROLE[role] || [];
  if (!allowedViews.includes(view) && !allowedViews.includes(normalizedView)) {
    return {
      allowed: false,
      reason: `Acesso Restrito: A sua função de utilizador (${role.toUpperCase()}) não tem permissão para aceder à secção "${getViewTitle(view)}".`,
      targetViewTitle: getViewTitle(view),
      userOwnProfileView: userOwnProfile,
    };
  }

  if (role === 'admin' && !isMasterAdminUser && adminCargoProfile) {
    if (
      !adminCargoProfile.allowedViews.includes(view) &&
      !adminCargoProfile.allowedViews.includes(normalizedView)
    ) {
      return {
        allowed: false,
        reason: `Exclusividade de Cargo DME: O cargo "${user.cargoTitle || adminCargoProfile.label}" não inclui acesso à secção "${getViewTitle(view)}".`,
        targetViewTitle: getViewTitle(view),
        userOwnProfileView: userOwnProfile,
      };
    }
  }

  if (role === 'diretor') {
    const subRole = getSchoolSubRole(user);
    if (subRole) {
      const forbiddenForSubRole = FORBIDDEN_VIEWS_BY_SCHOOL_SUBROLE[subRole] || [];
      if (
        forbiddenForSubRole.includes(view) ||
        forbiddenForSubRole.includes(normalizedView)
      ) {
        return {
          allowed: false,
          reason: `Exclusividade de Sessão: A sua função (${user.cargoTitle || (user as any).roleTitle || subRole}) não inclui acesso à secção "${getViewTitle(view)}".`,
          targetViewTitle: getViewTitle(view),
          userOwnProfileView: userOwnProfile,
        };
      }
    }
  }

  return { allowed: true, userOwnProfileView: userOwnProfile };
}
