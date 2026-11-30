"use client";

import { Sparkles } from "lucide-react";

import {
  autoRoutingCopy,
  type AutoRoutingLanguage,
} from "@/lib/autoRoutingCopy";

/**
 * The Auto switch, at the top of the model picker.
 *
 * Renders nothing at all when the account would not be routed. That is the
 * whole contract: `offered` already folds together the feature flag and cohort
 * eligibility (`lib/autoRoutingUi.ts`), so a disabled-but-visible control
 * never exists. A greyed-out Auto row would raise exactly the question the
 * rollout cannot answer -- "why not me?" -- and the honest answer is internal
 * rollout state nobody outside the team should be reading.
 *
 * ## Why it is a switch and not a model row
 *
 * Auto is not a model. Putting it in the catalogue beside real models would
 * make "Auto" look like something with a context window, a price and a
 * provider, and the credit estimate under the picker would have nothing to
 * show for it. It sits above the list, as a mode.
 *
 * While Auto is on the model list stays visible and stays selectable: turning
 * Auto off has to return the conversation to a model the user recognises, and
 * hiding what that would be makes the switch feel like a door with no handle
 * on the other side.
 *
 * The on state uses the approved `status-switch-on-*` role. The state is also
 * carried by `aria-checked` and the knob position, so colour is never the only
 * signal.
 */
export function AutoRoutingToggle({
  offered,
  enabled,
  pending,
  language,
  onChange,
  description,
  testId = "auto-routing-toggle",
}: {
  /** From the server's `autoSelection.offered`. False renders nothing. */
  offered: boolean;
  enabled: boolean;
  /** True while a change is in flight, so the switch cannot be double-sent. */
  pending?: boolean;
  language: AutoRoutingLanguage;
  onChange: (next: boolean) => void;
  description?: string;
  testId?: string;
}) {
  if (!offered) return null;
  const copy = autoRoutingCopy[language] ?? autoRoutingCopy.en;

  return (
    <div data-testid={testId} className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2">
      <span aria-hidden="true" className="grid size-7 shrink-0 place-items-center rounded-lg bg-status-switch-on-500/15 text-status-switch-on-700 dark:text-status-switch-on-300">
        <Sparkles className="size-4" />
      </span>
      <span className="shrink-0 text-sm font-semibold text-zinc-900 dark:text-zinc-100">{copy.label}</span>
      <button
        type="button"
        role="switch"
        aria-checked={enabled}
        aria-label={copy.label}
        disabled={pending}
        onClick={() => onChange(!enabled)}
        className="grid h-11 w-11 shrink-0 touch-manipulation place-items-center rounded-lg disabled:opacity-50"
      >
        <span
          aria-hidden="true"
          data-testid="auto-routing-track"
          className={`relative h-5 w-9 rounded-full transition-colors ${enabled ? "bg-status-switch-on-500" : "bg-zinc-300 dark:bg-zinc-700"}`}
        >
          <span data-testid="auto-routing-thumb"
            className={`absolute top-0.5 left-0 size-4 rounded-full bg-white transition-transform ${enabled ? "translate-x-[18px]" : "translate-x-0.5"}`} />
        </span>
      </button>
      {enabled && (
        <p className="min-w-0 flex-1 text-xs text-zinc-600 dark:text-zinc-400">
          {description ?? copy.description}
        </p>
      )}
      {!description && <span className="sr-only" data-testid="auto-routing-mode-hint">{copy.modeHint}</span>}
      <span className="sr-only" role="status" aria-live="polite">{enabled ? copy.turnedOn : copy.turnedOff}</span>
    </div>
  );
}

/**
 * The same server-owned Auto mode, exposed at the point where a message is
 * sent. This is deliberately its own button rather than a button nested in the
 * model-picker trigger: each control keeps one action and one accessible name.
 */
export function AutoRoutingComposerToggle({
  offered,
  enabled,
  pending,
  language,
  onChange,
}: {
  offered: boolean;
  enabled: boolean;
  pending?: boolean;
  language: AutoRoutingLanguage;
  onChange: (next: boolean) => void;
}) {
  if (!offered) return null;
  const copy = autoRoutingCopy[language] ?? autoRoutingCopy.en;

  return (
    <button
      type="button"
      role="switch"
      data-testid="composer-auto-routing-toggle"
      aria-checked={enabled}
      aria-label={copy.label}
      // The model menu beside this switch reads "Auto" while it is on; the
      // hint says they are one mode, not two settings.
      title={copy.modeHint}
      disabled={pending}
      onClick={() => onChange(!enabled)}
      className="flex h-11 shrink-0 touch-manipulation items-center justify-end gap-2 rounded-lg px-1 text-[13px] font-medium text-zinc-600 transition-colors hover:bg-zinc-100 disabled:cursor-wait disabled:opacity-50 max-[240px]:w-full dark:text-zinc-300 dark:hover:bg-zinc-800 md:[@media(pointer:fine)]:h-8"
    >
      <span className="whitespace-nowrap">{copy.label}</span>
      <span
        aria-hidden="true"
        data-testid="composer-auto-routing-track"
        className={`relative h-[1.125rem] w-[1.875rem] shrink-0 overflow-hidden rounded-full border transition-colors ${
          enabled
            ? "border-status-switch-on-700 bg-status-switch-on-700"
            : "border-zinc-300 bg-zinc-200 dark:border-zinc-600 dark:bg-zinc-700"
        }`}
      >
        <span
          data-testid="composer-auto-routing-thumb"
          className={`absolute left-0.5 top-0.5 h-3.5 w-3.5 rounded-full bg-white shadow-sm transition-transform ${
            enabled ? "translate-x-3" : "translate-x-0"
          }`}
        />
      </span>
      <span className="sr-only" role="status" aria-live="polite">
        {enabled ? copy.turnedOn : copy.turnedOff}
      </span>
    </button>
  );
}
