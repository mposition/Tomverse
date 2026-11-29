import { lstatSync, mkdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";
import { z } from "zod";
import { writeFileAtomic } from "../../../tomverse-cli/src/runtime.js";
import { codeHistoryTitle, sessionId } from "../contract";

const historyDisplay = z.record(sessionId, z.object({
  title: codeHistoryTitle.optional(), pinnedAt: z.number().int().positive().optional(), titleRequested: z.literal(true).optional(),
  shareMayExist: z.literal(true).optional(),
}));
type HistoryDisplay = z.infer<typeof historyDisplay>;

export function readCodeHistoryDisplay(file: string | null): HistoryDisplay {
  if (!file) return {};
  try {
    const info = lstatSync(file);
    if (!info.isFile() || info.size > 4 * 1024 * 1024) return {};
    return historyDisplay.parse(JSON.parse(readFileSync(file, "utf8")));
  } catch { return {}; }
}

export function writeCodeHistoryDisplay(file: string, entries: HistoryDisplay) {
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  writeFileAtomic(file, JSON.stringify(entries));
}
