import * as React from "react"

import { cn } from "@/lib/utils"
import { SigreAutoTextarea } from "./SigreAutoTextarea"

export interface TextareaProps
  extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  minRows?: number
}

const Textarea = React.forwardRef<HTMLTextAreaElement, TextareaProps>(
  ({ className, minRows = 2, ...props }, ref) => {
    return (
      <SigreAutoTextarea
        variant="bare"
        minRows={minRows}
        className={cn(
          "flex w-full rounded-[14px] bg-[#F3F5F8] px-4 py-3 text-sm text-[#232529] border border-transparent placeholder:text-[#6E6E73]/70 focus-visible:outline-none focus-visible:bg-white focus-visible:border-[#E05A4F]/45 focus-visible:ring-2 focus-visible:ring-[#E05A4F]/15 disabled:cursor-not-allowed disabled:opacity-50",
          className
        )}
        ref={ref}
        {...props}
      />
    )
  }
)
Textarea.displayName = "Textarea"

export { Textarea }
