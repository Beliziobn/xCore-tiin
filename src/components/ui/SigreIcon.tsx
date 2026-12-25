import React from 'react';

export type SigreIconHoverEffect = 'fill' | 'nudge' | 'pop' | 'spin-once' | 'none';

export interface SigreIconProps {
  name: string;
  size?: number;
  filled?: boolean;
  hoverEffect?: SigreIconHoverEffect;
  active?: boolean;
  spinning?: boolean;
  className?: string;
  title?: string;
}

const HOVER_CLASS_MAP: Record<SigreIconHoverEffect, string> = {
  fill: 'ms-icon-fill',
  nudge: 'ms-icon-nudge',
  pop: 'ms-icon-pop',
  'spin-once': 'ms-icon-spin-once',
  none: '',
};

/**
 * Ícone oficial Material Symbols Rounded com transições calmas no hover.
 */
export const SigreIcon: React.FC<SigreIconProps> = ({
  name,
  size = 20,
  filled = false,
  hoverEffect = 'none',
  active = false,
  spinning = false,
  className = '',
  title,
}) => {
  const hoverClass = HOVER_CLASS_MAP[hoverEffect] || '';
  const stateClasses = [
    'material-symbols-rounded',
    'ms-icon',
    filled || active ? 'ms-icon-active' : '',
    hoverClass,
    spinning ? 'animate-spin' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <span
      className={stateClasses}
      style={{
        fontSize: `${size}px`,
        width: `${size}px`,
        height: `${size}px`,
        lineHeight: `${size}px`,
      }}
      aria-hidden="true"
      title={title}
    >
      {name}
    </span>
  );
};

export default SigreIcon;
