import React, { useState, useMemo, useEffect } from 'react';
import { Search, Plus, Filter, Lock, School, ArrowUpDown, FileSpreadsheet, UserCheck, X } from 'lucide-react';
import { Hero } from '../../Hero';
import { SchoolAnnouncement } from '../../../types';
import { 
  getStoredAnnouncements, 
  saveAnnouncementAsync, 
  deleteAnnouncement, 
  isAnnouncementExpired 
} from '../../../utils/announcementStorage';
import { GoogleAnnouncementCard } from '../../announcements/GoogleAnnouncementCard';
import { CreateAnnouncementModal } from '../../announcements/CreateAnnouncementModal';
import { AnnouncementDetailModal } from '../../announcements/AnnouncementDetailModal';
import {
  showGlobalSaveSpinner,
  hideGlobalSaveSpinner,
  showGlobalSaveToast,
} from '../../ui/SaveFeedbackProvider';
import { ConfirmDestructiveAction } from '../../ui/SigrePrimitives';

interface AdminAnnouncementsPageProps {
  onOpenGetStarted?: () => void;
  isLoggedIn?: boolean;
  onNavigateToGrades?: () => void;
  onNavigateToMatriculas?: () => void;
  showToast?: (message: string) => void;
}

export const AdminAnnouncementsPage: React.FC<AdminAnnouncementsPageProps> = ({
  onOpenGetStarted = () => {},
  isLoggedIn = false,
  onNavigateToGrades,
  onNavigateToMatriculas,
  showToast,
}) => {
  const [announcements, setAnnouncements] = useState<SchoolAnnouncement[]>(getStoredAnnouncements());
  const [searchTerm, setSearchTerm] = useState('');
  const [sortBy, setSortBy] = useState<'recent' | 'deadline' | 'title'>('recent');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'expired'>('all');
  const [categoryFilter, setCategoryFilter] = useState<'all' | 'notas' | 'matriculas' | 'geral'>('all');
  
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [editingAnnouncement, setEditingAnnouncement] = useState<SchoolAnnouncement | null>(null);
  const [readingAnnouncement, setReadingAnnouncement] = useState<SchoolAnnouncement | null>(null);
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);

  useEffect(() => {
    const handleSync = () => {
      setAnnouncements(getStoredAnnouncements());
    };
    window.addEventListener('sigre-data-synced', handleSync);
    window.addEventListener('storage', handleSync);
    return () => {
      window.removeEventListener('sigre-data-synced', handleSync);
      window.removeEventListener('storage', handleSync);
    };
  }, []);

  // Statistics calculation
  const totalCount = announcements.length;
  const activeCount = announcements.filter((a) => !isAnnouncementExpired(a)).length;
  const expiredCount = announcements.filter((a) => isAnnouncementExpired(a)).length;
  const notasCount = announcements.filter((a) => a.demandType === 'notas').length;
  const matriculasCount = announcements.filter((a) => a.demandType === 'matriculas').length;

  // Filter & Sort announcements
  const filteredAnnouncements = useMemo(() => {
    const list = announcements.filter((ad) => {
      const isExpired = isAnnouncementExpired(ad);
      
      // Filter by Status
      if (statusFilter === 'active' && isExpired) return false;
      if (statusFilter === 'expired' && !isExpired) return false;

      // Filter by Category
      if (categoryFilter !== 'all' && ad.demandType !== categoryFilter) return false;

      // Filter by Search Term
      if (!searchTerm) return true;
      const term = searchTerm.toLowerCase();
      return (
        ad.title.toLowerCase().includes(term) ||
        ad.headline.toLowerCase().includes(term) ||
        ad.description.toLowerCase().includes(term) ||
        ad.targetSchools.toLowerCase().includes(term) ||
        ad.displayUrl.toLowerCase().includes(term)
      );
    });

    // Sorting
    list.sort((a, b) => {
      if (sortBy === 'recent') {
        const dateA = new Date(a.createdAt || a.expirationDate).getTime();
        const dateB = new Date(b.createdAt || b.expirationDate).getTime();
        return dateB - dateA;
      }
      if (sortBy === 'deadline') {
        const aExpired = isAnnouncementExpired(a);
        const bExpired = isAnnouncementExpired(b);
        if (!aExpired && bExpired) return -1;
        if (aExpired && !bExpired) return 1;
        return new Date(a.expirationDate).getTime() - new Date(b.expirationDate).getTime();
      }
      if (sortBy === 'title') {
        return a.title.localeCompare(b.title);
      }
      return 0;
    });

    return list;
  }, [announcements, statusFilter, categoryFilter, searchTerm, sortBy]);

  // Handle Save (Create or Edit)
  const handleSaveAnnouncement = async (announcement: SchoolAnnouncement): Promise<boolean> => {
    showGlobalSaveSpinner('A guardar anúncio...');
    try {
      const res = await saveAnnouncementAsync(announcement);
      if (!res.ok) {
        showGlobalSaveToast('error', res.error || 'Erro ao confirmar anúncio no servidor.');
        return false;
      }
      setAnnouncements(res.list);
      showGlobalSaveToast('success', `Demanda "${announcement.title}" guardada.`);
      return true;
    } finally {
      hideGlobalSaveSpinner();
    }
  };

  // Handle Delete (opens in-app confirmation modal)
  const handleDeleteAnnouncement = (id: string) => {
    setPendingDeleteId(id);
  };

  const handleConfirmDeleteAnnouncement = () => {
    if (!pendingDeleteId) return;
    const updated = deleteAnnouncement(pendingDeleteId);
    setAnnouncements(updated);
    setPendingDeleteId(null);
    if (showToast) {
      showToast('Demanda oficial removida com sucesso.');
    }
  };

  // Quick Toggle Expire Now (for testing lock rules)
  const handleToggleExpireNow = async (ad: SchoolAnnouncement) => {
    const isExpired = isAnnouncementExpired(ad);
    let newDate: string;
    if (isExpired) {
      const d = new Date();
      d.setDate(d.getDate() + 14);
      newDate = d.toISOString().slice(0, 16);
    } else {
      const d = new Date();
      d.setMinutes(d.getMinutes() - 10);
      newDate = d.toISOString().slice(0, 16);
    }

    const updatedAd: SchoolAnnouncement = {
      ...ad,
      expirationDate: newDate,
    };
    showGlobalSaveSpinner('A actualizar prazo...');
    try {
      const res = await saveAnnouncementAsync(updatedAd);
      if (!res.ok) {
        showGlobalSaveToast('error', res.error || 'Erro ao actualizar prazo no servidor.');
        return;
      }
      setAnnouncements(res.list);
      showGlobalSaveToast(
        'success',
        isExpired
          ? `Prazo reactivado para "${ad.title}".`
          : `Prazo expirado para "${ad.title}".`
      );
    } finally {
      hideGlobalSaveSpinner();
    }
  };

  // Quick Extend Deadline (+days)
  const handleExtendDeadline = async (ad: SchoolAnnouncement, days: number) => {
    const current = new Date(ad.expirationDate);
    current.setDate(current.getDate() + days);
    const updatedAd: SchoolAnnouncement = {
      ...ad,
      expirationDate: current.toISOString().slice(0, 16),
    };
    showGlobalSaveSpinner('A prorrogar prazo...');
    try {
      const res = await saveAnnouncementAsync(updatedAd);
      if (!res.ok) {
        showGlobalSaveToast('error', res.error || 'Erro ao prorrogar prazo no servidor.');
        return;
      }
      setAnnouncements(res.list);
      showGlobalSaveToast('success', `Prazo estendido em +${days} dias para "${ad.title}".`);
    } finally {
      hideGlobalSaveSpinner();
    }
  };

  return (
    <div id="admin-announcements-page" className="w-full min-h-screen bg-[#FFFFFF] pb-24 md:pb-12">
      {/* Harmonious Hero Header */}
      <Hero
        onOpenGetStarted={onOpenGetStarted}
        isLoggedIn={isLoggedIn}
        customTitle="Demandas e Editais Oficiais"
        customSubtitle=""
      />

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-5">
        <div className="flex items-center justify-end">
          <button
            id="admin-btn-novo-edital"
            onClick={() => {
              setEditingAnnouncement(null);
              setIsCreateModalOpen(true);
            }}
            className="inline-flex items-center justify-center gap-2 min-h-[44px] bg-[#E05A4F] hover:brightness-95 text-white text-[13px] sm:text-sm font-medium px-5 py-2.5 rounded-full transition-all active:scale-[0.97] cursor-pointer whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>Publicar edital</span>
          </button>
        </div>

        {/* Banner Discreto de Regra: Bloqueio Automático */}
        <div className="p-4 sm:px-5 bg-[#FFFFFF] rounded-[20px] border border-[#E1E3E8] flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-[13px] text-[#1F1F1F]">
          <div className="flex items-center gap-2.5 min-w-0">
            <Lock className="w-4 h-4 text-[#E05A4F] shrink-0" />
            <p className="text-[13px] text-[#5F6368] leading-snug">
              <strong className="font-semibold text-[#1F1F1F]">Bloqueio automático:</strong> O sistema suspende o lançamento de notas ou matrículas nas 31 escolas quando o prazo expira.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0 self-end sm:self-auto">
            {onNavigateToGrades && (
              <button
                onClick={onNavigateToGrades}
                className="inline-flex items-center gap-1.5 min-h-[44px] px-4 py-2 bg-[#F3F5F8] hover:bg-[#E1E3E8] text-[#1F1F1F] rounded-full text-[13px] font-medium transition-colors cursor-pointer active:scale-[0.97]"
                title="Aceder à pauta de notas"
              >
                <FileSpreadsheet className="w-4 h-4 text-[#5F6368]" />
                <span>Pauta de Notas</span>
              </button>
            )}
            {onNavigateToMatriculas && (
              <button
                onClick={onNavigateToMatriculas}
                className="inline-flex items-center gap-1.5 min-h-[44px] px-4 py-2 bg-[#F3F5F8] hover:bg-[#E1E3E8] text-[#1F1F1F] rounded-full text-[13px] font-medium transition-colors cursor-pointer active:scale-[0.97]"
                title="Aceder ao formulário de matrículas"
              >
                <UserCheck className="w-4 h-4 text-[#5F6368]" />
                <span>Matrículas</span>
              </button>
            )}
          </div>
        </div>

        {/* Indicadores em linha única compacta */}
        <div className="flex flex-wrap items-center gap-3 sm:gap-5 py-3 px-4 sm:px-5 bg-[#F3F5F8] rounded-[20px] border border-[#E1E3E8] text-[13px] text-[#5F6368]">
          <div className="flex items-center gap-1.5 font-medium">
            <span>Total</span>
            <strong className="text-[#1F1F1F] font-semibold tabular-nums">{totalCount}</strong>
          </div>

          <div className="flex items-center gap-1.5 font-medium">
            <span className="w-2 h-2 rounded-full bg-[#E05A4F]"></span>
            <span>Em andamento</span>
            <strong className="text-[#1F1F1F] font-semibold tabular-nums">{activeCount}</strong>
          </div>

          <div className="flex items-center gap-1.5 font-medium">
            <span className="w-2 h-2 rounded-full bg-[#9AA0A6]"></span>
            <span>Encerrados</span>
            <strong className="text-[#1F1F1F] font-semibold tabular-nums">{expiredCount}</strong>
          </div>

          <div className="flex items-center gap-1.5 font-medium">
            <School className="w-4 h-4 text-[#5F6368]" />
            <span>Escolas</span>
            <strong className="text-[#1F1F1F] font-semibold tabular-nums">31</strong>
          </div>
        </div>

        {/* Pesquisa e Filtros */}
        <div className="bg-[#FFFFFF] rounded-[20px] border border-[#E1E3E8] p-4 sm:p-5 space-y-3.5">
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
            <div className="relative flex-1">
              <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-[#5F6368] pointer-events-none" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Pesquisar por título, escolas ou tema..."
                className="w-full min-h-[48px] h-12 pl-11 pr-11 bg-[#F3F5F8] border-0 rounded-full text-[16px] font-normal text-[#1F1F1F] placeholder:text-[#5F6368] focus:outline-none focus:bg-[#FFFFFF] focus:ring-2 focus:ring-[#E05A4F]/30 transition-all"
              />
              {searchTerm && (
                <button
                  type="button"
                  onClick={() => setSearchTerm('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 min-w-[44px] min-h-[44px] flex items-center justify-center text-[#5F6368] hover:text-[#1F1F1F] cursor-pointer"
                  title="Limpar pesquisa"
                  aria-label="Limpar pesquisa"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <span className="text-[13px] font-medium text-[#5F6368] hidden sm:inline-flex items-center gap-1">
                <ArrowUpDown className="w-4 h-4 text-[#5F6368]" />
                <span>Ordenar</span>
              </span>
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as any)}
                className="soft-toolbar-select min-h-[44px] text-[16px] md:text-[13px] cursor-pointer"
              >
                <option value="recent">Mais recentes</option>
                <option value="deadline">Prazo mais próximo</option>
                <option value="title">Ordem alfabética (A-Z)</option>
              </select>
            </div>
          </div>

          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pt-3 border-t border-[#E1E3E8]">
            <div className="flex flex-wrap items-center gap-3 sm:gap-4">
              <div className="inline-flex items-center gap-1 p-1 rounded-full bg-[#F3F5F8]">
                {[
                  { id: 'all', label: `Todos (${totalCount})` },
                  { id: 'active', label: `Activos (${activeCount})` },
                  { id: 'expired', label: `Expirados (${expiredCount})` },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setStatusFilter(opt.id as any)}
                    className={`min-h-[40px] px-3.5 py-1.5 text-[13px] font-medium rounded-full transition-all cursor-pointer tabular-nums active:scale-[0.97] ${
                      statusFilter === opt.id
                        ? 'bg-[#FFFFFF] text-[#1F1F1F] border border-[#E1E3E8]'
                        : 'text-[#5F6368] hover:text-[#1F1F1F]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              <div className="inline-flex items-center gap-1 p-1 rounded-full bg-[#F3F5F8]">
                {[
                  { id: 'all', label: 'Todas' },
                  { id: 'notas', label: `Notas (${notasCount})` },
                  { id: 'matriculas', label: `Matrículas (${matriculasCount})` },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setCategoryFilter(opt.id as any)}
                    className={`min-h-[40px] px-3.5 py-1.5 text-[13px] font-medium rounded-full transition-all cursor-pointer tabular-nums active:scale-[0.97] ${
                      categoryFilter === opt.id
                        ? 'bg-[#FFFFFF] text-[#1F1F1F] border border-[#E1E3E8]'
                        : 'text-[#5F6368] hover:text-[#1F1F1F]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {(searchTerm || statusFilter !== 'all' || categoryFilter !== 'all' || sortBy !== 'recent') && (
              <button
                onClick={() => {
                  setSearchTerm('');
                  setStatusFilter('all');
                  setCategoryFilter('all');
                  setSortBy('recent');
                }}
                className="min-h-[44px] px-3 text-[13px] font-medium text-[#C94237] hover:opacity-85 self-start lg:self-auto cursor-pointer"
              >
                Limpar filtros
              </button>
            )}
          </div>
        </div>

        {/* 4. CARDS ORIENTADOS À AÇÃO */}
        {filteredAnnouncements.length === 0 ? (
          <div className="p-12 text-center bg-[#FFFFFF] rounded-[20px] border border-[#E1E3E8]">
            <div className="w-12 h-12 rounded-full bg-[#F3F5F8] text-[#5F6368] flex items-center justify-center mx-auto mb-3">
              <Filter className="w-5 h-5" />
            </div>
            <h3 className="text-[15px] font-semibold text-[#1F1F1F]">Nenhum edital encontrado</h3>
            <p className="text-[13px] text-[#5F6368] mt-1 max-w-sm mx-auto">
              Não foram encontrados editais correspondentes aos filtros seleccionados.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {filteredAnnouncements.map((announcement) => (
              <GoogleAnnouncementCard
                key={announcement.id}
                announcement={announcement}
                isAdminView={true}
                onEdit={(ad) => {
                  setEditingAnnouncement(ad);
                  setIsCreateModalOpen(true);
                }}
                onDelete={handleDeleteAnnouncement}
                onToggleExpireNow={handleToggleExpireNow}
                onExtendDeadline={handleExtendDeadline}
                onViewDetails={(ad) => {
                  setReadingAnnouncement(ad);
                }}
                onActionClick={(ad) => {
                  if (ad.demandType === 'notas' && onNavigateToGrades) {
                    onNavigateToGrades();
                  } else if (ad.demandType === 'matriculas' && onNavigateToMatriculas) {
                    onNavigateToMatriculas();
                  } else {
                    setReadingAnnouncement(ad);
                  }
                }}
              />
            ))}
          </div>
        )}
      </div>

      {/* Create / Edit Modal */}
      <CreateAnnouncementModal
        isOpen={isCreateModalOpen}
        onClose={() => {
          setIsCreateModalOpen(false);
          setEditingAnnouncement(null);
        }}
        onSave={handleSaveAnnouncement}
        editingAnnouncement={editingAnnouncement}
      />

      {/* Reader / Detail Modal */}
      <AnnouncementDetailModal
        isOpen={!!readingAnnouncement}
        announcement={readingAnnouncement}
        onClose={() => setReadingAnnouncement(null)}
        onNavigateToSection={(ad) => {
          setReadingAnnouncement(null);
          if (ad.demandType === 'notas' && onNavigateToGrades) {
            onNavigateToGrades();
          } else if (ad.demandType === 'matriculas' && onNavigateToMatriculas) {
            onNavigateToMatriculas();
          }
        }}
      />

      {/* In-app Confirmation Modal for Deleting an Official Demand */}
      <ConfirmDestructiveAction
        isOpen={Boolean(pendingDeleteId)}
        onClose={() => setPendingDeleteId(null)}
        onConfirm={handleConfirmDeleteAnnouncement}
        title="Remover demanda oficial?"
        description="Esta acção elimina permanentemente a demanda ou edital seleccionado do mural institucional."
        confirmLabel="Sim, remover"
      />
    </div>
  );
};

