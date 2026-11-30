import { expect, test, type Page } from "@playwright/test";
import { buildChatStreamTrailerChunk } from "../../lib/webSearchStreamTrailer";
import { mockAttachmentUpload, mockAuthenticatedApi, prepareGuestPage } from "./support/app-fixtures";
import { expectThemeApplied, installChatModelStub, mockUserUsage, restoreActiveConversation, setAuthenticatedTheme, setDeterministicTheme, suppressTransientUi } from "./support/chat-state-fixtures";
import { expectTappableInVisibleViewport, openOnScreenKeyboard } from "./support/ui-audit";

test.describe("Shared Chat and Review composer", () => {
  test.use({ hasTouch: true });
  test.beforeEach(async ({}, info) => {
    test.skip(info.project.name !== "desktop-chromium", "Explicit desktop and mobile viewports.");
  });

  for (const product of ["chat", "review"] as const) {
    for (const appearance of ["studio", "classic"] as const) {
      for (const width of [1440, 390, 320]) {
        test(`${product} ${appearance} ${width}px shares tools and sends an attachment`, { tag: "@ui-risk" }, async ({ page }, info) => {
          await page.setViewportSize({ width, height: 900 });
          await prepareGuestPage(page, "en", appearance, appearance);
          const account = await mockAuthenticatedApi(page, { productKey: product, selectedModels: ["gpt-6-luna"], language: "en", assistantProfiles: [] });
          await mockUserUsage(page, { plan: "Max", limits: { maxModels: 3, creditsMonth: 10_000 } });
          const uploads = await mockAttachmentUpload(page);
          await installChatModelStub(page, { "gpt-6-luna": { kind: "success", chunks: ["Shared composer answer."] } });
          await page.route("**/api/chat/context", route => route.fulfill({ json: { ok: true, contextBundle: null, memoryUsedCount: 0 } }));
          await suppressTransientUi(page);
          await restoreActiveConversation(page);
          await page.context().addCookies(["chat_workspace", "voice_input", "image_generation"].map(flag => ({ name: `__tomverse_e2e_${flag}`, value: "1", url: "http://127.0.0.1:3100" })));
          await page.goto(`/${product}?lang=en`);
          await expect(page.locator('[data-testid="desktop-chat-shell"], [data-testid="mobile-chat-shell"]')).toHaveAttribute("data-content-state", "empty");
          await page.getByTestId("chat-textarea").fill("Keep this attachment draft.");
          await expect(page.getByTestId("composer-voice-button")).toBeVisible();
          const composer = page.getByTestId("chat-input");
          await expect(composer.getByTestId("chat-product-switcher")).toBeVisible();
          await expect(composer.getByTestId("chat-product-switcher").getByRole("link").filter({ hasText: product === "chat" ? "Review" : "Chat" })).toBeVisible();
          if (product === "review") {
            await expect(page.getByTestId("composer-review-mode")).toBeVisible();
            const mode = (await page.getByTestId("composer-review-mode").boundingBox())!;
            expect(mode.y + mode.height).toBeLessThanOrEqual((await page.getByTestId("composer-textarea-row").boundingBox())!.y);
            if (appearance === "classic") await expect(page.getByTestId("composer-review-mode")).toHaveAccessibleDescription(/Easy/);
          }
          const mic = (await page.getByTestId("composer-voice-button").boundingBox())!;
          const send = (await page.getByTestId("chat-send-button").boundingBox())!;
          expect(Math.abs(mic.y + mic.height / 2 - send.y - send.height / 2)).toBeLessThan(2);
          expect(mic.x + mic.width).toBeLessThanOrEqual(send.x);
          expect(await composer.evaluate(element => getComputedStyle(element).outlineStyle)).toBe("none");
          if (appearance === "studio") {
            await expect(page.getByTestId("composer-web-search-shortcut")).toBeVisible();
            await expect(page.getByTestId("composer-deep-research-shortcut")).toHaveCount(0);
          }
          if (width === 390) await openOnScreenKeyboard(page);
          await page.getByTestId("composer-tools-button").click();
          await expect(page.getByTestId("tools-image-generation-row")).toHaveCount(0);
          for (const feature of ["attach", "web-search", "assistant", "memory", "deep-research"]) {
            const control = page.getByTestId(`tools-${feature}-row`);
            await control.scrollIntoViewIfNeeded();
            await expectTappableInVisibleViewport(page, control, `${product} ${feature}`);
          }
          await page.getByTestId("tools-deep-research-row").click();
          await expect(page.getByTestId("deep-research-confirm-start")).toBeVisible();
          await page.getByTestId("deep-research-cancel").click();
          await page.getByTestId("composer-tools-button").click();
          await page.getByTestId("tools-web-search-row").click();
          await expect(page.getByTestId("tools-web-search-row")).toBeChecked();
          const prompt = (await page.getByTestId("composer-textarea-row").boundingBox())!;
          const search = (await page.getByTestId("web-search-mode-chip").boundingBox())!;
          expect(search.y - prompt.y - prompt.height).toBeGreaterThanOrEqual(12);
          const actions = (await page.getByTestId("composer-actions-row").boundingBox())!;
          const submit = (await page.getByTestId("composer-submit-actions").boundingBox())!;
          expect(Math.abs(actions.x + actions.width - submit.x - submit.width)).toBeLessThan(1);
          if (appearance === "studio" && width >= 390) {
            const tools = (await page.getByTestId("composer-tools-button").boundingBox())!;
            const voice = (await page.getByTestId("composer-voice-button").boundingBox())!;
            expect(Math.abs(tools.y + tools.height / 2 - search.y - search.height / 2)).toBeLessThan(2);
            expect(Math.abs(voice.y + voice.height / 2 - search.y - search.height / 2)).toBeLessThan(2);
          }
          await page.getByTestId("tools-memory-row").click();
          await page.getByTestId("memory-mode-option-on").click();
          await expect.poll(() => account.memoryMode).toBe("on");
          await page.getByTestId("composer-tools-button").click();
          await page.getByTestId("tools-assistant-row").click();
          await page.getByTestId("assistant-option-none").click();
          await page.getByTestId("composer-tools-button").click();
          await page.getByTestId("tools-attach-row").click({ timeout: 10_000 });
          await expect(page.getByTestId("attach-google-drive-row")).toBeVisible();
          if (width === 390) {
            const dialog = page.locator("#chat-input-popover");
            await expect(dialog).toHaveAttribute("data-keyboard-inset", "300");
            expect(await dialog.evaluate(element => element.getBoundingClientRect().bottom)).toBeLessThanOrEqual(600);
          }
          const chooserPromise = page.waitForEvent("filechooser");
          await page.getByTestId("attach-local-file-row").click({ timeout: 10_000 });
          await (await chooserPromise).setFiles({ name: "composer-notes.txt", mimeType: "text/plain", buffer: Buffer.from("Shared composer attachment") });
          await expect(page.getByTestId("attachment-complete")).toBeVisible();
          await expect(page.getByTestId("chat-textarea")).toHaveValue("Keep this attachment draft.");
          expect(uploads.finalizeCount).toBe(1);
          await page.screenshot({ path: info.outputPath(`${product}-${appearance}-${width}-attachment.png`) });
          await page.getByTestId("chat-send-button").click();
          await expect(page.getByText("Shared composer answer.", { exact: true })).toBeVisible();
          await expect(page.locator('[data-message-role="user"]').filter({ hasText: "composer-notes.txt" })).toBeVisible();
          const requests = await page.evaluate(() => (window as unknown as { __chatModelStubRequests: { messages: { role: string; attachments?: { attachmentId?: string }[] }[] }[] }).__chatModelStubRequests);
          expect(requests).toHaveLength(1);
          const sent = requests[0].messages.findLast(message => message.role === "user");
          expect(sent?.attachments?.[0].attachmentId).toBeTruthy();
        });
      }
    }
  }
});

