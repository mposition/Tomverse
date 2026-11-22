import type { Transmission } from "../contract";

export function TransmissionPanel({ records }: { records: Transmission[] }) {
  return <details><summary>API requests · {records.length}</summary>
    <p>Tomverse Code API</p>
    <ul>{records.map((record) => <li key={record.seq}>
      Request {record.seq} · {record.purpose === "compact" ? "Context compaction" : "Code turn"} · {record.state}
      {record.contents?.model && ` · requested ${record.contents.model}`}
      {record.model && ` · reported ${record.model}`}
      {record.httpStatus !== undefined && ` · HTTP ${record.httpStatus}`}
      {record.receipt && ` · ${record.receipt}`}
      {record.contents && <ul>
        <li>Request payload · {record.contents.messageCount} messages · {record.contents.toolResultCount} tool results</li>
        {record.contents.projectInstructions && <li>Included project instructions{record.contents.projectInstructionsTruncated && " · truncated"}</li>}
        {(record.contents.listedPathCount ?? 0) > 0 && <li>Name-only listings · {record.contents.listedPathCount} paths</li>}
        {(record.contents.truncatedListingCount ?? 0) > 0 && <li>Truncated listings · {record.contents.truncatedListingCount}</li>}
        {record.contents.fileReads.map((file, index) => <li key={index}>File read · {file.path}{file.truncated ? " · truncated" : ""}</li>)}
        {record.contents.moreFileReads > 0 && <li>+{record.contents.moreFileReads} more file reads</li>}
      </ul>}
    </li>)}</ul>
  </details>;
}
