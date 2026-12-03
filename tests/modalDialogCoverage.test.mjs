import { strict as assert } from "node:assert";
import test from "node:test";

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import {
  coveredByAnotherModal,
  registerOpenModal,
  syncOpenModal,
  tabTrapTarget,
} from "../components/useModalDialog.ts";

/**
 * Which open modal owns Tab and Escape. Plain objects stand in for the dialog
 * elements: the decision only compares identities, and the unit runner has no
 * DOM.
 */

test("the model finder owns its keys while the mobile drawer is mounted after it", () => {
  const finder = { name: "finder" };
  const drawer = { name: "drawer" };
  // The drawer opened first and renders later in the document.
  const releaseDrawer = registerOpenModal(drawer);
  const releaseFinder = registerOpenModal(finder);
  try {
    const documentOrder = [finder, drawer];
    assert.equal(coveredByAnotherModal(finder, documentOrder), false);
    assert.equal(coveredByAnotherModal(drawer, documentOrder), true);
  } finally {
    releaseFinder();
    releaseDrawer();
  }
});

test("a dialog underneath stays covered when the one on top renders before it", () => {
  const settings = { name: "settings" };
  const confirm = { name: "confirm" };
  const releaseSettings = registerOpenModal(settings);
  const releaseConfirm = registerOpenModal(confirm);
  try {
    const documentOrder = [confirm, settings];
    assert.equal(coveredByAnotherModal(settings, documentOrder), true);
    assert.equal(coveredByAnotherModal(confirm, documentOrder), false);
  } finally {
    releaseConfirm();
    releaseSettings();
  }
});

test("a later dialog that does not register still covers by document order", () => {
  const finder = { name: "finder" };
  const unregistered = { name: "legacy" };
  const releaseFinder = registerOpenModal(finder);
  try {
    assert.equal(coveredByAnotherModal(finder, [finder, unregistered]), true);
    assert.equal(coveredByAnotherModal(finder, [unregistered, finder]), false);
  } finally {
    releaseFinder();
  }
});

test("a lone or unmounted dialog is not covered", () => {
  const finder = { name: "finder" };
  const releaseFinder = registerOpenModal(finder);
  try {
    assert.equal(coveredByAnotherModal(finder, [finder]), false);
    assert.equal(coveredByAnotherModal(null, [finder]), false);
  } finally {
    releaseFinder();
  }
});

/**
 * The trail from the model finder report: Tab from the finder with the mobile
 * drawer mounted behind it must never leave the finder. The page order below
 * mirrors the measured stops; native Tab walks it, and the trap intercepts at
 * the panel edges exactly as the keydown handler does.
 */
test("Tab from the model finder never leaves it while the drawer is mounted", () => {
  const finder = { name: "finder" };
  const drawer = { name: "drawer" };
  const finderStops = ["finder-close", "finder-search"];
  const pageOrder = [
    ...finderStops,
    "mobile-sidebar-open",
    "chat-textarea",
    "composer-tools-button",
    "drawer-close",
    "drawer-new-chat",
  ];
  const releaseDrawer = registerOpenModal(drawer);
  const releaseFinder = registerOpenModal(finder);
  try {
    const documentOrder = [finder, drawer];
    // The key reaches the finder's handler only if the finder owns it.
    assert.equal(coveredByAnotherModal(finder, documentOrder), false);

    let active = "finder-close";
    for (let step = 1; step <= 14; step += 1) {
      const target = tabTrapTarget({
        focusable: finderStops,
        active,
        panelHasActive: finderStops.includes(active),
        shiftKey: false,
      });
      active =
        target === undefined
          ? pageOrder[(pageOrder.indexOf(active) + 1) % pageOrder.length]
          : target;
      assert.ok(
        finderStops.includes(active),
        `focus left the finder after ${step} Tabs, at ${active}`
      );
    }

    for (let step = 1; step <= 14; step += 1) {
      const target = tabTrapTarget({
        focusable: finderStops,
        active,
        panelHasActive: finderStops.includes(active),
        shiftKey: true,
      });
      active =
        target === undefined
          ? pageOrder[
              (pageOrder.indexOf(active) - 1 + pageOrder.length) %
                pageOrder.length
            ]
          : target;
      assert.ok(
        finderStops.includes(active),
        `focus left the finder after ${step} Shift+Tabs, at ${active}`
      );
    }
  } finally {
    releaseFinder();
    releaseDrawer();
  }
});

test("Tab from outside the panel is pulled in, and an empty panel swallows it", () => {
  const stops = ["a", "b", "c"];
  assert.equal(
    tabTrapTarget({ focusable: stops, active: "x", panelHasActive: false, shiftKey: false }),
    "a"
  );
  assert.equal(
    tabTrapTarget({ focusable: stops, active: "x", panelHasActive: false, shiftKey: true }),
    "c"
  );
  assert.equal(
    tabTrapTarget({ focusable: [], active: "x", panelHasActive: false, shiftKey: false }),
    null
  );
  assert.equal(
    tabTrapTarget({ focusable: stops, active: "b", panelHasActive: true, shiftKey: false }),
    undefined
  );
});

/**
 * #838 step 1: a surface that keeps its own focus handling still has to be in
 * the open order, or the dialog underneath it believes it is topmost.
 */
