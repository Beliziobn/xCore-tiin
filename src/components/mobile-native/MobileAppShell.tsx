import React from 'react';

export interface MobileAppShellProps {
  children: React.ReactNode;
  className?: string;
  bare?: boolean;
  isNativeAppShell?: boolean;
}

/**
 * MobileAppShell:
 * - Native App Mode (`isNativeAppShell === true`): pure white Material Design 3 base (#FFFFFF),
 *   top/bottom safe-area insets, overscroll containment, hidden scrollbars.
 * - Site Web Mode (`isNativeAppShell === false`): preserves original web surface (#F2F2F7) and
 *   standard browser flow with coral accent #f75142.
 */
export const MobileAppShell: React.FC<MobileAppShellProps> = ({
  children,
  className = '',
  bare = false,
  isNativeAppShell = true,
}) => {
  const baseClasses = !isNativeAppShell
    ? 'min-h-screen flex flex-col font-sans selection:bg-[#f75142] selection:text-white relative bg-[#F2F2F7] text-[#232529] max-md:pb-[calc(92px+env(safe-area-inset-bottom,0px))]'
    : bare
      ? 'min-h-screen flex flex-col font-sans selection:bg-[#E05A4F] selection:text-white relative bg-[#FFFFFF] text-[#1F1F1F] max-md:pt-[env(safe-area-inset-top,0px)] max-md:pb-[env(safe-area-inset-bottom,0px)] max-md:overscroll-y-contain'
      : 'min-h-screen flex flex-col font-sans selection:bg-[#E05A4F] selection:text-white relative bg-[#FFFFFF] text-[#232529] max-md:bg-[var(--md-bg-base,#FFFFFF)] max-md:text-[var(--md-ink-primary,#1F1F1F)] max-md:pt-[env(safe-area-inset-top,0px)] max-md:pb-[calc(88px+env(safe-area-inset-bottom,0px))] max-md:overscroll-y-contain max-md:no-scrollbar max-md:[scrollbar-width:none] max-md:[-ms-overflow-style:none] max-md:[&::-webkit-scrollbar]:hidden max-md:[&_nav]:select-none max-md:[&_nav_*]:select-none max-md:[&_header]:select-none';

  return (
    <div
      data-mobile-app-shell={isNativeAppShell ? 'true' : 'false'}
      className={`${baseClasses} ${className}`.trim()}
    >
      {children}
    </div>
  );
};

export default MobileAppShell;
