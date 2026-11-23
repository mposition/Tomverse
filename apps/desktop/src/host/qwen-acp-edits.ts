import { dirname, isAbsolute } from "node:path";
import { z } from "zod";
import { same, type Workspace } from "../../../tomverse-cli/src/workspace.js";
import type { NativePatchTool } from "./native-patches";

export const acpRpcId = z.union([z.string().max(160), z.int().nonnegative()]);
type RpcId = z.infer<typeof acpRpcId>;
const path = z.string().min(1).max(4096).refine(isAbsolute);
const text = z.string().max(128 * 1024);
const permission = z.object({
  options: z.array(z.object({ optionId: z.string().min(1).max(160),
    kind: z.enum(["allow_once", "allow_always", "reject_once", "reject_always"]) })).max(8),
  toolCall: z.object({ toolCallId: z.string().regex(/^[\w.:-]{1,160}$/), status: z.literal("pending"), kind: z.literal("edit"),
    rawInput: z.object({ file_path: path, content: text }),
    content: z.tuple([z.object({ type: z.literal("diff"), path, oldText: text, newText: text })]),
    _meta: z.object({ toolName: z.literal("write_file") }),
  }),
});
const writeRequest = z.object({ path, content: text, _meta: z.object({
  bom: z.literal(false).optional(),
  "qwen-code/tool-write-origin": z.object({ version: z.literal(1), source: z.literal("write_file") }),
}) });
type Reply = (id: RpcId, result: object) => void;

export function qwenAcpEdits(workspace: Workspace, patchTool: NativePatchTool | undefined, signal: AbortSignal,
  reply: Reply, refuse: (id: RpcId) => void, knownWrite: (callId: string) => boolean) {
  let waiting: { path: string; content: string; resolve: (id: RpcId | undefined) => void } | undefined;
  let job: Promise<void> | undefined;
  const written = new Set<string>();
  const requested = new Set<string>();
  return {
    permission(requestId: RpcId, params: unknown) {
      const parsed = permission.safeParse(params);
      const cancelled = { outcome: { outcome: "cancelled" } };
      if (!parsed.success || !patchTool || job || signal.aborted) {
        reply(requestId, cancelled);
        return;
      }
      const { options, toolCall: { toolCallId, rawInput, content: [diff] } } = parsed.data;
      const allow = options.filter(({ kind }) => kind === "allow_once");
      const reject = options.filter(({ kind }) => kind === "reject_once");
      const deny = () => reply(requestId, signal.aborted || reject.length !== 1 ? cancelled :
        { outcome: { outcome: "selected", optionId: reject[0]!.optionId } });
      if (allow.length !== 1 || !knownWrite(toolCallId) || requested.has(toolCallId) || rawInput.content !== diff.newText ||
          !same(rawInput.file_path, diff.path) || new Set(options.map(({ optionId }) => optionId)).size !== options.length) {
        deny();
        return;
      }
      requested.add(toolCallId);
      let relative: string;
      let exists: boolean;
      try {
        const target = workspace.resolve(diff.path, "write");
        if (!workspace.resolve(dirname(target.absolute), "write").exists || (target.exists && !diff.oldText) ||
            (!target.exists && diff.oldText) || diff.oldText === diff.newText) throw new Error("Unsupported edit.");
        ({ relative, exists } = target);
      } catch {
        deny();
        return;
      }
      const edit = exists ? { path: relative, action: "update", replacements: [{ old: diff.oldText, new: diff.newText }] } :
        { path: relative, action: "create", content: diff.newText };
      let allowed = false;
      let writeId: RpcId | undefined;
      const cancel = () => waiting?.resolve(undefined);
      job = patchTool.invoke(toolCallId, { edits: [edit] }, signal, async ({ patch }, patchSignal) => {
        if (patchSignal.aborted || patch?.length !== 1 || patch[0]?.afterText !== diff.newText ||
            (patch[0]?.beforeText ?? "") !== diff.oldText) return false;
        writeId = await new Promise<RpcId | undefined>((resolve) => {
          waiting = { path: diff.path, content: diff.newText, resolve };
          signal.addEventListener("abort", cancel, { once: true });
          allowed = true;
          // The ACP action still needs the matching delegated write request before any bytes reach disk.
          reply(requestId, { outcome: { outcome: "selected", optionId: allow[0]!.optionId } });
        });
        return writeId !== undefined;
      }).then(({ success }) => {
        if (!allowed) deny();
        if (writeId === undefined) return;
        if (success) {
          written.add(toolCallId);
          reply(writeId, {});
        } else refuse(writeId);
      }).catch(() => {
        if (!allowed) deny();
        if (writeId !== undefined) refuse(writeId);
      }).finally(() => {
        signal.removeEventListener("abort", cancel);
        waiting = undefined;
        job = undefined;
      });
    },
    write(requestId: RpcId, params: unknown) {
      const parsed = writeRequest.safeParse(params);
      if (!waiting || !parsed.success || signal.aborted || !same(waiting.path, parsed.data.path) || waiting.content !== parsed.data.content) {
        refuse(requestId);
        waiting?.resolve(undefined);
      } else waiting.resolve(requestId);
      waiting = undefined;
    },
    written: (callId: string) => written.has(callId),
    pending: () => !!job,
    async close() {
      waiting?.resolve(undefined);
      await job;
    },
  };
}
