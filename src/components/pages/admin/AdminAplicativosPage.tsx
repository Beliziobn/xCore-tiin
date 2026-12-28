import React, { useMemo, useState, useEffect } from 'react';
import {
  BarChart3,
  Building2,
  ClipboardCheck,
  Database,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  GraduationCap,
  LayoutDashboard,
  LayoutGrid,
  MapPin,
  Megaphone,
  MessageSquare,
  Plus,
  Search,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Star,
  Trash2,
  User,
  UserCheck,
  Users,
  Video,
  X,
  Zap,
  CalendarRange,
  Briefcase,
} from 'lucide-react';
import type { UserAccount } from '../../../types';
import { ModalShell } from '../../ui/SigrePrimitives';
import { NativeOutlinedInput, NativeOutlinedSelect } from '../../mobile-native';

export const EXCLUSIVE_APPS_ADMIN_EMAIL = 'dmedoquessua@gmail.com';

const PREFS_STORAGE_KEY = 'sigre_admin_aplicativos_prefs_v1';

export function isExclusiveAppsAdmin(user?: UserAccount | null): boolean {
  if (!user) return false;
  const email = String(user.email || '').trim().toLowerCase();
  const role = String(user.role || '').trim().toLowerCase();
  return role === 'admin' && email === EXCLUSIVE_APPS_ADMIN_EMAIL;
}

type AppCategory =
  | 'Todos'
  | 'Favoritos'
  | 'Gestão da Rede'
  | 'Processos & RH'
  | 'Comunicação'
  | 'Ferramentas'
  | 'Personalizados';

interface CustomAppLink {
  id: string;
  name: string;
  description: string;
  url: string;
  category: Exclude<AppCategory, 'Todos' | 'Favoritos'>;
  createdAt: string;
}

interface BuiltInAppItem {
  id: string;
  name: string;
  description: string;
  category: Exclude<AppCategory, 'Todos' | 'Favoritos' | 'Personalizados'>;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
  badge?: string;
  action: 'view' | 'google-sheets' | 'backup' | 'chat' | 'settings';
  targetView?: string;
}

interface SavedPrefs {
  pinnedIds: string[];
  customApps: CustomAppLink[];
}

function loadPrefs(): SavedPrefs {
  try {
    const raw = window.localStorage.getItem(PREFS_STORAGE_KEY);
    if (!raw) return { pinnedIds: ['app-homologacoes', 'app-escolas', 'app-estatisticas', 'app-reunioes'], customApps: [] };
    const parsed = JSON.parse(raw) as Partial<SavedPrefs>;
    return {
      pinnedIds: Array.isArray(parsed.pinnedIds) ? parsed.pinnedIds : [],
      customApps: Array.isArray(parsed.customApps) ? parsed.customApps : [],
    };
  } catch {
    return { pinnedIds: ['app-homologacoes', 'app-escolas', 'app-estatisticas', 'app-reunioes'], customApps: [] };
  }
}

function savePrefs(prefs: SavedPrefs): void {
  try {
    window.localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // ignore storage quota errors
  }
}

