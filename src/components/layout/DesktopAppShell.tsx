import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  BookOpen,
  BarChart3,
  ClipboardCheck,
  Database,
  DoorOpen,
  FileText,
  FolderOpen,
  GraduationCap,
  HelpCircle,
  LayoutDashboard,
  LogOut,
  MapPin,
  Megaphone,
  Menu,
  MessageSquare,
  RefreshCw,
  School,
  Settings,
  ShieldCheck,
  UserCheck,
  Users,
  Zap,
} from 'lucide-react';
import type { UserAccount } from '../../types';
import { BrandFlameIcon } from '../ui/BrandFlameIcon';
import { VerifiedBadge, getVerificationStatus } from '../ui/VerifiedBadge';
import { canUserAccessView } from '../../utils/authGuard';
import { getPrefetchHandlers } from '../../utils/routePrefetch';
import { OFFICIAL_DME_ADMIN_EMAIL } from '../../utils/authApprovalStorage';

const RAIL_COLLAPSED_STORAGE_KEY = 'sigre_desktop_rail_collapsed';

export interface DesktopAppShellNavBadges {
  unreadNotifs: number;
  adminPending: number;
  directorPending: number;
  quickPending: number;
  vagasPending: number;
}

interface NavItemDef {
  id: string;
  viewId: string;
  matchViews: string[];
  label: string;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
  badge?: number;
  title?: string;
}

interface NavGroupDef {
  label: string;
  items: NavItemDef[];
}

export interface DesktopAppShellProps {
  currentUser: UserAccount;
  activeRole?: string;
  currentPage?: string;
  currentView?: string;
  onSelectPage: (page: string) => void;
  onNavigateToHome: () => void;
  onOpenProfile: () => void;
  onOpenSettings?: () => void;
  onOpenSupport?: () => void;
  onOpenAbout?: () => void;
  onOpenChat?: () => void;
  unreadChatCount?: number;
  onOpenBackupManager?: () => void;
  onOpenQuickServices?: () => void;
  onForceCloudSync?: () => void;
  isForceSyncing?: boolean;
  onLogout?: () => void;
  forceDesktopRail?: boolean;
  children: React.ReactNode;
}

const VIEW_TITLES: Record<string, string> = {
  home: 'Painel Principal',
  'admin-dashboard': 'Painel Central',
  'admin-estatisticas': 'Estatísticas da Rede',
  'admin-escolas': 'Minhas Escolas',
  'admin-directores': 'Meus Directores',
  'admin-professores': 'Meus Professores',
  'admin-alunos': 'Meus Alunos',
  'admin-anuncios': 'Demandas e Editais',
  'admin-aplicativos': 'Aplicativos',
  aplicativos: 'Aplicativos',
  'admin-aprovacoes': 'Homologações',
  'admin-inscricoes': 'Homologações',
  'admin-perfil': 'Meu Perfil',
  'admin-auditoria': 'Auditoria',
  'secretaria-escolar': 'Secretaria Escolar',
  'diretor-dashboard': 'Painel do Director',
  'diretor-estatisticas': 'Estatísticas da Escola',
  'diretor-professores': 'Professores',
  'diretor-presenca': 'Livro de Ponto',
  'diretor-alunos': 'Alunos',
  'diretor-salas': 'Salas de Aula',
  'diretor-classes': 'Classes e Turmas',
  'diretor-turmas': 'Turmas',
  'diretor-pautas': 'Mini-Pautas e Pauta Final',
  'diretor-secretaria': 'Secretaria Escolar',
  'diretor-auditoria': 'Auditoria',
  'diretor-aprovacoes': 'Inscrições da Escola',
  'diretor-inscricoes': 'Inscrições da Escola',
  'diretor-servicos-rapidos': 'Serviços Rápidos e Declarações',
  'diretor-perfil': 'Meu Perfil',
  'minha-turma': 'Turmas e Mini-Pautas',
  'professor-turma': 'Turmas e Mini-Pautas',
  'professor-presenca': 'Chamada Diária',
  estatisticas: 'Estatísticas',
  'professor-estatisticas': 'Estatísticas',
  'professor-auditoria': 'Auditoria',
  auditoria: 'Auditoria',
  'professor-perfil': 'Meu Perfil',
  'perfil-professor': 'Meu Perfil',
  'aluno-perfil': 'Meu Perfil',
  'cadastro-docente': 'Pedido de Vaga',
  'declaracao-efectividade': 'Serviços SIGRE',
  'servicos-sigre': 'Serviços SIGRE',
  'declaracao-servico': 'Declaração de Serviço',
  'guia-ferias': 'Guia de Férias',
  'guia-colocacao': 'Guia de Colocação',
  'ficha-avaliacao': 'Ficha de Avaliação',
  'materiais-programas': 'Materiais e Programas',
  'acervo-inide': 'Acervo Curricular INIDE',
  'inide': 'Acervo Curricular INIDE',
  'servicos-rapidos': 'Serviços Rápidos',
  'servicos-sem-login': 'Serviços ao Cidadão',
  'servicos-cidadao': 'Serviços ao Cidadão',
  mapas: 'Mapa de Escolas',
  rotas: 'Mapa de Escolas',
  mapa: 'Mapa de Escolas',
  faq: 'Perguntas Frequentes',
  sobre: 'Sobre o SIGRE',
  termos: 'Termos de Utilização',
  privacidade: 'Privacidade',
  seguranca: 'Segurança',
  reunioes: 'Reuniões',
  obrigado: 'Confirmação',
};

