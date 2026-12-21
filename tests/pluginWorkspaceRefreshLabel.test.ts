import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { mcpConnectorCopy } from "../lib/mcpConnectorCopy";

const workspace = readFileSync(new URL("../components/plugins/PluginWorkspace.tsx", import.meta.url), "utf8");

test("the Plugins refresh icon button names what it reloads, as both tooltip and accessible name", () => {
  assert.equal(mcpConnectorCopy.en.refresh, "Refresh plugin list");
  assert.equal(mcpConnectorCopy.ko.refresh, "플러그인 목록 새로고침");
  for (const copy of Object.values(mcpConnectorCopy)) assert.ok(copy.refresh.trim().length > 0);
  const button = workspace.split("\n").find((line) => line.includes("<RefreshCw")) ?? "";
  assert.match(button, /aria-label=\{c\.refresh\} title=\{c\.refresh\}><RefreshCw/);
});
