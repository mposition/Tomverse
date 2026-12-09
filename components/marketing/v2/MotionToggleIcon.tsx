// Drawn rather than typed: the "❚❚" glyph falls back to a font that renders it as one square,
// which reads as "stop". Two bars while running, a triangle once paused.
export function MotionToggleIcon({ paused }: { paused: boolean }) {
  return (
    <svg className="icon" aria-hidden="true" focusable="false" width="10" height="12" viewBox="0 0 10 12" fill="currentColor"
      data-icon={paused ? "play" : "pause"}>
      {paused ? <path d="M1 0.5v11l8.5-5.5z" /> : <><rect x="1" y="0.5" width="3" height="11" rx="0.5" /><rect x="6" y="0.5" width="3" height="11" rx="0.5" /></>}
    </svg>
  );
}