function readInitialCollapsed(): boolean {
  try {
    return window.localStorage.getItem(RAIL_COLLAPSED_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export const DesktopAppShell: React.FC<DesktopAppShellProps> = React.memo(({
  currentUser,
  activeRole,
  currentPage = 'home',
  currentView = 'home',
  onSelectPage,
  onNavigateToHome,
  onOpenProfile,
  onOpenSettings,
  onOpenSupport,
  onOpenAbout,
  onOpenChat,
  unreadChatCount = 0,
  onOpenBackupManager,
  onForceCloudSync,
  isForceSyncing = false,
  onLogout,
  forceDesktopRail = false,
  children,
}) => {
  const [collapsed, setCollapsed] = useState<boolean>(readInitialCollapsed);
  const [badges, setBadges] = useState<DesktopAppShellNavBadges>({
    unreadNotifs: 0,
    adminPending: 0,
    directorPending: 0,
    quickPending: 0,
    vagasPending: 0,
  });
  const [verification, setVerification] = useState(() => getVerificationStatus(currentUser));
  const currentUserRef = useRef(currentUser);
  currentUserRef.current = currentUser;
  const desktopBellRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const next = getVerificationStatus(currentUser);
    setVerification((prev) =>
      prev?.isVerified === next?.isVerified && prev?.tooltip === next?.tooltip ? prev : next
    );
  }, [currentUser]);

  useEffect(() => {
    const handleBadges = (ev: Event) => {
      const detail = (ev as CustomEvent<Partial<DesktopAppShellNavBadges>>).detail;
      if (!detail) return;
      setBadges((prev) => {
        const unreadNotifs = typeof detail.unreadNotifs === 'number' ? detail.unreadNotifs : prev.unreadNotifs;
        const adminPending = typeof detail.adminPending === 'number' ? detail.adminPending : prev.adminPending;
        const directorPending = typeof detail.directorPending === 'number' ? detail.directorPending : prev.directorPending;
        const quickPending = typeof detail.quickPending === 'number' ? detail.quickPending : prev.quickPending;
        const vagasPending = typeof detail.vagasPending === 'number' ? detail.vagasPending : prev.vagasPending;
        if (
          unreadNotifs === prev.unreadNotifs &&
          adminPending === prev.adminPending &&
          directorPending === prev.directorPending &&
          quickPending === prev.quickPending &&
          vagasPending === prev.vagasPending
        ) {
          return prev;
        }
        return { unreadNotifs, adminPending, directorPending, quickPending, vagasPending };
      });
    };
    let verifyTimer: ReturnType<typeof setTimeout> | null = null;
    const bumpVerify = () => {
      if (verifyTimer) clearTimeout(verifyTimer);
      verifyTimer = setTimeout(() => {
        verifyTimer = null;
        const next = getVerificationStatus(currentUserRef.current);
        setVerification((prev) =>
          prev?.isVerified === next?.isVerified && prev?.tooltip === next?.tooltip ? prev : next
        );
      }, 280);
    };
    window.addEventListener('sigre-nav-badges-updated', handleBadges);
    window.addEventListener('ucore-teachers-updated', bumpVerify);
    window.addEventListener('sigre-data-synced', bumpVerify);
    // Request current snapshot from Navbar on mount
    window.dispatchEvent(new CustomEvent('sigre-request-nav-badges'));
    return () => {
      if (verifyTimer) clearTimeout(verifyTimer);
      window.removeEventListener('sigre-nav-badges-updated', handleBadges);
      window.removeEventListener('ucore-teachers-updated', bumpVerify);
      window.removeEventListener('sigre-data-synced', bumpVerify);
    };
  }, []);

  const toggleCollapsed = () => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(RAIL_COLLAPSED_STORAGE_KEY, next ? '1' : '0');
      } catch {
        // ignore storage quota errors
      }
      return next;
    });
  };

  const userAvatarSrc = currentUser.avatarUrl || currentUser.avatar || '';
  const userInitials = useMemo(() => {
    const raw = (currentUser.name || currentUser.firstName || currentUser.email || 'U').trim();
    const parts = raw.split(/\s+/).filter(Boolean);
    if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
    return raw.slice(0, 2).toUpperCase() || 'U';
  }, [currentUser.name, currentUser.firstName, currentUser.email]);

  const roleKey = activeRole || currentUser.role;

  const navGroups = useMemo<NavGroupDef[]>(() => {
    const groups: NavGroupDef[] = [];

    if (roleKey === 'admin') {
      const core: NavItemDef[] = [
        {
          id: 'rail-admin-dashboard',
          viewId: 'admin-dashboard',
          matchViews: ['admin-dashboard', 'home'],
          label: 'Painel Central',
          icon: LayoutDashboard,
        },
      ];
      if (canUserAccessView(currentUser, 'admin-estatisticas').allowed) {
        core.push({
          id: 'rail-admin-estatisticas',
          viewId: 'admin-estatisticas',
          matchViews: ['admin-estatisticas'],
          label: 'Estatísticas da Rede',
          icon: BarChart3,
        });
      }
      if (canUserAccessView(currentUser, 'admin-escolas').allowed) {
        core.push({
          id: 'rail-admin-escolas',
          viewId: 'admin-escolas',
          matchViews: ['admin-escolas'],
          label: 'Minhas Escolas',
          icon: School,
        });
      }
      if (canUserAccessView(currentUser, 'admin-directores').allowed) {
        core.push({
          id: 'rail-admin-directores',
          viewId: 'admin-directores',
          matchViews: ['admin-directores'],
          label: 'Meus Directores',
          icon: UserCheck,
        });
      }
      if (canUserAccessView(currentUser, 'admin-professores').allowed) {
        core.push({
          id: 'rail-admin-professores',
          viewId: 'admin-professores',
          matchViews: ['admin-professores'],
          label: 'Meus Professores',
          icon: GraduationCap,
        });
      }
      if (canUserAccessView(currentUser, 'admin-alunos').allowed) {
        core.push({
          id: 'rail-admin-alunos',
          viewId: 'admin-alunos',
          matchViews: ['admin-alunos'],
          label: 'Meus Alunos',
          icon: Users,
        });
      }
      if (canUserAccessView(currentUser, 'admin-anuncios').allowed) {
        core.push({
          id: 'rail-admin-anuncios',
          viewId: 'admin-anuncios',
          matchViews: ['admin-anuncios'],
          label: 'Demandas e Editais',
          icon: Megaphone,
        });
      }
      groups.push({ label: 'Gestão da Rede', items: core });

      const services: NavItemDef[] = [];
      if (canUserAccessView(currentUser, 'admin-aprovacoes').allowed) {
        services.push({
          id: 'rail-admin-aprovacoes',
          viewId: 'admin-aprovacoes',
          matchViews: ['admin-aprovacoes', 'admin-inscricoes'],
          label: 'Homologações',
          icon: ShieldCheck,
          badge: badges.adminPending > 0 ? badges.adminPending : undefined,
          title: `Central de Homologações (${OFFICIAL_DME_ADMIN_EMAIL})`,
        });
      }
      if (canUserAccessView(currentUser, 'materiais-programas').allowed) {
        services.push({
          id: 'rail-materiais-programas',
          viewId: 'materiais-programas',
          matchViews: ['materiais-programas', 'acervo-inide', 'inide'],
          label: 'Materiais e Programas',
          icon: FolderOpen,
        });
      }
      if (
        currentUser.role === 'admin' &&
        (canUserAccessView(currentUser, 'declaracao-efectividade').allowed ||
          canUserAccessView(currentUser, 'cadastro-docente').allowed)
      ) {
        const targetView = canUserAccessView(currentUser, 'declaracao-efectividade').allowed
          ? 'declaracao-efectividade'
          : 'cadastro-docente';
        services.push({
          id: 'rail-servicos-sigre',
          viewId: targetView,
          matchViews: [
            'declaracao-efectividade',
            'servicos-sigre',
            'declaracao-servico',
            'guia-ferias',
            'guia-colocacao',
            'cadastro-docente',
            'pedido-vaga',
          ],
          label: 'Serviços SIGRE',
          icon: FileText,
          badge: badges.quickPending + badges.vagasPending > 0 ? badges.quickPending + badges.vagasPending : undefined,
        });
      } else if (canUserAccessView(currentUser, 'ficha-avaliacao').allowed) {
        services.push({
          id: 'rail-ficha-avaliacao',
          viewId: 'ficha-avaliacao',
          matchViews: ['ficha-avaliacao'],
          label: 'Ficha de Avaliação',
          icon: ClipboardCheck,
        });
      }
      if (canUserAccessView(currentUser, 'admin-auditoria').allowed) {
        services.push({
          id: 'rail-admin-auditoria',
          viewId: 'admin-auditoria',
          matchViews: ['admin-auditoria', 'auditoria'],
          label: 'Auditoria',
          icon: ShieldCheck,
        });
      }
      if (services.length > 0) {
        groups.push({ label: 'Processos e Serviços', items: services });
      }
    } else if (roleKey === 'diretor') {
      const directorHomeLabel =
        currentUser.schoolRole === 'subdiretor_administrativo'
          ? 'Painel Administrativo'
          : currentUser.schoolRole === 'subdiretor_pedagogico'
          ? 'Painel Pedagógico'
          : currentUser.schoolRole === 'secretario_escolar'
          ? 'Painel da Secretaria'
          : currentUser.schoolRole === 'coordenador_pedagogico'
          ? 'Painel da Coordenação'
          : 'Painel do Director';

      const core: NavItemDef[] = [
        {
          id: 'rail-diretor-dashboard',
          viewId: 'diretor-dashboard',
          matchViews: ['diretor-dashboard', 'home'],
          label: directorHomeLabel,
          icon: LayoutDashboard,
        },
      ];
      if (canUserAccessView(currentUser, 'diretor-estatisticas').allowed) {
        core.push({
          id: 'rail-diretor-estatisticas',
          viewId: 'diretor-estatisticas',
          matchViews: ['diretor-estatisticas'],
          label: 'Estatísticas',
          icon: BarChart3,
        });
      }
      if (canUserAccessView(currentUser, 'diretor-professores').allowed) {
        core.push({
          id: 'rail-diretor-professores',
          viewId: 'diretor-professores',
          matchViews: ['diretor-professores'],
          label: currentUser.schoolRole === 'subdiretor_administrativo' ? 'Quadro Docente' : 'Professores',
          icon: GraduationCap,
        });
      }
      if (canUserAccessView(currentUser, 'diretor-presenca').allowed) {
        core.push({
          id: 'rail-diretor-presenca',
          viewId: 'diretor-presenca',
          matchViews: ['diretor-presenca'],
          label: 'Livro de Ponto',
          icon: ClipboardCheck,
        });
      }
      if (canUserAccessView(currentUser, 'diretor-alunos').allowed) {
        core.push({
          id: 'rail-diretor-alunos',
          viewId: 'diretor-alunos',
          matchViews: ['diretor-alunos'],
          label:
            currentUser.schoolRole === 'subdiretor_administrativo' ||
            currentUser.schoolRole === 'secretario_escolar'
              ? 'Matrículas e Alunos'
              : 'Alunos',
          icon: Users,
        });
      }
      if (canUserAccessView(currentUser, 'diretor-salas').allowed) {
        core.push({
          id: 'rail-diretor-salas',
          viewId: 'diretor-salas',
          matchViews: ['diretor-salas'],
          label: currentUser.schoolRole === 'subdiretor_administrativo' ? 'Património e Salas' : 'Minhas Salas',
          icon: DoorOpen,
        });
      }
      if (canUserAccessView(currentUser, 'diretor-classes').allowed) {
        core.push({
          id: 'rail-diretor-classes',
          viewId: 'diretor-classes',
          matchViews: ['diretor-classes', 'diretor-turmas'],
          label: 'Minhas Classes',
          icon: BookOpen,
        });
      }
      if (canUserAccessView(currentUser, 'diretor-pautas').allowed) {
        core.push({
          id: 'rail-diretor-pautas',
          viewId: 'diretor-pautas',
          matchViews: ['diretor-pautas'],
          label: 'Mini-Pautas e Pauta Final',
          icon: ClipboardCheck,
        });
      }
      groups.push({ label: 'Gestão Escolar', items: core });

      const services: NavItemDef[] = [];
      if (canUserAccessView(currentUser, 'diretor-aprovacoes').allowed) {
        services.push({
          id: 'rail-diretor-aprovacoes',
          viewId: 'diretor-aprovacoes',
          matchViews: ['diretor-aprovacoes', 'diretor-inscricoes'],
          label: 'Inscrições da Escola',
          icon: ShieldCheck,
          badge: badges.directorPending > 0 ? badges.directorPending : undefined,
        });
      }
      if (canUserAccessView(currentUser, 'materiais-programas').allowed) {
        services.push({
          id: 'rail-materiais-programas',
          viewId: 'materiais-programas',
          matchViews: ['materiais-programas', 'acervo-inide', 'inide'],
          label: 'Materiais e Programas',
          icon: FolderOpen,
        });
      }
      if (canUserAccessView(currentUser, 'cadastro-docente').allowed) {
        services.push({
          id: 'rail-servicos-sigre-dir',
          viewId: 'cadastro-docente',
          matchViews: ['cadastro-docente', 'pedido-vaga', 'servicos-sigre'],
          label: 'Serviços SIGRE',
          icon: FileText,
          badge: badges.vagasPending > 0 ? badges.vagasPending : undefined,
        });
      }
      services.push({
        id: 'rail-servicos-rapidos-dir',
        viewId: 'servicos-rapidos',
        matchViews: ['servicos-rapidos', 'pedido-vaga'],
        label: 'Serviços Rápidos',
        icon: Zap,
      });
      if (canUserAccessView(currentUser, 'diretor-servicos-rapidos').allowed) {
        services.push({
          id: 'rail-diretor-servicos-rapidos',
          viewId: 'diretor-servicos-rapidos',
          matchViews: ['diretor-servicos-rapidos'],
          label: 'Pedidos de Alunos',
          icon: FileText,
          badge: badges.quickPending > 0 ? badges.quickPending : undefined,
        });
      }
      if (canUserAccessView(currentUser, 'ficha-avaliacao').allowed) {
        services.push({
          id: 'rail-ficha-avaliacao',
          viewId: 'ficha-avaliacao',
          matchViews: ['ficha-avaliacao'],
          label: 'Ficha de Avaliação',
          icon: FileText,
        });
      }
      if (canUserAccessView(currentUser, 'diretor-secretaria').allowed) {
        services.push({
          id: 'rail-diretor-secretaria',
          viewId: 'diretor-secretaria',
          matchViews: ['diretor-secretaria', 'secretaria-escolar'],
          label: 'Secretaria Escolar',
          icon: FileText,
        });
      }
      if (canUserAccessView(currentUser, 'diretor-auditoria').allowed) {
        services.push({
          id: 'rail-diretor-auditoria',
          viewId: 'diretor-auditoria',
          matchViews: ['diretor-auditoria', 'auditoria'],
          label: 'Auditoria',
          icon: ShieldCheck,
        });
      }
      if (services.length > 0) {
        groups.push({ label: 'Processos e Serviços', items: services });
      }
    } else if (roleKey === 'professor') {
      const teaching: NavItemDef[] = [
        {
          id: 'rail-prof-turma',
          viewId: 'minha-turma',
          matchViews: ['minha-turma', 'professor-turma'],
          label: currentUser.assignedClasse ? `Minha Turma (${currentUser.assignedClasse})` : 'Turmas e Mini-Pautas',
          icon: BookOpen,
        },
        {
          id: 'rail-prof-presenca',
          viewId: 'professor-presenca',
          matchViews: ['professor-presenca'],
          label: 'Chamada Diária',
          icon: ClipboardCheck,
        },
        {
          id: 'rail-prof-estatisticas',
          viewId: 'estatisticas',
          matchViews: ['estatisticas', 'professor-estatisticas'],
          label: 'Estatísticas',
          icon: BarChart3,
        },
      ];
      groups.push({ label: 'Actividade Docente', items: teaching });

      const services: NavItemDef[] = [];
      if (canUserAccessView(currentUser, 'materiais-programas').allowed) {
        services.push({
          id: 'rail-materiais-programas',
          viewId: 'materiais-programas',
          matchViews: ['materiais-programas', 'acervo-inide', 'inide'],
          label: 'Materiais e Programas',
          icon: FolderOpen,
        });
      }
      if (canUserAccessView(currentUser, 'cadastro-docente').allowed) {
        services.push({
          id: 'rail-servicos-sigre-prof',
          viewId: 'cadastro-docente',
          matchViews: ['cadastro-docente', 'pedido-vaga', 'servicos-sigre'],
          label: 'Serviços SIGRE',
          icon: FileText,
          badge: badges.vagasPending > 0 ? badges.vagasPending : undefined,
        });
      }
      services.push({
        id: 'rail-servicos-rapidos',
        viewId: 'servicos-rapidos',
        matchViews: ['servicos-rapidos'],
        label: 'Serviços Rápidos',
        icon: Zap,
      });
      if (canUserAccessView(currentUser, 'professor-auditoria').allowed) {
        services.push({
          id: 'rail-professor-auditoria',
          viewId: 'professor-auditoria',
          matchViews: ['professor-auditoria', 'auditoria'],
          label: 'Auditoria',
          icon: ShieldCheck,
        });
      }
      groups.push({ label: 'Processos e Serviços', items: services });
    } else {
      groups.push({
        label: 'Área do Aluno',
        items: [
          {
            id: 'rail-home',
            viewId: 'home',
            matchViews: ['home'],
            label: 'Início',
            icon: LayoutDashboard,
          },
          {
            id: 'rail-servicos-rapidos',
            viewId: 'servicos-rapidos',
            matchViews: ['servicos-rapidos'],
            label: 'Serviços Rápidos',
            icon: Zap,
          },
          {
            id: 'rail-mapas',
            viewId: 'mapas',
            matchViews: ['mapas', 'rotas', 'mapa'],
            label: 'Mapa de Escolas',
            icon: MapPin,
          },
        ],
      });
    }

    return groups;
  }, [currentUser, roleKey, badges]);

  const currentTitle = useMemo(() => {
    if (VIEW_TITLES[currentView]) {
      if (currentView === 'diretor-dashboard' && roleKey === 'diretor') {
        if (currentUser.schoolRole === 'subdiretor_administrativo') return 'Painel Administrativo';
        if (currentUser.schoolRole === 'subdiretor_pedagogico') return 'Painel Pedagógico';
        if (currentUser.schoolRole === 'secretario_escolar') return 'Painel da Secretaria';
        if (currentUser.schoolRole === 'coordenador_pedagogico') return 'Painel da Coordenação';
      }
      return VIEW_TITLES[currentView];
    }
    return 'SIGRE';
  }, [currentView, roleKey, currentUser.schoolRole]);

  const isNavActive = (matchViews: string[]) =>
    currentPage === 'home' && matchViews.includes(currentView);

  const handleToggleNotifications = () => {
    window.dispatchEvent(
      new CustomEvent('sigre-toggle-notifications', {
        detail: { anchorEl: desktopBellRef.current },
      })
    );
  };

  return (
    <div className="w-full flex-1 flex min-w-0">
      {/* Left Fixed/Collapsible Navigation Rail (Desktop >= 768px only) */}
      <aside
        id="desktop-app-rail"
        aria-label="Navegação lateral do SIGRE"
        className={`${forceDesktopRail ? 'flex' : 'hidden md:flex'} print:hidden no-print flex-col shrink-0 sticky top-0 h-screen bg-white border-r border-[#E1E3E8] z-30 transition-[width] duration-150 select-none ${
          collapsed ? 'w-[72px]' : 'w-[252px]'
        }`}
      >
        {/* Rail Brand Header — aligned to 56px Top Bar */}
        <div
          className={`h-14 shrink-0 border-b border-[#E1E3E8] flex items-center ${
            collapsed ? 'justify-center px-2' : 'px-4 gap-2.5'
          }`}
        >
          <button
            type="button"
            onClick={onNavigateToHome}
            title="Ir para o início"
            className="flex items-center gap-2.5 min-w-0 cursor-pointer focus:outline-none group"
          >
            <span className="w-9 h-9 rounded-[12px] bg-[#FDECEB]/60 flex items-center justify-center shrink-0 group-hover:bg-[#FDECEB] transition-colors">
              <BrandFlameIcon size={24} />
            </span>
            {!collapsed && (
              <span className="flex flex-col text-left min-w-0 leading-none">
                <span className="text-[16px] font-semibold tracking-tight text-[#1F1F1F] truncate">
                  SIGRE
                </span>
                <span className="text-[11px] font-medium text-[#5F6368] mt-0.5 truncate">
                  Gestão Escolar
                </span>
              </span>
            )}
          </button>
        </div>

        {/* Role-Scoped Navigation Groups */}
        <nav
          aria-label="Menu principal"
          className="flex-1 overflow-y-auto overscroll-contain px-2.5 py-3 space-y-5"
        >
          {navGroups.map((group) => (
            <div key={group.label} className="space-y-1">
              {!collapsed && (
                <div className="px-3 pb-1 text-[11px] font-semibold text-[#5F6368] tracking-wide truncate">
                  {group.label}
                </div>
              )}
              {group.items.map((item) => {
                const Icon = item.icon;
                const active = isNavActive(item.matchViews);
                return (
                  <button
                    key={item.id}
                    id={item.id}
                    type="button"
                    {...getPrefetchHandlers(item.viewId)}
                    onClick={() => onSelectPage(item.viewId)}
                    title={item.title || item.label}
                    aria-current={active ? 'page' : undefined}
                    className={`relative w-full h-10 rounded-full flex items-center transition-colors cursor-pointer whitespace-nowrap ${
                      collapsed ? 'justify-center px-0' : 'px-3 gap-3 justify-between'
                    } ${
                      active
                        ? 'bg-[#FDECEB] text-[#C94237] font-semibold'
                        : 'text-[#383B42] hover:bg-[#F3F5F8] hover:text-[#1F1F1F] font-medium'
                    }`}
                  >
                    <span className={`flex items-center min-w-0 ${collapsed ? '' : 'gap-3'}`}>
                      <Icon
                        className={`w-[18px] h-[18px] shrink-0 ${
                          active ? 'text-[#C94237]' : 'text-[#5F6368]'
                        }`}
                        strokeWidth={active ? 2.2 : 1.9}
                      />
                      {!collapsed && (
                        <span className="text-[13.5px] truncate">{item.label}</span>
                      )}
                    </span>

                    {item.badge !== undefined && item.badge > 0 &&
                      (collapsed ? (
                        <span
                          aria-label={`${item.badge} pendentes`}
                          className="absolute top-1.5 right-2.5 w-2 h-2 rounded-full bg-[#E05A4F] ring-2 ring-white"
                        />
                      ) : (
                        <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-[#E05A4F] text-white text-[11px] font-semibold inline-flex items-center justify-center tabular-nums shrink-0">
                          {item.badge > 99 ? '99+' : item.badge}
                        </span>
                      ))}
                  </button>
                );
              })}
            </div>
          ))}
        </nav>

        {/* Bottom Utility Actions */}
        <div className="border-t border-[#E1E3E8] px-2.5 py-2.5 space-y-0.5 shrink-0">
          {roleKey === 'admin' && onOpenBackupManager && (
            <button
              type="button"
              {...getPrefetchHandlers('modal-backup')}
              onClick={onOpenBackupManager}
              title="Cópias de Segurança"
              className={`w-full h-9 rounded-full flex items-center text-[#383B42] hover:bg-[#F3F5F8] hover:text-[#1F1F1F] transition-colors cursor-pointer whitespace-nowrap ${
                collapsed ? 'justify-center px-0' : 'px-3 gap-3'
              }`}
            >
              <Database className="w-[17px] h-[17px] text-[#5F6368] shrink-0" strokeWidth={1.9} />
              {!collapsed && <span className="text-[13px] font-medium truncate">Cópias de Segurança</span>}
            </button>
          )}
          {onOpenChat && (
            <button
              type="button"
              {...getPrefetchHandlers('modal-chat')}
              onClick={onOpenChat}
              title="Chat de Suporte"
              className={`relative w-full h-9 rounded-full flex items-center text-[#383B42] hover:bg-[#F3F5F8] hover:text-[#1F1F1F] transition-colors cursor-pointer whitespace-nowrap ${
                collapsed ? 'justify-center px-0' : 'px-3 gap-3 justify-between'
              }`}
            >
              <span className={`flex items-center min-w-0 ${collapsed ? '' : 'gap-3'}`}>
                <MessageSquare className="w-[17px] h-[17px] text-[#5F6368] shrink-0" strokeWidth={1.9} />
                {!collapsed && <span className="text-[13px] font-medium truncate">Chat de Suporte</span>}
              </span>
              {unreadChatCount > 0 &&
                (collapsed ? (
                  <span className="absolute top-1.5 right-2.5 w-2 h-2 rounded-full bg-[#E05A4F] ring-2 ring-white" />
                ) : (
                  <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-[#E05A4F] text-white text-[11px] font-semibold inline-flex items-center justify-center tabular-nums shrink-0">
                    {unreadChatCount > 99 ? '99+' : unreadChatCount}
                  </span>
                ))}
            </button>
          )}
          <button
            type="button"
            {...getPrefetchHandlers('mapas')}
            onClick={() => onSelectPage('mapas')}
            title="Mapa de Escolas"
            className={`w-full h-9 rounded-full flex items-center transition-colors cursor-pointer whitespace-nowrap ${
              collapsed ? 'justify-center px-0' : 'px-3 gap-3'
            } ${
              isNavActive(['mapas', 'rotas', 'mapa'])
                ? 'bg-[#FDECEB] text-[#C94237] font-semibold'
                : 'text-[#383B42] hover:bg-[#F3F5F8] hover:text-[#1F1F1F] font-medium'
            }`}
          >
            <MapPin className="w-[17px] h-[17px] shrink-0" strokeWidth={1.9} />
            {!collapsed && <span className="text-[13px] truncate">Mapa de Escolas</span>}
          </button>
          {onOpenSupport && (
            <button
              type="button"
              onClick={onOpenSupport}
              title="Ajuda e Suporte"
              className={`w-full h-9 rounded-full flex items-center text-[#383B42] hover:bg-[#F3F5F8] hover:text-[#1F1F1F] transition-colors cursor-pointer whitespace-nowrap ${
                collapsed ? 'justify-center px-0' : 'px-3 gap-3'
              }`}
            >
              <HelpCircle className="w-[17px] h-[17px] text-[#5F6368] shrink-0" strokeWidth={1.9} />
              {!collapsed && <span className="text-[13px] font-medium truncate">Ajuda e Suporte</span>}
            </button>
          )}
          {onOpenAbout && (
            <button
              type="button"
              {...getPrefetchHandlers('sobre')}
              onClick={onOpenAbout}
              title="Sobre o SIGRE"
              className={`w-full h-9 rounded-full flex items-center text-[#383B42] hover:bg-[#F3F5F8] hover:text-[#1F1F1F] transition-colors cursor-pointer whitespace-nowrap ${
                collapsed ? 'justify-center px-0' : 'px-3 gap-3'
              }`}
            >
              <BookOpen className="w-[17px] h-[17px] text-[#5F6368] shrink-0" strokeWidth={1.9} />
              {!collapsed && <span className="text-[13px] font-medium truncate">Sobre</span>}
            </button>
          )}
          {onLogout && (
            <button
              id="rail-logout-btn"
              type="button"
              onClick={onLogout}
              title="Terminar sessão"
              className={`w-full h-9 rounded-full flex items-center text-[#C94237] hover:bg-[#FDECEB] transition-colors cursor-pointer whitespace-nowrap ${
                collapsed ? 'justify-center px-0' : 'px-3 gap-3'
              }`}
            >
              <LogOut className="w-[17px] h-[17px] shrink-0" strokeWidth={1.9} />
              {!collapsed && <span className="text-[13px] font-medium truncate">Terminar sessão</span>}
            </button>
          )}
        </div>
      </aside>

      {/* Main Column: Utility Top Bar (>= 768px) + Active View */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header
          id="desktop-utility-topbar"
          className={`${forceDesktopRail ? 'flex' : 'hidden md:flex'} print:hidden no-print sticky top-0 z-20 h-14 w-full bg-white border-b border-[#E1E3E8] px-5 lg:px-6 items-center justify-between gap-4 shrink-0`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={toggleCollapsed}
              title={collapsed ? 'Expandir barra lateral' : 'Recolher barra lateral'}
              aria-label={collapsed ? 'Expandir barra lateral' : 'Recolher barra lateral'}
              className="w-9 h-9 rounded-full text-[#5F6368] hover:text-[#1F1F1F] hover:bg-[#F3F5F8] inline-flex items-center justify-center transition-colors cursor-pointer shrink-0"
            >
              <Menu className="w-[19px] h-[19px]" strokeWidth={2} />
            </button>
            <h1 className="text-[17px] font-semibold text-[#1F1F1F] tracking-[-0.015em] whitespace-nowrap truncate m-0">
              {currentTitle}
            </h1>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {onForceCloudSync && (
              <button
                id="desktop-topbar-sync-btn"
                type="button"
                onClick={onForceCloudSync}
                disabled={isForceSyncing}
                title={isForceSyncing ? 'A sincronizar dados da nuvem...' : 'Sincronizar dados da nuvem'}
                aria-label="Sincronizar dados da nuvem"
                className="w-9 h-9 rounded-full text-[#5F6368] hover:text-[#1F1F1F] hover:bg-[#F3F5F8] disabled:opacity-50 inline-flex items-center justify-center transition-colors cursor-pointer shrink-0"
              >
                <RefreshCw className={`w-[18px] h-[18px] ${isForceSyncing ? 'animate-spin text-[#E05A4F]' : ''}`} strokeWidth={2} />
              </button>
            )}

            <button
              ref={desktopBellRef}
              id="desktop-topbar-notif-btn"
              type="button"
              onClick={handleToggleNotifications}
              title="Notificações"
              aria-label={
                badges.unreadNotifs > 0
                  ? `Notificações (${badges.unreadNotifs} não lidas)`
                  : 'Notificações'
              }
              className="relative w-9 h-9 rounded-full text-[#5F6368] hover:text-[#1F1F1F] hover:bg-[#F3F5F8] inline-flex items-center justify-center transition-colors cursor-pointer shrink-0"
            >
              <Bell className="w-[18px] h-[18px]" strokeWidth={2} />
              {badges.unreadNotifs > 0 && (
                <span className="absolute top-1 right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-[#E05A4F] text-white text-[11px] font-semibold flex items-center justify-center ring-2 ring-white tabular-nums leading-none">
                  {badges.unreadNotifs > 9 ? '9+' : badges.unreadNotifs}
                </span>
              )}
            </button>

            {onOpenSettings && (
              <button
                id="desktop-topbar-settings-btn"
                type="button"
                onClick={onOpenSettings}
                title="Configurações"
                aria-label="Configurações"
                className="w-9 h-9 rounded-full text-[#5F6368] hover:text-[#1F1F1F] hover:bg-[#F3F5F8] inline-flex items-center justify-center transition-colors cursor-pointer shrink-0"
              >
                <Settings className="w-[18px] h-[18px]" strokeWidth={2} />
              </button>
            )}

            <div className="h-5 w-px bg-[#E1E3E8] mx-1" aria-hidden="true" />

            <button
              id="desktop-topbar-profile-btn"
              type="button"
              onClick={onOpenProfile}
              title="Meu Perfil"
              aria-label={`Meu Perfil (${currentUser.firstName})`}
              className="h-9 pl-1 pr-3 rounded-full border border-[#E1E3E8] bg-white hover:bg-[#F3F5F8] inline-flex items-center gap-2 transition-colors cursor-pointer shrink-0"
            >
              <span className="w-7 h-7 rounded-full overflow-hidden bg-[#FDECEB] text-[#C94237] flex items-center justify-center text-[11.5px] font-semibold uppercase shrink-0">
                {userAvatarSrc ? (
                  <img src={userAvatarSrc} alt={currentUser.firstName} className="w-full h-full object-cover" />
                ) : (
                  userInitials
                )}
              </span>
              <span className="text-[13px] font-medium text-[#1F1F1F] max-w-[140px] truncate">
                {currentUser.firstName}
              </span>
              {verification?.isVerified && (
                <VerifiedBadge verified size={14} tooltip={verification.tooltip} />
              )}
            </button>
          </div>
        </header>

        {children}
      </div>
    </div>
  );
});

DesktopAppShell.displayName = 'DesktopAppShell';

export default DesktopAppShell;
