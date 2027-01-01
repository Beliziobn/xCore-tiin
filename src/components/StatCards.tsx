import React from 'react';
import type { SessionCard, SessionProfile } from '../types';
import { StatCardItem } from './StatCardItem';
import { SigreIcon } from './ui/SigreIcon';
import { useAppEnvironment } from '../utils/appEnvironment';

export interface QuickAccessTile {
  view: string;
  label: string;
  icon: string;
  primary?: boolean;
}

interface StatCardsProps {
  session: SessionProfile;
  onSelectCard: (card: SessionCard) => void;
  quickTiles?: QuickAccessTile[];
  onNavigateTile?: (view: string) => void;
  isNativeAppShell?: boolean;
}

export function resolveExplicitActionText(card: SessionCard): string {
  const raw = String(card.actionText || '').trim();
  if (raw && raw.toLowerCase() !== 'ver mais') return raw;
  const hint = `${card.id || ''} ${card.title || ''}`.toLowerCase();
  if (hint.includes('alerta') || hint.includes('menor')) return 'Ver escolas em atraso';
  if (hint.includes('reforço') || hint.includes('reforco')) return 'Acompanhar alunos em reforço';
  if (hint.includes('desempenho') || hint.includes('estat')) return 'Ver estatísticas e médias';
  if (hint.includes('escola')) return 'Gerir unidades escolares';
  if (hint.includes('sala')) return 'Gerir salas de aula';
  if (hint.includes('prof') || hint.includes('docent')) return 'Abrir quadro docente';
  if (hint.includes('minha turma')) return 'Continuar lançamento';
  if (hint.includes('turma')) return 'Abrir turmas activas';
  if (hint.includes('aluno')) return 'Abrir lista de alunos';
  return `Abrir ${card.title}`;
}

export const StatCards: React.FC<StatCardsProps> = ({
  session,
  onSelectCard,
  quickTiles = [],
  onNavigateTile,
  isNativeAppShell,
}) => {
  const appEnv = useAppEnvironment();
  const isNative = isNativeAppShell ?? appEnv.isNativeAppShell;

  // Garante zero cards mortos e zero CTAs cegos na Home
  const normalizedCards: SessionCard[] = session.cards.map((card) => ({
    ...card,
    isClickable: true,
    actionText: resolveExplicitActionText(card),
  }));

  const handleCardClick = (card: SessionCard) => {
    onSelectCard(card);
  };

  const primaryCards = normalizedCards.slice(0, 4);
  const overflowCards = normalizedCards.slice(4);
  const hasQuickTiles = quickTiles.length > 0 && Boolean(onNavigateTile);

  return (
    <section
      id="stats-section"
      data-ui-mode={isNative ? 'native-md3' : 'classic-web'}
      className="reveal-up relative z-20 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-2 sm:pt-3 pb-6 sm:pb-8"
    >
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        <div className={`${hasQuickTiles ? 'lg:col-span-7' : 'lg:col-span-12'} flex flex-col gap-3 sm:gap-4`}>
          <div className={`grid grid-cols-2 ${hasQuickTiles ? '' : 'lg:grid-cols-4'} gap-3 sm:gap-4 flex-1`}>
            {primaryCards.map((card, index) => (
              <StatCardItem
                key={card.id}
                card={card}
                featured={index === 0}
                onSelect={handleCardClick}
                showPercentages={session.settings?.showPercentages !== false}
                isNativeAppShell={isNative}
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
                  isNativeAppShell={isNative}
                />
              ))}
            </div>
          )}
        </div>

        {hasQuickTiles && onNavigateTile && (
          <div className="lg:col-span-5 bg-[var(--sigre-surface)] rounded-[24px] shadow-[var(--shadow-soft-card)] border border-[var(--sigre-border)] p-5 md:p-6 text-left flex flex-col justify-between">
            <div className="flex items-center justify-between gap-2 mb-3 md:mb-4">
              <h2 className="text-[17px] sm:text-[18px] font-semibold tracking-[-0.015em] text-[var(--sigre-ink)] m-0">
                Acesso Rápido
              </h2>
            </div>

            <div className="grid grid-cols-2 gap-2.5 flex-1">
              {quickTiles.map((tile) => (
                <button
                  key={tile.view}
                  type="button"
                  onClick={() => onNavigateTile(tile.view)}
                  className={`group min-h-[56px] md:min-h-[72px] rounded-[18px] px-3.5 py-3 md:p-4 text-left transition-all cursor-pointer border flex items-center justify-between gap-2.5 active:scale-[0.98] ${
                    tile.primary
                      ? 'bg-[var(--sigre-accent-soft)] border-[var(--sigre-accent)]/25 text-[var(--sigre-ink)] hover:bg-[var(--sigre-accent)]/15'
                      : 'bg-[var(--sigre-bg)] border-[var(--sigre-border)] text-[var(--sigre-ink)] hover:bg-[var(--sigre-border)]/70'
                  }`}
                >
                  <span
                    className={`text-[13.5px] md:text-[14px] font-semibold leading-tight line-clamp-2 min-w-0 ${
                      tile.primary ? 'text-[var(--sigre-accent-hover)]' : 'text-[var(--sigre-ink)]'
                    }`}
                  >
                    {tile.label}
                  </span>
                  <span
                    className={`w-9 h-9 md:w-10 md:h-10 rounded-full flex items-center justify-center shrink-0 transition-colors shadow-[0_2px_6px_rgba(30,32,36,0.06)] ${
                      tile.primary
                        ? 'bg-[var(--sigre-accent)] text-white'
                        : 'bg-[var(--sigre-surface)] text-[var(--sigre-accent)]'
                    }`}
                  >
                    <SigreIcon name={tile.icon} size={20} hoverEffect="pop" />
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </section>
  );
};
