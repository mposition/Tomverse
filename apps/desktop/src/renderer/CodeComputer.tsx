import { useEffect, useState } from "react";
import type { Language } from "../../../../lib/language";
import { desktopCodeComputerCopy } from "../../../../locales/desktopCodeComputer";
import type { ComputerState } from "../computer-contract";
import "./code-computer.css";

/** The person's state of the computer tools, from the main process: the switch and who holds control. */
export function useComputerState() {
  const [state, setState] = useState<ComputerState | null>(null);
  useEffect(() => {
    let live = true;
    void window.desktop.codeComputer({ type: "state" }).then((result) => { if (live) setState((previous) => previous ?? result.state); }, () => undefined);
    const unsubscribe = window.desktop.subscribeCodeComputer((next) => { if (live) setState(next); });
    return () => { live = false; unsubscribe(); };
  }, []);
  return [state, setState] as const;
}

/**
 * Code: nothing shows while the agent uses the screen (the Tomverse window steps aside). One line shows only when the person
 * stopped the agent mid-run, with the button that hands the screen back; the next task starts with the screen handed back anyway.
 */
export function CodeComputer({ language }: { language: Language }) {
  const copy = desktopCodeComputerCopy[language];
  const [state, setState] = useComputerState();
  if (!state?.enabled || !state.supported) return null;
  const notice = state.notice === "stop-key-unavailable" ? copy.noStopKey : state.control === "stopped" ? (state.notice === "user-input" ? copy.stoppedInput : copy.stopped) : null;
  if (!notice) return null;
  return <section className="code-computer" aria-label={copy.title} data-testid="code-computer" data-control={state.control}>
    <p role="status">{notice}</p>
    {state.control === "stopped" && <div className="code-computer-actions">
      <button type="button" className="soft" onClick={() => void window.desktop.codeComputer({ type: "give" }).then((result) => setState(result.state), () => undefined)}>{copy.give}</button>
    </div>}
  </section>;
}