test("a surface that registers covers the dialog underneath it, wherever it renders", () => {
  const settings = { name: "settings" };
  const shareDialog = { name: "share confirmation" };
  const releaseSettings = registerOpenModal(settings);
  let held = null;
  try {
    // Rendered *before* the dialog it covers, which document order gets wrong.
    held = syncOpenModal(held, shareDialog);
    const documentOrder = [shareDialog, settings];
    assert.equal(coveredByAnotherModal(settings, documentOrder), true);
    assert.equal(coveredByAnotherModal(shareDialog, documentOrder), false);
    held = syncOpenModal(held, null);
    assert.equal(coveredByAnotherModal(settings, documentOrder), false);
  } finally {
    held?.release();
    releaseSettings();
  }
});

test("syncing the same element again does not move it up the open order", () => {
  const lower = { name: "lower" };
  const upper = { name: "upper" };
  let heldLower = null;
  let heldUpper = null;
  try {
    heldLower = syncOpenModal(heldLower, lower);
    heldUpper = syncOpenModal(heldUpper, upper);
    // The hook syncs on every render. If that re-registered, the lower dialog
    // would jump above the one that opened after it.
    const again = syncOpenModal(heldLower, lower);
    assert.equal(again, heldLower);
    assert.equal(coveredByAnotherModal(lower, [lower, upper]), true);
    assert.equal(coveredByAnotherModal(upper, [lower, upper]), false);
  } finally {
    heldUpper?.release();
    heldLower?.release();
  }
});

test("a panel that mounts after the render that opened it is registered when it appears", () => {
  const dialog = { name: "late" };
  const other = { name: "other" };
  const releaseOther = registerOpenModal(other);
  let held = null;
  try {
    held = syncOpenModal(held, null); // open, but the portal has not mounted yet
    assert.equal(held, null);
    held = syncOpenModal(held, dialog); // a later render finds it
    assert.equal(coveredByAnotherModal(other, [other, dialog]), true);
    // Swapping to a different element releases the old entry.
    const replacement = { name: "replacement" };
    held = syncOpenModal(held, replacement);
    assert.equal(coveredByAnotherModal(other, [other, replacement]), true);
    held = syncOpenModal(held, null);
    // Nothing registered above it any more; the unmounted elements are gone
    // from the page too, so they are not in the document-order list.
    assert.equal(coveredByAnotherModal(other, [other]), false);
  } finally {
    held?.release();
    releaseOther();
  }
});

const root = fileURLToPath(new URL("..", import.meta.url));

test("the surfaces named in #838 are in the open order", () => {
  // Source-level, because the unit runner has no DOM. Each of these declares
  // aria-modal and keeps its own focus handling, so each must register -- an
  // unregistered dialog is invisible to the ones that do, which then claim
  // Escape from underneath it.
  const registers = [
    "components/chat/DeepResearchSetupSheet.tsx",
    "components/chat/ChatSidebar.tsx",
    "components/chat/FeedbackButton.tsx",
    "components/chat/FeatureHelpPopover.tsx",
    "components/chat/ModelCatalogue.tsx",
    "components/admin/AdminCommandPalette.tsx",
    "components/admin/AdminModelRegistryPanel.tsx",
    "components/admin/FeedbackInboxPanel.tsx",
  ];
  for (const file of registers) {
    const source = readFileSync(join(root, file), "utf8");
    assert.ok(
      source.includes("useRegisterOpenModal("),
      `${file} must register its dialog in the open order`
    );
  }
  // And the one that had its own copy of the trap delegates to the hook.
  const usageLimit = readFileSync(
    join(root, "components/chat/UsageLimitModal.tsx"),
    "utf8"
  );
  assert.ok(usageLimit.includes("useModalDialog({"));
});

test("every dialog ref a registering surface passes is attached to an element", () => {
  // A ref that is declared and registered but never attached registers
  // nothing, silently. Pair each registration with its `ref={...}`.
  const pairs = [
    ["components/chat/DeepResearchSetupSheet.tsx", "panelRef"],
    ["components/chat/ChatSidebar.tsx", "shareDialogRef"],
    ["components/chat/ChatSidebar.tsx", "lockDialogRef"],
    ["components/chat/FeedbackButton.tsx", "dialogRef"],
    ["components/chat/FeatureHelpPopover.tsx", "sheetRef"],
    ["components/chat/ModelCatalogue.tsx", "filterSheetRef"],
    ["components/admin/AdminCommandPalette.tsx", "dialogRef"],
    ["components/admin/AdminModelRegistryPanel.tsx", "editDialogRef"],
    ["components/admin/FeedbackInboxPanel.tsx", "dialogRef"],
  ];
  for (const [file, ref] of pairs) {
    const source = readFileSync(join(root, file), "utf8");
    const registration = source
      .split("useRegisterOpenModal(")
      .slice(1)
      .map((rest) => rest.slice(0, rest.indexOf(");")));
    assert.ok(
      registration.some((args) => args.trim().endsWith(`, ${ref}`)),
      `${file} registers ${ref}`
    );
    assert.ok(
      source.includes(`ref={${ref}}`),
      `${file} attaches ${ref} to an element`
    );
  }
});
