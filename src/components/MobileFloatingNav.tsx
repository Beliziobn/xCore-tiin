import React, { useState, useEffect } from 'react';
import {
  Home,
  Users,
  GraduationCap,
  School,
  ClipboardCheck,
  FileText,
  Zap,
  Plus,
  UserPlus,
  LogIn,
  ShieldCheck,
  BarChart3,
  User,
  MapPin,
  MessageCircle,
} from 'lucide-react';
import type { UserAccount, RoleType } from '../types';
import { canUserAccessView, getOwnProfileViewForUser } from '../utils/authGuard';
import { getPrefetchHandlers, prefetchRoute } from '../utils/routePrefetch';
import {
  NativeBottomSheet,
  GroupedActionList,
  type GroupedActionItem,
} from './mobile-native';
import { useVisualViewportKeyboard } from '../hooks/useVisualViewportKeyboard';
import { triggerHaptic } from '../utils/haptics';

interface MobileFloatingNavProps {
  currentUser: UserAccount | null;
  activeRole: RoleType;
  currentView: string;
  currentPage: 'home' | 'login' | 'register';
  onNavigate: (view: string) => void;
  onOpenAuth: (mode: 'login' | 'register') => void;
  onOpenQuickServices: () => void;
  onOpenAdminModal?: (type: 'school' | 'teacher' | 'student' | 'director') => void;
  onOpenStudentModal?: () => void;
  onOpenChat?: () => void;
  unreadChatCount?: number;
  forceVisible?: boolean;
  isNativeAppShell?: boolean;
}

interface DockTab {
  id: string;
  viewKey: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  isActive: boolean;
  onClick: () => void;
}

interface QuickFabAction {
  id: string;
  viewKey?: string;
  label: string;
  subtitle?: string;
  icon: React.ComponentType<{ className?: string }>;
  onClick: () => void;
}

const ADMIN_DOCK_CANDIDATES: Array<{
  view: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { view: 'admin-escolas', label: 'Escolas', icon: School },
  { view: 'admin-alunos', label: 'Alunos', icon: Users },
  { view: 'admin-professores', label: 'Docentes', icon: GraduationCap },
  { view: 'admin-aprovacoes', label: 'Pedidos', icon: ShieldCheck },
  { view: 'admin-estatisticas', label: 'Dados', icon: BarChart3 },
];

const DIRECTOR_DOCK_CANDIDATES: Array<{
  view: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { view: 'diretor-alunos', label: 'Alunos', icon: Users },
  { view: 'diretor-professores', label: 'Docentes', icon: GraduationCap },
  { view: 'diretor-presenca', label: 'Ponto', icon: ClipboardCheck },
  { view: 'diretor-pautas', label: 'Pautas', icon: FileText },
  { view: 'diretor-servicos-rapidos', label: 'Serviços', icon: Zap },
];

/**
 * Returns the exact set of view keys pinned in the MD3 mobile Bottom Navigation Bar (4 items)
 * so the Navbar mobile drawer never repeats pages already present in the bottom bar.
 */
export function getMobileDockPinnedViews(
  currentUser: UserAccount | null,
  activeRole: RoleType | string | undefined
): string[] {
  if (!currentUser) {
    return ['home', 'servicos-rapidos', 'servicos-sem-login', 'servicos-cidadao', 'mapas', 'rotas', 'mapa'];
  }

  const pinned = ['home'];
  if (activeRole === 'admin') {
    ADMIN_DOCK_CANDIDATES.filter((c) => canUserAccessView(currentUser, c.view).allowed)
      .slice(0, 3)
      .forEach((c) => pinned.push(c.view));
  } else if (activeRole === 'diretor') {
    DIRECTOR_DOCK_CANDIDATES.filter((c) => canUserAccessView(currentUser, c.view).allowed)
      .slice(0, 3)
      .forEach((c) => pinned.push(c.view));
  } else {
    pinned.push('professor-turma', 'minha-turma', 'professor-presenca', 'servicos-rapidos');
  }
  return pinned;
}