async function prepareReviewDefaults(page: Page, width = 1440, uncertainSave = false) {
  await page.setViewportSize({ width, height: 1000 });
  await prepareGuestPage(page, "en", "studio");
  await mockAuthenticatedApi(page, { productKey: "review", selectedModels: ["gpt-6-luna"], language: "en" });
  await mockUserUsage(page, { plan: "Max", limits: { maxModels: 3, creditsMonth: 10000 } });
  await suppressTransientUi(page);
  await restoreActiveConversation(page);
  await page.context().addCookies([{ name: "__tomverse_e2e_review_easy", value: "1", url: "http://127.0.0.1:3100" }]);
  const state = { personal: null as string[] | null, writes: 0 };
  await page.route("**/api/user/settings**", async route => {
    if (route.request().method() === "POST") {
      const body = route.request().postDataJSON();
      if (Object.hasOwn(body, "reviewEasyDefaultProviders")) {
        state.personal = body.reviewEasyDefaultProviders; state.writes++;
        if (uncertainSave) return route.fulfill({ status: 500, json: { error: "Read back before retrying." } });
      }
      return route.fulfill({ json: { success: true, settings: { reviewEasyDefaultProviders: state.personal } } });
    }
    return route.fulfill({ json: {
      theme: "light", language: "en", defaultModel: "gpt-6-luna", newConversationModelIds: ["gpt-6-luna"],
      timeZone: "UTC", imageHandoffAutoGenerate: false,
      reviewEasyDefaultProviders: state.personal, reviewEasyPlatformProviders: ["anthropic"],
      reviewEasyEffectiveProviders: state.personal ?? ["anthropic"],
      reviewEasyProviderOptions: ["openai", "anthropic", "google"], reviewEasyMaxProviders: 3,
    } });
  });
  await page.goto("/review?lang=en");
  await expect(page.getByTestId("chat-input")).toBeVisible();
  if (await page.locator(".review-new-task").isVisible()) {
    await page.locator(".review-new-task").click();
  } else {
    await page.locator(".review-navigation-history").click();
    await page.getByTestId("sidebar-new-chat").click();
    const history = page.getByRole("dialog", { name: "History", exact: true });
    if (await history.isVisible()) await page.keyboard.press("Escape");
  }
  await page.getByTestId("composer-review-mode").getByRole("button", { name: "Easy", exact: true }).click();
  await expect(page.locator(".review-participant-list>button")).toContainText(["Anthropic"]);
  return state;
}

