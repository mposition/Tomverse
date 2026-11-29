import assert from "node:assert/strict";
import test from "node:test";
import { SMART_ADAPTIVE_MODEL_ID, codePickerModel, codePickerModels, creditFreeModelIds, modelsForProviderCli } from "../src/code-model-catalog";
import { liveCliChoiceForModel, liveCliModelId } from "../src/provider-cli-exec-contract";
import { getModelUsageCredits } from "../../../lib/models";
import { desktopShellCopy } from "../../../locales/desktopShell";

const coder = { id: "catalogue-only-coder", name: "Catalogue Coder", provider: "openai", efforts: ["low", "high"], credits: 7, vision: true,
  reasoning: false, contextWindowTokens: 1_050_000 };

test("the Code picker lists the coding catalogue's own name, credits and capabilities", () => {
  const model = codePickerModel(coder, "{size} context window");
  assert.equal(model.name, "Catalogue Coder");
  assert.equal(model.provider, "openai");
  assert.equal(getModelUsageCredits(model), 7);
  assert.equal(model.bestFor, "1.05M context window");
  assert.equal(model.reasoning, "medium");
  assert.deepEqual(model.inputCapabilities, { image: true, nativePdf: false });
  assert.equal(model.minimumPlan, "Guest");
  assert.equal(model.webSearchOverride, "off");
  assert.equal(codePickerModel({ ...coder, efforts: [], contextWindowTokens: 128_000 }, "{size}").bestFor, "128K");
  assert.equal(codePickerModel({ id: "bare", name: "Bare", provider: "x", efforts: [] }, "{size}").bestFor, "");
});

test("Smart Adaptive is the picker's switch, never a row of the list", () => {
  const smart = { id: SMART_ADAPTIVE_MODEL_ID, name: "Smart Adaptive", provider: "tomverse", efforts: [] };
  assert.deepEqual(codePickerModels([smart, coder], "{size}").map(({ id }) => id), ["catalogue-only-coder"]);
});

test("provider CLI models spend no Tomverse credits, so the picker shows no usage for them", () => {
  const smart = { id: SMART_ADAPTIVE_MODEL_ID, name: "Smart Adaptive", provider: "tomverse", efforts: [] };
  const cli = (["openai", "anthropic", "zai"] as const).map((provider) => ({ id: liveCliModelId(provider), name: provider, provider, efforts: [] }));
  assert.deepEqual(creditFreeModelIds([smart, coder, ...cli]), ["provider-cli:openai", "provider-cli:anthropic", "provider-cli:zai"]);
  assert.deepEqual(creditFreeModelIds([smart, coder]), []);
});

test("every language says how large the context window is", () => {
  for (const [language, copy] of Object.entries(desktopShellCopy)) assert.match(copy.codeModelContext, /\{size\}/, language);
});

test("native CLI discovery adds models while preserving published advanced models and their IDs", () => {
  const astra = { ...coder, id: "gpt-6-astra", name: "GPT 6 Astra", providerModelId: "gpt-6-astra-upstream" };
  const fable = { ...coder, id: "claude-fable-5", name: "Claude Fable 5", provider: "anthropic", providerModelId: "claude-fable-5-upstream" };
  const published = [astra, fable];
  assert.deepEqual(modelsForProviderCli("openai", published, "Codex", [
    { id: astra.providerModelId, name: "Astra", efforts: [] },
    { id: "cli-extra", name: "CLI Extra", efforts: [] },
  ]).map(({ id, name }) => [id, name]), [
    ["provider-cli:openai:gpt-6-astra", "GPT 6 Astra"],
    ["provider-cli:openai:local:cli-extra", "CLI Extra"],
  ]);
  assert.deepEqual(modelsForProviderCli("anthropic", published, "Claude Code", [
    { id: "claude-sonnet", name: "Claude Sonnet", efforts: [] },
  ]).map(({ id, name }) => [id, name]), [
    ["provider-cli:anthropic:claude-fable-5", "Claude Fable 5"],
    ["provider-cli:anthropic:local:claude-sonnet", "Claude Sonnet"],
  ]);
  assert.deepEqual(liveCliChoiceForModel(liveCliModelId("anthropic", "anthropic/claude-fable-5")), {
    provider: "anthropic", catalogueModelId: "anthropic/claude-fable-5",
  });
});
