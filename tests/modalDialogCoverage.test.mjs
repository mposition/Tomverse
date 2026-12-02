import { strict as assert } from "node:assert";
import test from "node:test";

import {
  coveredByAnotherModal,
  registerOpenModal,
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