async function choosePersonalGoogle(page: Page) {
  await page.locator(".review-avatar").click();
  await page.getByTestId("settings-tab-ai").click();
  const card = page.getByTestId("review-defaults-personal");
  await expect(card.getByTestId("review-defaults-source")).toBeVisible();
  await card.getByTestId("review-defaults-source").selectOption("personal");
  await card.locator('[data-provider="anthropic"]').click();
  await card.locator('[data-provider="google"]').click();
  await card.getByTestId("review-defaults-save").click();
  return card;
}

test("Review mode controls preserve the draft and the product switch returns to Chat", { tag: "@ui-risk" }, async ({ page }) => {
  await prepareReviewDefaults(page, 390);
  await page.getByTestId("chat-textarea").fill("Keep this Review draft.");
  const mode = page.getByTestId("composer-review-mode");
  await mode.getByRole("button", { name: "Professional", exact: true }).click();
  await expect(page.getByTestId("chat-textarea")).toHaveValue("Keep this Review draft.");
  await mode.getByRole("button", { name: "Easy", exact: true }).click();
  await expect(page.getByTestId("chat-textarea")).toHaveValue("Keep this Review draft.");
  await expect(page.locator(".review-participant-list>button")).toContainText(["Anthropic"]);
  await page.getByTestId("chat-input").getByTestId("chat-product-switcher").getByRole("link").filter({ hasText: "Chat" }).click();
  await expect(page).toHaveURL(/\/chat\?lang=en/);
});

for (const width of [1440, 390]) test(`Classic ${width}px mode selector keeps the draft and configured providers`, { tag: "@ui-risk" }, async ({ page }, info) => {
  await prepareReviewDefaults(page, width);
  await page.getByTestId("chat-textarea").fill("Keep the Classic Review draft.");
  await page.getByTestId("review-appearance").selectOption("classic");
  const mode = page.getByTestId("composer-review-mode");
  await mode.selectOption("professional");
  await expect(page.getByTestId("chat-input").getByTestId("composer-model-select")).toBeVisible();
  await expect(page.getByTestId("chat-textarea")).toHaveValue("Keep the Classic Review draft.");
  await page.getByTestId("chat-input").screenshot({ path: info.outputPath(`classic-review-${width}-mode.png`) });
  await mode.selectOption("easy");
  await expect(page.locator(".review-participant-list>button")).toContainText(["Anthropic"]);
  await expect(page.getByTestId("chat-textarea")).toHaveValue("Keep the Classic Review draft.");
});

