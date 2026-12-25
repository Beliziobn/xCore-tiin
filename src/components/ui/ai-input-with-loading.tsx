"use client";

import { ArrowUp } from "lucide-react";
import { useState, useEffect } from "react";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { useAutoResizeTextarea } from "@/components/hooks/use-auto-resize-textarea";

interface AIInputWithLoadingProps {
  id?: string;
  placeholder?: string;
  minHeight?: number;
  maxHeight?: number;
  loadingDuration?: number;
  thinkingDuration?: number;
  onSubmit?: (value: string) => void | Promise<void>;
  className?: string;
  autoAnimate?: boolean;
}

export function AIInputWithLoading({
  id = "ai-input-with-loading",
  placeholder = "Escreva uma pergunta sobre a rede...",
  minHeight = 48,
  maxHeight = 160,
  loadingDuration = 1800,
  thinkingDuration = 1000,
  onSubmit,
  className,
  autoAnimate = false,
}: AIInputWithLoadingProps) {
  const [inputValue, setInputValue] = useState("");
  const [submitted, setSubmitted] = useState(autoAnimate);
  const [isAnimating] = useState(autoAnimate);

  const { textareaRef, adjustHeight } = useAutoResizeTextarea({
    minHeight,
    maxHeight,
  });

  useEffect(() => {
    let timeoutId: ReturnType<typeof setTimeout>;

    const runAnimation = () => {
      if (!isAnimating) return;
      setSubmitted(true);
      timeoutId = setTimeout(() => {
        setSubmitted(false);
        timeoutId = setTimeout(runAnimation, thinkingDuration);
      }, loadingDuration);
    };

    if (isAnimating) {
      runAnimation();
    }

    return () => clearTimeout(timeoutId);
  }, [isAnimating, loadingDuration, thinkingDuration]);

  const handleSubmit = async () => {
    if (!inputValue.trim() || submitted) return;

    setSubmitted(true);
    await onSubmit?.(inputValue);
    setInputValue("");
    adjustHeight(true);

    setTimeout(() => {
      setSubmitted(false);
    }, loadingDuration);
  };

  return (
    <div className={cn("w-full py-1", className)}>
      <div className="relative w-full flex items-center bg-[#F2F2F7] rounded-full p-1.5 pl-5 transition-all focus-within:bg-white focus-within:shadow-[0_0_0_3px_rgba(35,37,41,0.06),var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04]">
        <Textarea
          id={id}
          placeholder={placeholder}
          style={{ minHeight: `${minHeight}px` }}
          className={cn(
            "w-full bg-transparent border-0 shadow-none px-0 py-3 pr-2",
            "placeholder:text-[#6E6E73] text-[#232529] text-sm",
            "focus-visible:outline-none focus-visible:ring-0 focus-visible:ring-offset-0",
            "resize-none text-wrap leading-snug"
          )}
          ref={textareaRef}
          value={inputValue}
          onChange={(e) => {
            setInputValue(e.target.value);
            adjustHeight();
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              handleSubmit();
            }
          }}
          disabled={submitted}
        />
        <button
          onClick={handleSubmit}
          aria-label="Enviar consulta"
          className={cn(
            "shrink-0 w-10 h-10 rounded-full flex items-center justify-center transition-all cursor-pointer border-0 active:scale-[0.97]",
            submitted
              ? "bg-[#E8E8ED] text-[#6E6E73]"
              : "bg-[#f75142] hover:brightness-95 text-white shadow-[var(--shadow-soft-cta)]"
          )}
          type="button"
          disabled={submitted}
        >
          {submitted ? (
            <div className="w-4 h-4 rounded-full border-2 border-[#f75142] border-t-transparent animate-spin" />
          ) : (
            <ArrowUp className="w-4 h-4" strokeWidth={2.25} />
          )}
        </button>
      </div>
    </div>
  );
}
