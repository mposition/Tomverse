import { useState } from "react";
import { Download, File } from "lucide-react";
import { formatArtifactSize, sanitizeArtifactFilename, type ChatStreamArtifact } from "../../../../lib/generatedArtifactCore";
import { saveArtifactInput } from "../chat-contract";

function GeneratedFile({ artifact }: { artifact: ChatStreamArtifact }) {
  const [status, setStatus] = useState<"idle" | "saving" | "saved" | "failed">("idle");
  const filename = sanitizeArtifactFilename(artifact.filename, artifact.format);
  const file = saveArtifactInput.safeParse({
    id: artifact.id, format: artifact.format, filename: artifact.filename, byteSize: artifact.byteSize,
  });
  const ready = artifact.status === "ready" && file.success;
  return <li className="generated-file">
    <File size={16} aria-hidden="true" />
    <div className="generated-file-name"><span title={filename}>{filename}</span>
      <small>{ready ? formatArtifactSize(artifact.byteSize) : "File unavailable"}</small>
    </div>
    {ready && <button type="button" className="soft" disabled={status === "saving"}
      aria-label={`Save ${filename}`} onClick={async () => {
        setStatus("saving");
        try {
          setStatus(await window.desktop.saveArtifact(file.data) ? "saved" : "idle");
        } catch {
          setStatus("failed");
        }
      }}><Download size={15} /> {status === "saving" ? "Saving…" : "Save"}</button>}
    {status === "saved" && <small role="status">File saved.</small>}
    {status === "failed" && <small role="status">The file could not be saved.</small>}
  </li>;
}

export function GeneratedFiles({ artifacts }: { artifacts: ChatStreamArtifact[] }) {
  if (!artifacts.length) return null;
  return <ul className="generated-files" aria-label="Generated files">
    {artifacts.map((artifact) => <GeneratedFile key={artifact.id} artifact={artifact} />)}
  </ul>;
}