test("selecting the current history row preserves an unsent Easy provider choice", { tag: "@ui-risk" }, async ({ page }) => {
  await prepareReviewDefaults(page);
  const selectCurrent = async () => {
    await page.locator(".review-navigation-history").click();
    const history = page.getByRole("dialog", { name: "History", exact: true });
    await history.locator('[data-testid="sidebar-conversation-item"][data-conversation-id="qa-conversation"]').click();
    await page.keyboard.press("Escape");
  };
  await selectCurrent();
  await expect(page.locator(".review-participant-list>button")).toContainText(["OpenAI"]);
  await page.locator(".review-participants-heading").click();
  await page.locator(".review-participant-list>button").filter({ hasText: "Google" }).click();
  await page.locator(".review-participant-list>button").filter({ hasText: "OpenAI" }).click();
  await page.locator(".review-participants-heading").click();
  await page.getByTestId("chat-textarea").fill("Keep this provider and draft.");
  await selectCurrent();
  await expect(page.locator(".review-participant-list>button")).toContainText(["Google"]);
  await expect(page.getByTestId("chat-textarea")).toHaveValue("Keep this provider and draft.");
});

test("an account limited to one provider can replace its Easy selection", { tag: "@ui-risk" }, async ({ page }) => {
  await prepareReviewDefaults(page);
  await mockUserUsage(page, { plan: "Max", limits: { maxModels: 1, creditsMonth: 10000 } });
  await page.reload();
  await expect(page.locator(".review-participants-heading")).toContainText("1 / 1");
  await page.locator(".review-participants-heading").click();
  const google = page.locator(".review-participant-list>button").filter({ hasText: "Google" });
  await expect(google).toBeEnabled();
  await google.click();
  await expect(google).toHaveAttribute("aria-pressed", "true");
  await page.locator(".review-participants-heading").click();
  await expect(page.locator(".review-participant-list>button")).toContainText(["Google"]);
});

test("personal Easy defaults apply to the next Review and survive reload", { tag: "@ui-risk" }, async ({ page }, info) => {
  const state = await prepareReviewDefaults(page);
  const card = await choosePersonalGoogle(page);
  await expect(card.getByText("Easy defaults saved.", { exact: true })).toBeVisible();
  expect(state.personal).toEqual(["google"]);
  expect(state.writes).toBe(1);
  await page.screenshot({ path: info.outputPath("personal-easy-defaults.png") });
  await page.getByRole("dialog").filter({ has: card }).getByRole("button", { name: "Cancel", exact: true }).first().click();
  await page.keyboard.press("Escape");
  await expect(page.locator(".review-participant-list>button")).toContainText(["Anthropic"]);
  await page.locator(".review-new-task").click();
  await expect(page.locator(".review-participant-list>button")).toContainText(["Google"]);
  await page.reload();
  await page.locator(".review-new-task").click();
  await expect(page.locator(".review-participant-list>button")).toContainText(["Google"]);
});

test("inherited Easy defaults display the providers eligible within the account cap", { tag: "@ui-risk" }, async ({ page }) => {
  await prepareReviewDefaults(page);
  await page.route("**/api/user/settings**", route => route.fulfill({ json: {
    reviewEasyDefaultProviders: null, reviewEasyPlatformProviders: ["openai", "anthropic", "google"],
    reviewEasyEffectiveProviders: ["openai", "anthropic"],
    reviewEasyProviderOptions: ["openai", "anthropic", "google"], reviewEasyMaxProviders: 2,
  } }));
  await page.locator(".review-avatar").click();
  await page.getByTestId("settings-tab-ai").click();
  const card = page.getByTestId("review-defaults-personal");
  await expect(card.getByTestId("review-defaults-source")).toHaveValue("platform");
  await expect(card.locator('[data-provider][aria-pressed="true"]')).toHaveCount(2);
  await expect(card.locator('[data-provider="google"]')).toHaveAttribute("aria-pressed", "false");
});

