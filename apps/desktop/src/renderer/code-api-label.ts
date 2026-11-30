import type { Language } from "../../../../lib/language";
import { getModel } from "../../../../lib/models";
import { desktopEvidenceCopy } from "../../../../locales/desktopEvidence";
import { desktopTaskListCopy } from "../../../../locales/desktopTaskList";
import type { Model, Task } from "../contract";

export const providerNames: Record<string, string> = { openai: "OpenAI", anthropic: "Anthropic", google: "Google", xai: "xAI", deepseek: "DeepSeek",
  meta: "Meta", mistral: "Mistral", perplexity: "Perplexity", qwen: "Qwen", fal: "fal", bfl: "Black Forest Labs", moonshot: "Moonshot", minimax: "MiniMax" };

export function codeApiLabel(task: Task, models: Model[], language: Language) {
  const record = task.transmission.findLast(({ purpose }) => purpose === "agent");
  const reported = record?.model;
  const id = reported ?? record?.contents?.model ?? task.model;
  const model = id && (models.find((item) => item.id === id || item.providerModelId === id || item.name === id) ?? getModel(id));
  if (!id || id === "smart-adaptive" || (model && model.id === "smart-adaptive") || (!model && !reported && !record?.contents?.model)) {
    return `Tomverse API · ${desktopTaskListCopy(language).unknownModel}`;
  }
  const provider = record?.catalogProvider ?? (model && model.provider);
  const name = (model && model.name) || id;
  const label = reported ? name : desktopEvidenceCopy[language].requestedModel.replace("{model}", () => name);
  return [provider && (providerNames[provider] ?? provider), label, "Tomverse API"].filter(Boolean).join(" · ");
}
