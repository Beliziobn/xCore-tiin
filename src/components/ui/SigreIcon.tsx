import React from 'react';

export type SigreIconHoverEffect =
  | 'fill'
  | 'nudge'
  | 'nudge-right'
  | 'nudge-left'
  | 'nudge-up'
  | 'nudge-down'
  | 'nudge-diag'
  | 'pop'
  | 'pop-fill'
  | 'spin-once'
  | 'spin-back'
  | 'ring'
  | 'trash-shake'
  | 'write'
  | 'search'
  | 'bounce-soft'
  | 'none';

export interface SigreIconProps extends Omit<React.HTMLAttributes<HTMLSpanElement>, 'color'> {
  name: string;
  size?: number | string;
  filled?: boolean;
  hoverEffect?: SigreIconHoverEffect;
  active?: boolean;
  spinning?: boolean;
  className?: string;
  title?: string;
  color?: string;
}

/**
 * Normaliza nomes legados de Material Symbols para os ligatures oficiais da v0.51.0.
 */
const SYMBOL_ALIASES: Record<string, string> = {
  expand_more: 'keyboard_arrow_down',
  expand_less: 'keyboard_arrow_up',
  file_download: 'download',
  push_pin: 'keep',
  auto_awesome: 'wand_stars',
  wb_sunny: 'light_mode',
  mode_night: 'dark_mode',
  people: 'group',
  person_outline: 'person',
  help_outline: 'help',
  info_outline: 'info',
  delete_outline: 'delete',
  error_outline: 'error',
  class: 'book_2',
  user: 'person',
  users: 'groups',
};

export function normalizeGoogleSymbol(name: unknown): string {
  if (typeof name !== 'string') return 'apps';
  const key = name.trim().toLowerCase();
  return SYMBOL_ALIASES[key] || key;
}

/**
 * Atribui automaticamente o movimento semântico de hover adequado ao tipo de ícone.
 */
export function inferHoverEffect(symbolName: string): SigreIconHoverEffect {
  const n = normalizeGoogleSymbol(symbolName);

  // Seta / Navegação para a direita
  if (
    n === 'arrow_forward' ||
    n === 'chevron_right' ||
    n === 'keyboard_arrow_right' ||
    n === 'east' ||
    n === 'login' ||
    n === 'logout' ||
    n === 'send' ||
    n === 'swap_horiz'
  ) {
    return 'nudge-right';
  }

  // Seta / Navegação para a esquerda
  if (
    n === 'arrow_back' ||
    n === 'chevron_left' ||
    n === 'keyboard_arrow_left' ||
    n === 'west'
  ) {
    return 'nudge-left';
  }

  // Subir / Upload
  if (
    n === 'arrow_upward' ||
    n === 'keyboard_arrow_up' ||
    n === 'upload' ||
    n === 'cloud_upload' ||
    n === 'north'
  ) {
    return 'nudge-up';
  }

  // Descer / Download
  if (
    n === 'arrow_downward' ||
    n === 'keyboard_arrow_down' ||
    n === 'download' ||
    n === 'download_2' ||
    n === 'cloud_download' ||
    n === 'sim_card_download' ||
    n === 'south' ||
    n === 'swap_vert'
  ) {
    return 'nudge-down';
  }

  // Diagonal / Externo / Tendência
  if (
    n === 'open_in_new' ||
    n === 'arrow_outward' ||
    n === 'north_east' ||
    n === 'open_in_full' ||
    n === 'trending_up'
  ) {
    return 'nudge-diag';
  }

  // Engrenagens / Atualização / Rotação completa
  if (
    n === 'settings' ||
    n === 'tune' ||
    n === 'refresh' ||
    n === 'sync' ||
    n === 'autorenew' ||
    n === 'restart_alt' ||
    n === 'close' ||
    n === 'cancel' ||
    n === 'close_fullscreen' ||
    n === 'add'
  ) {
    return 'spin-once';
  }

  // Histórico / Voltar atrás
  if (n === 'history' || n === 'replay' || n === 'undo') {
    return 'spin-back';
  }

  // Sino / Telefone / Alerta sonoro
  if (
    n === 'notifications' ||
    n === 'notifications_active' ||
    n === 'alarm' ||
    n === 'call' ||
    n === 'campaign' ||
    n === 'volume_up' ||
    n === 'mic'
  ) {
    return 'ring';
  }

  // Eliminar / Alerta / Perigo
  if (
    n === 'delete' ||
    n === 'delete_forever' ||
    n === 'warning' ||
    n === 'error' ||
    n === 'gpp_maybe' ||
    n === 'block' ||
    n === 'report' ||
    n === 'call_end' ||
    n === 'mic_off' ||
    n === 'videocam_off' ||
    n === 'volume_off' ||
    n === 'wifi_off'
  ) {
    return 'trash-shake';
  }

  // Escrever / Editar
  if (
    n === 'edit' ||
    n === 'edit_note' ||
    n === 'edit_square' ||
    n === 'draw' ||
    n === 'content_paste' ||
    n === 'assignment'
  ) {
    return 'write';
  }

  // Pesquisar / Explorar
  if (n === 'search' || n === 'manage_search' || n === 'explore' || n === 'zoom_in') {
    return 'search';
  }

  // Destaque + preenchimento orgânico (FILL 0 -> 1)
  if (
    n === 'check_circle' ||
    n === 'check' ||
    n === 'done_all' ||
    n === 'verified_user' ||
    n === 'workspace_premium' ||
    n === 'wand_stars' ||
    n === 'stars' ||
    n === 'star' ||
    n === 'bookmark' ||
    n === 'favorite' ||
    n === 'thumb_up' ||
    n === 'bolt' ||
    n === 'flag' ||
    n === 'home' ||
    n === 'school' ||
    n === 'menu_book' ||
    n === 'person' ||
    n === 'group' ||
    n === 'groups' ||
    n === 'how_to_reg' ||
    n === 'person_add' ||
    n === 'visibility' ||
    n === 'light_mode' ||
    n === 'dark_mode' ||
    n === 'wb_twilight' ||
    n === 'sentiment_satisfied' ||
    n === 'keep' ||
    n === 'shield' ||
    n === 'badge' ||
    n === 'volunteer_activism' ||
    n === 'fact_check' ||
    n === 'task' ||
    n === 'event_available' ||
    n === 'chat' ||
    n === 'chat_bubble' ||
    n === 'mail' ||
    n === 'photo_camera' ||
    n === 'videocam'
  ) {
    return 'pop-fill';
  }

  // Movimento suave tátil (elevação / escala)
  return 'bounce-soft';
}

