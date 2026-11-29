import { useId, type MouseEvent, type ReactNode, type RefObject } from "react";
import { Ellipsis } from "lucide-react";

export function openHistoryActionMenu(event: MouseEvent<HTMLElement>) {
  const trigger = event.currentTarget.querySelector<HTMLButtonElement>(":scope > .history-action-trigger");
  const panel = trigger?.popoverTargetElement;
  if (!trigger || !(panel instanceof HTMLElement) || trigger.disabled) return;
  event.preventDefault();
  trigger.focus();
  panel.showPopover({ source: trigger });
}

/** Use the window's top layer so a menu can extend beyond its scrollable history rail. */
export function HistoryActionMenu({ label, row, panel, onClose, children }: {
  label: string; row?: boolean; panel: RefObject<HTMLDivElement | null>; onClose(): void; children: ReactNode;
}) {
  const id = useId();
  return <>
    <button className={row ? "icon history-action-trigger history-action-trigger--row" : "icon history-action-trigger"}
      type="button" aria-label={label} popoverTarget={id}><Ellipsis size={row ? 15 : 18} aria-hidden="true" /></button>
    <div id={id} ref={panel} className="chat-action-menu history-action-popover" popover="auto"
      onToggle={(event) => { if (event.newState === "closed") onClose(); }}>{children}</div>
  </>;
}
