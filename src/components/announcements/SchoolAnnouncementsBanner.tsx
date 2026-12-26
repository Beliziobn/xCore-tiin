import React, { useState } from 'react';
import { Megaphone, ChevronDown, ChevronUp } from 'lucide-react';
import { SchoolAnnouncement, SchoolDemandType } from '../../types';
import { getStoredAnnouncements, isAnnouncementExpired } from '../../utils/announcementStorage';
import { GoogleAnnouncementCard } from './GoogleAnnouncementCard';
import { AnnouncementDetailModal } from './AnnouncementDetailModal';

interface SchoolAnnouncementsBannerProps {
  filterType?: SchoolDemandType;
  onActionClick?: (announcement: SchoolAnnouncement) => void;
  title?: string;
  className?: string;
}

export const SchoolAnnouncementsBanner: React.FC<SchoolAnnouncementsBannerProps> = ({
  filterType,
  onActionClick,
  title = 'Editais & Demandas Municipais em Vigor',
  className = '',
}) => {
  const [isOpen, setIsOpen] = useState(true);
  const [selectedAnnouncement, setSelectedAnnouncement] = useState<SchoolAnnouncement | null>(null);
  const announcements = getStoredAnnouncements();

  // Filter if needed
  const displayAds = announcements.filter((ad) => {
    if (!filterType) return true;
    return ad.demandType === filterType || ad.demandType === 'geral';
  });

  if (displayAds.length === 0) return null;

  const activeCount = displayAds.filter((a) => !isAnnouncementExpired(a)).length;
  const expiredCount = displayAds.filter((a) => isAnnouncementExpired(a)).length;

  const handleCardClick = (ad: SchoolAnnouncement) => {
    // Open detailed reading modal
    setSelectedAnnouncement(ad);
  };

  return (
    <>
      <div className={`bg-[#FFFFFF] rounded-[28px] shadow-[var(--shadow-soft-card)] border border-[#E8E8ED] p-4 sm:p-5 ${className}`}>
        {/* Header with toggle */}
        <div 
          className="flex items-center justify-between gap-3 cursor-pointer select-none" 
          onClick={() => setIsOpen(!isOpen)}
        >
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-full bg-[#F2F2F7] text-[#232529] flex items-center justify-center shrink-0">
              <Megaphone className="w-4 h-4" />
            </div>
            <div>
              <h4 className="text-xs sm:text-sm font-bold text-[#232529]">
                {title}
              </h4>
              <p className="text-[11px] text-[#6E6E73] mt-0.5">
                {activeCount} edital(is) em prazo regular, {expiredCount} prazo(s) encerrado(s)
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold text-[#6E6E73] hidden sm:inline">
              {isOpen ? 'Ocultar' : 'Ver editais'}
            </span>
            <button
              type="button"
              className="w-7 h-7 rounded-full hover:bg-[#F2F2F7] flex items-center justify-center text-[#6E6E73] hover:text-[#232529] transition-colors"
              aria-label={isOpen ? 'Recolher mural' : 'Expandir mural'}
            >
              {isOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {/* Expandable Google Ads List */}
        {isOpen && (
          <div className="mt-4 space-y-3 pt-3 border-t border-[#E8E8ED]">
            {displayAds.map((ad) => (
              <GoogleAnnouncementCard
                key={ad.id}
                announcement={ad}
                isAdminView={false}
                compact={true}
                onActionClick={handleCardClick}
              />
            ))}
          </div>
        )}
      </div>

      {/* Full details modal for directors and teachers */}
      <AnnouncementDetailModal
        announcement={selectedAnnouncement}
        isOpen={!!selectedAnnouncement}
        onClose={() => setSelectedAnnouncement(null)}
        onNavigateToSection={onActionClick}
      />
    </>
  );
};