const HOVER_CLASS_MAP: Record<SigreIconHoverEffect, string> = {
  fill: 'ms-icon-fill',
  nudge: 'ms-icon-nudge',
  'nudge-right': 'ms-icon-nudge-right',
  'nudge-left': 'ms-icon-nudge-left',
  'nudge-up': 'ms-icon-nudge-up',
  'nudge-down': 'ms-icon-nudge-down',
  'nudge-diag': 'ms-icon-nudge-diag',
  pop: 'ms-icon-pop',
  'pop-fill': 'ms-icon-pop-fill',
  'spin-once': 'ms-icon-spin-once',
  'spin-back': 'ms-icon-spin-back',
  ring: 'ms-icon-ring',
  'trash-shake': 'ms-icon-trash-shake',
  write: 'ms-icon-write',
  search: 'ms-icon-search',
  'bounce-soft': 'ms-icon-bounce-soft',
  none: '',
};

/**
 * Escala proporcional subtil para melhorar a legibilidade global dos ícones sem quebrar contentores.
 */
function scaleSigreIconSize(size: number | string): string {
  if (typeof size !== 'number' || !Number.isFinite(size) || size <= 0) {
    return typeof size === 'number' ? `${size}px` : size;
  }
  if (size <= 16) return `${size + 2}px`;
  if (size <= 24) return `${Math.round(size * 1.14)}px`;
  if (size <= 36) return `${Math.round(size * 1.1)}px`;
  return `${Math.round(size * 1.06)}px`;
}

/**
 * Ícone oficial Google Material Symbols Rounded com animação semântica específica ao tipo de ícone.
 */
export const SigreIcon: React.FC<SigreIconProps> = ({
  name,
  size = 20,
  filled = false,
  hoverEffect,
  active = false,
  spinning = false,
  className = '',
  title,
  color,
  style,
  ...rest
}) => {
  const normalizedName = normalizeGoogleSymbol(name);
  const resolvedHover = hoverEffect !== undefined ? hoverEffect : inferHoverEffect(normalizedName);
  const hoverClass = spinning ? '' : HOVER_CLASS_MAP[resolvedHover] || '';
  const sizeValue = scaleSigreIconSize(size);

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
      {...rest}
      className={stateClasses}
      data-icon={normalizedName}
      style={{
        fontSize: sizeValue,
        width: sizeValue,
        height: sizeValue,
        lineHeight: sizeValue,
        ...(color ? { color } : {}),
        ...style,
      }}
      aria-hidden={rest['aria-hidden'] ?? true}
      title={title}
    >
      {normalizedName}
    </span>
  );
};

export default SigreIcon;
