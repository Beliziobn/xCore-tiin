import React, { forwardRef } from 'react';

export interface LucideProps extends React.HTMLAttributes<HTMLSpanElement> {
  size?: number | string;
  strokeWidth?: number | string;
  color?: string;
  fill?: string;
  absoluteStrokeWidth?: boolean;
}

export type LucideIcon = React.ForwardRefExoticComponent<
  LucideProps & React.RefAttributes<HTMLSpanElement>
>;

const TAILWIND_SIZE_PX: Record<string, number> = {
  '2.5': 10,
  '3': 12,
  '3.5': 14,
  '4': 16,
  '4.5': 18,
  '5': 20,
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
};

function resolveIconPixelSize(size: number | string | undefined, className?: string): number {
  if (typeof size === 'number' && Number.isFinite(size) && size > 0) return size;
  if (typeof size === 'string') {
    const parsed = parseFloat(size);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  if (className) {
    const arb = className.match(/(?:^|\s)[wh]-\[(\d+(?:\.\d+)?)px\]/);
    if (arb) {
      const px = parseFloat(arb[1]);
      if (Number.isFinite(px) && px > 0) return px;
    }
    const tokens = className.split(/\s+/);
    let best: number | null = null;
    for (const tok of tokens) {
      const m = tok.match(/^(?:(?:sm|md|lg|xl|2xl):)?(?:w|h)-(\d+(?:\.\d+)?)$/);
      if (m && TAILWIND_SIZE_PX[m[1]] !== undefined) {
        best = TAILWIND_SIZE_PX[m[1]];
      }
    }
    if (best !== null) return best;
  }
  return 20;
}

function resolveFontWeight(strokeWidth?: number | string): number {
  const num = Number(strokeWidth);
  if (!Number.isFinite(num) || num <= 0) return 400;
  if (num <= 1.5) return 300;
  if (num <= 2.1) return 400;
  if (num <= 2.6) return 500;
  return 600;
}

function createMaterialIcon(glyph: string, displayName: string): LucideIcon {
  const Icon = forwardRef<HTMLSpanElement, LucideProps>(
    ({ size, strokeWidth, color, fill, absoluteStrokeWidth: _abs, className = '', style, ...rest }, ref) => {
      const px = resolveIconPixelSize(size, className);
      const isFilled = Boolean(fill && fill !== 'none' && fill !== 'transparent');
      const wght = resolveFontWeight(strokeWidth);
      const opsz = Math.max(20, Math.min(48, Math.round(px)));
      const mergedStyle: React.CSSProperties = {
        fontSize: `${px}px`,
        width: `${px}px`,
        height: `${px}px`,
        lineHeight: 1,
        fontVariationSettings: `'FILL' ${isFilled ? 1 : 0}, 'wght' ${wght}, 'GRAD' 0, 'opsz' ${opsz}`,
        ...(color ? { color } : {}),
        ...style,
      };
      const cleanedClassName = className
        .replace(/\bfill-current\b/g, '')
        .replace(/\bstroke-\[[^\]]+\]\b/g, '')
        .trim();

      return (
        <span
          ref={ref}
          aria-hidden={rest['aria-label'] ? undefined : true}
          translate="no"
          className={`material-symbols-rounded notranslate ${cleanedClassName}`.trim()}
          style={mergedStyle}
          {...rest}
        >
          {glyph}
        </span>
      );
    }
  );
  Icon.displayName = displayName;
  return Icon;
}

