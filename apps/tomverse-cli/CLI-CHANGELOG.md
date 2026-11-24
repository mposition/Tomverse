# Tomverse CLI runtime changes

## Desktop host integration

- The optional Desktop host adapter can list and call reviewed read-only MCP tools for a selected Ask task. Calls are versioned against the approved tool list and cancelled when the task stops. Terminal CLI and VS Code hosts without the adapter advertise neither tool. Desktop does not resume or save a task with a connected plugin.

- The headless runner accepts an optional browser snapshot callback. The Desktop loopback fixture can supply a user-shared tab. Hosts without a callback advertise no browser tool, and the runtime keeps its existing approval rules.

- A Desktop development fixture can pin a scoped file-edit permission profile in the current task journal. Older journals retain the manual profile, and terminal CLI and VS Code hosts continue using their own approval callbacks.

- Desktop can pause a task at a clarification saved by the public plan tool and continue in the same journal after the user answers. The answer reuses the pinned model, effort, and remaining task limits. The optional journal field preserves older records.

- Desktop can queue a follow-up on the current task. The runtime checkpoints the instruction and includes it after preceding tool results at the next model request, within the existing task limits. It preserves earlier plan evidence and requires fresh evidence for revised work.
- Desktop can continue a confirmed stopped Agent task through the existing `Runner.loop()` with its saved limits, effort and pinned model. The loop marks the current journal task as running and clears its previous end time before continuing.
- The Desktop host can enable the public `update_task_plan` tool in the existing request loop. Optional per-task journal metadata saves ordered items and tool evidence, with the execution model taken from the existing generation record. Older journals and hosts without this tool remain supported.

- The headless runtime exports the existing `renderChange` formatter for the Desktop's explicit recorded-diff viewer.
- The Desktop host opts into request transmission metadata: message and tool counts, presence of project instructions, and bounded redacted file paths from actual file-read payloads. Optional generation metadata preserves compatibility with previous journal records. The terminal CLI, VS Code host, and existing runtime events keep their current contracts. Electron is a Desktop workspace dependency.
- Desktop and VS Code share the existing unconfirmed process-tree check to preserve the meaning of a recorded exit.
- Regression evidence: Desktop diff tests, Electron test with the fake HTTP gateway, and CLI test and pack checks.
