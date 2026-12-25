import React from 'react';

interface SmoothCollapseProps {
  open: boolean;
  children: React.ReactNode;
  className?: string;
}

/**
 * Expansão fluida baseada em CSS Grid (0fr -> 1fr) com fade e deslocamento subtil.
 * Evita saltos bruscos em acordeões, filtros e painéis expansíveis.
 */
export const SmoothCollapse: React.FC<SmoothCollapseProps> = ({
  open,
  children,
  className = '',
}) => {
  return (
    <div
      aria-hidden={!open}
      className={`sigre-collapse ${open ? 'sigre-collapse-open' : ''} ${className}`}
    >
      <div className="sigre-collapse-inner">
        <div className="sigre-collapse-content">{children}</div>
      </div>
    </div>
  );
};