export const Accessibility = createMaterialIcon('accessibility_new', 'Accessibility');
export const Activity = createMaterialIcon('monitoring', 'Activity');
export const AlertCircle = createMaterialIcon('error', 'AlertCircle');
export const AlertTriangle = createMaterialIcon('warning', 'AlertTriangle');
export const Archive = createMaterialIcon('archive', 'Archive');
export const ArrowDownToLine = createMaterialIcon('download', 'ArrowDownToLine');
export const ArrowLeft = createMaterialIcon('arrow_back', 'ArrowLeft');
export const ArrowRight = createMaterialIcon('arrow_forward', 'ArrowRight');
export const ArrowRightLeft = createMaterialIcon('swap_horiz', 'ArrowRightLeft');
export const ArrowUp = createMaterialIcon('arrow_upward', 'ArrowUp');
export const ArrowUpDown = createMaterialIcon('swap_vert', 'ArrowUpDown');
export const ArrowUpRight = createMaterialIcon('north_east', 'ArrowUpRight');
export const Award = createMaterialIcon('workspace_premium', 'Award');
export const Ban = createMaterialIcon('block', 'Ban');
export const BarChart3 = createMaterialIcon('bar_chart', 'BarChart3');
export const Bell = createMaterialIcon('notifications', 'Bell');
export const BookOpen = createMaterialIcon('menu_book', 'BookOpen');
export const BookOpenCheck = createMaterialIcon('fact_check', 'BookOpenCheck');
export const Bookmark = createMaterialIcon('bookmark', 'Bookmark');
export const Box = createMaterialIcon('inventory_2', 'Box');
export const Briefcase = createMaterialIcon('work', 'Briefcase');
export const Building = createMaterialIcon('apartment', 'Building');
export const Building2 = createMaterialIcon('domain', 'Building2');
export const Bus = createMaterialIcon('directions_bus', 'Bus');
export const Calculator = createMaterialIcon('calculate', 'Calculator');
export const Calendar = createMaterialIcon('calendar_today', 'Calendar');
export const CalendarCheck = createMaterialIcon('event_available', 'CalendarCheck');
export const CalendarDays = createMaterialIcon('calendar_month', 'CalendarDays');
export const CalendarRange = createMaterialIcon('date_range', 'CalendarRange');
export const Camera = createMaterialIcon('photo_camera', 'Camera');
export const Car = createMaterialIcon('directions_car', 'Car');
export const Check = createMaterialIcon('check', 'Check');
export const CheckCheck = createMaterialIcon('done_all', 'CheckCheck');
export const CheckCircle = createMaterialIcon('check_circle', 'CheckCircle');
export const CheckCircle2 = createMaterialIcon('check_circle', 'CheckCircle2');
export const ChevronDown = createMaterialIcon('keyboard_arrow_down', 'ChevronDown');
export const ChevronLeft = createMaterialIcon('chevron_left', 'ChevronLeft');
export const ChevronRight = createMaterialIcon('chevron_right', 'ChevronRight');
export const ChevronUp = createMaterialIcon('keyboard_arrow_up', 'ChevronUp');
export const Circle = createMaterialIcon('circle', 'Circle');
export const Clipboard = createMaterialIcon('assignment', 'Clipboard');
export const ClipboardCheck = createMaterialIcon('assignment_turned_in', 'ClipboardCheck');
export const ClipboardList = createMaterialIcon('list_alt', 'ClipboardList');
export const Clock = createMaterialIcon('schedule', 'Clock');
export const Clock3 = createMaterialIcon('schedule', 'Clock3');
export const Code2 = createMaterialIcon('code', 'Code2');
export const Coffee = createMaterialIcon('coffee', 'Coffee');
export const Compass = createMaterialIcon('explore', 'Compass');
export const Cookie = createMaterialIcon('cookie', 'Cookie');
export const Copy = createMaterialIcon('content_copy', 'Copy');
export const CornerRightUp = createMaterialIcon('turn_slight_right', 'CornerRightUp');
export const Cpu = createMaterialIcon('memory', 'Cpu');
export const CreditCard = createMaterialIcon('credit_card', 'CreditCard');
export const Database = createMaterialIcon('database', 'Database');
export const DoorOpen = createMaterialIcon('door_open', 'DoorOpen');
export const Download = createMaterialIcon('download', 'Download');
export const Droplets = createMaterialIcon('water_drop', 'Droplets');
export const Edit = createMaterialIcon('edit_square', 'Edit');
export const Edit3 = createMaterialIcon('edit', 'Edit3');
export const ExternalLink = createMaterialIcon('open_in_new', 'ExternalLink');
export const Eye = createMaterialIcon('visibility', 'Eye');
export const EyeOff = createMaterialIcon('visibility_off', 'EyeOff');
export const File = createMaterialIcon('description', 'File');
export const FileCheck = createMaterialIcon('task', 'FileCheck');
export const FileDown = createMaterialIcon('file_download', 'FileDown');
export const FileSpreadsheet = createMaterialIcon('table_view', 'FileSpreadsheet');
export const FileText = createMaterialIcon('description', 'FileText');
export const FileX = createMaterialIcon('file_off', 'FileX');
export const Filter = createMaterialIcon('filter_list', 'Filter');
export const Flag = createMaterialIcon('flag', 'Flag');
export const Footprints = createMaterialIcon('footprint', 'Footprints');
export const Globe = createMaterialIcon('language', 'Globe');
export const GraduationCap = createMaterialIcon('school', 'GraduationCap');
export const Grid = createMaterialIcon('grid_view', 'Grid');
export const Hand = createMaterialIcon('front_hand', 'Hand');
export const Heart = createMaterialIcon('favorite', 'Heart');
export const HeartHandshake = createMaterialIcon('volunteer_activism', 'HeartHandshake');
export const HelpCircle = createMaterialIcon('help', 'HelpCircle');
export const History = createMaterialIcon('history', 'History');
export const Home = createMaterialIcon('home', 'Home');
export const IdCard = createMaterialIcon('badge', 'IdCard');
export const Image = createMaterialIcon('image', 'Image');
export const ImageOff = createMaterialIcon('hide_image', 'ImageOff');
export const Info = createMaterialIcon('info', 'Info');
export const KeyRound = createMaterialIcon('key', 'KeyRound');
export const Landmark = createMaterialIcon('account_balance', 'Landmark');
export const Laptop = createMaterialIcon('laptop', 'Laptop');
export const Layers = createMaterialIcon('layers', 'Layers');
export const LayoutDashboard = createMaterialIcon('dashboard', 'LayoutDashboard');
export const LayoutGrid = createMaterialIcon('grid_view', 'LayoutGrid');
export const LayoutList = createMaterialIcon('view_list', 'LayoutList');
export const LifeBuoy = createMaterialIcon('support', 'LifeBuoy');
export const List = createMaterialIcon('format_list_bulleted', 'List');
export const ListCheck = createMaterialIcon('checklist', 'ListCheck');
export const Loader2 = createMaterialIcon('progress_activity', 'Loader2');
export const Lock = createMaterialIcon('lock', 'Lock');
export const LogIn = createMaterialIcon('login', 'LogIn');
export const LogOut = createMaterialIcon('logout', 'LogOut');
export const Mail = createMaterialIcon('mail', 'Mail');
export const MapPin = createMaterialIcon('location_on', 'MapPin');
export const Maximize2 = createMaterialIcon('open_in_full', 'Maximize2');
export const Megaphone = createMaterialIcon('campaign', 'Megaphone');
export const Menu = createMaterialIcon('menu', 'Menu');
export const MessageCircle = createMaterialIcon('chat_bubble', 'MessageCircle');
export const MessageSquare = createMaterialIcon('chat', 'MessageSquare');
export const Mic = createMaterialIcon('mic', 'Mic');
export const MicOff = createMaterialIcon('mic_off', 'MicOff');
export const Minimize2 = createMaterialIcon('close_fullscreen', 'Minimize2');
export const Minus = createMaterialIcon('remove', 'Minus');
export const Monitor = createMaterialIcon('desktop_windows', 'Monitor');
export const Moon = createMaterialIcon('dark_mode', 'Moon');
export const MoreHorizontal = createMaterialIcon('more_horiz', 'MoreHorizontal');
export const MoreVertical = createMaterialIcon('more_vert', 'MoreVertical');
export const Navigation = createMaterialIcon('near_me', 'Navigation');
export const Paperclip = createMaterialIcon('attach_file', 'Paperclip');
export const Pause = createMaterialIcon('pause', 'Pause');
export const Percent = createMaterialIcon('percent', 'Percent');
export const Phone = createMaterialIcon('call', 'Phone');
export const PhoneOff = createMaterialIcon('call_end', 'PhoneOff');
export const Pin = createMaterialIcon('push_pin', 'Pin');
export const Play = createMaterialIcon('play_arrow', 'Play');
export const Plus = createMaterialIcon('add', 'Plus');
export const Printer = createMaterialIcon('print', 'Printer');
export const Quote = createMaterialIcon('format_quote', 'Quote');
export const RefreshCw = createMaterialIcon('refresh', 'RefreshCw');
export const RotateCcw = createMaterialIcon('restart_alt', 'RotateCcw');
export const Route = createMaterialIcon('route', 'Route');
export const Save = createMaterialIcon('save', 'Save');
export const Scale = createMaterialIcon('balance', 'Scale');
export const School = createMaterialIcon('school', 'School');
export const Search = createMaterialIcon('search', 'Search');
export const Send = createMaterialIcon('send', 'Send');
export const Server = createMaterialIcon('dns', 'Server');
export const Settings = createMaterialIcon('settings', 'Settings');
export const Share2 = createMaterialIcon('share', 'Share2');
export const Shield = createMaterialIcon('shield', 'Shield');
export const ShieldAlert = createMaterialIcon('gpp_maybe', 'ShieldAlert');
export const ShieldCheck = createMaterialIcon('verified_user', 'ShieldCheck');
export const Sliders = createMaterialIcon('tune', 'Sliders');
export const SlidersHorizontal = createMaterialIcon('tune', 'SlidersHorizontal');
export const Smile = createMaterialIcon('sentiment_satisfied', 'Smile');
export const Sparkles = createMaterialIcon('auto_awesome', 'Sparkles');
export const Star = createMaterialIcon('star', 'Star');
export const Sun = createMaterialIcon('light_mode', 'Sun');
export const Sunrise = createMaterialIcon('wb_twilight', 'Sunrise');
export const Sunset = createMaterialIcon('wb_twilight', 'Sunset');
export const Table = createMaterialIcon('table_chart', 'Table');
export const Target = createMaterialIcon('track_changes', 'Target');
export const ThumbsUp = createMaterialIcon('thumb_up', 'ThumbsUp');
export const Trash2 = createMaterialIcon('delete', 'Trash2');
export const TrendingDown = createMaterialIcon('trending_down', 'TrendingDown');
export const TrendingUp = createMaterialIcon('trending_up', 'TrendingUp');
export const TriangleAlert = createMaterialIcon('warning', 'TriangleAlert');
export const Undo2 = createMaterialIcon('undo', 'Undo2');
export const Unlock = createMaterialIcon('lock_open', 'Unlock');
export const Upload = createMaterialIcon('upload', 'Upload');
export const UploadCloud = createMaterialIcon('cloud_upload', 'UploadCloud');
export const User = createMaterialIcon('person', 'User');
export const UserCheck = createMaterialIcon('how_to_reg', 'UserCheck');
export const UserPlus = createMaterialIcon('person_add', 'UserPlus');
export const UserRound = createMaterialIcon('person', 'UserRound');
export const UserX = createMaterialIcon('person_off', 'UserX');
export const Users = createMaterialIcon('group', 'Users');
export const Video = createMaterialIcon('videocam', 'Video');
export const VideoOff = createMaterialIcon('videocam_off', 'VideoOff');
export const Volume2 = createMaterialIcon('volume_up', 'Volume2');
export const VolumeX = createMaterialIcon('volume_off', 'VolumeX');
export const WifiOff = createMaterialIcon('wifi_off', 'WifiOff');
export const X = createMaterialIcon('close', 'X');
export const XCircle = createMaterialIcon('cancel', 'XCircle');
export const Zap = createMaterialIcon('bolt', 'Zap');

export const createLucideIcon = createMaterialIcon;
