import { Buffer } from "node:buffer";
import {
  CODE_TASK_SHARE_BYTES, CODE_TASK_SHARE_DIFF_LENGTH, CODE_TASK_SHARE_IMAGE_LENGTH, codeTaskShareSnapshot,
  type CodeTaskShareSnapshot,
} from "../../../../lib/codeTaskShareContract";
import { CODE_GITHUB_PROMPT_CONTEXT } from "../../../../lib/codeTaskTitleContract";
import { AMUX_DELEGATION_CONTEXT } from "../../../../lib/desktopAmuxDelegation";
import { SHARE_SNAPSHOT_VERSION } from "../../../../lib/shareSnapshot";
import type { Task } from "../contract";
import { CODE_ATTACHMENT_FOLDER } from "./code-attachments";

type ShareSources = {
  clean(text: string): string;
  image(path: string): Promise<{ mimeType: string; bytes: Uint8Array } | null>;
  diff(id: string): Promise<string | null>;
};

export async function snapshotCodeTask(task: Task, title: string, sources: ShareSources, now = new Date()) {
  const stamp = task.id?.match(/^s-(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})-/);
  const createdAt = stamp ? `${stamp[1]}-${stamp[2]}-${stamp[3]}T${stamp[4]}:${stamp[5]}:${stamp[6]}.000Z` : now.toISOString();
  const hasPerAnswerSource = task.liveCli && task.entries.some((row) => row.role === "assistant" && row.source);
  const captured: CodeTaskShareSnapshot = {
    version: SHARE_SNAPSHOT_VERSION, title: sources.clean(title), conversationCreatedAt: createdAt,
    sharedAt: now.toISOString(),
    messages: task.entries.flatMap((entry, index) => {
      if (entry.role !== "user" && entry.role !== "assistant") return [];
      const text = entry.role === "user" ? entry.text.split("\n\n" + CODE_GITHUB_PROMPT_CONTEXT, 1)[0]
        .split("\n\n" + AMUX_DELEGATION_CONTEXT, 1)[0] : entry.text;
      const model = entry.source ? entry.source.model : hasPerAnswerSource ? undefined : task.liveCliModel ?? task.model;
      return [{ id: String(index), role: entry.role, content: sources.clean(text), createdAt,
        modelId: entry.role === "assistant" && model ? sources.clean(model).slice(0, 100) : null }];
    }),
    diffs: [],
  };
  let bytes = Buffer.byteLength(JSON.stringify(captured));
  const maxBytes = CODE_TASK_SHARE_BYTES - 4096;
  if (bytes > maxBytes || !codeTaskShareSnapshot.safeParse(captured).success) return null;
  const reserved = new Set<string>();
  for (const message of captured.messages) {
    if (reserved.size >= 8) break;
    const entry = task.entries[Number(message.id)];
    if (entry?.role !== "user") continue;
    const images: string[] = [];
    for (const reference of entry.references ?? []) {
      if (reserved.size >= 8) break;
      const path = reference.path;
      if (reference.kind !== "file" || path.split("/").length !== 2 ||
          !path.startsWith(CODE_ATTACHMENT_FOLDER + "/") || reserved.has(path)) continue;
      reserved.add(path);
      const image = await sources.image(path);
      if (!image || image.bytes.byteLength > CODE_TASK_SHARE_IMAGE_LENGTH * 3 / 4) continue;
      const data = `data:${image.mimeType};base64,${Buffer.from(image.bytes).toString("base64")}`;
      if (data.length > CODE_TASK_SHARE_IMAGE_LENGTH || bytes + data.length + 32 > maxBytes) continue;
      bytes += data.length + 32;
      images.push(data);
    }
    if (images.length) message.images = images;
  }
  for (const change of task.changes.slice(0, 30)) {
    const result = await sources.diff(change.id);
    if (!result) continue;
    const diff = sources.clean(result);
    const size = Buffer.byteLength(JSON.stringify(diff)) + 1;
    if (!diff || diff.length > CODE_TASK_SHARE_DIFF_LENGTH || bytes + size > maxBytes) continue;
    bytes += size;
    captured.diffs.push(diff);
  }
  return codeTaskShareSnapshot.parse(captured);
}
