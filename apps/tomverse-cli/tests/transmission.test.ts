import assert from "node:assert/strict";
import test from "node:test";
import { requestTransmission } from "../src/transmission";

test("transmission is derived from the sent tool result and does not retain message or file text", () => {
    const body = JSON.stringify({ model: "my-model", messages: [
        { role: "system", content: "prefix\n<project-instructions>\nPrivate project rules" },
        { role: "user", content: "Private user text" },
        { role: "assistant", tool_calls: [{ id: "read", function: { name: "read_file" } }, { id: "search", function: { name: "search_text" } }, { id: "list", function: { name: "list_files" } }] },
        { role: "tool", tool_call_id: "read", content: JSON.stringify({ status: "ok", path: "project-secret.ts", text: "Private source", truncated: true }) },
        { role: "tool", tool_call_id: "search", content: JSON.stringify({ status: "ok", path: "search-result", text: "Private source" }) },
        { role: "tool", tool_call_id: "list", content: JSON.stringify({ status: "ok", files: ["a.ts", "b.ts"], truncated: true }) },
    ] });
    assert.deepEqual(requestTransmission(body, (value) => value.replace("secret", "[redacted]")), {
        model: "my-model", projectInstructions: true, messageCount: 6, toolResultCount: 3, listedPathCount: 2, truncatedListingCount: 1,
        fileReads: [{ path: "project-[redacted].ts", truncated: true }], moreFileReads: 0,
    });
    assert.equal(requestTransmission("{broken", (value) => value), undefined);
});