test("switching personal defaults to inheritance previews the platform selection before saving", { tag: "@ui-risk" }, async ({ page }) => {
  const state = await prepareReviewDefaults(page);
  const card = await choosePersonalGoogle(page);
  await expect(card.getByText("Easy defaults saved.", { exact: true })).toBeVisible();
  await card.getByTestId("review-defaults-source").selectOption("platform");
  await expect(card.locator('[data-provider="anthropic"]')).toHaveAttribute("aria-pressed", "true");
  await expect(card.locator('[data-provider="google"]')).toHaveAttribute("aria-pressed", "false");
  await card.getByTestId("review-defaults-save").click();
  await expect(card.getByText("Easy defaults saved.", { exact: true })).toBeVisible();
  expect(state.personal).toBeNull();
  expect(state.writes).toBe(2);
});

test("a saved provider that became unavailable can be replaced within the plan cap", { tag: "@ui-risk" }, async ({ page }) => {
  await prepareReviewDefaults(page);
  let selected = ["retired"];
  await page.route("**/api/user/settings**", route => {
    if (route.request().method() === "POST") {
      const body = route.request().postDataJSON();
      if (body.reviewEasyDefaultProviders) selected = body.reviewEasyDefaultProviders;
      return route.fulfill({ json: { success: true } });
    }
    return route.fulfill({ json: { reviewEasyDefaultProviders: selected,
      reviewEasyPlatformProviders: ["openai"], reviewEasyEffectiveProviders: selected.filter(provider => provider === "google"),
      reviewEasyProviderOptions: ["google"], reviewEasyMaxProviders: 1 } });
  });
  await page.locator(".review-avatar").click();
  await page.getByTestId("settings-tab-ai").click();
  const card = page.getByTestId("review-defaults-personal");
  const google = card.locator('[data-provider="google"]');
  await expect(google).toBeEnabled();
  await google.click();
  await card.getByTestId("review-defaults-save").click();
  await expect(card.getByText("Easy defaults saved.", { exact: true })).toBeVisible();
  expect(selected).toEqual(["google"]);
});

test("an uncertain default save requires read-back before another write", { tag: "@ui-risk" }, async ({ page }) => {
  const state = await prepareReviewDefaults(page, 1440, true);
  const card = await choosePersonalGoogle(page);
  await expect(card.getByRole("alert")).toContainText("Reload saved defaults before trying again.");
  await expect(card.getByTestId("review-defaults-save")).toBeDisabled();
  expect(state.writes).toBe(1);
  await card.getByRole("button", { name: "Reload saved defaults", exact: true }).click();
  await expect(card.locator('[data-provider="google"]')).toHaveAttribute("aria-pressed", "true");
  expect(state.writes).toBe(1);
});

for (const reauthentication of [false, true]) test(`platform Easy defaults ${reauthentication ? "keep administrator reauthentication" : "save and persist"}`, { tag: "@ui-risk" }, async ({ page }, info) => {
  test.skip(info.project.name !== "desktop-chromium", "The platform panel uses its existing guarded fixture.");
  await prepareGuestPage(page, "en");
  await mockAuthenticatedApi(page, { language: "en" });
  let providers = ["openai"];
  let writes = 0;
  await page.route("**/api/admin/app-settings", async route => {
    if (route.request().method() === "PATCH") {
      writes++;
      if (reauthentication) return route.fulfill({ status: 428, json: { code: "ADMIN_REAUTHENTICATION_REQUIRED", error: "Sign in again." } });
      const body = route.request().postDataJSON();
      expect(Object.keys(body)).toEqual(["reviewEasyDefaultProviders"]);
      providers = body.reviewEasyDefaultProviders;
    }
    return route.fulfill({ json: { reviewEasyDefaultProviders: providers, reviewEasyProviderOptions: ["openai", "anthropic", "google"] } });
  });
  await page.goto("/e2e/admin-console-fixture?view=settings&lang=en");
  const card = page.getByTestId("review-defaults-platform");
  await card.locator('[data-provider="openai"]').click();
  await card.locator('[data-provider="google"]').click();
  await card.getByTestId("review-defaults-save").click();
  if (reauthentication) {
    await expect(card.getByTestId("admin-api-reauthenticate-link")).toHaveAttribute("href", /callbackUrl=%2Fadmin%2Fplatform/);
    await expect(card.getByTestId("review-defaults-save")).toBeDisabled();
  } else {
    await expect(card.getByText("Easy defaults saved.", { exact: true })).toBeVisible();
    expect(providers).toEqual(["google"]);
    await card.screenshot({ path: info.outputPath("admin-easy-defaults.png") });
    await page.reload();
    await expect(card.locator('[data-provider="google"]')).toHaveAttribute("aria-pressed", "true");
  }
  expect(writes).toBe(1);
});

