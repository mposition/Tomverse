import type { Language } from "../../../../lib/language";
import { desktopEvidenceCopy } from "../../../../locales/desktopEvidence";
import { desktopShellCopy } from "../../../../locales/desktopShell";
import type { Transmission } from "../contract";
import { formatEvidence } from "./evidence-copy";

export function TransmissionPanel({ records, language }: { records: Transmission[]; language: Language }) {
  const copy = desktopEvidenceCopy[language];
  const shell = desktopShellCopy[language];
  const states: Record<string, string> = {
    intent: copy.intent, headers: copy.headers, complete: copy.complete, interrupted: copy.interrupted, failed: shell.failed,
  };
  const efforts = { default: shell.defaultEffort, low: shell.lowEffort, high: shell.highEffort };
  const labelEffort = (effort: keyof typeof efforts) => language === "en" ? effort : efforts[effort];
  let settled = 0;
  let held = 0;
  let unknown = 0;
  for (const { receipt } of records) {
    if (receipt.status === "held") held += receipt.credits;
    else if (receipt.status === "unknown") unknown++;
    else settled += receipt.credits;
  }
  return <details><summary>{formatEvidence(copy.apiRequests, language, { count: records.length })}</summary>
    <p>{copy.viaApi}</p>
    <p>{formatEvidence(copy.creditSummary, language, { settled, held, unknown })}</p>
    <ul>{records.map((record) => <li key={record.seq}>
      {formatEvidence(copy.request, language, { count: record.seq })} · {record.purpose === "compact" ? copy.compact : copy.codeTurn}
      {` · ${Object.hasOwn(states, record.state) ? states[record.state] : record.state}`}
      {record.contents?.model && ` · ${formatEvidence(copy.requestedModel, language, { model: record.contents.model })}`}
      {record.model && ` · ${formatEvidence(copy.reportedModel, language, { model: record.model })}`}
      {record.catalogProvider && ` · ${formatEvidence(copy.catalogProvider, language, { provider: record.catalogProvider })}`}
      {record.contents?.effort && ` · ${formatEvidence(copy.sentEffort, language, { effort: labelEffort(record.contents.effort) })}`}
      {record.appliedEffort && ` · ${formatEvidence(copy.appliedEffort, language, { effort: labelEffort(record.appliedEffort) })}`}
      {record.httpStatus !== undefined && ` · HTTP ${record.httpStatus}`}
      {record.receipt.status === "unknown" ? ` · ${copy.receiptUnconfirmed}`
        : ` · ${copy[record.receipt.status]} (${formatEvidence(copy.credits, language, { credits: record.receipt.credits })})`}
      {record.receiptNotFound && ` · ${copy.receiptNotFound}`}
      {record.contents && <ul>
        <li>{formatEvidence(copy.payload, language, { messages: record.contents.messageCount, results: record.contents.toolResultCount })}</li>
        {record.contents.commandOutput && <li>{formatEvidence(copy.outputs, language, { count: record.contents.commandOutput.results })}
          {record.contents.commandOutput.truncated > 0 && ` · ${formatEvidence(copy.truncatedCount, language, { count: record.contents.commandOutput.truncated })}`}</li>}
        {record.contents.projectInstructions && <li>{copy.projectInstructions}{record.contents.projectInstructionsTruncated && ` · ${copy.truncated}`}</li>}
        {!!record.contents.listedPathCount && <li>{formatEvidence(copy.listings, language, { count: record.contents.listedPathCount })}</li>}
        {!!record.contents.truncatedListingCount && <li>{formatEvidence(copy.truncatedListings, language, { count: record.contents.truncatedListingCount })}</li>}
        {record.contents.fileReads.map((file, index) => <li key={index}>{formatEvidence(copy.fileRead, language, { path: file.path })}
          {file.truncated && ` · ${copy.truncated}`}</li>)}
        {record.contents.moreFileReads > 0 && <li>{formatEvidence(copy.moreFileReads, language, { count: record.contents.moreFileReads })}</li>}
      </ul>}
    </li>)}</ul>
  </details>;
}
