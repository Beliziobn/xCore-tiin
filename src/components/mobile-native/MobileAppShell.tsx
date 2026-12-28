import React from 'react';

export interface MobileAppShellProps {
  children: React.ReactNode;
  className?: string;
  bare?: boolean;
}

/**
 * MobileAppShell:
 * - On mobile (< 768px, `max-md:`): applies pure white Material Design 3 base (#FFFFFF),
 *   primary ink (#1F1F1F), top safe-area inset, bottom clearance above the fixed Bottom
 *   Navigation Bar (88px + safe-area), overscroll containment, hidden scrollbars, and
 *   non-selectable navigation controls.
 * - On desktop (>= 768px): keeps neutral workspace surface (or pure white when `bare`).
 */
export const MobileAppShell: React.FC<MobileAppShellProps> = ({
  children,
  className = '',
  bare = false,
}) => {
  const baseClasses = bare
    ? 'min-h-screen flex flex-col font-sans selection:bg-[#E05A4F] selection:text-white relative bg-[#FFFFFF] text-[#1F1F1F] max-md:pt-[env(safe-area-inset-top,0px)] max-md:pb-[env(safe-area-inset-bottom,0px)] max-md:overscroll-y-contain'
    : 'min-h-screen flex flex-col font-sans selection:bg-[#E05A4F] selection:text-white relative bg-[#FFFFFF] text-[#232529] max-md:bg-[var(--md-bg-base,#FFFFFF)] max-md:text-[var(--md-ink-primary,#1F1F1F)] max-md:pt-[env(safe-area-inset-top,0px)] max-md:pb-[calc(88px+env(safe-area-inset-bottom,0px))] max-md:overscroll-y-contain max-md:no-scrollbar max-md:[scrollbar-width:none] max-md:[-ms-overflow-style:none] max-md:[&::-webkit-scrollbar]:hidden max-md:[&_nav]:select-none max-md:[&_nav_*]:select-none max-md:[&_header]:select-none';

  return (
    <div
      data-mobile-app-shell="true"
      className={`${baseClasses} ${className}`.trim()}
    >
      {children}
    </div>
  );
};

export default MobileAppShell;
