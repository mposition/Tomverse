import Link from "next/link";
import { sanitizeWebSearchCitations, type WebSearchCitation } from "@/lib/webSearchCitations";
import { CitationListDisclosure } from "./CitationListDisclosure";

/** Set by the save_memory tool when this answer saved something to memory (lib/chatMemoryTool.ts). */
const MEMORY_SAVED_PROVIDER = "memory_saved";

export function SearchCitationList({
  citations: allCitations,
  label,
  moreLabel,
  memorySaved,
}: {
  citations: WebSearchCitation[];
  label: string;
  moreLabel: string;
  /** The localized note and link text for an answer that saved a memory. */
  memorySaved?: { note: string; manage: string };
}) {
  const saved = memorySaved && allCitations.some((citation) => citation.sourceProvider === MEMORY_SAVED_PROVIDER);
  // The saved-memory entry is a note with a link to the memory screen, not a source of the answer.
  // Stored answers can still carry two spellings of one source (www, a trailing slash, utm parameters); list it once.
  const citations = sanitizeWebSearchCitations(saved ? allCitations.filter((citation) => citation.sourceProvider !== MEMORY_SAVED_PROVIDER) : allCitations);
  if (citations.length === 0 && !saved) return null;
  return (
    <>
      {saved && memorySaved && (
        <p
          data-testid="memory-saved-note"
          className="mt-3 flex flex-wrap items-baseline gap-x-2 text-xs leading-5 text-zinc-500 dark:text-zinc-400"
        >
          <span>{memorySaved.note}</span>
          <Link
            href="/settings/memory"
            data-testid="memory-saved-manage-link"
            className="font-semibold text-blue-600 underline underline-offset-2 dark:text-blue-400"
          >
            {memorySaved.manage}
          </Link>
        </p>
      )}
      {citations.length > 0 && <SourceList citations={citations} label={label} moreLabel={moreLabel} />}
    </>
  );
}

function SourceList({ citations, label, moreLabel }: { citations: WebSearchCitation[]; label: string; moreLabel: string }) {
  return (
    <div
      data-testid="search-citation-list"
      className="mt-3 border-t border-zinc-200 pt-2 dark:border-zinc-700/60"
    >
      <p className="mb-1.5 text-sm font-semibold text-zinc-600 dark:text-zinc-400">
        {label}
      </p>
      <CitationListDisclosure items={citations} moreLabel={moreLabel} className="mt-2"
        summaryClassName="w-fit max-w-full cursor-pointer rounded py-1 text-sm leading-6 font-semibold text-blue-600 dark:text-blue-400"
        renderList={(items, offset) => <CitationRows items={items} extra={offset > 0} />} />
    </div>
  );
}

function CitationRows({ items, extra }: { items: readonly WebSearchCitation[]; extra: boolean }) {
  return <ul className={extra ? "mt-2 space-y-2" : "space-y-2"}>
    {items.map((citation, citationIndex) => (
      <li
        key={`${citation.url}-${citationIndex}`}
        data-testid="search-citation-item"
        data-reference-number={citation.referenceNumber ?? ""}
        className="flex items-baseline gap-1.5"
      >
        {/* Providers without explicit reference numbers render no number. */}
        {citation.referenceNumber !== undefined && (
          <span className="shrink-0 text-sm font-semibold tabular-nums text-zinc-600 dark:text-zinc-400">
            [{citation.referenceNumber}]
          </span>
        )}
        <a
          href={citation.url}
          target="_blank"
          rel="noopener noreferrer"
          title={citation.url}
          className="min-w-0 [overflow-wrap:anywhere] py-0.5 text-sm leading-6 font-medium text-blue-600 underline underline-offset-2 dark:text-blue-400"
        >
          {citation.title || citation.url}
        </a>
      </li>
    ))}
  </ul>;
}
