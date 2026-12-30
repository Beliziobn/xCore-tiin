import React from 'react';
import { SigreIcon, inferHoverEffect, type SigreIconHoverEffect } from './SigreIcon';

/**
 * Camada de compatibilidade global: substitui todos os imports de `lucide-react`
 * por ícones oficiais Google Material Symbols Rounded com animação semântica no hover.
 */
export interface LucideProps extends Omit<React.HTMLAttributes<HTMLSpanElement>, 'color'> {
  size?: number | string;
  color?: string;
  strokeWidth?: number | string;
  absoluteStrokeWidth?: boolean;
  fill?: string;
  hoverEffect?: SigreIconHoverEffect;
  title?: string;
  /** Suporte a propriedades legadas passadas a SVGs */
  xmlns?: string;
  viewBox?: string;
  strokeLinecap?: string;
  strokeLinejoin?: string;
  strokeDasharray?: string | number;
}

export type LucideIcon = React.FC<LucideProps>;

const TAILWIND_SIZE_PX: Record<string, number> = {
  '2': 8,
  '2.5': 10,
  '3': 12,
  '3.5': 14,
  '4': 16,
  '4.5': 18,
  '5': 20,
  '5.5': 22,
  '6': 24,
  '7': 28,
  '8': 32,
  '9': 36,
  '10': 40,
  '11': 44,
  '12': 48,
  '14': 56,
  '16': 64,
  '20': 80,
  '24': 96,
};

const _classNameSizeCache = new Map<string, number>();

function resolveIconPixelSize(sizeProp: number | string | undefined, className: string): number | string {
  if (sizeProp !== undefined && sizeProp !== null && sizeProp !== '') {
    return sizeProp;
  }

  if (className) {
    const cached = _classNameSizeCache.get(className);
    if (cached !== undefined) return cached;

    let resolved = 20;
    // Suporta classes arbitrárias base: w-[18px], h-[18px], size-[18px]
    const arbitrary = className.match(/(?:^|\s)(?:w|h|size)-\[(\d+(?:\.\d+)?)px\]/);
    if (arbitrary) {
      resolved = Number(arbitrary[1]);
    } else {
      // Suporta classes Tailwind base: w-4, h-5, size-3.5 (ignora prefixos responsivos tipo sm:w-5)
      const token = className.match(/(?:^|\s)(?:size|w|h)-(\d+(?:\.\d+)?)(?=\s|$)/);
      if (token && TAILWIND_SIZE_PX[token[1]] !== undefined) {
        resolved = TAILWIND_SIZE_PX[token[1]];
      }
    }

    if (_classNameSizeCache.size > 512) {
      _classNameSizeCache.clear();
    }
    _classNameSizeCache.set(className, resolved);
    return resolved;
  }

  return 20;
}

function createGoogleIcon(
  symbolName: string,
  displayName: string,
  hoverOverride?: SigreIconHoverEffect,
  forceSpin?: boolean,
): LucideIcon {
  const defaultHover = hoverOverride ?? inferHoverEffect(symbolName);
  const IconComponent: LucideIcon = React.memo(({
    size,
    color,
    fill,
    className = '',
    hoverEffect,
    strokeWidth: _strokeWidth,
    absoluteStrokeWidth: _absoluteStrokeWidth,
    xmlns: _xmlns,
    viewBox: _viewBox,
    strokeLinecap: _strokeLinecap,
    strokeLinejoin: _strokeLinejoin,
    strokeDasharray: _strokeDasharray,
    style,
    ...rest
  }) => {
    const resolvedSize = resolveIconPixelSize(size, className);
    const isSpinning = Boolean(forceSpin || (className && className.includes('animate-spin')));
    const isFilled = Boolean(
      (fill && fill !== 'none' && fill !== 'transparent') ||
      (className && className.includes('fill-current')),
    );

    return (
      <SigreIcon
        {...rest}
        name={symbolName}
        size={resolvedSize}
        color={color}
        filled={isFilled}
        spinning={isSpinning}
        hoverEffect={hoverEffect ?? defaultHover}
        className={className}
        style={style}
      />
    );
  });

  IconComponent.displayName = displayName;
  return IconComponent;
}

