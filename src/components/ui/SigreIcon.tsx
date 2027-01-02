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
  phone: 'call',
  restore: 'settings_backup_restore',
  insights: 'monitoring',
};

export function normalizeGoogleSymbol(name: unknown): string {
  if (typeof name !== 'string') return 'apps';
  const key = name.trim().toLowerCase();
  return SYMBOL_ALIASES[key] || key;
}

const INFERRED_HOVER_EFFECT_MAP: Record<string, SigreIconHoverEffect> = {
  // Seta / Navegação para a direita
  arrow_forward: 'nudge-right',
  chevron_right: 'nudge-right',
  keyboard_arrow_right: 'nudge-right',
  east: 'nudge-right',
  login: 'nudge-right',
  logout: 'nudge-right',
  send: 'nudge-right',
  swap_horiz: 'nudge-right',
  // Seta / Navegação para a esquerda
  arrow_back: 'nudge-left',
  chevron_left: 'nudge-left',
  keyboard_arrow_left: 'nudge-left',
  west: 'nudge-left',
  // Subir / Upload
  arrow_upward: 'nudge-up',
  keyboard_arrow_up: 'nudge-up',
  upload: 'nudge-up',
  cloud_upload: 'nudge-up',
  north: 'nudge-up',
  // Descer / Download
  arrow_downward: 'nudge-down',
  keyboard_arrow_down: 'nudge-down',
  download: 'nudge-down',
  download_2: 'nudge-down',
  cloud_download: 'nudge-down',
  sim_card_download: 'nudge-down',
  south: 'nudge-down',
  swap_vert: 'nudge-down',
  // Diagonal / Externo / Tendência
  open_in_new: 'nudge-diag',
  arrow_outward: 'nudge-diag',
  north_east: 'nudge-diag',
  open_in_full: 'nudge-diag',
  trending_up: 'nudge-diag',
  // Engrenagens / Atualização / Rotação completa
  settings: 'spin-once',
  tune: 'spin-once',
  refresh: 'spin-once',
  sync: 'spin-once',
  autorenew: 'spin-once',
  restart_alt: 'spin-once',
  close: 'spin-once',
  cancel: 'spin-once',
  close_fullscreen: 'spin-once',
  add: 'spin-once',
  // Histórico / Voltar atrás
  history: 'spin-back',
  replay: 'spin-back',
  undo: 'spin-back',
  // Sino / Telefone / Alerta sonoro
  notifications: 'ring',
  notifications_active: 'ring',
  alarm: 'ring',
  call: 'ring',
  campaign: 'ring',
  volume_up: 'ring',
  mic: 'ring',
  // Eliminar / Alerta / Perigo
  delete: 'trash-shake',
  delete_forever: 'trash-shake',
  warning: 'trash-shake',
  error: 'trash-shake',
  gpp_maybe: 'trash-shake',
  block: 'trash-shake',
  report: 'trash-shake',
  call_end: 'trash-shake',
  mic_off: 'trash-shake',
  videocam_off: 'trash-shake',
  volume_off: 'trash-shake',
  wifi_off: 'trash-shake',
  // Escrever / Editar
  edit: 'write',
  edit_note: 'write',
  edit_square: 'write',
  draw: 'write',
  content_paste: 'write',
  assignment: 'write',
  // Pesquisar / Explorar
  search: 'search',
  manage_search: 'search',
  explore: 'search',
  zoom_in: 'search',
  // Destaque + preenchimento orgânico (FILL 0 -> 1)
  check_circle: 'pop-fill',
  check: 'pop-fill',
  done_all: 'pop-fill',
  verified_user: 'pop-fill',
  workspace_premium: 'pop-fill',
  wand_stars: 'pop-fill',
  stars: 'pop-fill',
  star: 'pop-fill',
  bookmark: 'pop-fill',
  favorite: 'pop-fill',
  thumb_up: 'pop-fill',
  bolt: 'pop-fill',
  flag: 'pop-fill',
  home: 'pop-fill',
  school: 'pop-fill',
  menu_book: 'pop-fill',
  person: 'pop-fill',
  group: 'pop-fill',
  groups: 'pop-fill',
  how_to_reg: 'pop-fill',
  person_add: 'pop-fill',
  visibility: 'pop-fill',
  light_mode: 'pop-fill',
  dark_mode: 'pop-fill',
  wb_twilight: 'pop-fill',
  sentiment_satisfied: 'pop-fill',
  keep: 'pop-fill',
  shield: 'pop-fill',
  badge: 'pop-fill',
  volunteer_activism: 'pop-fill',
  fact_check: 'pop-fill',
  task: 'pop-fill',
  event_available: 'pop-fill',
  chat: 'pop-fill',
  chat_bubble: 'pop-fill',
  mail: 'pop-fill',
  photo_camera: 'pop-fill',
  videocam: 'pop-fill',
};

/**
 * Atribui automaticamente o movimento semântico de hover adequado ao tipo de ícone em O(1).
 */
export function inferHoverEffect(symbolName: string): SigreIconHoverEffect {
  const n = normalizeGoogleSymbol(symbolName);
  return INFERRED_HOVER_EFFECT_MAP[n] || 'bounce-soft';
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
export const SigreIcon: React.FC<SigreIconProps> = React.memo(({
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

  let stateClasses = 'material-symbols-rounded ms-icon';
  if (filled || active) stateClasses += ' ms-icon-active';
  if (hoverClass) stateClasses += ` ${hoverClass}`;
  if (spinning) stateClasses += ' animate-spin';
  if (className) stateClasses += ` ${className}`;

  const computedStyle: React.CSSProperties =
    color || style
      ? {
          fontSize: sizeValue,
          width: sizeValue,
          height: sizeValue,
          lineHeight: sizeValue,
          ...(color ? { color } : undefined),
          ...style,
        }
      : {
          fontSize: sizeValue,
          width: sizeValue,
          height: sizeValue,
          lineHeight: sizeValue,
        };

  return (
    <span
      {...rest}
      className={stateClasses}
      data-icon={normalizedName}
      style={computedStyle}
      aria-hidden={rest['aria-hidden'] ?? true}
      title={title}
    >
      {normalizedName}
    </span>
  );
});

SigreIcon.displayName = 'SigreIcon';

export default SigreIcon;