const BUILT_IN_APPS: BuiltInAppItem[] = [
  // Gestão da Rede
  {
    id: 'app-dashboard',
    name: 'Painel Central',
    description: 'Visão geral da rede escolar municipal, indicadores e atalhos rápidos.',
    category: 'Gestão da Rede',
    icon: LayoutDashboard,
    action: 'view',
    targetView: 'admin-dashboard',
  },
  {
    id: 'app-estatisticas',
    name: 'Estatísticas da Rede',
    description: 'Análise comparativa de aproveitamento, frequência e censo escolar.',
    category: 'Gestão da Rede',
    icon: BarChart3,
    action: 'view',
    targetView: 'admin-estatisticas',
  },
  {
    id: 'app-escolas',
    name: 'Minhas Escolas',
    description: 'Cadastro, monitorização e edição das unidades escolares do município.',
    category: 'Gestão da Rede',
    icon: Building2,
    action: 'view',
    targetView: 'admin-escolas',
  },
  {
    id: 'app-directores',
    name: 'Meus Directores',
    description: 'Gestão do corpo directivo, nomeações e acessos das escolas.',
    category: 'Gestão da Rede',
    icon: UserCheck,
    action: 'view',
    targetView: 'admin-directores',
  },
  {
    id: 'app-professores',
    name: 'Meus Professores',
    description: 'Quadro docente municipal, fichas completas e validações.',
    category: 'Gestão da Rede',
    icon: GraduationCap,
    action: 'view',
    targetView: 'admin-professores',
  },
  {
    id: 'app-alunos',
    name: 'Meus Alunos',
    description: 'Registo geral de estudantes matriculados em toda a rede.',
    category: 'Gestão da Rede',
    icon: Users,
    action: 'view',
    targetView: 'admin-alunos',
  },

  // Processos & RH
  {
    id: 'app-homologacoes',
    name: 'Homologações',
    description: 'Fila central de aprovação de inscrições, directores e docentes.',
    category: 'Processos & RH',
    icon: ShieldCheck,
    badge: 'Central',
    action: 'view',
    targetView: 'admin-aprovacoes',
  },
  {
    id: 'app-vagas',
    name: 'Parecer de Vagas',
    description: 'Pedidos de colocação e enquadramento de docentes na rede.',
    category: 'Processos & RH',
    icon: Briefcase,
    action: 'view',
    targetView: 'cadastro-docente',
  },
  {
    id: 'app-efectividade',
    name: 'Declaração de Efectividade',
    description: 'Emissão oficial A4 e arquivo de declarações de efectividade.',
    category: 'Processos & RH',
    icon: FileText,
    badge: 'A4',
    action: 'view',
    targetView: 'declaracao-efectividade',
  },
  {
    id: 'app-servico',
    name: 'Declaração de Serviço',
    description: 'Emissão de declarações salariais e bancárias em formato oficial.',
    category: 'Processos & RH',
    icon: FileText,
    badge: 'A4',
    action: 'view',
    targetView: 'declaracao-servico',
  },
  {
    id: 'app-ferias',
    name: 'Guia de Férias',
    description: 'Cálculo de dias úteis, calendário e emissão de guias de férias.',
    category: 'Processos & RH',
    icon: CalendarRange,
    badge: 'A4',
    action: 'view',
    targetView: 'guia-ferias',
  },
  {
    id: 'app-colocacao',
    name: 'Guia de Colocação',
    description: 'Colocação formal de docentes nas unidades escolares municipais.',
    category: 'Processos & RH',
    icon: ClipboardCheck,
    badge: 'A4',
    action: 'view',
    targetView: 'guia-colocacao',
  },
  {
    id: 'app-avaliacao',
    name: 'Ficha de Avaliação',
    description: 'Avaliação de desempenho docente com impressão oficial A4.',
    category: 'Processos & RH',
    icon: ClipboardCheck,
    badge: 'A4',
    action: 'view',
    targetView: 'ficha-avaliacao',
  },
  {
    id: 'app-servicos-rapidos',
    name: 'Serviços Rápidos',
    description: 'Gestão de pedidos ao cidadão, boletins e transferências.',
    category: 'Processos & RH',
    icon: Zap,
    action: 'view',
    targetView: 'admin-servicos-rapidos',
  },

  // Comunicação
  {
    id: 'app-editais',
    name: 'Demandas e Editais',
    description: 'Publicação de circulares oficiais, prazos e bloqueios automáticos.',
    category: 'Comunicação',
    icon: Megaphone,
    action: 'view',
    targetView: 'admin-anuncios',
  },
  {
    id: 'app-reunioes',
    name: 'Reuniões e Salas',
    description: 'Videochamadas institucionais com directores e equipas escolares.',
    category: 'Comunicação',
    icon: Video,
    action: 'view',
    targetView: 'reunioes',
  },
  {
    id: 'app-chat',
    name: 'Chat de Suporte',
    description: 'Mensagens directas com escolas, docentes e cidadãos.',
    category: 'Comunicação',
    icon: MessageSquare,
    action: 'chat',
  },
  {
    id: 'app-mapas',
    name: 'Mapas e Rotas',
    description: 'Localização geográfica e planeamento de rotas entre escolas.',
    category: 'Comunicação',
    icon: MapPin,
    action: 'view',
    targetView: 'mapas',
  },

  // Ferramentas
  {
    id: 'app-google-sheets',
    name: 'Google Sheets',
    description: 'Exportação e sincronização de dados da rede para folhas de cálculo.',
    category: 'Ferramentas',
    icon: FileSpreadsheet,
    action: 'google-sheets',
  },
  {
    id: 'app-backups',
    name: 'Cópias de Segurança',
    description: 'Exportar, restaurar e auditar backups completos do sistema.',
    category: 'Ferramentas',
    icon: Database,
    action: 'backup',
  },
  {
    id: 'app-settings',
    name: 'Configurações',
    description: 'Preferências de sincronização, notificações e privacidade.',
    category: 'Ferramentas',
    icon: Settings,
    action: 'settings',
  },
  {
    id: 'app-perfil',
    name: 'Meu Perfil',
    description: 'Dados da conta oficial da Direcção Municipal e segurança.',
    category: 'Ferramentas',
    icon: User,
    action: 'view',
    targetView: 'admin-perfil',
  },
];

