import assert from "node:assert/strict";
import test from "node:test";
import { browserLabel, CONTEXT_LINK_LIFETIME_MS, contextLinkToken, contextMenuLink, createContextLinks } from "../src/context-menu-contract";
import { chapterTitle, CODE_CHAPTERS_PREFERENCE, quoteAsContext, readCodeChapters, toggleCodeChapter } from "../src/renderer/code-messages";
import { desktopContextMenuCopy } from "../../../locales/desktopContextMenu";
import { SUPPORTED_LANGUAGES } from "../../../lib/language";

test("Only an http or https web address can go to the system browser", () => {
  assert.equal(contextMenuLink("https://example.com/a?b=1#c"), "https://example.com/a?b=1#c");
  assert.equal(contextMenuLink("http://localhost:3000"), "http://localhost:3000/");
  for (const refused of ["", "javascript:alert(1)", "file:///C:/Windows/win.ini", "data:text/html,<p>", "mailto:a@example.com",
    "ms-settings:privacy", "vscode://file/x", "not a url", "https://example.com/" + "a".repeat(2048)]) {
    assert.equal(contextMenuLink(refused), null, refused.slice(0, 40));
  }
});

test("A recorded link opens once, by its own token, while it is fresh", () => {
  let now = 1_000;
  const links = createContextLinks(() => now);
  const token = links.record("https://example.com/");
  assert.ok(contextLinkToken.safeParse(token).success);
  assert.equal(links.take(crypto.randomUUID()), null, "another token opens nothing");
  assert.equal(links.take(token), "https://example.com/");
  assert.equal(links.take(token), null, "a second use opens nothing");

  const older = links.record("https://one.example/");
  const newer = links.record("https://two.example/");
  assert.equal(links.take(older), null, "a newer right-click replaces the older link");
  assert.equal(links.take(newer), "https://two.example/");

  const stale = links.record("https://example.com/");
  now += CONTEXT_LINK_LIFETIME_MS + 1;
  assert.equal(links.take(stale), null, "an expired token opens nothing");
});

test("The default browser's name is tidied for the menu, and Desktop itself is never named", () => {
  assert.equal(browserLabel("Google Chrome"), "Google Chrome");
  assert.equal(browserLabel("firefox.desktop"), "firefox");
  assert.equal(browserLabel("Electron"), null);
  assert.equal(browserLabel("Tomverse"), null);
  assert.equal(browserLabel(""), null);
  assert.equal(browserLabel(undefined), null);
  assert.equal(browserLabel("Edge\u0007"), "Edge");
});

function memoryStorage() {
  const values = new Map<string, string>();
  return { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => void values.set(key, value), values };
}

test("Chapters are pinned and unpinned per task, kept in conversation order", () => {
  const storage = memoryStorage();
  assert.equal(toggleCodeChapter("task-a", 4, "## Second step\nmore", storage), true);
  assert.equal(toggleCodeChapter("task-a", 1, "First request", storage), true);
  assert.equal(toggleCodeChapter("task-b", 0, "Other task", storage), true);
  assert.deepEqual(readCodeChapters(storage)["task-a"], [{ index: 1, title: "First request" }, { index: 4, title: "Second step" }]);
  assert.equal(toggleCodeChapter("task-a", 4, "", storage), false);
  assert.deepEqual(readCodeChapters(storage)["task-a"], [{ index: 1, title: "First request" }]);
  toggleCodeChapter("task-a", 1, "", storage);
  assert.equal(readCodeChapters(storage)["task-a"], undefined, "a task with no chapter leaves the record");
  assert.ok(readCodeChapters(storage)["task-b"]);
});

test("A damaged chapter record reads as no chapters", () => {
  const storage = memoryStorage();
  storage.setItem(CODE_CHAPTERS_PREFERENCE, "{not json");
  assert.deepEqual(readCodeChapters(storage), {});
  storage.setItem(CODE_CHAPTERS_PREFERENCE, JSON.stringify({ a: [{ index: -1, title: "x" }, { index: 2, title: 3 }, { index: 3, title: "ok" }], b: "x" }));
  assert.deepEqual(readCodeChapters(storage), { a: [{ index: 3, title: "ok" }], b: [] });
});

test("A chapter's title is the message's first line, without Markdown marks, shortened", () => {
  assert.equal(chapterTitle("\n\n# Fix the login\nbody"), "Fix the login");
  assert.equal(chapterTitle("> quoted"), "quoted");
  assert.equal(chapterTitle("1. first item"), "first item");
  assert.equal(chapterTitle("x".repeat(200)).length, 80);
});

test("Attaching a message quotes it into the request, after what is already written", () => {
  assert.equal(quoteAsContext("", "line one\n\nline two"), "> line one\n>\n> line two\n\n");
  assert.equal(quoteAsContext("Please fix this:  \n", "Error"), "Please fix this:\n\n> Error\n\n");
});

test("Every language has the whole menu, and the browser name slot", () => {
  for (const language of SUPPORTED_LANGUAGES) {
    const copy = desktopContextMenuCopy(language);
    assert.ok(Object.values(copy).every((text) => text.trim()), language);
    assert.match(copy.openIn, /\{browser\}/, language);
  }
});
