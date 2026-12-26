import React, { useState, useEffect } from 'react';
import {
  Home,
  Users,
  GraduationCap,
  School,
  ClipboardCheck,
  FileText,
  Zap,
  Menu,
  Plus,
  X,
  UserPlus,
  LogIn,
  ShieldCheck,
  BarChart3,
  User,
} from 'lucide-react';
import type { UserAccount, RoleType } from '../types';
import { canUserAccessView, getOwnProfileViewForUser } from '../utils/authGuard';
import { prefetchRoute } from '../utils/routePrefetch';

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
 * Returns the exact set of view keys pinned in the floating mobile left capsule
 * so the Navbar mobile drawer never repeats pages already present in the dock.
 */
export function getMobileDockPinnedViews(
  currentUser: UserAccount | null,
  activeRole: RoleType | string | undefined
): string[] {
  if (!currentUser) {
    return ['home', 'servicos-rapidos', 'servicos-sem-login', 'servicos-cidadao'];
  }

  const pinned = ['home'];
  if (activeRole === 'admin') {
    ADMIN_DOCK_CANDIDATES.filter((c) => canUserAccessView(currentUser, c.view).allowed)
      .slice(0, 2)
      .forEach((c) => pinned.push(c.view));
  } else if (activeRole === 'diretor') {
    DIRECTOR_DOCK_CANDIDATES.filter((c) => canUserAccessView(currentUser, c.view).allowed)
      .slice(0, 2)
      .forEach((c) => pinned.push(c.view));
  } else {
    pinned.push('professor-turma', 'minha-turma', 'professor-presenca');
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
}) => {
  const [fabOpen, setFabOpen] = useState(false);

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

  const toggleMobileMenu = () => {
    setFabOpen(false);
    window.dispatchEvent(new CustomEvent('sigre-toggle-mobile-menu'));
  };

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
        isActive: currentView === 'servicos-rapidos',
        onClick: () => {
          setFabOpen(false);
          onOpenQuickServices();
        },
      },
      {
        id: 'dock-login',
        viewKey: 'login',
        label: 'Entrar',
        icon: LogIn,
        isActive: false,
        onClick: () => {
          setFabOpen(false);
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
      isActive: currentView === 'home',
      onClick: () => navigateClean('home'),
    });

    if (activeRole === 'admin') {
      ADMIN_DOCK_CANDIDATES.filter((c) => canUserAccessView(currentUser, c.view).allowed)
        .slice(0, 2)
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
        .slice(0, 2)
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
          label: 'Turma',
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
        }
      );
    }
  }

  // Contextual quick actions (authenticated users only; guests do not see a redundant + button)
  const quickActions: QuickFabAction[] = [];
  if (currentUser && activeRole === 'admin') {
    if (onOpenAdminModal && canUserAccessView(currentUser, 'admin-alunos').allowed) {
      quickActions.push({
        id: 'fab-add-aluno',
        label: 'Matricular Aluno',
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
        icon: ClipboardCheck,
        onClick: () => navigateClean('diretor-presenca'),
      });
    }
    if (canUserAccessView(currentUser, 'diretor-pautas').allowed) {
      quickActions.push({
        id: 'fab-dir-pautas',
        viewKey: 'diretor-pautas',
        label: 'Pautas e Notas',
        icon: FileText,
        onClick: () => navigateClean('diretor-pautas'),
      });
    }
    if (canUserAccessView(currentUser, 'diretor-servicos-rapidos').allowed) {
      quickActions.push({
        id: 'fab-dir-servicos',
        viewKey: 'diretor-servicos-rapidos',
        label: 'Serviços Rápidos',
        icon: Zap,
        onClick: () => navigateClean('diretor-servicos-rapidos'),
      });
    }
    quickActions.push({
      id: 'fab-dir-perfil',
      viewKey: ownProfileView,
      label: 'Meu Perfil',
      icon: User,
      onClick: () => navigateClean(ownProfileView),
    });
  } else if (currentUser) {
    quickActions.push(
      {
        id: 'fab-prof-servicos',
        viewKey: 'servicos-rapidos',
        label: 'Serviços Rápidos',
        icon: Zap,
        onClick: () => navigateClean('servicos-rapidos'),
      },
      {
        id: 'fab-prof-perfil',
        viewKey: ownProfileView,
        label: 'Meu Perfil',
        icon: User,
        onClick: () => navigateClean(ownProfileView),
      }
    );
  }

  const userInitials = (currentUser?.name || currentUser?.email || 'U')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('') || 'U';

  return (
    <div className="md:hidden no-print print:hidden">
      {/* Subtle scrim when quick-action popover is expanded */}
      {fabOpen && (
        <div
          className="fixed inset-0 bg-[#232529]/20 backdrop-blur-[2px] z-40"
          onClick={() => setFabOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Floating Quick Action Popover anchored above the right capsule */}
      {fabOpen && quickActions.length > 0 && (
        <div
          role="menu"
          aria-label="Acções rápidas"
          className="fixed bottom-[calc(82px+env(safe-area-inset-bottom,0px))] right-3 z-50 flex flex-col items-end gap-2 animate-in fade-in slide-in-from-bottom-3 duration-150"
        >
          {quickActions.map((act) => {
            const ActIcon = act.icon;
            return (
              <button
                key={act.id}
                type="button"
                role="menuitem"
                onMouseEnter={() => act.viewKey && prefetchRoute(act.viewKey)}
                onTouchStart={() => act.viewKey && prefetchRoute(act.viewKey)}
                onClick={act.onClick}
                className="sigre-icon-btn inline-flex items-center gap-2.5 bg-white/95 backdrop-blur-md text-[#232529] hover:bg-[#F2F2F7] border border-[#E8E8ED] pl-4 pr-2.5 py-2 min-h-[44px] rounded-full shadow-[0_8px_24px_rgba(35,37,41,0.12)] text-xs font-medium cursor-pointer"
              >
                <span>{act.label}</span>
                <span className="w-7 h-7 rounded-full bg-[#f75142]/10 text-[#f75142] flex items-center justify-center shrink-0">
                  <ActIcon className="w-3.5 h-3.5" />
                </span>
              </button>
            );
          })}
        </div>
      )}

      {/* Dual Detached Light Glass Capsules */}
      <div className="fixed bottom-[max(0.75rem,env(safe-area-inset-bottom,0px))] left-3 right-3 z-40 flex items-center justify-between gap-2.5 pointer-events-none">
        {/* Left Navigation Capsule (3 concise tabs) */}
        <nav
          id="mobile-floating-bottom-bar"
          aria-label="Navegação rápida móvel"
          className="pointer-events-auto flex-1 min-w-0 h-[56px] rounded-full bg-white/95 backdrop-blur-md border border-[#E8E8ED] shadow-[0_8px_24px_rgba(35,37,41,0.10)] px-1.5 flex items-center justify-around gap-1"
        >
          {tabs.map((tab) => {
            const TabIcon = tab.icon;
            return (
              <button
                key={tab.id}
                id={tab.id}
                type="button"
                onMouseEnter={() => prefetchRoute(tab.viewKey)}
                onTouchStart={() => prefetchRoute(tab.viewKey)}
                onFocus={() => prefetchRoute(tab.viewKey)}
                onClick={tab.onClick}
                aria-current={tab.isActive ? 'page' : undefined}
                className={`sigre-dock-tab sigre-icon-btn flex-1 min-w-0 h-[44px] rounded-full flex flex-col items-center justify-center gap-0.5 px-2 cursor-pointer transition-colors ${
                  tab.isActive
                    ? 'bg-[#f75142]/10 text-[#f75142] font-semibold'
                    : 'text-[#383B42] hover:text-[#232529] hover:bg-[#F2F2F7] font-medium'
                }`}
              >
                <TabIcon
                  className={`sigre-dock-icon w-[18px] h-[18px] shrink-0 ${
                    tab.isActive ? 'text-[#f75142]' : 'text-[#6E6E73]'
                  }`}
                />
                <span className="text-[10.5px] leading-none truncate max-w-full tracking-tight">
                  {tab.label}
                </span>
              </button>
            );
          })}
        </nav>

        {/* Right Controls Capsule (Quick Action for signed-in users + Menu/Profile) */}
        <div className="pointer-events-auto shrink-0 h-[56px] rounded-full bg-white/95 backdrop-blur-md border border-[#E8E8ED] shadow-[0_8px_24px_rgba(35,37,41,0.10)] p-1.5 flex items-center gap-1.5">
          {quickActions.length > 0 && (
            <button
              id="mobile-floating-fab"
              type="button"
              aria-label={fabOpen ? 'Fechar acções rápidas' : 'Abrir acções rápidas'}
              aria-expanded={fabOpen}
              onClick={() => {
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
              }}
              className={`sigre-icon-btn w-[44px] h-[44px] rounded-full flex items-center justify-center cursor-pointer transition-all duration-200 ${
                fabOpen
                  ? 'bg-[#f75142] text-white rotate-90 shadow-sm'
                  : 'bg-[#F2F2F7] hover:bg-[#E8E8ED] text-[#232529]'
              }`}
            >
              {fabOpen ? <X className="w-4.5 h-4.5" /> : <Plus className="w-4.5 h-4.5" />}
            </button>
          )}

          <button
            id="dock-menu"
            type="button"
            onClick={toggleMobileMenu}
            aria-label="Abrir menu de navegação"
            className="sigre-icon-btn relative w-[44px] h-[44px] rounded-full bg-[#F2F2F7] hover:bg-[#E8E8ED] text-[#232529] border border-[#E8E8ED] flex items-center justify-center cursor-pointer transition-colors"
          >
            {currentUser ? (
              <>
                <span className="text-[11px] font-semibold tracking-tight text-[#232529]">
                  {userInitials}
                </span>
                <span
                  aria-hidden="true"
                  className="absolute -bottom-0.5 -right-0.5 w-[18px] h-[18px] rounded-full bg-[#f75142] border-2 border-white flex items-center justify-center"
                >
                  <Menu className="w-2.5 h-2.5 text-white" />
                </span>
              </>
            ) : (
              <Menu className="w-4.5 h-4.5 text-[#232529]" />
            )}
          </button>
        </div>
      </div>
    </div>
  );
});
MobileFloatingNav.displayName = 'MobileFloatingNav';
