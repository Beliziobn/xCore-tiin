import React, { useState, useMemo, useEffect } from 'react';
import { 
  Search, 
  Plus, 
  Filter, 
  Calendar, 
  Clock, 
  Lock, 
  Unlock, 
  School, 
  Layers, 
  ArrowUpDown,
  FileSpreadsheet,
  UserCheck,
  X
} from 'lucide-react';
import { Hero } from '../../Hero';
import { SchoolAnnouncement, SchoolDemandType } from '../../../types';
import { 
  getStoredAnnouncements, 
  saveAnnouncement, 
  deleteAnnouncement, 
  isAnnouncementExpired 
} from '../../../utils/announcementStorage';
import { GoogleAnnouncementCard } from '../../announcements/GoogleAnnouncementCard';
import { CreateAnnouncementModal } from '../../announcements/CreateAnnouncementModal';
import { AnnouncementDetailModal } from '../../announcements/AnnouncementDetailModal';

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
  const handleSaveAnnouncement = (announcement: SchoolAnnouncement) => {
    const updated = saveAnnouncement(announcement);
    setAnnouncements(updated);
    if (showToast) {
      showToast(`Demanda "${announcement.title}" guardada com sucesso.`);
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
  const handleToggleExpireNow = (ad: SchoolAnnouncement) => {
    const isExpired = isAnnouncementExpired(ad);
    let newDate: string;
    if (isExpired) {
      // Re-activate (+14 days)
      const d = new Date();
      d.setDate(d.getDate() + 14);
      newDate = d.toISOString().slice(0, 16);
      if (showToast) {
        showToast(`Prazo reativado para "${ad.title}". Ações liberadas no sistema.`);
      }
    } else {
      // Expire immediately (10 min in the past)
      const d = new Date();
      d.setMinutes(d.getMinutes() - 10);
      newDate = d.toISOString().slice(0, 16);
      if (showToast) {
        showToast(`Prazo expirado para "${ad.title}". Lançamento bloqueado no sistema.`);
      }
    }

    const updatedAd: SchoolAnnouncement = {
      ...ad,
      expirationDate: newDate,
    };
    const updated = saveAnnouncement(updatedAd);
    setAnnouncements(updated);
  };

  // Quick Extend Deadline (+days)
  const handleExtendDeadline = (ad: SchoolAnnouncement, days: number) => {
    const current = new Date(ad.expirationDate);
    current.setDate(current.getDate() + days);
    const updatedAd: SchoolAnnouncement = {
      ...ad,
      expirationDate: current.toISOString().slice(0, 16),
    };
    const updated = saveAnnouncement(updatedAd);
    setAnnouncements(updated);
    if (showToast) {
      showToast(`Prazo estendido em +${days} dias para "${ad.title}".`);
    }
  };

  return (
    <div id="admin-announcements-page" className="w-full min-h-screen bg-[#F2F2F7]">
      {/* Harmonious Hero Header */}
      <Hero
        onOpenGetStarted={onOpenGetStarted}
        isLoggedIn={isLoggedIn}
        customTitle="Demandas e Editais Oficiais"
        customSubtitle=""
      />

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-[#232529]">
            Publicações Oficiais
          </h1>

          <button
            id="admin-btn-novo-edital"
            onClick={() => {
              setEditingAnnouncement(null);
              setIsCreateModalOpen(true);
            }}
            className="inline-flex items-center justify-center gap-2 bg-[#f75142] hover:brightness-95 text-white text-xs sm:text-sm font-semibold px-5 py-2.5 rounded-full shadow-[var(--shadow-soft-cta)] transition-all active:scale-[0.97] cursor-pointer whitespace-nowrap shrink-0 self-start sm:self-auto"
          >
            <Plus className="w-4 h-4" />
            <span>Publicar edital</span>
          </button>
        </div>

        {/* Banner Discreto de Regra: Bloqueio Automático */}
        <div className="p-4 sm:px-5 bg-white rounded-[24px] shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-[#383B42]">
          <div className="flex items-center gap-2.5 min-w-0">
            <Lock className="w-4 h-4 text-[#f75142] shrink-0" />
            <p className="text-xs text-[#383B42] leading-snug">
              <strong className="font-semibold text-[#232529]">Bloqueio automático:</strong> O sistema suspende o lançamento de notas ou matrículas nas 31 escolas quando o prazo expira.
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0 self-end sm:self-auto">
            {onNavigateToGrades && (
              <button
                onClick={onNavigateToGrades}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-[#F2F2F7] hover:bg-[#E8E8ED] text-[#232529] rounded-full text-[11px] font-semibold transition-colors cursor-pointer active:scale-[0.97]"
                title="Aceder à pauta de notas"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-[#6E6E73]" />
                <span>Pauta de Notas</span>
              </button>
            )}
            {onNavigateToMatriculas && (
              <button
                onClick={onNavigateToMatriculas}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-[#F2F2F7] hover:bg-[#E8E8ED] text-[#232529] rounded-full text-[11px] font-semibold transition-colors cursor-pointer active:scale-[0.97]"
                title="Aceder ao formulário de matrículas"
              >
                <UserCheck className="w-3.5 h-3.5 text-[#6E6E73]" />
                <span>Matrículas</span>
              </button>
            )}
          </div>
        </div>

        {/* Indicadores em linha única compacta */}
        <div className="flex flex-wrap items-center gap-3 sm:gap-5 py-3 px-4 sm:px-5 bg-white rounded-[24px] shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] text-xs text-[#6E6E73]">
          <div className="flex items-center gap-1.5 font-medium">
            <span>Total</span>
            <strong className="text-[#232529] font-semibold tabular-nums">{totalCount}</strong>
          </div>

          <div className="flex items-center gap-1.5 font-medium">
            <span className="w-2 h-2 rounded-full bg-[#f75142]"></span>
            <span>Em andamento</span>
            <strong className="text-[#232529] font-semibold tabular-nums">{activeCount}</strong>
          </div>

          <div className="flex items-center gap-1.5 font-medium">
            <span className="w-2 h-2 rounded-full bg-[#E8E8ED]"></span>
            <span>Encerrados</span>
            <strong className="text-[#232529] font-semibold tabular-nums">{expiredCount}</strong>
          </div>

          <div className="flex items-center gap-1.5 font-medium">
            <School className="w-3.5 h-3.5 text-[#6E6E73]" />
            <span>Escolas</span>
            <strong className="text-[#232529] font-semibold tabular-nums">31</strong>
          </div>
        </div>

        {/* Pesquisa e Filtros */}
        <div className="bg-white rounded-[28px] shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] p-4 sm:p-5 space-y-3.5">
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
            <div className="relative flex-1">
              <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-[#6E6E73] pointer-events-none" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Pesquisar por título, escolas ou tema..."
                className="w-full h-10 pl-10 pr-9 bg-[#F2F2F7] border-0 rounded-full text-xs sm:text-sm font-medium text-[#232529] placeholder:text-[#6E6E73] focus:outline-none focus:bg-white focus:ring-2 focus:ring-[#232529]/10 transition-all"
              />
              {searchTerm && (
                <button
                  type="button"
                  onClick={() => setSearchTerm('')}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-[#6E6E73] hover:text-[#232529] p-0.5 cursor-pointer"
                  title="Limpar pesquisa"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <span className="text-xs font-medium text-[#6E6E73] hidden sm:inline-flex items-center gap-1">
                <ArrowUpDown className="w-3.5 h-3.5 text-[#6E6E73]" />
                <span>Ordenar</span>
              </span>
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as any)}
                className="soft-toolbar-select h-10 cursor-pointer"
              >
                <option value="recent">Mais recentes</option>
                <option value="deadline">Prazo mais próximo</option>
                <option value="title">Ordem alfabética (A-Z)</option>
              </select>
            </div>
          </div>

          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pt-3 border-t border-[#E8E8ED]">
            <div className="flex flex-wrap items-center gap-3 sm:gap-4">
              <div className="inline-flex items-center gap-1 p-1 rounded-full bg-[#F2F2F7]">
                {[
                  { id: 'all', label: `Todos (${totalCount})` },
                  { id: 'active', label: `Activos (${activeCount})` },
                  { id: 'expired', label: `Expirados (${expiredCount})` },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setStatusFilter(opt.id as any)}
                    className={`px-3.5 py-1.5 text-xs font-semibold rounded-full transition-all cursor-pointer tabular-nums active:scale-[0.97] ${
                      statusFilter === opt.id
                        ? 'bg-white text-[#232529] shadow-[var(--shadow-soft-pill)]'
                        : 'text-[#6E6E73] hover:text-[#232529]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              <div className="inline-flex items-center gap-1 p-1 rounded-full bg-[#F2F2F7]">
                {[
                  { id: 'all', label: 'Todas' },
                  { id: 'notas', label: `Notas (${notasCount})` },
                  { id: 'matriculas', label: `Matrículas (${matriculasCount})` },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setCategoryFilter(opt.id as any)}
                    className={`px-3.5 py-1.5 text-xs font-semibold rounded-full transition-all cursor-pointer tabular-nums active:scale-[0.97] ${
                      categoryFilter === opt.id
                        ? 'bg-white text-[#232529] shadow-[var(--shadow-soft-pill)]'
                        : 'text-[#6E6E73] hover:text-[#232529]'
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
                className="text-xs font-semibold text-[#f75142] hover:opacity-85 self-start lg:self-auto cursor-pointer"
              >
                Limpar filtros
              </button>
            )}
          </div>
        </div>

        {/* 4. CARDS ORIENTADOS À AÇÃO */}
        {filteredAnnouncements.length === 0 ? (
          <div className="p-12 text-center bg-white rounded-[24px] shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] shadow-2xs">
            <div className="w-12 h-12 rounded-full bg-slate-100 text-slate-400 flex items-center justify-center mx-auto mb-3">
              <Filter className="w-5 h-5" />
            </div>
            <h3 className="text-sm font-bold text-slate-800">Nenhum edital encontrado</h3>
            <p className="text-xs text-slate-500 mt-1 max-w-sm mx-auto">
              Não foram encontrados editais correspondentes aos filtros selecionados.
            </p>
            <button
              onClick={() => {
                setSearchTerm('');
                setStatusFilter('all');
                setCategoryFilter('all');
                setSortBy('recent');
              }}
              className="mt-4 px-4 py-2 bg-slate-100 hover:bg-slate-200 text-xs font-bold text-slate-700 rounded-xl transition-colors cursor-pointer"
            >
              Limpar Filtros
            </button>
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
      {pendingDeleteId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-2.5 sm:p-4 bg-[#232529]/40 backdrop-blur-xs">
          <div className="bg-white w-full max-w-md max-h-[92dvh] overflow-y-auto rounded-[28px] shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] p-5 sm:p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h3 className="text-base font-semibold text-[#232529]">Remover demanda oficial?</h3>
                <p className="text-xs text-[#6E6E73] mt-1">
                  Esta acção elimina permanentemente a demanda/edital seleccionado do mural institucional.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPendingDeleteId(null)}
                className="w-8 h-8 rounded-full bg-[#F2F2F7] hover:bg-[#E8E8ED] text-[#232529] flex items-center justify-center cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPendingDeleteId(null)}
                className="w-full sm:w-auto px-5 py-2.5 min-h-[42px] text-xs font-semibold text-[#232529] bg-[#F2F2F7] hover:bg-[#E8E8ED] rounded-full transition-colors cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleConfirmDeleteAnnouncement}
                className="w-full sm:w-auto px-5 py-2.5 min-h-[42px] text-xs font-semibold text-white bg-[#f75142] hover:brightness-95 rounded-full transition-all cursor-pointer"
              >
                Sim, remover
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

