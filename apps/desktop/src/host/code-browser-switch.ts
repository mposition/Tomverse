import { readFileSync } from "node:fs";
import { writeFileAtomic } from "../../../tomverse-cli/src/runtime.js";

/**
 * A switch of the person's, kept as one small file ("enabled" or "disabled"). The browser panel's two switches (the agent's use of the
 * panel: the browser_* tools and sharing a page with Code; and public sites for it) pass `onWhenMissing`: on until the person turns
 * them off (owner decision 2026-12-05). The computer switch passes nothing and stays off until turned on. Whatever the default, the
 * person's "disabled" is kept, and a file that exists but cannot be read, or holds anything but the exact word, means off: only a file
 * that is not there at all takes the default. The panel itself does not depend on either switch.
 */
export function createBrowserAgentSwitch(file: () => string, onWhenMissing: () => boolean = () => false) {
  let enabled = false;
  return {
    load() {
      try { enabled = readFileSync(file(), "utf8") === "enabled"; }
      catch (error) { enabled = (error as NodeJS.ErrnoException).code === "ENOENT" && onWhenMissing(); }
    },
    get enabled() { return enabled; },
    set(value: boolean) {
      writeFileAtomic(file(), value ? "enabled" : "disabled");
      enabled = value;
    },
  };
}

/**
 * Which of the agent's browser tools a run gets. The switch is the person's; a fixture descriptor can still turn the tools on for the
 * tests. The same answer is used for a new task and for one that resumes, and every request is checked again when it arrives.
 */
export function browserToolsFor(input: { switchOn: boolean; fixtureAgent: boolean; fixtureInspection: boolean }) {
  const agent = input.switchOn || input.fixtureAgent;
  return { agent, inspection: agent || input.fixtureInspection };
}

/**
 * Whether the agent may also open public https sites. A second switch of the person (on by default, like the first; a test fixture can
 * turn it on); it means nothing without the browser tools themselves, and every address is checked again when the request arrives.
 */
export function browserWebFor(input: { agent: boolean; switchOn: boolean; fixtureWeb: boolean }) {
  return input.agent && (input.switchOn || input.fixtureWeb);
}
