import React from 'react';
import { CheckCircle2 } from 'lucide-react';
import type { SessionCard } from '../types';
import { SigreIcon } from './ui/SigreIcon';
import { ModalShell, StatusPill } from './ui/SigrePrimitives';

interface StatDetailModalProps {
  card: SessionCard | null;
  onClose: () => void;
  roleTitle?: string;
}

export const StatDetailModal: React.FC<StatDetailModalProps> = ({ card, onClose, roleTitle }) => {
  if (!card) return null;

  return (
    <ModalShell
      isOpen={Boolean(card)}
      onClose={onClose}
      title={card.title}
      subtitle={roleTitle ? `Métrica da Sessão, ${roleTitle}` : 'Indicador Sigre'}
      icon="analytics"
      size="sm"
      footer={
        <div className="w-full flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="bg-[#E05A4F] hover:brightness-95 text-white text-[13px] font-semibold px-6 h-10 rounded-full shadow-[0_4px_14px_rgba(224, 90, 79,0.22)] transition-all cursor-pointer"
          >
            {card.actionText || 'Entendido'}
          </button>
        </div>
      }
    >
      <div className="space-y-5">
        <div className="flex items-center justify-between gap-3 p-4 rounded-[20px] bg-[#F8F9FA] ring-1 ring-[#232529]/[0.04]">
          <span className="text-3xl sm:text-4xl font-bold tracking-tight text-[#232529] tabular-nums">
            {card.value}
          </span>
          <StatusPill tone="neutral" icon="monitoring">
            Registo Actual
          </StatusPill>
        </div>

        {card.description && (
          <p className="text-[13px] text-[#6E6E73] leading-relaxed font-normal">
            {card.description}
          </p>
        )}

        {card.details && card.details.length > 0 && (
          <div className="space-y-2.5">
            <h4 className="text-[12px] font-semibold text-[#6E6E73] flex items-center gap-1.5">
              <SigreIcon name="description" size={16} className="text-[#6E6E73]" />
              <span>Registos e Discriminação Detalhada</span>
            </h4>
            <ul className="space-y-2">
              {card.details.map((item, idx) => (
                <li
                  key={idx}
                  className="text-[12.5px] text-[#232529] flex items-start gap-2.5 bg-[#F8F9FA] p-3 rounded-[14px] ring-1 ring-[#232529]/[0.04]"
                >
                  <CheckCircle2 className="w-4 h-4 text-[#E05A4F] shrink-0 mt-0.5" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </ModalShell>
  );
};