test.describe("Composer analytics footer", () => {
  test.use({ hasTouch: true });
  test.beforeEach(async ({}, info) => {
    test.skip(info.project.name !== "desktop-chromium", "Explicit desktop and mobile viewports.");
  });
  for (const product of ["chat", "review"] as const) for (const appearance of ["studio", "classic"] as const) for (const width of [1440, 390, 320]) {
    test(`${product} ${appearance} ${width}px keeps analytics below the composer`, { tag: "@ui-risk" }, async ({ page }, info) => {
      await page.setViewportSize({ width, height: 900 });
      await prepareGuestPage(page, "en", appearance, appearance);
      await mockAuthenticatedApi(page, { productKey: product, selectedModels: ["gpt-6-luna"], language: "en" });
      await restoreActiveConversation(page);
      await page.context().addCookies(["chat_workspace", "analytics"].map(flag => ({ name: `__tomverse_e2e_${flag}`, value: "1", url: "http://127.0.0.1:3100" })));
      await page.route("**/api/analytics/consent-policy", route => route.fulfill({ json: { country: "AU", mode: "notice_opt_out" } }));
      await page.route("**/api/analytics/events", route => route.fulfill({ status: 202, body: "" }));
      await page.goto(`/${product}?lang=en`);
      const notice = page.getByTestId("composer-consent-slot").getByTestId("chat-consent-notice");
      await expect(notice).toBeVisible();
      const disclaimer = page.getByTestId(width <= 768 && !(product === "review" && appearance === "studio") ? "chat-ai-disclaimer-mobile" : "chat-ai-disclaimer");
      await expect(disclaimer).toBeVisible();
      expect((await notice.boundingBox())!.y).toBeGreaterThanOrEqual((await disclaimer.boundingBox())!.y + (await disclaimer.boundingBox())!.height);
      for (const kind of ["decline", "accept"]) {
        const action = notice.getByTestId(`analytics-consent-${kind}`);
        await action.scrollIntoViewIfNeeded();
        await expectTappableInVisibleViewport(page, action, `${product} analytics ${kind}`);
      }
      await page.screenshot({ path: info.outputPath(`${product}-${appearance}-${width}-analytics-footer.png`) });
      if (width > 768 && appearance === "studio") {
        const panel = page.locator(".review-studio-task");
        const bottomGap = (await panel.boundingBox())!.y + (await panel.boundingBox())!.height - ((await notice.boundingBox())!.y + (await notice.boundingBox())!.height);
        expect(bottomGap).toBeLessThan(60);
      }
      await notice.getByTestId("analytics-consent-accept").click();
      await expect(notice).toHaveCount(0);
    });
  }
});


