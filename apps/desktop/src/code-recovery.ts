import { modelsForProviderCli, SMART_ADAPTIVE_MODEL_ID } from "./code-model-catalog";
import type { Model, Snapshot, Task } from "./contract";
import { cliReadOnlyRefused, liveCliChoiceForModel, liveCliNames } from "./provider-cli-exec-contract";

export function isApiRecovery(task: Task) {
  return task.execution?.executionMode === "tomverse_api" && (task.status === "unknown" ||
    (task.status === "failed" && task.transmission.at(-1)?.receipt.status === "refunded"));
}

/** Choose only a concrete model. The renderer and the host derive the same choices from the current account catalog. */
export function recoveryModels(task: Task, state: Snapshot) {
  const failed = task.transmission.at(-1);
  const id = failed?.model ?? failed?.contents?.model;
  const same = state.models.find((m) => m.id !== SMART_ADAPTIVE_MODEL_ID &&
    (m.id === id || (id && m.providerModelId === id && (!failed?.catalogProvider || failed.catalogProvider === m.provider))));
  const models: Model[] = state.models.filter((m) => m.id !== SMART_ADAPTIVE_MODEL_ID && m.id !== same?.id);
  if (state.codeExecutionPreference === "provider_cli" && state.capabilities?.providerCliExec && !state.remote) {
    const mode = task.readOnly ? "read_only" : state.permissions?.mode ?? "ask";
    for (const provider of state.providerCliExec ?? []) {
      if (cliReadOnlyRefused(provider, mode)) continue;
      const cli = modelsForProviderCli(provider, state.models, liveCliNames[provider], provider === "zai" ? undefined : state.providerCliModels?.[provider]);
      models.unshift(...cli.filter((m) => {
        const choice = liveCliChoiceForModel(m.id);
        return choice?.catalogueModelId ? choice.catalogueModelId !== same?.id :
          !!choice?.localModelId && choice.localModelId !== id && choice.localModelId !== same?.providerModelId;
      }));
    }
  }
  return { same, alternatives: models };
}
