import { Check, ChevronDown, Layers, Scale, Zap } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import type { ExplicitReasoningEffort, ReasoningEffort } from "@/lib/reasoningEffort";
import type { ReasoningEffortCopy } from "@/lib/reasoningEffortCopy";

const levels = ["low", "default", "high"] as const;
const optionIcons = { low: Zap, default: Scale, high: Layers };

type Props = {
  copy: ReasoningEffortCopy;
  value: ReasoningEffort;
  onChange: (level: ReasoningEffort) => void;
  supportsEffort: (level: ExplicitReasoningEffort) => boolean;
  note?: string;
  disabled?: boolean;
};

export function ReasoningEffortPicker({ copy, value, onChange, supportsEffort, note, disabled }: Props) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const container = useRef<HTMLDivElement>(null);
  const [expanded, setExpanded] = useState(false);
  useEffect(() => {
    if (!expanded) return;
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !container.current?.contains(event.target)) setExpanded(false);
    };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [expanded]);
  const unavailable = !supportsEffort("low") && !supportsEffort("high");
  const footer = unavailable ? copy.unavailable : note;
  const close = () => {
    setExpanded(false);
    trigger.current?.focus();
  };

  return (
    <div ref={container} data-testid="model-picker-reasoning-effort" className="relative"
      onKeyDown={(event) => {
        if (event.key !== "Escape" || !expanded) return;
        event.preventDefault();
        event.stopPropagation();
        close();
      }}>
      <button ref={trigger} type="button" aria-expanded={expanded} aria-controls={id} disabled={disabled}
        className="flex min-h-9 items-center gap-2 rounded-lg border [@media(pointer:coarse)]:min-h-11 border-zinc-200 bg-white px-2.5 text-xs disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-800"
        onClick={() => setExpanded((open) => !open)}>
        <span className="text-zinc-600 dark:text-zinc-400">{copy.title}</span>
        <span className="font-semibold text-zinc-900 dark:text-zinc-100">{copy.options[value][0]}</span>
        <ChevronDown className="size-3.5 text-zinc-500" aria-hidden="true" />
      </button>
      {expanded && (
        <fieldset id={id} aria-describedby={`${id}-hint${footer ? ` ${id}-note` : ""}`}
          className="absolute right-0 top-full z-30 mt-1 w-60 max-w-[calc(100vw-2.75rem)] rounded-xl border border-zinc-200 bg-white p-2 shadow-xl dark:border-zinc-700 dark:bg-zinc-900">
          <legend className="sr-only">{copy.title}</legend>
          <p id={`${id}-hint`} className="px-2 py-1 text-xs text-zinc-600 dark:text-zinc-400">{copy.preferenceHint}</p>
          {levels.map((level) => {
            const [label, detail] = copy.options[level];
            const Icon = optionIcons[level];
            return (
              <label key={level} className="relative block">
                <input type="radio" name={id} value={level} checked={value === level}
                  disabled={disabled || (level !== "default" && !supportsEffort(level))}
                  onChange={() => onChange(level)}
                  aria-labelledby={`${id}-${level}-label`} aria-describedby={`${id}-${level}-detail`}
                  className="peer absolute inset-0 z-10 size-full cursor-pointer opacity-0 disabled:cursor-default" />
                <span className="flex items-start gap-2 rounded-lg p-2 text-left text-zinc-800 peer-checked:bg-blue-50 peer-focus-visible:ring-2 peer-focus-visible:ring-blue-500 peer-disabled:opacity-50 dark:text-zinc-100 dark:peer-checked:bg-blue-950">
                  <Icon aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-blue-500" />
                  <span className="min-w-0 flex-1">
                    <span id={`${id}-${level}-label`} className="block text-xs font-bold">{label}</span>
                    <span id={`${id}-${level}-detail`} className="block text-[11px] text-zinc-600 dark:text-zinc-400">{detail}</span>
                  </span>
                  {value === level && <Check data-testid="reasoning-effort-selected" className="size-4 shrink-0 text-blue-500" aria-hidden="true" />}
                </span>
              </label>
            );
          })}
          {footer && <p id={`${id}-note`} className="mt-1 border-t border-zinc-200 px-2 pt-2 text-[11px] text-zinc-600 dark:border-zinc-700 dark:text-zinc-400">{footer}</p>}
        </fieldset>
      )}
    </div>
  );
}
