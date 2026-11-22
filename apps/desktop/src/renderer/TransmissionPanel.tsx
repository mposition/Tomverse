import type { Transmission } from "../contract";

export function TransmissionPanel({ records }: { records: Transmission[] }) {
  let settled = 0;
  let held = 0;
  let unknown = 0;
  for (const { receipt } of records) {
    if (receipt.status === "held") held += receipt.credits;
    else if (receipt.status === "unknown") unknown++;
    else settled += receipt.credits;
  }
  return <details><summary>API requests · {records.length}</summary>
    <p>Via Tomverse Code API</p>
    <p>{settled} credits charged · {held} credits held · {unknown} receipts unconfirmed</p>
    <ul>{records.map((record) => <li key={record.seq}>
      Request {record.seq} · {record.purpose === "compact" ? "Context compaction" : "Code turn"} · {record.state}
      {record.contents?.model && ` · requested ${record.contents.model}`}
      {record.model && ` · reported ${record.model}`}
      {record.catalogProvider && ` · catalog provider ${record.catalogProvider}`}
      {record.contents?.effort && ` · sent effort ${record.contents.effort}`}
      {record.appliedEffort && ` · applied effort ${record.appliedEffort}`}
      {record.httpStatus !== undefined && ` · HTTP ${record.httpStatus}`}
      {record.receipt.status === "unknown" ? " · receipt unconfirmed" : ` · ${record.receipt.status} (${record.receipt.credits} credits)`}
      {record.receiptNotFound && " · no matching receipt found"}
      {record.contents && <ul>
        <li>Request payload · {record.contents.messageCount} messages · {record.contents.toolResultCount} tool results</li>
        {record.contents.commandOutput && <li>Command output · {record.contents.commandOutput.results} results
          {record.contents.commandOutput.truncated > 0 && ` · ${record.contents.commandOutput.truncated} truncated`}</li>}
        {record.contents.projectInstructions && <li>Included project instructions{record.contents.projectInstructionsTruncated && " · truncated"}</li>}
        {(record.contents.listedPathCount ?? 0) > 0 && <li>Name-only listings · {record.contents.listedPathCount} paths</li>}
        {(record.contents.truncatedListingCount ?? 0) > 0 && <li>Truncated listings · {record.contents.truncatedListingCount}</li>}
        {record.contents.fileReads.map((file, index) => <li key={index}>File read · {file.path}{file.truncated ? " · truncated" : ""}</li>)}
        {record.contents.moreFileReads > 0 && <li>+{record.contents.moreFileReads} more file reads</li>}
      </ul>}
    </li>)}</ul>
  </details>;
}