/** Fallback caso algum módulo chame createLucideIcon dinamicamente */
export function createLucideIcon(iconName: string): LucideIcon {
  const normalized = iconName
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .toLowerCase();
  return createGoogleIcon(normalized, iconName);
}

/* ==========================================================================
   Mapeamento completo dos 154 ícones usados no SIGRE -> Google Material Symbols Rounded
   (100% verificados em node_modules/material-symbols/index.d.ts v0.51.0)
   ========================================================================== */
export const Accessibility = createGoogleIcon('accessibility_new', 'Accessibility');
export const Activity = createGoogleIcon('monitoring', 'Activity');
export const AlertCircle = createGoogleIcon('error', 'AlertCircle', 'trash-shake');
export const AlertTriangle = createGoogleIcon('warning', 'AlertTriangle', 'trash-shake');
export const Archive = createGoogleIcon('inventory_2', 'Archive');
export const ArrowDownToLine = createGoogleIcon('download', 'ArrowDownToLine', 'nudge-down');
export const ArrowLeft = createGoogleIcon('arrow_back', 'ArrowLeft', 'nudge-left');
export const ArrowRight = createGoogleIcon('arrow_forward', 'ArrowRight', 'nudge-right');
export const ArrowRightLeft = createGoogleIcon('swap_horiz', 'ArrowRightLeft', 'nudge-right');
export const ArrowUp = createGoogleIcon('arrow_upward', 'ArrowUp', 'nudge-up');
export const ArrowUpDown = createGoogleIcon('swap_vert', 'ArrowUpDown', 'nudge-down');
export const Award = createGoogleIcon('workspace_premium', 'Award', 'pop-fill');
export const Ban = createGoogleIcon('block', 'Ban', 'trash-shake');
export const BarChart3 = createGoogleIcon('bar_chart', 'BarChart3', 'bounce-soft');
export const Bell = createGoogleIcon('notifications', 'Bell', 'ring');
export const BookOpen = createGoogleIcon('menu_book', 'BookOpen', 'pop-fill');
export const BookOpenCheck = createGoogleIcon('auto_stories', 'BookOpenCheck', 'pop-fill');
export const Bookmark = createGoogleIcon('bookmark', 'Bookmark', 'pop-fill');
export const Box = createGoogleIcon('deployed_code', 'Box', 'bounce-soft');
export const Briefcase = createGoogleIcon('work', 'Briefcase', 'bounce-soft');
export const Building = createGoogleIcon('domain', 'Building', 'bounce-soft');
export const Building2 = createGoogleIcon('apartment', 'Building2', 'bounce-soft');
export const Bus = createGoogleIcon('directions_bus', 'Bus', 'nudge-right');
export const Calculator = createGoogleIcon('calculate', 'Calculator', 'bounce-soft');
export const Calendar = createGoogleIcon('calendar_today', 'Calendar', 'bounce-soft');
export const CalendarCheck = createGoogleIcon('event_available', 'CalendarCheck', 'pop-fill');
export const CalendarDays = createGoogleIcon('calendar_month', 'CalendarDays', 'bounce-soft');
export const CalendarRange = createGoogleIcon('date_range', 'CalendarRange', 'bounce-soft');
export const Camera = createGoogleIcon('photo_camera', 'Camera', 'pop-fill');
export const Car = createGoogleIcon('directions_car', 'Car', 'nudge-right');
export const Check = createGoogleIcon('check', 'Check', 'pop-fill');
export const CheckCheck = createGoogleIcon('done_all', 'CheckCheck', 'pop-fill');
export const CheckCircle = createGoogleIcon('check_circle', 'CheckCircle', 'pop-fill');
export const CheckCircle2 = createGoogleIcon('check_circle', 'CheckCircle2', 'pop-fill');
export const ChevronDown = createGoogleIcon('keyboard_arrow_down', 'ChevronDown', 'nudge-down');
export const ChevronLeft = createGoogleIcon('chevron_left', 'ChevronLeft', 'nudge-left');
export const ChevronRight = createGoogleIcon('chevron_right', 'ChevronRight', 'nudge-right');
export const ChevronUp = createGoogleIcon('keyboard_arrow_up', 'ChevronUp', 'nudge-up');
export const Circle = createGoogleIcon('circle', 'Circle', 'pop-fill');
export const Clipboard = createGoogleIcon('content_paste', 'Clipboard', 'write');
export const ClipboardCheck = createGoogleIcon('fact_check', 'ClipboardCheck', 'pop-fill');
export const ClipboardList = createGoogleIcon('assignment', 'ClipboardList', 'write');
export const Clock = createGoogleIcon('schedule', 'Clock', 'spin-back');
export const Code2 = createGoogleIcon('code', 'Code2', 'bounce-soft');
export const Coffee = createGoogleIcon('coffee', 'Coffee', 'bounce-soft');
export const Compass = createGoogleIcon('explore', 'Compass', 'search');
export const Cookie = createGoogleIcon('cookie', 'Cookie', 'spin-once');
export const Copy = createGoogleIcon('content_copy', 'Copy', 'bounce-soft');
export const Cpu = createGoogleIcon('memory', 'Cpu', 'bounce-soft');
export const CreditCard = createGoogleIcon('credit_card', 'CreditCard', 'bounce-soft');
export const Database = createGoogleIcon('database', 'Database', 'bounce-soft');
export const DoorOpen = createGoogleIcon('meeting_room', 'DoorOpen', 'nudge-right');
export const Download = createGoogleIcon('download', 'Download', 'nudge-down');
export const Droplets = createGoogleIcon('water_drop', 'Droplets', 'pop-fill');
export const Edit = createGoogleIcon('edit', 'Edit', 'write');
export const Edit3 = createGoogleIcon('edit_note', 'Edit3', 'write');
export const Pencil = createGoogleIcon('edit', 'Pencil', 'write');
export const ExternalLink = createGoogleIcon('open_in_new', 'ExternalLink', 'nudge-diag');
export const Eye = createGoogleIcon('visibility', 'Eye', 'pop-fill');
export const EyeOff = createGoogleIcon('visibility_off', 'EyeOff', 'bounce-soft');
export const File = createGoogleIcon('description', 'File', 'bounce-soft');
export const FileCheck = createGoogleIcon('task', 'FileCheck', 'pop-fill');
export const FileDown = createGoogleIcon('download_2', 'FileDown', 'nudge-down');
export const FileSpreadsheet = createGoogleIcon('table_chart', 'FileSpreadsheet', 'bounce-soft');
export const FileText = createGoogleIcon('article', 'FileText', 'bounce-soft');
export const Filter = createGoogleIcon('filter_list', 'Filter', 'bounce-soft');
export const Flag = createGoogleIcon('flag', 'Flag', 'pop-fill');
export const Footprints = createGoogleIcon('footprint', 'Footprints', 'nudge-right');
export const GitMerge = createGoogleIcon('merge', 'GitMerge', 'nudge-up');
export const Globe = createGoogleIcon('public', 'Globe', 'spin-once');
export const GraduationCap = createGoogleIcon('school', 'GraduationCap', 'pop-fill');
export const Grid = createGoogleIcon('grid_view', 'Grid', 'bounce-soft');
export const Hand = createGoogleIcon('front_hand', 'Hand', 'ring');
export const HeartHandshake = createGoogleIcon('volunteer_activism', 'HeartHandshake', 'pop-fill');
export const HelpCircle = createGoogleIcon('help', 'HelpCircle', 'bounce-soft');
export const History = createGoogleIcon('history', 'History', 'spin-back');
export const Home = createGoogleIcon('home', 'Home', 'pop-fill');
export const IdCard = createGoogleIcon('badge', 'IdCard', 'pop-fill');
export const Image = createGoogleIcon('image', 'Image', 'bounce-soft');
export const ImageOff = createGoogleIcon('hide_image', 'ImageOff', 'trash-shake');
export const Info = createGoogleIcon('info', 'Info', 'pop-fill');
export const KeyRound = createGoogleIcon('key', 'KeyRound', 'spin-once');
export const Landmark = createGoogleIcon('account_balance', 'Landmark', 'bounce-soft');
export const Layers = createGoogleIcon('layers', 'Layers', 'nudge-up');
export const LayoutDashboard = createGoogleIcon('dashboard', 'LayoutDashboard', 'bounce-soft');
export const LayoutGrid = createGoogleIcon('grid_view', 'LayoutGrid', 'bounce-soft');
export const LayoutList = createGoogleIcon('view_list', 'LayoutList', 'bounce-soft');
export const List = createGoogleIcon('format_list_bulleted', 'List', 'bounce-soft');
export const Loader2 = createGoogleIcon('progress_activity', 'Loader2', 'none', true);
export const Lock = createGoogleIcon('lock', 'Lock', 'bounce-soft');
export const LogIn = createGoogleIcon('login', 'LogIn', 'nudge-right');
export const LogOut = createGoogleIcon('logout', 'LogOut', 'nudge-right');
export const Mail = createGoogleIcon('mail', 'Mail', 'pop-fill');
export const MapPin = createGoogleIcon('location_on', 'MapPin', 'pop-fill');
export const Maximize2 = createGoogleIcon('open_in_full', 'Maximize2', 'nudge-diag');
export const Megaphone = createGoogleIcon('campaign', 'Megaphone', 'ring');
export const Menu = createGoogleIcon('menu', 'Menu', 'bounce-soft');
export const MessageCircle = createGoogleIcon('chat_bubble', 'MessageCircle', 'pop-fill');
export const MessageSquare = createGoogleIcon('chat', 'MessageSquare', 'pop-fill');
export const Mic = createGoogleIcon('mic', 'Mic', 'ring');
export const MicOff = createGoogleIcon('mic_off', 'MicOff', 'trash-shake');
export const Minimize2 = createGoogleIcon('close_fullscreen', 'Minimize2', 'spin-once');
export const Monitor = createGoogleIcon('desktop_windows', 'Monitor', 'bounce-soft');
export const Moon = createGoogleIcon('dark_mode', 'Moon', 'pop-fill');
export const MoreVertical = createGoogleIcon('more_vert', 'MoreVertical', 'bounce-soft');
export const Navigation = createGoogleIcon('navigation', 'Navigation', 'nudge-diag');
export const Paperclip = createGoogleIcon('attach_file', 'Paperclip', 'write');
export const Percent = createGoogleIcon('percent', 'Percent', 'bounce-soft');
export const Phone = createGoogleIcon('call', 'Phone', 'ring');
export const PhoneOff = createGoogleIcon('call_end', 'PhoneOff', 'trash-shake');
export const Pin = createGoogleIcon('keep', 'Pin', 'pop-fill');
export const Play = createGoogleIcon('play_arrow', 'Play', 'nudge-right');
export const Plus = createGoogleIcon('add', 'Plus', 'spin-once');
export const Printer = createGoogleIcon('print', 'Printer', 'bounce-soft');
export const RefreshCw = createGoogleIcon('refresh', 'RefreshCw', 'spin-once');
export const RotateCcw = createGoogleIcon('replay', 'RotateCcw', 'spin-back');
export const Route = createGoogleIcon('route', 'Route', 'nudge-diag');
export const Save = createGoogleIcon('save', 'Save', 'bounce-soft');
export const Scale = createGoogleIcon('balance', 'Scale', 'bounce-soft');
export const School = createGoogleIcon('school', 'School', 'pop-fill');
export const Search = createGoogleIcon('search', 'Search', 'search');
export const Send = createGoogleIcon('send', 'Send', 'nudge-right');
export const Server = createGoogleIcon('dns', 'Server', 'bounce-soft');
export const Settings = createGoogleIcon('settings', 'Settings', 'spin-once');
export const Share2 = createGoogleIcon('share', 'Share2', 'nudge-diag');
export const Shield = createGoogleIcon('shield', 'Shield', 'pop-fill');
export const ShieldAlert = createGoogleIcon('gpp_maybe', 'ShieldAlert', 'trash-shake');
export const ShieldCheck = createGoogleIcon('verified_user', 'ShieldCheck', 'pop-fill');
export const Sliders = createGoogleIcon('tune', 'Sliders', 'spin-once');
export const SlidersHorizontal = createGoogleIcon('tune', 'SlidersHorizontal', 'spin-once');
export const Smartphone = createGoogleIcon('android', 'Smartphone', 'bounce-soft');
export const Smile = createGoogleIcon('sentiment_satisfied', 'Smile', 'pop-fill');
export const Sparkles = createGoogleIcon('wand_stars', 'Sparkles', 'pop-fill');
export const Star = createGoogleIcon('star', 'Star', 'pop-fill');
export const Sun = createGoogleIcon('light_mode', 'Sun', 'spin-once');
export const Sunrise = createGoogleIcon('wb_twilight', 'Sunrise', 'nudge-up');
export const Sunset = createGoogleIcon('wb_twilight', 'Sunset', 'nudge-down');
export const Table = createGoogleIcon('table_rows', 'Table', 'bounce-soft');
export const Target = createGoogleIcon('track_changes', 'Target', 'pop-fill');
export const Terminal = createGoogleIcon('terminal', 'Terminal', 'bounce-soft');
export const ThumbsUp = createGoogleIcon('thumb_up', 'ThumbsUp', 'pop-fill');
export const Trash2 = createGoogleIcon('delete', 'Trash2', 'trash-shake');
export const Unlock = createGoogleIcon('lock_open', 'Unlock', 'bounce-soft');
export const Upload = createGoogleIcon('upload', 'Upload', 'nudge-up');
export const UploadCloud = createGoogleIcon('cloud_upload', 'UploadCloud', 'nudge-up');
export const User = createGoogleIcon('person', 'User', 'pop-fill');
export const UserCheck = createGoogleIcon('how_to_reg', 'UserCheck', 'pop-fill');
export const UserMinus = createGoogleIcon('person_remove', 'UserMinus', 'trash-shake');
export const UserPlus = createGoogleIcon('person_add', 'UserPlus', 'pop-fill');
export const UserX = createGoogleIcon('person_off', 'UserX', 'trash-shake');
export const Users = createGoogleIcon('group', 'Users', 'pop-fill');
export const Video = createGoogleIcon('videocam', 'Video', 'pop-fill');
export const VideoOff = createGoogleIcon('videocam_off', 'VideoOff', 'trash-shake');
export const Volume2 = createGoogleIcon('volume_up', 'Volume2', 'ring');
export const VolumeX = createGoogleIcon('volume_off', 'VolumeX', 'trash-shake');
export const WifiOff = createGoogleIcon('wifi_off', 'WifiOff', 'trash-shake');
export const Workflow = createGoogleIcon('account_tree', 'Workflow', 'bounce-soft');
export const X = createGoogleIcon('close', 'X', 'spin-once');
export const XCircle = createGoogleIcon('cancel', 'XCircle', 'trash-shake');
export const Zap = createGoogleIcon('bolt', 'Zap', 'pop-fill');

