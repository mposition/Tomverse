import type { ReactNode } from "react";

const PREVIEW_SOURCE_COUNT = 5;

export function CitationListDisclosure<T>({ items, moreLabel, className, summaryClassName, renderList }: {
  items: readonly T[];
  moreLabel: string;
  className?: string;
  summaryClassName?: string;
  renderList: (items: readonly T[], offset: number) => ReactNode;
}) {
  if (items.length === 0) return null;
  const remaining = items.slice(PREVIEW_SOURCE_COUNT);
  return <>
    {renderList(items.slice(0, PREVIEW_SOURCE_COUNT), 0)}
    {remaining.length > 0 && <details className={className}>
      <summary className={summaryClassName}>{moreLabel}</summary>
      {renderList(remaining, PREVIEW_SOURCE_COUNT)}
    </details>}
  </>;
}
