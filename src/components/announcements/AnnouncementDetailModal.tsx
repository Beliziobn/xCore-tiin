import React from 'react';
import type { SchoolAnnouncement } from '../../types';
import { isAnnouncementExpired } from '../../utils/announcementStorage';
import { ModalShell } from '../ui/SigrePrimitives';
import { SigreIcon } from '../ui/SigreIcon';

interface AnnouncementDetailModalProps {
  announcement: SchoolAnnouncement | null;
  isOpen: boolean;
  onClose: () => void;
  onNavigateToSection?: (announcement: SchoolAnnouncement) => void;
}

export const AnnouncementDetailModal: React.FC<AnnouncementDetailModalProps> = ({
  announcement,
  isOpen,
  onClose,
  onNavigateToSection,
}) => {
  if (!isOpen || !announcement) return null;

  const isExpired = isAnnouncementExpired(announcement);
  const expirationDate = new Date(announcement.expirationDate);
  const formattedExpDate = Number.isNaN(expirationDate.getTime())
    ? '—'
    : expirationDate.toLocaleString('pt-AO', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });

  const createdDate = new Date(announcement.createdAt);
  const formattedCreatedDate = Number.isNaN(createdDate.getTime())
    ? '—'
    : createdDate.toLocaleDateString('pt-AO', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
      });

  const now = Date.now();
  const diffMs = expirationDate.getTime() - now;
  const diffDays = Math.ceil(diffMs / (1000 * 60 * 60 * 24));
  const diffHours = Math.ceil(diffMs / (1000 * 60 * 60));

  let timeRemainingText = '';
  if (isExpired) {
    timeRemainingText = 'Prazo expirado';
  } else if (diffDays > 1) {
    timeRemainingText = `Faltam ${diffDays} dias`;
  } else if (diffHours > 0) {
    timeRemainingText = `Faltam ${diffHours} horas`;
  } else {
    timeRemainingText = 'Encerra hoje';
  }

  const demandLabels: Record<string, string> = {
    notas: 'Lançamento de Notas',
    matriculas: 'Matrículas e Vagas',
    geral: 'Circular Institucional',
  };

  const priorityLabels: Record<string, string> = {
    urgente: 'Urgente',
    alta: 'Alta Prioridade',
    normal: 'Informativo',
  };

  const demandLabel = demandLabels[announcement.demandType] || demandLabels.geral;
  const priorityLabel = priorityLabels[announcement.priority || 'alta'];

  return (
    <ModalShell
      isOpen={isOpen}
      onClose={onClose}
      size="md"
      icon="campaign"
      title={announcement.title}
      subtitle={announcement.badgeText || 'Circular Oficial — MED'}
      bodyClassName="flex-1 overflow-y-auto px-6 sm:px-7 py-5 space-y-5"
      footer={
        <div className="w-full flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={onClose}
            className="h-10 px-4 rounded-full bg-[#F2F2F7] hover:bg-[#E8E8ED] text-[#383B42] text-[13px] font-semibold transition-colors cursor-pointer"
          >
            Fechar
          </button>

          {onNavigateToSection && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onNavigateToSection(announcement);
              }}
              className="h-10 px-5 rounded-full bg-[#f75142] hover:brightness-95 text-white text-[13px] font-semibold inline-flex items-center gap-1.5 transition-all cursor-pointer"
            >
              <span>{announcement.ctaText || 'Aceder ao módulo'}</span>
              <SigreIcon name="chevron_right" size={18} hoverEffect="none" />
            </button>
          )}
        </div>
      }
    >
      {announcement.coverImage && (
        <div className="w-full h-44 sm:h-52 rounded-[20px] bg-[#F2F2F7] relative overflow-hidden">
          <img
            src={announcement.coverImage}
            alt={announcement.headline}
            className={`w-full h-full object-cover ${isExpired ? 'grayscale opacity-75' : ''}`}
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#232529]/75 via-transparent to-transparent flex items-end p-4">
            <div className="flex flex-wrap items-center gap-2">
              <span className="px-2.5 py-1 rounded-full text-[11.5px] font-semibold bg-white/95 text-[#232529]">
                {demandLabel}
              </span>
              <span className="px-2.5 py-1 rounded-full text-[11.5px] font-semibold bg-white/95 text-[#383B42]">
                {priorityLabel}
              </span>
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11.5px] font-semibold bg-[#f75142] text-white">
                <SigreIcon name={isExpired ? 'lock' : 'schedule'} size={14} hoverEffect="none" />
                <span>{timeRemainingText}</span>
              </span>
            </div>
          </div>
        </div>
      )}

      {!announcement.coverImage && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="px-2.5 py-1 rounded-full text-[11.5px] font-semibold bg-[#F2F2F7] text-[#232529]">
            {demandLabel}
          </span>
          <span className="px-2.5 py-1 rounded-full text-[11.5px] font-semibold bg-[#F2F2F7] text-[#383B42]">
            {priorityLabel}
          </span>
          <span
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11.5px] font-semibold ${
              isExpired ? 'bg-[#f75142] text-white' : 'bg-[#F2F2F7] text-[#232529]'
            }`}
          >
            <SigreIcon name={isExpired ? 'lock' : 'schedule'} size={14} hoverEffect="none" />
            <span>{timeRemainingText}</span>
          </span>
        </div>
      )}

      <div>
        <h2 className="text-[19px] sm:text-[21px] font-bold text-[#232529] leading-snug">
          {announcement.headline}
        </h2>
        <p className="mt-1 text-[12px] text-[#6E6E73] font-mono break-all">
          {announcement.displayUrl}
        </p>
      </div>

      <div className="bg-[#FBFBFD] rounded-[18px] p-4 sm:p-5">
        <p className="text-[14px] text-[#383B42] leading-relaxed whitespace-pre-line">
          {announcement.description}
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="p-4 rounded-[16px] bg-[#FBFBFD] flex items-start gap-3">
          <SigreIcon name="school" size={18} className="text-[#6E6E73] mt-0.5 shrink-0" hoverEffect="none" />
          <div className="min-w-0">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#6E6E73]">
              Âmbito
            </span>
            <p className="text-[13.5px] font-semibold text-[#232529] mt-0.5">
              {announcement.targetSchools}
            </p>
          </div>
        </div>

        <div className="p-4 rounded-[16px] bg-[#FBFBFD] flex items-start gap-3">
          <SigreIcon name="calendar_today" size={18} className="text-[#6E6E73] mt-0.5 shrink-0" hoverEffect="none" />
          <div className="min-w-0">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#6E6E73]">
              Prazo limite
            </span>
            <p className={`text-[13.5px] font-semibold mt-0.5 tabular-nums ${isExpired ? 'text-[#f75142]' : 'text-[#232529]'}`}>
              {formattedExpDate}
            </p>
          </div>
        </div>

        <div className="p-4 rounded-[16px] bg-[#FBFBFD] flex items-start gap-3">
          <SigreIcon name="verified_user" size={18} className="text-[#6E6E73] mt-0.5 shrink-0" hoverEffect="none" />
          <div className="min-w-0">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#6E6E73]">
              Publicado por
            </span>
            <p className="text-[13.5px] font-semibold text-[#232529] mt-0.5">
              {announcement.createdBy} em {formattedCreatedDate}
            </p>
          </div>
        </div>

        <div className="p-4 rounded-[16px] bg-[#FBFBFD] flex items-start gap-3">
          <SigreIcon name="description" size={18} className="text-[#6E6E73] mt-0.5 shrink-0" hoverEffect="none" />
          <div className="min-w-0">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#6E6E73]">
              Estado
            </span>
            <p className="text-[13.5px] font-semibold text-[#232529] mt-0.5">
              {isExpired ? 'Bloqueio activo no sistema' : 'Aberto para submissões'}
            </p>
          </div>
        </div>
      </div>

      {isExpired && (
        <div className="p-4 rounded-[16px] bg-[#f75142]/[0.06] flex items-start gap-3 text-[13px] text-[#383B42]">
          <SigreIcon name="error" size={18} className="text-[#f75142] shrink-0 mt-0.5" hoverEffect="none" />
          <div>
            <strong className="font-semibold text-[#232529]">Prazo regulamentar encerrado</strong>
            <p className="mt-0.5 leading-relaxed text-[#6E6E73]">
              Novas submissões ou alterações de{' '}
              {announcement.demandType === 'notas' ? 'notas' : 'matrículas'} estão bloqueadas. Para prorrogação excepcional, contacte o Administrador Municipal.
            </p>
          </div>
        </div>
      )}
    </ModalShell>
  );
};
