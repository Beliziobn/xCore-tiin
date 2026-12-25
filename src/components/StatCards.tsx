import React, { useMemo, useState } from 'react';
import type { SessionCard, SessionProfile } from '../types';
import { StatCardItem } from './StatCardItem';
import { ConcentricRingsChart, type ConcentricRingItem } from './charts/SigreCharts';
import { SigreIcon } from './ui/SigreIcon';

interface StatCardsProps {
  session: SessionProfile;
  onSelectCard: (card: SessionCard) => void;
  onOpenSettings?: () => void;
  isLoggedIn?: boolean;
  onRequireAuth?: (actionName: string) => void;
}

function parseNumericValue(val: string | number | undefined): number {
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  const cleaned = String(val ?? '')
    .replace(/\s+/g, '')
    .replace(/\.(?=\d{3}(?:\D|$))/g, '')
    .replace(',', '.')
    .replace(/[^\d.-]/g, '');
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : 0;
}

export const StatCards: React.FC<StatCardsProps> = ({
  session,
  onSelectCard,
  isLoggedIn,
  onRequireAuth,
}) => {
  const [filter, setFilter] = useState<'all' | 'clickable' | 'stats'>('all');

  const handleCardClick = (card: SessionCard) => {
    onSelectCard(card);
  };

  const filteredCards = session.cards.filter((card) => {
    if (filter === 'clickable') return card.isClickable !== false;
    if (filter === 'stats') return card.isClickable === false;
    return true;
  });

  const clickableCount = session.cards.filter((c) => c.isClickable !== false).length;
  const nonClickableCount = session.cards.filter((c) => c.isClickable === false).length;

  // Derive real ring metrics directly from session cards (no invented numbers)
  const rings: ConcentricRingItem[] = useMemo(() => {
    const cards = session.cards || [];
    const percentCards = cards.filter((c) => String(c.value ?? '').includes('%'));

    const shortRingLabel = (title: string): string => {
      const cleaned = title.replace(/^Taxa de\s+/i, '').trim();
      if (/desempenho/i.test(cleaned)) return 'Desempenho';
      if (/alerta/i.test(cleaned)) return 'Em Alerta';
      if (/aprova/i.test(cleaned)) return 'Aprovação';
      if (/assiduid|presen/i.test(cleaned)) return 'Assiduidade';
      return cleaned;
    };

    if (percentCards.length >= 2) {
      const icons = ['task_alt', 'how_to_reg', 'fact_check'];
      return percentCards.slice(0, 3).map((c, idx) => ({
        label: shortRingLabel(c.title),
        value: Math.max(0, Math.min(100, Math.round(parseNumericValue(c.value)))),
        icon: icons[idx % icons.length],
        color: idx === 0 ? '#f75142' : idx === 1 ? '#232529' : '#6E6E73',
      }));
    }

    const totalCards = cards.length || 1;
    const withData = cards.filter((c) => parseNumericValue(c.value) > 0).length;
    const modulesPct = Math.round((clickableCount / totalCards) * 100);
    const activeDataPct = Math.round((withData / totalCards) * 100);
    const avgPctCard =
      percentCards.length === 1
        ? Math.max(0, Math.min(100, Math.round(parseNumericValue(percentCards[0].value))))
        : activeDataPct;

    return [
      { label: 'Módulos', value: modulesPct, icon: 'apps', color: '#f75142' },
      { label: 'Com dados', value: activeDataPct, icon: 'database', color: '#232529' },
      {
        label: percentCards[0] ? shortRingLabel(percentCards[0].title) : 'Cobertura',
        value: avgPctCard,
        icon: 'verified',
        color: '#6E6E73',
      },
    ];
  }, [session.cards, clickableCount]);

  const primaryCards = filteredCards.slice(0, 4);
  const overflowCards = filteredCards.slice(4);

  return (
    <section
      id="stats-section"
      className="reveal-up relative z-20 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-3 sm:pt-4 pb-8 sm:pb-10"
    >
      {/* Informative Banner when not logged in */}
      {!isLoggedIn && (
        <div
          onClick={() => onRequireAuth?.('Autenticação no Sistema')}
          className="mb-5 bg-white rounded-[24px] p-4 sm:p-5 flex items-center justify-between gap-3 text-[#232529] shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] hover:shadow-[var(--shadow-soft-hover)] transition-all cursor-pointer"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-full bg-[#f75142]/10 text-[#f75142] flex items-center justify-center shrink-0">
              <SigreIcon name="lock" size={18} filled />
            </div>
            <p className="text-xs sm:text-sm font-medium text-[#232529] truncate">
              Inicie sessão para aceder aos dados da rede
            </p>
          </div>
          <button
            type="button"
            className="shrink-0 bg-[#f75142] hover:brightness-95 text-white text-xs font-semibold px-4 py-2 rounded-full inline-flex items-center gap-1.5 shadow-[var(--shadow-soft-cta)] transition-all cursor-pointer active:scale-[0.97]"
          >
            <span>Entrar</span>
            <SigreIcon name="arrow_forward" size={15} className="text-white" />
          </button>
        </div>
      )}

      {/* Segmented Control Filter */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-full bg-white shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04]">
          <button
            type="button"
            onClick={() => setFilter('all')}
            className={`px-4 py-1.5 rounded-full text-xs font-semibold transition-all cursor-pointer border-0 active:scale-[0.97] ${
              filter === 'all'
                ? 'bg-[#F2F2F7] text-[#232529]'
                : 'bg-transparent text-[#6E6E73] hover:text-[#232529]'
            }`}
          >
            Todos ({session.cards.length})
          </button>
          <button
            type="button"
            onClick={() => setFilter('clickable')}
            className={`px-4 py-1.5 rounded-full text-xs font-semibold transition-all cursor-pointer border-0 active:scale-[0.97] ${
              filter === 'clickable'
                ? 'bg-[#F2F2F7] text-[#232529]'
                : 'bg-transparent text-[#6E6E73] hover:text-[#232529]'
            }`}
          >
            Módulos ({clickableCount})
          </button>
          <button
            type="button"
            onClick={() => setFilter('stats')}
            className={`px-4 py-1.5 rounded-full text-xs font-semibold transition-all cursor-pointer border-0 active:scale-[0.97] ${
              filter === 'stats'
                ? 'bg-[#F2F2F7] text-[#232529]'
                : 'bg-transparent text-[#6E6E73] hover:text-[#232529]'
            }`}
          >
            Estatísticas ({nonClickableCount})
          </button>
        </div>
      </div>

      {/* Bento Row 1: 5/7 Asymmetric Grid (Saúde da Rede Rings + 2x2 KPIs + Compact Strip) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-5 items-stretch">
        <div className="lg:col-span-5 bg-white rounded-[28px] p-5 sm:p-6 shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] flex flex-col justify-between">
          <div className="flex items-center justify-between gap-3 mb-3">
            <h2 className="text-[16px] font-semibold tracking-[-0.015em] text-[#232529] m-0">
              Saúde da Rede
            </h2>
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#F2F2F7] text-[11px] font-medium text-[#383B42]">
              <SigreIcon name="monitoring" size={14} className="text-[#f75142]" />
              <span>Quêssua</span>
            </span>
          </div>
          <div className="flex-1 flex items-center justify-center py-2">
            <ConcentricRingsChart rings={rings} size={184} centerLabel="Rede" />
          </div>
        </div>

        <div className="lg:col-span-7 flex flex-col gap-4 sm:gap-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 sm:gap-5 flex-1">
            {primaryCards.map((card, index) => (
              <StatCardItem
                key={card.id}
                card={card}
                featured={index === 0}
                onSelect={handleCardClick}
                showPercentages={session.settings?.showPercentages !== false}
              />
            ))}
          </div>

          {overflowCards.length > 0 && (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 sm:gap-4">
              {overflowCards.map((card) => (
                <StatCardItem
                  key={card.id}
                  card={card}
                  compact
                  onSelect={handleCardClick}
                  showPercentages={session.settings?.showPercentages !== false}
                />
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
};
