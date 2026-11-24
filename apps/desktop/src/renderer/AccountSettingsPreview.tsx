import { useEffect, useRef } from "react";
import type { SettingsWebInput } from "../contract";

export function AccountSettingsPreview({ tab, product, entry, onUnavailable }: SettingsWebInput & {
  entry?: "imports";
  onUnavailable: (tab: SettingsWebInput["tab"]) => void;
}) {
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = panel.current;
    if (!element) return;
    let disposed = false;
    let frame = 0;
    const notifyUnavailable = () => { if (!disposed) onUnavailable(tab); };
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const { x, y, width, height } = element.getBoundingClientRect();
        void window.desktop.previewAccountSettings({ tab, product, entry, bounds: { x, y, width, height } }).then((available) => {
          if (!available) notifyUnavailable();
        }, notifyUnavailable);
      });
    });
    observer.observe(element);
    return () => { disposed = true; observer.disconnect(); cancelAnimationFrame(frame); };
  }, [tab, product, entry, onUnavailable]);
  useEffect(() => () => { void window.desktop.previewAccountSettings(null).catch(() => {}); }, []);
  return <div className="desktop-account-settings-panel" data-testid="desktop-account-settings-panel" ref={panel} />;
}
