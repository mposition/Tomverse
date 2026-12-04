import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { stagingVerificationFeature } from "../scripts/staging-verification-features.mjs";

/**
 * Section C of the assistant profile staging checklist: "a superseded pin
 * still answers with the old revision's instructions" (#880).
 *
 * The item folded two questions into one observation. Which instructions the
 * server sent is the server's fact and is judged from what the server reports
 * (blocking); whether the model followed them is the provider's fact and is
 * read from the answer alone (non-blocking). A model that ignores an
 * instruction is not evidence that the wrong revision was pinned, so the
 * second must not be able to block a release. Read off the answer's tone the
 * old item could not be judged at all -- a run recorded it as unobservable
 * because the two revisions carried nothing to tell them apart -- so the
 * non-blocking half names a marker per revision.
 *
 * Section G-2 (#882) gets the same treatment: "shows that fact" is not a
 * state, so the item names the observations that make "deleted" and
 * "never had one" distinguishable.
 */

const { checklist, records } = stagingVerificationFeature("assistant-profile");
const read = (path) => readFileSync(path, "utf8");

const sectionOf = (letter) => {
    const source = read(checklist);
    const start = source.search(new RegExp(`^## ${letter}\\.\\s`, "m"));
    assert.ok(start >= 0, `section ${letter} exists`);
    const rest = source.slice(start + 1);
    const end = rest.search(/^## [A-Z]\.\s/m);
    return end < 0 ? rest : rest.slice(0, end);
};

const itemsOf = (section) =>
    section.split(/\n(?=- \[ \])/).filter((entry) => entry.startsWith("- [ ]"));

test("section C separates what was sent from whether the model followed it", () => {
    const items = itemsOf(sectionOf("C"));
    const sent = items.filter((entry) => entry.includes("(차단)"));
    const followed = items.filter((entry) => entry.includes("(차단 아님)"));
    assert.equal(sent.length, 1, "exactly one blocking item about what was sent");
    assert.equal(followed.length, 1, "exactly one non-blocking item about adherence");
    // The blocking half is judged by what the server reports, never by the answer.
    for (const evidence of ["profileVersionId", "revision", "latestRevision", "contextBundle"]) {
        assert.ok(sent[0].includes(evidence), `the sent item names ${evidence}`);
    }
    assert.ok(
        !/`\[REV-/.test(sent[0]),
        "the sent item must not be judged by the answer's marker"
    );
    // The bundle is a signed opaque token: profileTokens is not on any response,
    // so the item may say so but must not ask the operator to read it.
    assert.ok(
        sent[0].includes("`profileTokens` 값은 응답에 없습니다"),
        "the item states that profileTokens is not observable"
    );
    // The correlation an operator has to do by hand is stated, not implied.
    assert.ok(sent[0].includes("시각 순서"), "the time-order correlation is named");
});

test("the non-blocking half judges by a per-revision marker and cannot fail the pin", () => {
    const [item] = itemsOf(sectionOf("C")).filter((entry) => entry.includes("(차단 아님)"));
    // Two distinct markers, one per revision, so the answer says which ran.
    const markers = new Set(item.match(/`\[REV-[^\]`]+\]`/g) ?? []);
    assert.ok(markers.size >= 2, `distinct revision markers in: ${item}`);
    assert.ok((item.match(/pass/g) ?? []).length >= 1);
    // No marker at all is the model's omission, not a pin failure.
    assert.ok(item.includes("미기록"), "an answer with neither marker is recorded as 미기록");
});

test("section C says how probe revisions must be written", () => {
    const section = sectionOf("C");
    assert.match(section, /probe 개정 작성/);
    assert.match(section, /literal marker/);
    assert.match(section, /정도만 다르면/, "a difference of degree is named as the failure to avoid");
});

test("the blocking table says section C has one non-blocking item", () => {
    assert.match(read(checklist), /\| \*\*C\*\* 버전 고정 \|[^\n]*차단이 아니다/);
});

test("the total the checklist states is the number of items it has", () => {
    const source = read(checklist);
    const stated = /\*\*(\d+)개 항목이 전부 릴리스 차단 사유는 아닙니다/.exec(source)?.[1];
    assert.ok(stated, "the checklist states a total");
    assert.equal(Number(stated), (source.match(/^- \[ \]/gm) ?? []).length);
});

test("G-2 names the observations that tell deleted from never-had-one", () => {
    const [item] = itemsOf(sectionOf("G")).filter((entry) => entry.includes("(G-2)"));
    assert.ok(item, "G-2 is still in section G");
    for (const needed of [
        "assistantProfileRemovedAt",
        "assistantProfile: null",
        "tools-assistant-row",
        "이 대화의 어시스턴트가 삭제되었습니다",
        "어시스턴트 없음",
        "새 turn",
    ]) {
        assert.ok(item.includes(needed), `G-2 states ${needed}`);
    }
    // docs/policy/external-conversation-import-and-memory.md §14.4: the time is all that survives.
    assert.ok(item.includes("이름·개정 번호·지시문"), "G-2 says what must not be visible");
});

test("the blank record follows the checklist's revision", () => {
    const declared = /template revision.*?`(\d{4}-\d{2}-\d{2}[a-z]?)`/s.exec(
        read(checklist)
    )?.[1];
    assert.ok(declared);
    const blank = read(`${records}/_record-template.md`);
    assert.match(blank, new RegExp(`templateRevision: ${declared}\\n`));
    assert.match(blank, new RegExp(`\\| template revision \\| ${declared} \\|`));
});