const CATEGORIES: AppCategory[] = [
  'Todos',
  'Favoritos',
  'Gestão da Rede',
  'Processos & RH',
  'Comunicação',
  'Ferramentas',
  'Personalizados',
];

function isValidHttpUrl(value: string): boolean {
  try {
    const u = new URL(value.trim());
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
}

export interface AdminAplicativosPageProps {
  currentUser: UserAccount | null;
  onNavigateView: (viewId: string) => void;
  onOpenGoogleSheets?: () => void;
  onOpenBackupManager?: () => void;
  onOpenChat?: () => void;
  onOpenSettings?: () => void;
  onGoHome?: () => void;
}

export const AdminAplicativosPage: React.FC<AdminAplicativosPageProps> = ({
  currentUser,
  onNavigateView,
  onOpenGoogleSheets,
  onOpenBackupManager,
  onOpenChat,
  onOpenSettings,
  onGoHome,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [activeCategory, setActiveCategory] = useState<AppCategory>('Todos');
  const [prefs, setPrefs] = useState<SavedPrefs>(() => loadPrefs());
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);

  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newUrl, setNewUrl] = useState('');
  const [newCategory, setNewCategory] = useState<CustomAppLink['category']>('Ferramentas');
  const [formError, setFormError] = useState('');

  useEffect(() => {
    savePrefs(prefs);
  }, [prefs]);

  const authorized = isExclusiveAppsAdmin(currentUser);

  const togglePin = (appId: string) => {
    setPrefs((prev) => {
      const exists = prev.pinnedIds.includes(appId);
      return {
        ...prev,
        pinnedIds: exists
          ? prev.pinnedIds.filter((id) => id !== appId)
          : [appId, ...prev.pinnedIds],
      };
    });
  };

  const handleOpenBuiltIn = (item: BuiltInAppItem) => {
    if (item.action === 'view' && item.targetView) {
      onNavigateView(item.targetView);
    } else if (item.action === 'google-sheets' && onOpenGoogleSheets) {
      onOpenGoogleSheets();
    } else if (item.action === 'backup' && onOpenBackupManager) {
      onOpenBackupManager();
    } else if (item.action === 'chat' && onOpenChat) {
      onOpenChat();
    } else if (item.action === 'settings' && onOpenSettings) {
      onOpenSettings();
    }
  };

  const handleAddCustomApp = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    const trimmedName = newName.trim();
    const trimmedUrl = newUrl.trim();
    if (!trimmedName) {
      setFormError('Indique o nome do aplicativo.');
      return;
    }
    if (!isValidHttpUrl(trimmedUrl)) {
      setFormError('Indique um endereço válido começando por https:// ou http://.');
      return;
    }
    const entry: CustomAppLink = {
      id: `custom-${Date.now()}`,
      name: trimmedName,
      description: newDesc.trim() || 'Atalho personalizado da administração municipal.',
      url: trimmedUrl,
      category: newCategory,
      createdAt: new Date().toISOString(),
    };
    setPrefs((prev) => ({
      pinnedIds: [entry.id, ...prev.pinnedIds],
      customApps: [entry, ...prev.customApps],
    }));
    setNewName('');
    setNewDesc('');
    setNewUrl('');
    setNewCategory('Ferramentas');
    setIsAddModalOpen(false);
  };

  const handleDeleteCustomApp = (id: string) => {
    setPrefs((prev) => ({
      pinnedIds: prev.pinnedIds.filter((p) => p !== id),
      customApps: prev.customApps.filter((a) => a.id !== id),
    }));
  };

  const normalizedSearch = searchQuery.trim().toLowerCase();

  const filteredBuiltIn = useMemo(() => {
    return BUILT_IN_APPS.filter((item) => {
      if (activeCategory === 'Favoritos' && !prefs.pinnedIds.includes(item.id)) return false;
      if (activeCategory === 'Personalizados') return false;
      if (
        activeCategory !== 'Todos' &&
        activeCategory !== 'Favoritos' &&
        item.category !== activeCategory
      ) {
        return false;
      }
      if (!normalizedSearch) return true;
      return (
        item.name.toLowerCase().includes(normalizedSearch) ||
        item.description.toLowerCase().includes(normalizedSearch) ||
        item.category.toLowerCase().includes(normalizedSearch)
      );
    });
  }, [activeCategory, normalizedSearch, prefs.pinnedIds]);

  const filteredCustom = useMemo(() => {
    return prefs.customApps.filter((item) => {
      if (activeCategory === 'Favoritos' && !prefs.pinnedIds.includes(item.id)) return false;
      if (
        activeCategory !== 'Todos' &&
        activeCategory !== 'Favoritos' &&
        activeCategory !== 'Personalizados' &&
        item.category !== activeCategory
      ) {
        return false;
      }
      if (!normalizedSearch) return true;
      return (
        item.name.toLowerCase().includes(normalizedSearch) ||
        item.description.toLowerCase().includes(normalizedSearch) ||
        item.url.toLowerCase().includes(normalizedSearch)
      );
    });
  }, [activeCategory, normalizedSearch, prefs.customApps, prefs.pinnedIds]);

  const pinnedBuiltIn = useMemo(
    () => BUILT_IN_APPS.filter((item) => prefs.pinnedIds.includes(item.id)),
    [prefs.pinnedIds]
  );

  const pinnedCustom = useMemo(
    () => prefs.customApps.filter((item) => prefs.pinnedIds.includes(item.id)),
    [prefs.customApps, prefs.pinnedIds]
  );

  // Strict hard guard inside component
  if (!authorized) {
    return (
      <div className="min-h-[70vh] bg-[#FFFFFF] flex items-center justify-center px-4 py-12">
        <div className="w-full max-w-md rounded-[24px] border border-[#E1E3E8] bg-[#F8F9FA] p-6 sm:p-8 text-center space-y-4">
          <div className="w-14 h-14 mx-auto rounded-full bg-[#FDECEB] text-[#E05A4F] flex items-center justify-center">
            <ShieldAlert className="w-7 h-7" />
          </div>
          <div className="space-y-1.5">
            <h1 className="text-[20px] font-bold text-[#1F1F1F]">Acesso Exclusivo</h1>
            <p className="text-[14px] text-[#5F6368] leading-relaxed">
              A página Aplicativos é exclusiva da conta administrativa principal{' '}
              <strong className="text-[#1F1F1F]">{EXCLUSIVE_APPS_ADMIN_EMAIL}</strong>.
            </p>
          </div>
          {onGoHome && (
            <button
              type="button"
              onClick={onGoHome}
              className="min-h-[44px] px-6 rounded-full bg-[#E05A4F] hover:brightness-95 text-white text-[14px] font-semibold transition-all cursor-pointer"
            >
              Voltar ao Início
            </button>
          )}
        </div>
      </div>
    );
  }

  const totalCount = BUILT_IN_APPS.length + prefs.customApps.length;
  const showPinnedSection =
    activeCategory === 'Todos' && !normalizedSearch && (pinnedBuiltIn.length > 0 || pinnedCustom.length > 0);

  return (
    <div className="min-h-screen bg-[#FFFFFF] text-[#1F1F1F] pb-24 md:pb-12">
      {/* Clean MD3 Header */}
      <div className="border-b border-[#E1E3E8] bg-[#FFFFFF]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-5 sm:py-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start sm:items-center gap-3.5 min-w-0">
            <div className="w-12 h-12 rounded-[16px] bg-[#FDECEB] text-[#E05A4F] flex items-center justify-center shrink-0">
              <LayoutGrid className="w-6 h-6" strokeWidth={2} />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-[22px] sm:text-[26px] font-bold tracking-tight text-[#1F1F1F] leading-tight">
                  Aplicativos
                </h1>
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#F3F5F8] border border-[#E1E3E8] text-[11px] font-semibold text-[#5F6368]">
                  Exclusivo Admin
                </span>
              </div>
              <p className="text-[13.5px] sm:text-[14px] text-[#5F6368] mt-1">
                {totalCount} módulos e atalhos disponíveis para {EXCLUSIVE_APPS_ADMIN_EMAIL}
              </p>
            </div>
          </div>

          <button
            id="btn-add-custom-app"
            type="button"
            onClick={() => {
              setFormError('');
              setIsAddModalOpen(true);
            }}
            className="min-h-[44px] px-5 rounded-full bg-[#E05A4F] hover:brightness-95 text-white text-[13.5px] font-semibold inline-flex items-center justify-center gap-2 transition-all cursor-pointer shrink-0 w-full sm:w-auto"
          >
            <Plus className="w-4 h-4" />
            <span>Adicionar Aplicativo</span>
          </button>
        </div>
      </div>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-5 sm:pt-6 space-y-6">
        {/* Search & Filter Chips */}
        <div className="space-y-3.5">
          <div className="relative max-w-2xl">
            <Search className="w-4 h-4 text-[#5F6368] absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              id="admin-aplicativos-search"
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Pesquisar aplicativo, módulo ou serviço..."
              className="w-full min-h-[48px] h-12 pl-11 pr-12 rounded-full bg-[#F3F5F8] border border-[#E1E3E8] text-[16px] text-[#1F1F1F] placeholder:text-[#5F6368] focus:bg-[#FFFFFF] focus:border-[#E05A4F] outline-none transition-colors"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 min-w-[44px] min-h-[44px] rounded-full flex items-center justify-center text-[#5F6368] hover:text-[#1F1F1F] hover:bg-[#E1E3E8]/60 cursor-pointer"
                aria-label="Limpar pesquisa"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
            {CATEGORIES.map((category) => {
              const active = activeCategory === category;
              const count =
                category === 'Favoritos'
                  ? prefs.pinnedIds.length
                  : category === 'Personalizados'
                  ? prefs.customApps.length
                  : null;
              return (
                <button
                  key={category}
                  type="button"
                  onClick={() => setActiveCategory(category)}
                  className={`min-h-[40px] px-4 rounded-full text-[13px] font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#FDECEB] text-[#C94237] border border-[#E05A4F]/30'
                      : 'bg-[#F3F5F8] text-[#1F1F1F] border border-transparent hover:bg-[#E1E3E8]/70'
                  }`}
                >
                  {category === 'Favoritos' && (
                    <Star className={`w-3.5 h-3.5 ${active ? 'fill-[#C94237]' : ''}`} />
                  )}
                  <span>{category}</span>
                  {count !== null && count > 0 && (
                    <span className="text-[11px] font-bold opacity-80 tabular-nums">({count})</span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Pinned Favorites Spotlight */}
        {showPinnedSection && (
          <section aria-labelledby="pinned-apps-heading" className="space-y-3">
            <div className="flex items-center gap-2">
              <Star className="w-4 h-4 text-[#E05A4F] fill-[#E05A4F]" />
              <h2 id="pinned-apps-heading" className="text-[15px] font-bold text-[#1F1F1F]">
                Fixados no Topo
              </h2>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {pinnedBuiltIn.map((item) => {
                const Icon = item.icon;
                return (
                  <div
                    key={`pin-${item.id}`}
                    className="group relative rounded-[20px] bg-[#F3F5F8] border border-[#E1E3E8] hover:border-[#E05A4F]/40 transition-colors flex items-center gap-3 p-3"
                  >
                    <button
                      type="button"
                      onClick={() => handleOpenBuiltIn(item)}
                      className="flex-1 min-w-0 flex items-center gap-3 text-left cursor-pointer min-h-[48px]"
                    >
                      <div className="w-11 h-11 rounded-[14px] bg-[#FFFFFF] border border-[#E1E3E8] text-[#E05A4F] flex items-center justify-center shrink-0">
                        <Icon className="w-5 h-5" strokeWidth={2} />
                      </div>
                      <div className="min-w-0">
                        <p className="text-[14px] font-semibold text-[#1F1F1F] truncate">
                          {item.name}
                        </p>
                        <p className="text-[12px] text-[#5F6368] truncate">{item.category}</p>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => togglePin(item.id)}
                      className="min-w-[44px] min-h-[44px] rounded-full flex items-center justify-center text-[#E05A4F] hover:bg-[#E1E3E8]/60 cursor-pointer shrink-0"
                      aria-label={`Remover ${item.name} dos favoritos`}
                    >
                      <Star className="w-4 h-4 fill-[#E05A4F]" />
                    </button>
                  </div>
                );
              })}

              {pinnedCustom.map((item) => (
                <div
                  key={`pin-${item.id}`}
                  className="group relative rounded-[20px] bg-[#F3F5F8] border border-[#E1E3E8] hover:border-[#E05A4F]/40 transition-colors flex items-center gap-3 p-3"
                >
                  <a
                    href={item.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex-1 min-w-0 flex items-center gap-3 text-left no-underline min-h-[48px]"
                  >
                    <div className="w-11 h-11 rounded-[14px] bg-[#FFFFFF] border border-[#E1E3E8] text-[#E05A4F] flex items-center justify-center shrink-0">
                      <ExternalLink className="w-5 h-5" strokeWidth={2} />
                    </div>
                    <div className="min-w-0">
                      <p className="text-[14px] font-semibold text-[#1F1F1F] truncate">
                        {item.name}
                      </p>
                      <p className="text-[12px] text-[#5F6368] truncate">Atalho Externo</p>
                    </div>
                  </a>
                  <button
                    type="button"
                    onClick={() => togglePin(item.id)}
                    className="min-w-[44px] min-h-[44px] rounded-full flex items-center justify-center text-[#E05A4F] hover:bg-[#E1E3E8]/60 cursor-pointer shrink-0"
                    aria-label={`Remover ${item.name} dos favoritos`}
                  >
                    <Star className="w-4 h-4 fill-[#E05A4F]" />
                  </button>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Custom Apps Section */}
        {filteredCustom.length > 0 && (
          <section aria-labelledby="custom-apps-heading" className="space-y-3">
            <h2 id="custom-apps-heading" className="text-[15px] font-bold text-[#1F1F1F]">
              Atalhos Personalizados ({filteredCustom.length})
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
              {filteredCustom.map((app) => {
                const pinned = prefs.pinnedIds.includes(app.id);
                return (
                  <div
                    key={app.id}
                    className="rounded-[20px] bg-[#FFFFFF] border border-[#E1E3E8] hover:border-[#E05A4F]/40 p-4 flex flex-col justify-between gap-3 transition-colors"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-start gap-3 min-w-0">
                        <div className="w-11 h-11 rounded-[14px] bg-[#FDECEB] text-[#E05A4F] flex items-center justify-center shrink-0">
                          <ExternalLink className="w-5 h-5" />
                        </div>
                        <div className="min-w-0">
                          <h3 className="text-[15px] font-bold text-[#1F1F1F] truncate">
                            {app.name}
                          </h3>
                          <span className="text-[11px] font-semibold text-[#5F6368]">
                            {app.category}
                          </span>
                        </div>
                      </div>
                      <div className="flex items-center shrink-0">
                        <button
                          type="button"
                          onClick={() => togglePin(app.id)}
                          className={`min-w-[44px] min-h-[44px] rounded-full flex items-center justify-center hover:bg-[#F3F5F8] cursor-pointer ${
                            pinned ? 'text-[#E05A4F]' : 'text-[#5F6368]'
                          }`}
                          aria-label={pinned ? 'Desafixar aplicativo' : 'Fixar aplicativo'}
                        >
                          <Star className={`w-4 h-4 ${pinned ? 'fill-[#E05A4F]' : ''}`} />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteCustomApp(app.id)}
                          className="min-w-[44px] min-h-[44px] rounded-full flex items-center justify-center text-[#5F6368] hover:text-[#E05A4F] hover:bg-[#FDECEB] cursor-pointer"
                          aria-label={`Remover ${app.name}`}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    <p className="text-[13px] text-[#5F6368] leading-relaxed line-clamp-2">
                      {app.description}
                    </p>

                    <a
                      href={app.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-[44px] px-4 rounded-full bg-[#F3F5F8] hover:bg-[#E1E3E8] text-[#1F1F1F] text-[13px] font-semibold inline-flex items-center justify-center gap-2 no-underline transition-colors"
                    >
                      <span>Abrir Aplicativo</span>
                      <ExternalLink className="w-3.5 h-3.5 text-[#5F6368]" />
                    </a>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* Built-in SIGRE Applications */}
        {filteredBuiltIn.length > 0 && (
          <section aria-labelledby="builtin-apps-heading" className="space-y-3">
            <h2 id="builtin-apps-heading" className="text-[15px] font-bold text-[#1F1F1F]">
              {activeCategory === 'Todos'
                ? 'Todos os Aplicativos do Sistema'
                : activeCategory === 'Favoritos'
                ? 'Aplicativos Favoritos'
                : activeCategory}
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3.5">
              {filteredBuiltIn.map((item) => {
                const Icon = item.icon;
                const pinned = prefs.pinnedIds.includes(item.id);
                return (
                  <div
                    key={item.id}
                    className="rounded-[20px] bg-[#FFFFFF] border border-[#E1E3E8] hover:border-[#E05A4F]/40 p-4 flex flex-col justify-between gap-3 transition-colors"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-start gap-3 min-w-0">
                        <div className="w-11 h-11 rounded-[14px] bg-[#F3F5F8] text-[#E05A4F] flex items-center justify-center shrink-0">
                          <Icon className="w-5 h-5" strokeWidth={2} />
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <h3 className="text-[14.5px] font-bold text-[#1F1F1F] leading-snug">
                              {item.name}
                            </h3>
                            {item.badge && (
                              <span className="px-2 py-0.5 rounded-full bg-[#FDECEB] text-[#C94237] text-[11px] font-semibold">
                                {item.badge}
                              </span>
                            )}
                          </div>
                          <span className="text-[11px] font-medium text-[#5F6368]">
                            {item.category}
                          </span>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => togglePin(item.id)}
                        className={`min-w-[44px] min-h-[44px] -mt-1 -mr-1 rounded-full flex items-center justify-center hover:bg-[#F3F5F8] cursor-pointer shrink-0 ${
                          pinned ? 'text-[#E05A4F]' : 'text-[#5F6368]'
                        }`}
                        aria-label={pinned ? 'Desafixar aplicativo' : 'Fixar aplicativo'}
                      >
                        <Star className={`w-4 h-4 ${pinned ? 'fill-[#E05A4F]' : ''}`} />
                      </button>
                    </div>

                    <p className="text-[13px] text-[#5F6368] leading-relaxed line-clamp-2">
                      {item.description}
                    </p>

                    <button
                      type="button"
                      onClick={() => handleOpenBuiltIn(item)}
                      className="min-h-[44px] w-full px-4 rounded-full bg-[#F3F5F8] hover:bg-[#E05A4F] text-[#1F1F1F] hover:text-white text-[13px] font-semibold transition-colors cursor-pointer"
                    >
                      Abrir
                    </button>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* Empty State */}
        {filteredBuiltIn.length === 0 && filteredCustom.length === 0 && (
          <div className="rounded-[24px] border border-[#E1E3E8] bg-[#F8F9FA] p-10 text-center space-y-3">
            <div className="w-12 h-12 mx-auto rounded-full bg-[#FFFFFF] border border-[#E1E3E8] flex items-center justify-center text-[#5F6368]">
              <LayoutGrid className="w-6 h-6" />
            </div>
            <div className="space-y-1">
              <p className="text-[15px] font-bold text-[#1F1F1F]">
                Nenhum aplicativo encontrado
              </p>
              <p className="text-[13px] text-[#5F6368]">
                {activeCategory === 'Personalizados'
                  ? 'Ainda não adicionou atalhos personalizados.'
                  : 'Ajuste a pesquisa ou escolha outra categoria.'}
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              {(searchQuery || activeCategory !== 'Todos') && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setActiveCategory('Todos');
                  }}
                  className="min-h-[44px] px-5 rounded-full bg-[#FFFFFF] border border-[#E1E3E8] text-[#1F1F1F] text-[13px] font-semibold cursor-pointer hover:bg-[#F3F5F8]"
                >
                  Mostrar todos
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setFormError('');
                  setIsAddModalOpen(true);
                }}
                className="min-h-[44px] px-5 rounded-full bg-[#E05A4F] text-white text-[13px] font-semibold cursor-pointer hover:brightness-95"
              >
                Adicionar Aplicativo
              </button>
            </div>
          </div>
        )}
      </main>

      {/* Modal: Adicionar Aplicativo Personalizado */}
      <ModalShell
        isOpen={isAddModalOpen}
        onClose={() => setIsAddModalOpen(false)}
        size="sm"
        icon="apps"
        title="Adicionar Aplicativo"
        subtitle="Crie um atalho externo exclusivo na sua central"
        bodyClassName="p-5 sm:p-6 space-y-4"
        footer={
          <div className="w-full flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={() => setIsAddModalOpen(false)}
              className="min-h-[44px] px-5 rounded-full bg-[#F3F5F8] hover:bg-[#E1E3E8] text-[#1F1F1F] text-[13px] font-semibold cursor-pointer transition-colors"
            >
              Cancelar
            </button>
            <button
              type="submit"
              form="form-add-custom-app"
              className="min-h-[44px] px-5 rounded-full bg-[#E05A4F] hover:brightness-95 text-white text-[13px] font-semibold cursor-pointer transition-all"
            >
              Guardar Aplicativo
            </button>
          </div>
        }
      >
        <form id="form-add-custom-app" onSubmit={handleAddCustomApp} className="space-y-4">
          {formError && (
            <div
              role="alert"
              className="px-4 py-3 rounded-[14px] bg-[#FDECEB] text-[#C94237] text-[13px] font-medium"
            >
              {formError}
            </div>
          )}

          <NativeOutlinedInput
            label="Nome do aplicativo *"
            type="text"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="Ex.: Portal do Ministério da Educação"
          />

          <NativeOutlinedInput
            label="Endereço (URL) *"
            type="url"
            value={newUrl}
            onChange={(e) => setNewUrl(e.target.value)}
            placeholder="https://..."
          />

          <NativeOutlinedSelect
            label="Categoria"
            value={newCategory}
            onChange={(e) => setNewCategory(e.target.value as CustomAppLink['category'])}
            options={[
              { value: 'Ferramentas', label: 'Ferramentas' },
              { value: 'Gestão da Rede', label: 'Gestão da Rede' },
              { value: 'Processos & RH', label: 'Processos & RH' },
              { value: 'Comunicação', label: 'Comunicação' },
              { value: 'Personalizados', label: 'Personalizados' },
            ]}
          />

          <NativeOutlinedInput
            label="Descrição (opcional)"
            type="text"
            value={newDesc}
            onChange={(e) => setNewDesc(e.target.value)}
            placeholder="Para que serve este aplicativo"
          />
        </form>
      </ModalShell>
    </div>
  );
};