export const MobileFloatingNav: React.FC<MobileFloatingNavProps> = React.memo(({
  currentUser,
  activeRole,
  currentView,
  currentPage,
  onNavigate,
  onOpenAuth,
  onOpenQuickServices,
  onOpenAdminModal,
  onOpenChat,
  unreadChatCount = 0,
  forceVisible = false,
  isNativeAppShell = false,
}) => {
  const [fabOpen, setFabOpen] = useState(false);
  const { isKeyboardOpen } = useVisualViewportKeyboard();

  useEffect(() => {
    setFabOpen(false);
  }, [currentView, currentPage]);

  useEffect(() => {
    const closeFab = () => setFabOpen(false);
    window.addEventListener('sigre-close-overlays', closeFab);
    window.addEventListener('sigre-toggle-mobile-menu', closeFab);
    return () => {
      window.removeEventListener('sigre-close-overlays', closeFab);
      window.removeEventListener('sigre-toggle-mobile-menu', closeFab);
    };
  }, []);

  if (
    currentPage === 'login' ||
    currentPage === 'register' ||
    (currentUser && (currentUser.status === 'pendente' || currentUser.status === 'rejeitado'))
  ) {
    return null;
  }

  const navigateClean = (view: string) => {
    setFabOpen(false);
    window.dispatchEvent(new CustomEvent('sigre-close-mobile-menu'));
    onNavigate(view);
  };

  const ownProfileView = getOwnProfileViewForUser(currentUser);
  const tabs: DockTab[] = [];

  if (!currentUser) {
    tabs.push(
      {
        id: 'dock-home',
        viewKey: 'home',
        label: 'Início',
        icon: Home,
        isActive: currentView === 'home',
        onClick: () => navigateClean('home'),
      },
      {
        id: 'dock-services',
        viewKey: 'servicos-rapidos',
        label: 'Serviços',
        icon: Zap,
        isActive:
          currentView === 'servicos-rapidos' ||
          currentView === 'servicos-sem-login' ||
          currentView === 'servicos-cidadao',
        onClick: () => {
          setFabOpen(false);
          window.dispatchEvent(new CustomEvent('sigre-close-mobile-menu'));
          onOpenQuickServices();
        },
      },
      {
        id: 'dock-mapas',
        viewKey: 'mapas',
        label: 'Escolas',
        icon: MapPin,
        isActive: currentView === 'mapas' || currentView === 'rotas' || currentView === 'mapa',
        onClick: () => navigateClean('mapas'),
      },
      {
        id: 'dock-login',
        viewKey: 'login',
        label: 'Entrar',
        icon: LogIn,
        isActive: false,
        onClick: () => {
          setFabOpen(false);
          window.dispatchEvent(new CustomEvent('sigre-close-mobile-menu'));
          onOpenAuth('login');
        },
      }
    );
  } else {
    tabs.push({
      id: 'dock-home',
      viewKey: 'home',
      label: 'Início',
      icon: Home,
      isActive:
        currentView === 'home' ||
        currentView === 'admin-dashboard' ||
        currentView === 'diretor-dashboard',
      onClick: () => navigateClean('home'),
    });

    if (activeRole === 'admin') {
      ADMIN_DOCK_CANDIDATES.filter((c) => canUserAccessView(currentUser, c.view).allowed)
        .slice(0, 3)
        .forEach((c) => {
          tabs.push({
            id: `dock-${c.view}`,
            viewKey: c.view,
            label: c.label,
            icon: c.icon,
            isActive: currentView === c.view,
            onClick: () => navigateClean(c.view),
          });
        });
    } else if (activeRole === 'diretor') {
      DIRECTOR_DOCK_CANDIDATES.filter((c) => canUserAccessView(currentUser, c.view).allowed)
        .slice(0, 3)
        .forEach((c) => {
          tabs.push({
            id: `dock-${c.view}`,
            viewKey: c.view,
            label: c.label,
            icon: c.icon,
            isActive: currentView === c.view,
            onClick: () => navigateClean(c.view),
          });
        });
    } else {
      tabs.push(
        {
          id: 'dock-prof-turma',
          viewKey: 'professor-turma',
          label: 'Turmas',
          icon: Users,
          isActive: currentView === 'professor-turma' || currentView === 'minha-turma',
          onClick: () => navigateClean('professor-turma'),
        },
        {
          id: 'dock-prof-presenca',
          viewKey: 'professor-presenca',
          label: 'Chamada',
          icon: ClipboardCheck,
          isActive: currentView === 'professor-presenca',
          onClick: () => navigateClean('professor-presenca'),
        },
        {
          id: 'dock-prof-servicos',
          viewKey: 'servicos-rapidos',
          label: 'Serviços',
          icon: Zap,
          isActive: currentView === 'servicos-rapidos',
          onClick: () => navigateClean('servicos-rapidos'),
        }
      );
    }
  }

  // Contextual quick actions (authenticated users only)
  const quickActions: QuickFabAction[] = [];
  if (currentUser && activeRole === 'admin') {
    if (onOpenAdminModal && canUserAccessView(currentUser, 'admin-alunos').allowed) {
      quickActions.push({
        id: 'fab-add-aluno',
        label: 'Matricular Aluno',
        subtitle: 'Registo individual rápido na rede municipal',
        icon: UserPlus,
        onClick: () => {
          setFabOpen(false);
          onOpenAdminModal('student');
        },
      });
    }
    if (onOpenAdminModal && canUserAccessView(currentUser, 'admin-professores').allowed) {
      quickActions.push({
        id: 'fab-add-prof',
        label: 'Novo Professor',
        subtitle: 'Cadastrar docente e atribuir escola',
        icon: GraduationCap,
        onClick: () => {
          setFabOpen(false);
          onOpenAdminModal('teacher');
        },
      });
    }
    if (onOpenAdminModal && canUserAccessView(currentUser, 'admin-escolas').allowed) {
      quickActions.push({
        id: 'fab-add-escola',
        label: 'Nova Escola',
        subtitle: 'Adicionar unidade escolar ao SIGE',
        icon: School,
        onClick: () => {
          setFabOpen(false);
          onOpenAdminModal('school');
        },
      });
    }
    if (canUserAccessView(currentUser, 'admin-aprovacoes').allowed) {
      quickActions.push({
        id: 'fab-aprovacoes',
        viewKey: 'admin-aprovacoes',
        label: 'Homologações',
        subtitle: 'Analisar inscrições pendentes da rede',
        icon: ShieldCheck,
        onClick: () => navigateClean('admin-aprovacoes'),
      });
    }
  } else if (currentUser && activeRole === 'diretor') {
    if (canUserAccessView(currentUser, 'diretor-presenca').allowed) {
      quickActions.push({
        id: 'fab-dir-ponto',
        viewKey: 'diretor-presenca',
        label: 'Livro de Ponto',
        subtitle: 'Registar efectividade diária da escola',
        icon: ClipboardCheck,
        onClick: () => navigateClean('diretor-presenca'),
      });
    }
    if (canUserAccessView(currentUser, 'diretor-pautas').allowed) {
      quickActions.push({
        id: 'fab-dir-pautas',
        viewKey: 'diretor-pautas',
        label: 'Pautas e Notas',
        subtitle: 'Homologar mini-pautas e pauta final',
        icon: FileText,
        onClick: () => navigateClean('diretor-pautas'),
      });
    }
    quickActions.push({
      id: 'fab-dir-servicos-rapidos-dme',
      viewKey: 'servicos-rapidos',
      label: 'Serviços Rápidos',
      subtitle: 'Pedido de vaga, declarações e guias à DME',
      icon: Zap,
      onClick: () => navigateClean('servicos-rapidos'),
    });
    if (canUserAccessView(currentUser, 'diretor-servicos-rapidos').allowed) {
      quickActions.push({
        id: 'fab-dir-servicos',
        viewKey: 'diretor-servicos-rapidos',
        label: 'Pedidos de Alunos',
        subtitle: 'Emitir boletins e declarações escolares',
        icon: FileText,
        onClick: () => navigateClean('diretor-servicos-rapidos'),
      });
    }
    quickActions.push({
      id: 'fab-dir-perfil',
      viewKey: ownProfileView,
      label: 'Meu Perfil',
      subtitle: 'Dados institucionais e conta',
      icon: User,
      onClick: () => navigateClean(ownProfileView),
    });
  } else if (currentUser) {
    quickActions.push(
      {
        id: 'fab-prof-vaga',
        viewKey: 'pedido-vaga',
        label: 'Pedido de Vaga',
        subtitle: 'Solicitar vaga via Serviços Rápidos à DME',
        icon: Zap,
        onClick: () => navigateClean('pedido-vaga'),
      },
      {
        id: 'fab-prof-perfil',
        viewKey: ownProfileView,
        label: 'Meu Perfil',
        subtitle: 'Dados pessoais e escola atribuída',
        icon: User,
        onClick: () => navigateClean(ownProfileView),
      }
    );
  }

  if (currentUser && onOpenChat) {
    quickActions.unshift({
      id: 'fab-institutional-chat',
      viewKey: 'modal-chat',
      label:
        unreadChatCount > 0
          ? `Bate-Papo Institucional (${unreadChatCount})`
          : 'Bate-Papo Institucional',
      subtitle: 'Conversas, escola, notas 24h e Suporte SIGRE',
      icon: MessageCircle,
      onClick: () => {
        setFabOpen(false);
        onOpenChat();
      },
    });
  }

  const fabSheetItems: GroupedActionItem[] = quickActions.map((act) => {
    const ActIcon = act.icon;
    return {
      id: act.id,
      title: act.label,
      subtitle: act.subtitle,
      tone: 'accent',
      icon: <ActIcon className="w-5 h-5" />,
      onClick: () => {
        if (act.viewKey) prefetchRoute(act.viewKey);
        act.onClick();
      },
    };
  });

  const isNativeBottomBar = Boolean(forceVisible || isNativeAppShell);

  const handleFabClick = () => {
    if (quickActions.length === 1) {
      quickActions[0].onClick();
    } else {
      setFabOpen((prev) => {
        const next = !prev;
        if (next) {
          window.dispatchEvent(new CustomEvent('sigre-close-mobile-menu'));
        }
        return next;
      });
    }
  };

  const keyboardHiddenClass = isKeyboardOpen
    ? 'opacity-0 translate-y-4 pointer-events-none'
    : 'opacity-100 translate-y-0';

  /* =====================================================================
   * 1. VERSÃO APP NATIVO (Material Design 3 Bottom Navigation Bar)
   * ===================================================================== */
  if (isNativeBottomBar) {
    return (
      <div
        data-ui-mode="native-md3"
        className={`${forceVisible ? 'block' : 'md:hidden'} no-print print:hidden`}
      >
        {quickActions.length > 0 && (
          <button
            id="mobile-floating-fab"
            type="button"
            aria-label={fabOpen ? 'Fechar acções rápidas' : 'Abrir acções rápidas'}
            aria-expanded={fabOpen}
            onClick={() => {
              triggerHaptic('selection');
              handleFabClick();
            }}
            className={`fixed bottom-[calc(88px+env(safe-area-inset-bottom,0px))] right-4 z-40 w-14 h-14 rounded-2xl bg-[var(--sigre-accent)] hover:bg-[var(--sigre-accent-hover)] text-white shadow-[0_10px_24px_rgba(224,90,79,0.34)] active:scale-95 flex items-center justify-center transition-all duration-200 cursor-pointer ${keyboardHiddenClass}`}
          >
            <Plus className="w-6 h-6" strokeWidth={2.25} />
          </button>
        )}

        <NativeBottomSheet
          isOpen={fabOpen && quickActions.length > 1}
          onClose={() => setFabOpen(false)}
          title="Acções rápidas"
          subtitle="Atalhos imediatos para o seu perfil"
        >
          <GroupedActionList items={fabSheetItems} />
        </NativeBottomSheet>

        <nav
          id="mobile-floating-bottom-bar"
          aria-label="Navegação principal móvel"
          className={`fixed bottom-0 inset-x-0 bg-white/[0.98] border-t border-[#E5E5EA] pb-[env(safe-area-inset-bottom,0px)] z-40 select-none transition-all duration-200 ${keyboardHiddenClass}`}
        >
          <div className="h-[72px] px-1.5 sm:px-2 flex items-center justify-around gap-0.5 sm:gap-1 max-w-full overflow-hidden">
            {tabs.map((tab) => {
              const TabIcon = tab.icon;
              const prefetchProps = tab.viewKey && tab.viewKey !== 'login' ? getPrefetchHandlers(tab.viewKey) : {};
              return (
                <button
                  key={tab.id}
                  id={tab.id}
                  type="button"
                  {...prefetchProps}
                  onClick={() => {
                    triggerHaptic('selection');
                    tab.onClick();
                  }}
                  aria-current={tab.isActive ? 'page' : undefined}
                  className="flex-1 min-w-0 h-full flex flex-col items-center justify-center gap-1 py-1.5 px-1 cursor-pointer focus:outline-none active:scale-[0.97] active:opacity-80 transition-transform duration-150"
                >
                  <span
                    className={`inline-flex items-center justify-center rounded-full px-3 sm:px-5 py-1 transition-colors ${
                      tab.isActive
                        ? 'bg-[var(--sigre-accent-soft)] text-[var(--sigre-accent)]'
                        : 'bg-transparent text-[var(--sigre-muted)]'
                    }`}
                  >
                    <TabIcon className="w-[20px] h-[20px] shrink-0" />
                  </span>
                  <span
                    className={`text-[11px] sm:text-[12px] font-medium leading-none truncate max-w-full tracking-tight ${
                      tab.isActive ? 'text-[var(--sigre-accent)] font-semibold' : 'text-[var(--sigre-muted)]'
                    }`}
                  >
                    {tab.label}
                  </span>
                </button>
              );
            })}
          </div>
        </nav>
      </div>
    );
  }

  /* =====================================================================
   * 2. VERSÃO SITE WEB CLÁSSICO (Cápsula flutuante branca + vermelho institucional SIGRE)
   * ===================================================================== */
  return (
    <div data-ui-mode="classic-web" className="md:hidden no-print print:hidden">
      {quickActions.length > 0 && (
        <button
          id="mobile-floating-fab"
          type="button"
          aria-label={fabOpen ? 'Fechar acções rápidas' : 'Abrir acções rápidas'}
          aria-expanded={fabOpen}
          onClick={() => {
            triggerHaptic('selection');
            handleFabClick();
          }}
          className={`fixed bottom-[calc(88px+env(safe-area-inset-bottom,0px))] right-4 z-40 w-[52px] h-[52px] rounded-full bg-[var(--sigre-accent)] hover:bg-[var(--sigre-accent-hover)] text-white shadow-[0_10px_24px_rgba(224,90,79,0.34)] active:scale-95 flex items-center justify-center transition-all duration-200 cursor-pointer ${keyboardHiddenClass}`}
        >
          <Plus className="w-6 h-6" strokeWidth={2.25} />
        </button>
      )}

      <NativeBottomSheet
        isOpen={fabOpen && quickActions.length > 1}
        onClose={() => setFabOpen(false)}
        title="Acções rápidas"
        subtitle="Atalhos imediatos para o seu perfil"
      >
        <GroupedActionList items={fabSheetItems} />
      </NativeBottomSheet>

      <nav
        id="mobile-floating-bottom-bar"
        aria-label="Navegação principal móvel"
        className={`fixed bottom-[calc(12px+env(safe-area-inset-bottom,0px))] inset-x-3 max-[359px]:inset-x-2 rounded-[28px] bg-white/[0.98] border border-[#E5E5EA] shadow-[0_10px_24px_rgba(35,37,41,0.12)] z-40 select-none transition-all duration-200 ${keyboardHiddenClass}`}
      >
        <div className="h-[64px] px-1.5 sm:px-2 flex items-center justify-around gap-0.5 sm:gap-1">
          {tabs.map((tab) => {
            const TabIcon = tab.icon;
            const prefetchProps = tab.viewKey && tab.viewKey !== 'login' ? getPrefetchHandlers(tab.viewKey) : {};
            return (
              <button
                key={tab.id}
                id={tab.id}
                type="button"
                {...prefetchProps}
                onClick={() => {
                  triggerHaptic('selection');
                  tab.onClick();
                }}
                aria-current={tab.isActive ? 'page' : undefined}
                className="flex-1 min-w-0 h-full flex flex-col items-center justify-center gap-1 py-1.5 px-1 cursor-pointer focus:outline-none active:scale-[0.97] active:opacity-80 transition-transform duration-150"
              >
                <span
                  className={`inline-flex items-center justify-center rounded-full px-2.5 sm:px-3.5 py-1 transition-colors ${
                    tab.isActive
                      ? 'bg-[var(--sigre-accent-soft)] text-[var(--sigre-accent)]'
                      : 'bg-transparent text-[var(--sigre-muted)]'
                  }`}
                >
                  <TabIcon className="w-[20px] h-[20px] shrink-0" />
                </span>
                <span
                  className={`text-[11px] leading-none truncate max-w-full tracking-tight ${
                    tab.isActive ? 'text-[var(--sigre-accent)] font-semibold' : 'text-[var(--sigre-muted)] font-medium'
                  }`}
                >
                  {tab.label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
});
MobileFloatingNav.displayName = 'MobileFloatingNav';
