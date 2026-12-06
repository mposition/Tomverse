import "server-only";
import { jsonSchema, tool, type ToolSet, type ModelMessage } from "ai";
import { estimatePromptTokens } from "@/lib/chatTokenEstimate";
import { estimateStepInputTokens, refusedBeforeSend, stepPromptText } from "@/lib/chatToolLoop";
import { getArtifactToolSupport, type ArtifactToolModel } from "@/lib/generatedArtifactToolPolicy";
import { MCP_LIMITS, MCP_UNTRUSTED_NOTICE, McpConnectorError } from "@/lib/mcpConnectorPolicy";
import { invokeMcpTool } from "@/lib/mcpConnectorExecution";
import { mcpModelSchema, mcpToolName, type McpReadSource } from "@/lib/mcpConnectorSchema";
import { ownMcpConnection, parseMcpGrants } from "@/lib/mcpConnectorStore";
import { mcpServerFor } from "@/lib/mcpCustomServers";
import { githubScopedModelSchema } from "@/lib/mcpConnectorGitHub";

export type McpProgress = "searching" | "reading" | "approval_required" | "no_results" | "reauth_required" | "server_error" | "done";
export const MCP_CHAT_MAX_STEPS = 4;
export async function buildMcpChatTools(input: {
  userId: string; connectionId: string; model: ArtifactToolModel; nativeSearch: boolean;
  signal: AbortSignal; onState?: (state: McpProgress) => void;
}) {
  // The same tick that gives a model the file tools: both are application-defined tools.
  if (getArtifactToolSupport(input.model) !== "verified" || input.nativeSearch) throw new McpConnectorError("model_tools_unavailable");
  const connection = await ownMcpConnection(input.userId, input.connectionId);
  const server = await mcpServerFor(input.userId, connection.serverId);
  const grants = parseMcpGrants(connection.grants);
  if (!grants.length) throw new McpConnectorError("no_tools_selected");
  const controller = new AbortController();
  let serial: Promise<unknown> = Promise.resolve();
  let startedAt: number | null = null, calls = 0, returnedBytes = 0;
  const sources = new Map<string, McpReadSource>();
  const tools: ToolSet = {};
  for (const grant of grants) {
    tools[mcpToolName(connection.id, grant.name)] = tool({
      description: `User-selected connector tool ${JSON.stringify(grant.name)}. ${grant.mode === "read" ? "Read access." : "Propose an action for exact human approval; this does not execute it."} ${server.githubRepository && grant.name === "search_issues" ? "Use plain search terms without qualifiers, parentheses, quotes or boolean operators; the repository is fixed by the host." : ""} ${MCP_UNTRUSTED_NOTICE}`,
      inputSchema: jsonSchema<Record<string, unknown>>(githubScopedModelSchema(server, grant.name, mcpModelSchema(grant.inputSchema))),
      execute: args => {
        const run = async () => {
        startedAt ??= Date.now();
        if (++calls > MCP_LIMITS.calls || Date.now() - startedAt > MCP_LIMITS.turnMs || returnedBytes >= MCP_LIMITS.turnCharacters) return { status: "limit_reached", notice: MCP_UNTRUSTED_NOTICE };
        const signal = AbortSignal.any([input.signal, controller.signal, AbortSignal.timeout(Math.max(1, MCP_LIMITS.turnMs - (Date.now() - startedAt)))]);
        input.onState?.(/search|list|find/.test(grant.name) ? "searching" : "reading");
        try {
          const result = await invokeMcpTool({ userId: input.userId, connectionId: connection.id, version: connection.version, name: grant.name, args, signal });
          const bytes = Buffer.byteLength(JSON.stringify(result));
          if (returnedBytes + bytes > MCP_LIMITS.turnCharacters) return { status: "limit_reached", notice: MCP_UNTRUSTED_NOTICE };
          returnedBytes += bytes;
          for (const source of result.sources) sources.set(source.url, source);
          input.onState?.(result.status === "approval_required" ? "approval_required" : result.status === "no_results" ? "no_results" : "done");
          return result;
        } catch (error) {
          const code = error instanceof McpConnectorError ? error.code : "server_error";
          input.onState?.(code === "reauth_required" ? "reauth_required" : "server_error");
          return { status: code, content: "The connector could not complete this call. Do not invent an answer or citation.", notice: MCP_UNTRUSTED_NOTICE };
        }
        };
        const result = serial.then(run, run);
        serial = result.catch(() => {});
        return result;
      },
    });
  }
  const definitionTokens = estimatePromptTokens(JSON.stringify(tools) + MCP_UNTRUSTED_NOTICE);
  let outputCeiling = 0, inputCeiling = 0, cumulativeInput = 0, instructions = "";
  return {
    tools, definitionTokens,
    // A byte bound is also a conservative token bound for returned tool data.
    resultInputAllowance: MCP_LIMITS.turnCharacters,
    sources: () => [...sources.values()],
    cancel: () => controller.abort(),
    /** Input every model call already sent, the one in flight included. */
    observedInputTokens: () => cumulativeInput,
    setBudget: (input: { inputTokens: number; outputTokens: number; instructions: string }) => {
      inputCeiling = input.inputTokens; outputCeiling = input.outputTokens; instructions = input.instructions;
    },
    prepareStep: ({ messages, steps }: { messages: ModelMessage[]; steps: Array<{ usage: { inputTokens?: number; outputTokens?: number } }> }) => {
      input.signal.throwIfAborted(); controller.signal.throwIfAborted();
      if (steps.length >= MCP_CHAT_MAX_STEPS) throw refusedBeforeSend(new McpConnectorError("model_step_limit"), steps);
      // Attachment bytes are not prompt text (lib/chatToolLoop.ts stepPromptText).
      if (Buffer.byteLength(stepPromptText(messages).text) > 256_000) throw refusedBeforeSend(new McpConnectorError("model_input_limit"), steps);
      // Counted as sent only once the call passes both limits below: a call
      // refused here is never sent (review r-20261118-122423-d82874).
      const nextInput = Math.max(cumulativeInput, steps.reduce((sum, step) => sum + (step.usage.inputTokens || 0), 0)) +
        estimateStepInputTokens(messages, instructions) + definitionTokens;
      if (nextInput > inputCeiling) throw refusedBeforeSend(new McpConnectorError("model_input_budget"), steps);
      // A step whose output the provider did not report is taken to have spent
      // the budget: counting it as zero would reopen the whole output cap on
      // every later step (review r-20261118-113741-eaa398).
      const used = steps.some((step) => !Number.isSafeInteger(step.usage.outputTokens))
        ? outputCeiling
        : steps.reduce((sum, step) => sum + step.usage.outputTokens!, 0);
      if (used >= outputCeiling) throw refusedBeforeSend(new McpConnectorError("model_output_limit"), steps);
      cumulativeInput = nextInput;
      return { maxOutputTokens: outputCeiling - used, ...(steps.length === MCP_CHAT_MAX_STEPS - 1 ? { toolChoice: "none" as const } : {}) };
    },
  };
}
