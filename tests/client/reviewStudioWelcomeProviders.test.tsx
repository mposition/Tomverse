import assert from "node:assert/strict";
import test from "node:test";
import { ReviewStudioWelcome } from "@/components/chat/ReviewStudioChrome";
import { renderWithLanguage } from "../support/renderWithLanguage";

const illustrated = (html: string) =>
  [...html.matchAll(/data-provider="([^"]+)"/g)].map(match => match[1]);

test("the welcome illustration shows the providers taking part in the review", () => {
  const html = renderWithLanguage(<ReviewStudioWelcome providers={["openai", "anthropic", "xai"]} onSeed={() => {}} />);
  assert.deepEqual(illustrated(html), ["openai", "anthropic", "xai"]);
});

test("the welcome illustration shows at most three cards", () => {
  const html = renderWithLanguage(<ReviewStudioWelcome providers={["openai", "anthropic", "google", "xai"]} onSeed={() => {}} />);
  assert.deepEqual(illustrated(html), ["openai", "anthropic", "google"]);
});

test("the welcome illustration falls back to a default trio without a selection", () => {
  const html = renderWithLanguage(<ReviewStudioWelcome onSeed={() => {}} />);
  assert.deepEqual(illustrated(html), ["openai", "anthropic", "google"]);
});
