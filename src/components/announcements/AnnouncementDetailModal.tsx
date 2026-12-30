import React from 'react';
import type { SchoolAnnouncement } from '../../types';
import { isAnnouncementExpired } from '../../utils/announcementStorage';
import { resolveTargetSchoolsAddress } from '../../utils/institutionalGrammar';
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
      bodyClassName="px-6 sm:px-7 py-5 space-y-5 flex-1 overflow-y-auto"
      footer={
        <div className="w-full flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] h-11 px-5 rounded-full bg-[#F3F5F8] hover:bg-[#E1E3E8] text-[#1F1F1F] text-[13px] font-medium transition-colors cursor-pointer"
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
              className="min-h-[44px] h-11 px-5 rounded-full bg-[#E05A4F] hover:brightness-95 text-white text-[13px] font-medium inline-flex items-center gap-1.5 transition-all cursor-pointer"
            >
              <span>{announcement.ctaText || 'Aceder ao módulo'}</span>
              <SigreIcon name="chevron_right" size={18} hoverEffect="none" />
            </button>
          )}
        </div>
      }
    >
      {announcement.coverImage && (
        <div className="w-full h-44 sm:h-52 rounded-[20px] bg-[#F3F5F8] relative overflow-hidden">
          <img
            src={announcement.coverImage}
            alt={announcement.headline}
            className={`w-full h-full object-cover ${isExpired ? 'grayscale opacity-75' : ''}`}
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#1F1F1F]/75 via-transparent to-transparent flex items-end p-4">
            <div className="flex flex-wrap items-center gap-2">
              <span className="px-2.5 py-1 rounded-full text-[11.5px] font-semibold bg-white/95 text-[#1F1F1F]">
                {demandLabel}
              </span>
              <span className="px-2.5 py-1 rounded-full text-[11.5px] font-semibold bg-white/95 text-[#1F1F1F]">
                {priorityLabel}
              </span>
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11.5px] font-semibold bg-[#E05A4F] text-white">
                <SigreIcon name={isExpired ? 'lock' : 'schedule'} size={14} hoverEffect="none" />
                <span>{timeRemainingText}</span>
              </span>
            </div>
          </div>
        </div>
      )}

      {!announcement.coverImage && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="px-2.5 py-1 rounded-full text-[11.5px] font-semibold bg-[#F3F5F8] text-[#1F1F1F]">
            {demandLabel}
          </span>
          <span className="px-2.5 py-1 rounded-full text-[11.5px] font-semibold bg-[#F3F5F8] text-[#1F1F1F]">
            {priorityLabel}
          </span>
          <span
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11.5px] font-semibold ${
              isExpired ? 'bg-[#E05A4F] text-white' : 'bg-[#F3F5F8] text-[#1F1F1F]'
            }`}
          >
            <SigreIcon name={isExpired ? 'lock' : 'schedule'} size={14} hoverEffect="none" />
            <span>{timeRemainingText}</span>
          </span>
        </div>
      )}

      <div>
        <h2 className="text-[19px] sm:text-[21px] font-bold text-[#1F1F1F] leading-snug">
          {announcement.headline}
        </h2>
        <p className="mt-1 text-[12px] text-[#5F6368] font-mono break-all">
          {announcement.displayUrl}
        </p>
      </div>

      <div className="bg-[#F3F5F8] rounded-[18px] p-4 sm:p-5 border border-[#E1E3E8]">
        <p className="text-[14px] text-[#1F1F1F] leading-relaxed whitespace-pre-line">
          {announcement.description}
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="p-4 rounded-[16px] bg-[#F3F5F8] flex items-start gap-3">
          <SigreIcon name="school" size={18} className="text-[#5F6368] mt-0.5 shrink-0" hoverEffect="none" />
          <div className="min-w-0">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#5F6368]">
              Destinatário / Âmbito
            </span>
            <p className="text-[13.5px] font-semibold text-[#1F1F1F] mt-0.5">
              {resolveTargetSchoolsAddress(
                announcement.targetSchools ? [announcement.targetSchools] : []
              ).displayPhrase}
            </p>
          </div>
        </div>

        <div className="p-4 rounded-[16px] bg-[#F3F5F8] flex items-start gap-3">
          <SigreIcon name="calendar_today" size={18} className="text-[#5F6368] mt-0.5 shrink-0" hoverEffect="none" />
          <div className="min-w-0">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#5F6368]">
              Prazo limite
            </span>
            <p className={`text-[13.5px] font-semibold mt-0.5 tabular-nums ${isExpired ? 'text-[#E05A4F]' : 'text-[#1F1F1F]'}`}>
              {formattedExpDate}
            </p>
          </div>
        </div>

        <div className="p-4 rounded-[16px] bg-[#F3F5F8] flex items-start gap-3">
          <SigreIcon name="verified_user" size={18} className="text-[#5F6368] mt-0.5 shrink-0" hoverEffect="none" />
          <div className="min-w-0">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#5F6368]">
              Publicado por
            </span>
            <p className="text-[13.5px] font-semibold text-[#1F1F1F] mt-0.5">
              {announcement.createdBy} em {formattedCreatedDate}
            </p>
          </div>
        </div>

        <div className="p-4 rounded-[16px] bg-[#F3F5F8] flex items-start gap-3">
          <SigreIcon name="description" size={18} className="text-[#5F6368] mt-0.5 shrink-0" hoverEffect="none" />
          <div className="min-w-0">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#5F6368]">
              Estado
            </span>
            <p className="text-[13.5px] font-semibold text-[#1F1F1F] mt-0.5">
              {isExpired ? 'Bloqueio activo no sistema' : 'Aberto para submissões'}
            </p>
          </div>
        </div>
      </div>

      {isExpired && (
        <div className="p-4 rounded-[16px] bg-[#FDECEB] flex items-start gap-3 text-[13px] text-[#1F1F1F]">
          <SigreIcon name="error" size={18} className="text-[#E05A4F] shrink-0 mt-0.5" hoverEffect="none" />
          <div>
            <strong className="font-semibold text-[#1F1F1F]">Prazo regulamentar encerrado</strong>
            <p className="mt-0.5 leading-relaxed text-[#5F6368]">
              Novas submissões ou alterações de{' '}
              {announcement.demandType === 'notas' ? 'notas' : 'matrículas'} estão bloqueadas. Para prorrogação excepcional, contacte o Administrador Municipal.
            </p>
          </div>
        </div>
      )}
    </ModalShell>
  );
};