/* Aliases adicionais usados pelo Acervo Curricular INIDE (símbolos já incluídos no subset do index.html) */
export const FolderOpen = createGoogleIcon('auto_stories', 'FolderOpen', 'pop-fill');
export const Link2 = createGoogleIcon('link', 'Link2', 'nudge-diag');
export const Minus = createGoogleIcon('remove', 'Minus', 'bounce-soft');
export const RotateCw = createGoogleIcon('refresh', 'RotateCw', 'spin-once');
export const FileWarning = createGoogleIcon('warning', 'FileWarning', 'trash-shake');
export const Scan = createGoogleIcon('resize', 'Scan', 'bounce-soft');
export const ScanFace = createGoogleIcon('face', 'ScanFace', 'pop-fill');
export const Fingerprint = createGoogleIcon('fingerprint', 'Fingerprint', 'pop-fill');
export const ArrowLeftRight = createGoogleIcon('swap_horiz', 'ArrowLeftRight', 'nudge-right');

/* Aliases adicionais usados pelo Bate-Papo Institucional SIGRE */
export const ArchiveRestore = createGoogleIcon('unarchive', 'ArchiveRestore', 'nudge-up');
export const MessageSquareDot = createGoogleIcon('mark_chat_unread', 'MessageSquareDot', 'pop-fill');
export const PhoneIncoming = createGoogleIcon('call_received', 'PhoneIncoming', 'nudge-down');
export const PhoneMissed = createGoogleIcon('call_missed', 'PhoneMissed', 'trash-shake');
export const PhoneOutgoing = createGoogleIcon('call_made', 'PhoneOutgoing', 'nudge-up');
export const QrCode = createGoogleIcon('qr_code_2', 'QrCode', 'pop-fill');
export const SquarePen = createGoogleIcon('edit_square', 'SquarePen', 'write');
export const Reply = createGoogleIcon('reply', 'Reply', 'nudge-left');
export const SwitchCamera = createGoogleIcon('cameraswitch', 'SwitchCamera', 'spin-once');
