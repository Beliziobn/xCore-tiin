"use client"

import * as React from "react"
import { DayPicker } from "react-day-picker"

import { cn } from "@/lib/utils"
import { SigreIcon } from "@/components/ui/SigreIcon"

const SIGRE_CALENDAR_NAV_BTN =
  "inline-flex items-center justify-center h-7 w-7 bg-[var(--sigre-surface)] hover:bg-[var(--sigre-bg)] p-0 text-[var(--sigre-muted)] hover:text-[var(--sigre-ink)] pointer-events-auto cursor-pointer border border-[var(--sigre-border)] rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sigre-accent)]/30"

const SIGRE_CALENDAR_DAY_BTN =
  "inline-flex items-center justify-center h-8 w-8 sm:h-8.5 sm:w-8.5 mx-auto p-0 font-medium text-[var(--sigre-ink)] hover:bg-[var(--sigre-bg)] hover:text-[var(--sigre-ink)] rounded-full text-xs sm:text-sm transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sigre-accent)]/30"

export type CalendarProps = React.ComponentProps<typeof DayPicker>

function Calendar({
  className,
  classNames,
  showOutsideDays = true,
  ...props
}: CalendarProps) {
  return (
    <DayPicker
      showOutsideDays={showOutsideDays}
      className={cn("p-2 sm:p-3 select-none", className)}
      classNames={{
        months: "flex flex-col sm:flex-row space-y-3 sm:space-x-4 sm:space-y-0 relative",
        month: "space-y-3 w-full",
        month_caption: "flex justify-center items-center h-8 text-sm font-bold text-[var(--sigre-ink)] tracking-tight capitalize",
        caption_label: "text-sm font-bold text-[var(--sigre-ink)] select-none",
        nav: "flex items-center justify-between absolute top-0 inset-x-0 w-full px-0.5 pointer-events-none z-10",
        button_previous: SIGRE_CALENDAR_NAV_BTN,
        button_next: SIGRE_CALENDAR_NAV_BTN,
        month_grid: "w-full border-collapse select-none mt-2",
        weekdays: "border-b border-[var(--sigre-border)]",
        weekday:
          "text-[var(--sigre-muted)] font-semibold text-[0.72rem] uppercase tracking-wider h-8 text-center align-middle w-9 sm:w-10 select-none pb-1",
        weeks: "w-full",
        week: "mt-1",
        day: "h-9 w-9 sm:h-9.5 sm:w-9.5 text-center p-0 relative align-middle focus-within:relative focus-within:z-20 text-sm",
        day_button: SIGRE_CALENDAR_DAY_BTN,
        range_start: "bg-[var(--sigre-bg)] rounded-l-full",
        range_end: "bg-[var(--sigre-bg)] rounded-r-full",
        range_middle: "bg-[var(--sigre-bg)]",
        selected: "text-[var(--sigre-ink)]",
        today: "font-bold text-[var(--sigre-accent)]",
        outside: "text-[var(--sigre-muted)]/40 opacity-50 hover:opacity-75 pointer-events-none",
        disabled: "text-[var(--sigre-muted)]/30 opacity-35 cursor-not-allowed",
        hidden: "invisible",
        ...classNames,
      }}
      components={{
        Chevron: ({ orientation, className: chevronClass }) => (
          <SigreIcon
            name={orientation === "left" ? "chevron_left" : "chevron_right"}
            size={16}
            className={cn(chevronClass)}
          />
        ),
        DayButton: ({ day, modifiers, className: btnClass, ...btnProps }: any) => {
          return (
            <button
              {...btnProps}
              data-range-start={modifiers.range_start ? "true" : undefined}
              data-range-end={modifiers.range_end ? "true" : undefined}
              data-range-middle={modifiers.range_middle ? "true" : undefined}
              data-selected={modifiers.selected ? "true" : undefined}
              data-today={modifiers.today ? "true" : undefined}
              data-disabled={modifiers.disabled ? "true" : undefined}
              data-outside={modifiers.outside ? "true" : undefined}
              className={btnClass}
            />
          );
        },
        Day: ({ day, modifiers, className: tdClass, ...tdProps }: any) => {
          return (
            <td
              {...tdProps}
              data-range-start={modifiers.range_start ? "true" : undefined}
              data-range-end={modifiers.range_end ? "true" : undefined}
              data-range-middle={modifiers.range_middle ? "true" : undefined}
              data-selected={modifiers.selected ? "true" : undefined}
              data-today={modifiers.today ? "true" : undefined}
              data-outside={modifiers.outside ? "true" : undefined}
              className={cn("group/day", tdClass)}
            />
          );
        },
      }}
      {...props}
    />
  )
}
Calendar.displayName = "Calendar"

export { Calendar }

