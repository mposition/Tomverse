import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import { HELP_CATEGORIES, HELP_GUIDES } from "../lib/helpCentre/catalog.ts";
import { HELP_COPY } from "../lib/helpCentre/copy/index.ts";
import { HELP_CATEGORY_IDS } from "../lib/helpCentre/types.ts";
import { helpAttachmentFormats } from "../lib/helpCentre/attachmentFormats.ts";
import { CHAT_ATTACHMENT_FORMATS, chatAttachmentExtensionsByGroup } from "../lib/chatAttachmentFormats.ts";
import { GUEST_MAX_ATTACHMENTS_PER_MESSAGE, GUEST_MAX_ATTACHMENT_BYTES } from "../lib/guestAttachmentPolicy.ts";
import {
  CHAT_MAX_ATTACHMENTS_PER_MESSAGE,
  CHAT_MAX_ATTACHMENT_BYTES,
  CHAT_MAX_TOTAL_ATTACHMENT_BYTES,
} from "../lib/chatAttachmentLimits.ts";
import { helpAssistantCorpus } from "../lib/helpAssistantCore.ts";

const languages = ["ko", "en", "zh", "zh-Hant", "fr", "de", "es", "pt"];

test("every guide id is unique and every category has guides", () => {
  const ids = HELP_GUIDES.map((guide) => guide.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.deepEqual(HELP_CATEGORIES.map((category) => category.id), [...HELP_CATEGORY_IDS]);
  for (const category of HELP_CATEGORY_IDS) {
    assert.ok(HELP_GUIDES.some((guide) => guide.category === category), `${category} has no guide`);
  }
  for (const guide of HELP_GUIDES) assert.match(guide.id, /^[a-z0-9]+(-[a-z0-9]+)*$/);
});

test("the hub's first line does not promise the assistant to a visitor who cannot ask it", () => {
  // The first line said "ask and the assistant answers" above a note saying
  // asking needs a sign-in. A visitor who cannot ask gets the guest line.
  for (const language of languages) {
    const { heroSubtitle, heroSubtitleGuest } = HELP_COPY[language].ui;
    assert.ok(heroSubtitleGuest.trim(), `${language} heroSubtitleGuest`);
    assert.notEqual(heroSubtitleGuest, heroSubtitle, `${language} guest line differs`);
  }
  const hub = readFileSync(new URL("../components/help/HelpCentreHub.tsx", import.meta.url), "utf8");
  assert.match(hub, /\{canAsk \? ui\.heroSubtitle : ui\.heroSubtitleGuest\}/);
});

test("common task step and time line keeps readable contrast", () => {
  // zinc-500 small text on the zinc-50 / zinc-900 card was too faint to read.
  const hub = readFileSync(new URL("../components/help/HelpCentreHub.tsx", import.meta.url), "utf8");
  const line = hub.split("\n").find((entry) => entry.includes("ui.stepsAndMinutes"));
  assert.ok(line, "common task card shows steps and minutes");
  assert.doesNotMatch(line, /text-zinc-[45]00(?!\S)/);
  assert.match(line, /text-zinc-700 dark:text-zinc-300/);
});

test("by-feature guide links keep space between items and hang wrapped titles", () => {
  // Wrapped titles ran into the next link, so item boundaries were hard to see.
  const hub = readFileSync(new URL("../components/help/HelpCentreHub.tsx", import.meta.url), "utf8");
  const lines = hub.split("\n");
  const index = lines.findIndex((entry) => entry.includes('data-testid="help-category-link"'));
  assert.ok(index > 0, "category card renders guide links");
  assert.match(lines[index], /\bitems-start\b/);
  assert.match(lines[index], /\bpy-1\.5\b/);
  assert.match(lines[index + 1], /\bshrink-0\b/);
  assert.match(lines[index + 2], /<span className="min-w-0">\{copy\.guides\[entry\.id\]\.title\}<\/span>/);
  const list = lines.slice(0, index).reverse().find((entry) => entry.includes("<ul "));
  assert.match(list, /\bspace-y-1\.5\b/);
});

test("common task cards clamp their summary to one line and shrink padding on phones", () => {
  // At 320px six full cards pushed the by-feature guides far down the page,
  // but hiding the summary left phone users with only a title.
  const hub = readFileSync(new URL("../components/help/HelpCentreHub.tsx", import.meta.url), "utf8");
  const summary = hub.split("\n").find((entry) => entry.includes("{words.summary}"));
  assert.ok(summary, "common task card shows a summary");
  assert.doesNotMatch(summary, /(^|\s|")hidden\b/);
  assert.match(summary, /\bline-clamp-1\b[^"]*\bsm:line-clamp-none\b/);
  const card = hub.split("\n").find((entry) => entry.includes('data-testid="help-common-task"'));
  assert.match(card, /px-4 py-3 sm:gap-4 sm:p-5/);
});

test("every locale has every guide with the catalogue's step count", () => {
  assert.deepEqual(Object.keys(HELP_COPY).sort(), [...languages].sort());
  for (const language of languages) {
    const copy = HELP_COPY[language];
    assert.deepEqual(Object.keys(copy.guides).sort(), HELP_GUIDES.map((guide) => guide.id).sort(), `${language} guide ids`);
    assert.deepEqual(Object.keys(copy.categories).sort(), [...HELP_CATEGORY_IDS].sort(), `${language} category ids`);
    assert.deepEqual(Object.keys(copy.ui).sort(), Object.keys(HELP_COPY.ko.ui).sort(), `${language} ui keys`);
    assert.equal(copy.ui.suggestions.length, HELP_COPY.ko.ui.suggestions.length, `${language} suggestions`);
    for (const guide of HELP_GUIDES) {
      const words = copy.guides[guide.id];
      assert.equal(words.steps.length, guide.steps.length, `${language} ${guide.id} step count`);
      assert.ok(words.title.trim() && words.summary.trim(), `${language} ${guide.id} title/summary`);
      for (const step of words.steps) assert.ok(step.title.trim() && step.body.trim(), `${language} ${guide.id} empty step`);
      for (const item of words.faq) assert.ok(item.q.trim() && item.a.trim(), `${language} ${guide.id} empty faq`);
      assert.equal(words.faq.length, HELP_COPY.ko.guides[guide.id].faq.length, `${language} ${guide.id} faq count`);
    }
  }
});

test("every screenshot a step names was captured, with a measured highlight", () => {
  const hotspots = JSON.parse(readFileSync(new URL("../lib/helpCentre/shots.json", import.meta.url), "utf8"));
  const keys = new Set(HELP_GUIDES.flatMap((guide) => guide.steps.map((step) => step.shot).filter(Boolean)));
  assert.ok(keys.size > 0, "no guide step shows a screenshot");
  for (const key of keys) {
    assert.ok(hotspots[key], `${key} has no measured highlight`);
    for (const lang of ["ko", "en"]) {
      assert.ok(existsSync(new URL(`../public/help/shots/${lang}/${key}.webp`, import.meta.url)), `${lang}/${key}.webp missing`);
    }
  }
});

test("the attachment format list comes from CHAT_ATTACHMENT_FORMATS, and guide copy never lists extensions", () => {
  const derived = helpAttachmentFormats();
  const signedIn = chatAttachmentExtensionsByGroup();
  const shown = new Set(derived.groups.flatMap((entry) => entry.entries));
  for (const format of CHAT_ATTACHMENT_FORMATS) {
    for (const extension of format.extensions) assert.ok(shown.has(`.${extension}`), `.${extension} missing from the list`);
    for (const name of format.filenames ?? []) assert.ok(shown.has(name), `${name} missing from the list`);
    const entries = [...format.extensions.map((extension) => `.${extension}`), ...(format.filenames ?? [])];
    for (const entry of entries) {
      assert.equal(derived.signedInOnly.includes(entry), !format.guestAllowed && !CHAT_ATTACHMENT_FORMATS.some((other) => other.guestAllowed && [...other.extensions.map((e) => `.${e}`), ...(other.filenames ?? [])].includes(entry)), `${entry} guest flag`);
    }
  }
  assert.ok(shown.size === new Set(CHAT_ATTACHMENT_FORMATS.flatMap((format) => [...format.extensions.map((e) => `.${e}`), ...(format.filenames ?? [])])).size, "nothing extra is listed");
  assert.equal(derived.guestFiles, GUEST_MAX_ATTACHMENTS_PER_MESSAGE);
  assert.equal(derived.guestMegabytes, GUEST_MAX_ATTACHMENT_BYTES / (1024 * 1024));
  assert.equal(derived.signedInFiles, CHAT_MAX_ATTACHMENTS_PER_MESSAGE);
  assert.equal(derived.signedInMegabytes, CHAT_MAX_ATTACHMENT_BYTES / (1024 * 1024));
  assert.equal(derived.signedInTotalMegabytes, CHAT_MAX_TOTAL_ATTACHMENT_BYTES / (1024 * 1024));
  const extensions = Object.values(signedIn).flat();
  // The guides about attaching files. Others may quote a button that names a
  // download format ("Download all conversations as .txt"), which is not a
  // statement about what may be attached.
  const attachmentGuides = ["attach-files", "file-upload-failed", "google-drive", "use-on-mobile"];
  for (const language of languages) {
    const copy = HELP_COPY[language];
    const text = JSON.stringify(attachmentGuides.map((id) => copy.guides[id]));
    for (const extension of extensions) {
      assert.doesNotMatch(text, new RegExp(`\\.${extension}\\b(?![/\\w])`, "i"), `${language} guide copy lists .${extension}; use the derived list`);
    }
    for (const group of Object.keys(signedIn)) assert.ok(copy.ui.formatGroups[group]?.trim(), `${language} formatGroups.${group}`);
    assert.match(copy.ui.formatsGuestLimits, /\{files\}/);
    assert.match(copy.ui.formatsGuestLimits, /\{mb\}/);
    assert.match(copy.ui.formatsSignedInOnly, /\{list\}/);
    for (const key of ["{files}", "{mb}", "{total}"]) assert.ok(copy.ui.formatsSignedInLimits.includes(key), `${language} formatsSignedInLimits ${key}`);
    // Limits are stated by the derived list, not in guide copy.
    const limitCopy = JSON.stringify(["attach-files", "file-upload-failed"].map((id) => copy.guides[id].faq));
    assert.doesNotMatch(limitCopy, /\d+\s?(MB|Mo|MiB)/, `${language} attachment FAQ states a size; point at the list`);
  }
  assert.match(helpAssistantCorpus(HELP_COPY.en), /\.pdf/);
});

test("placeholders survive translation", () => {
  for (const language of languages) {
    const ui = HELP_COPY[language].ui;
    assert.match(ui.guideCount, /\{count\}/, `${language} guideCount`);
    assert.match(ui.foundIn, /\{count\}/, `${language} foundIn`);
    assert.match(ui.stepLabel, /\{n\}/, `${language} stepLabel`);
    assert.match(ui.stepsAndMinutes, /\{steps\}/, `${language} stepsAndMinutes steps`);
    assert.match(ui.stepsAndMinutes, /\{minutes\}/, `${language} stepsAndMinutes minutes`);
  }
});

test("non-English locales are not English copies", () => {
  for (const language of languages.filter((entry) => entry !== "en")) {
    const copy = HELP_COPY[language];
    let same = 0;
    for (const guide of HELP_GUIDES) if (copy.guides[guide.id].summary === HELP_COPY.en.guides[guide.id].summary) same += 1;
    assert.equal(same, 0, `${language} has ${same} guide summaries identical to English`);
  }
});
