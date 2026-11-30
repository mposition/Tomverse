import assert from "node:assert/strict";
import test from "node:test";
import { withAirwallexDisplayNames } from "@/lib/mcpAirwallexProfile";
import { MCP_PROVIDER_PRESETS } from "@/lib/mcpProviderPresets";

test("Airwallex profile labels reflect each published environment without changing the stored server identity", () => {
  const servers = MCP_PROVIDER_PRESETS.filter(preset => preset.providerId === "airwallex")
    .map(({ id, name, url, auth }) => ({ id, name, origin: new URL(url).origin, auth }));
  const display = withAirwallexDisplayNames(servers, "ko");
  assert.deepEqual(display.map(({ id, name }) => [id, name]), [
    ["airwallex", "Airwallex · 테스트 환경"],
    ["airwallex-2", "Airwallex · 운영 환경"],
  ]);
  assert.deepEqual(display.map(({ id, origin, auth }) => ({ id, origin, auth })),
    servers.map(({ id, origin, auth }) => ({ id, origin, auth })));
  assert.equal(servers[0].name, "Airwallex");
});

test("overridden origins and user-entered servers keep their own labels", () => {
  const servers = [
    { id: "airwallex", name: "Operator profile", origin: "https://mcp.airwallex.com.example.org" },
    { id: "custom-airwallex", name: "My Airwallex", origin: "https://mcp.airwallex.com", custom: true },
    { id: "other", name: "Other provider", origin: "https://mcp.sandbox.airwallex.com" },
  ];
  assert.deepEqual(withAirwallexDisplayNames(servers, "ko"), servers);
});