test("Chat Smart Adaptive keeps the chosen effort after a model defaults and across follow-up requests", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop-chromium", "Explicit mobile viewport.");
  await page.setViewportSize({ width: 320, height: 900 });
  await setDeterministicTheme(page, "dark");
  await prepareGuestPage(page, "en", "studio", "studio");
  const account = await mockAuthenticatedApi(page, {
    productKey: "chat",
    selectedModels: ["gpt-6-luna"],
    language: "en",
    selectionMode: "auto",
    autoSelectionOffered: true,
  });
  await setAuthenticatedTheme(account, "dark");
  await mockUserUsage(page, { plan: "Max", limits: { maxModels: 3, creditsMonth: 10_000 } });
  await suppressTransientUi(page);
  await restoreActiveConversation(page);
  await page.route("**/api/models/catalog", route => route.fulfill({ json: { models: [{
    id: "gpt-6-luna", name: "GPT 6 Luna", provider: "openai", enabled: true, status: "enabled",
    minimumPlan: "Guest", usageClass: "standard", reasoning: "medium", reasoningEfforts: ["low", "high"],
  }] } }));
  await installChatModelStub(page, { "gpt-6-luna": { kind: "success", chunks: ["Effort answer.", buildChatStreamTrailerChunk({ searchMetadata: null, appliedReasoningEffort: "default" })] } });
  await page.route("**/api/chat/context", route => route.fulfill({ json: { ok: true, contextBundle: null, memoryUsedCount: 0 } }));
  await page.goto("/chat?lang=en");
  await expect(page.getByText("QA conversation", { exact: true }).first()).toBeVisible();
  await page.getByTestId("chat-textarea").fill("Compare the two designs.");
  await page.getByTestId("composer-model-select").click();
  const picker = page.getByTestId("model-picker-reasoning-effort");
  const effortTrigger = picker.getByRole("button");
  await effortTrigger.click();
  await expectThemeApplied(page, "dark");
  await expect(picker.getByRole("radio", { name: "Quick", exact: true })).toHaveAccessibleDescription("Less reasoning for quicker replies");
  await expect(picker.getByRole("radio", { name: "Balanced", exact: true })).toBeChecked();
  const deep = picker.getByRole("radio", { name: "Deep", exact: true });
  await expect(deep).toHaveAccessibleDescription("More time for a thorough answer");
  await deep.check();
  await expect(effortTrigger).toContainText("Deep");
  const darkCheck = picker.getByTestId("reasoning-effort-selected");
  await expect(darkCheck).toBeVisible();
  await picker.screenshot({ path: info.outputPath("reasoning-effort-chat-dark.png") });
  await page.getByTestId("model-picker-done").click();
  await expect(page.getByTestId("composer-model-select")).toContainText("Smart Adaptive · Deep");
  await expect(page.getByTestId("chat-textarea")).toHaveValue("Compare the two designs.");
  await page.getByTestId("chat-send-button").click();
  await expect(page.getByText("Effort answer.", { exact: true })).toBeVisible();
  await expect(page.getByTestId("answer-reasoning-effort")).toHaveText("Reasoning effort · Default");
  const requestedEffort = () => page.evaluate(() => (window as unknown as {
    __chatModelStubRequests: Array<{ reasoningEffort?: string }>;
  }).__chatModelStubRequests.map(body => body.reasoningEffort));
  await expect.poll(requestedEffort).toEqual(["high"]);
  await expect(page.getByTestId("composer-model-select")).toContainText("Smart Adaptive · Deep");
  await page.getByTestId("chat-textarea").fill("Compare their maintenance costs too.");
  await page.getByTestId("chat-send-button").click();
  await expect.poll(requestedEffort).toEqual(["high", "high"]);

  await page.goto("/chat?lang=en");
  await expect(page.getByTestId("composer-model-select")).toContainText("Smart Adaptive · Deep");
  await page.getByTestId("composer-model-select").click();
  await effortTrigger.click();
  await expect(deep).toBeChecked();
  await deep.focus();
  await deep.press("ArrowLeft");
  await expect(effortTrigger).toContainText("Balanced");
  await expect(picker.getByRole("radio", { name: "Balanced", exact: true })).toBeChecked();
  await page.getByTestId("model-picker-done").click();
  await expect(page.getByTestId("composer-model-select")).not.toContainText("Deep");
});


test("Review disables effort choices that its selected models do not share", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop-chromium", "Explicit desktop viewport.");
  await page.setViewportSize({ width: 1440, height: 900 });
  await prepareGuestPage(page, "en", "studio", "studio");
  await mockAuthenticatedApi(page, {
    productKey: "review",
    selectedModels: ["gpt-6-luna", "minimax-m3"],
    language: "en",
  });
  await mockUserUsage(page, { plan: "Max", limits: { maxModels: 3, creditsMonth: 10_000 } });
  await suppressTransientUi(page);
  await restoreActiveConversation(page);
  const base = { enabled: true, status: "enabled", minimumPlan: "Guest", usageClass: "standard" };
  await page.route("**/api/models/catalog", route => route.fulfill({ json: { models: [
    { ...base, id: "gpt-6-luna", name: "GPT 6 Luna", provider: "openai", reasoningEfforts: ["low", "high"] },
    { ...base, id: "minimax-m3", name: "MiniMax M3", provider: "minimax", reasoningEfforts: [] },
  ] } }));
  await page.goto("/review?lang=en");
  await page.getByTestId("composer-model-select").click();
  const picker = page.getByTestId("model-picker-reasoning-effort");
  await expect(page.getByTestId("model-picker-selected-list").getByTestId("selected-model-chip")).toHaveCount(2);
  const effortTrigger = picker.getByRole("button");
  await effortTrigger.click();
  await expect(picker.getByRole("radio", { name: "Balanced", exact: true })).toBeChecked();
  await expect(picker.getByRole("radio", { name: "Deep", exact: true })).toBeDisabled();
  await expect(picker.getByRole("radio", { name: "Quick", exact: true })).toBeDisabled();
});

test("Review opens the Korean effort menu from the selected-model toolbar", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop-chromium", "Explicit desktop viewport.");
  await page.setViewportSize({ width: 1440, height: 900 });
  await setDeterministicTheme(page, "light");
  await prepareGuestPage(page, "ko", "studio", "studio");
  const account = await mockAuthenticatedApi(page, {
    productKey: "review",
    selectedModels: ["gpt-6-luna", "claude-haiku-5-5"],
    language: "ko",
  });
  await setAuthenticatedTheme(account, "light");
  await mockUserUsage(page, { plan: "Max", limits: { maxModels: 3, creditsMonth: 10_000 } });
  await suppressTransientUi(page);
  await restoreActiveConversation(page);
  const common = { enabled: true, status: "enabled", minimumPlan: "Guest", usageClass: "standard", reasoningEfforts: ["low", "high"] };
  await page.route("**/api/models/catalog", route => route.fulfill({ json: { models: [
    { ...common, id: "gpt-6-luna", name: "GPT 6 Luna", provider: "openai" },
    { ...common, id: "claude-haiku-5-5", name: "Claude Haiku 5.5", provider: "anthropic" },
  ] } }));
  await page.goto("/review?lang=ko");
  await page.getByTestId("composer-model-select").click();
  await expectThemeApplied(page, "light");
  const picker = page.getByTestId("model-picker-reasoning-effort");
  const effortTrigger = picker.getByRole("button");
  await effortTrigger.click();
  await expect(picker.getByText("고른 수준은 다음 질문에도 적용돼요.")).toBeVisible();
  await expect(picker.getByRole("radio", { name: "빠르게", exact: true })).toHaveAccessibleDescription("가볍게 생각해 빠른 답변");
  await expect(picker.getByRole("radio", { name: "균형 있게", exact: true })).toHaveAccessibleDescription("모델 기본 속도와 깊이");
  const deep = picker.getByRole("radio", { name: "깊이 있게", exact: true });
  await expect(deep).toHaveAccessibleDescription("시간을 들여 꼼꼼한 답변");
  await expect(page.getByText("선택한 모델 모두에 같은 수준을 요청합니다.")).toBeVisible();
  const selectedModels = await page.getByTestId("model-picker-selected-list").boundingBox();
  const effortCards = await picker.boundingBox();
  expect(effortCards!.y).toBeLessThan(selectedModels!.y + selectedModels!.height);
  expect(effortCards!.x).toBeGreaterThanOrEqual(selectedModels!.x + selectedModels!.width - 1);
  await deep.check();
  await expect(effortTrigger).toContainText("깊이 있게");
  const lightCheck = picker.getByTestId("reasoning-effort-selected");
  await expect(lightCheck).toBeVisible();
  await picker.screenshot({ path: info.outputPath("reasoning-effort-review-light.png") });
  await page.reload();
  await page.getByTestId("composer-model-select").click();
  await effortTrigger.click();
  await expect(deep).toBeChecked();
});
