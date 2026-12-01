import { expect, test } from "@playwright/test";
import { mockAuthenticatedApi, prepareGuestPage } from "./support/app-fixtures";
import { CHAT_WORKSPACE_PATH } from "@/lib/productSurfaceRoutes";
import { homeV2Content } from "@/components/marketing/home/homeV2Content";

const guides = [
  "compare-ai-models",
  "ai-answer-review",
  "chatgpt-vs-claude",
  "ai-for-file-analysis",
] as const;

for (const width of [1024, 1100, 1279]) {
  test(`desktop header exposes sign-in without a collapsed menu at ${width}px`, async ({ page }) => {
    await prepareGuestPage(page, "en");
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/");
    const header = page.locator("header");
    const login = header.getByRole("link", { name: "Sign in", exact: true });
    await expect(login).toBeVisible();
    await expect(page.getByTestId("marketing-menu-button")).toBeHidden();
    // Both hrefs come from one render, but the guest chat entry is decided only
    // once the session is known (Review while loading, then Chat). Read them
    // after that, or the two reads can straddle the re-render -- mobile-safari
    // did at 1100px in run 39345904342.
    const cta = page.getByTestId("marketing-header-app-cta");
    await expect(cta).toHaveAttribute("data-session-state", "unauthenticated");
    const loginUrl = new URL((await login.getAttribute("href"))!, "https://tomverse.test");
    expect(loginUrl.pathname).toBe("/auth/signin");
    expect(loginUrl.searchParams.get("callbackUrl")).toBe(await cta.getAttribute("href"));
    expect(new URL(loginUrl.searchParams.get("callbackUrl")!, "https://tomverse.test").searchParams.has("entry")).toBe(false);
    const box = await login.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(width + 1);
  });
}

test("the generic marketing Review entry stays stable while a session resolves", async ({ page }) => {
  await prepareGuestPage(page, "en");
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.unroute("**/api/auth/session**");
  let releaseSession!: () => void;
  const sessionReady = new Promise<void>(resolve => { releaseSession = resolve; });
  await page.route("**/api/auth/session**", async route => {
    await sessionReady;
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        user: { id: "qa-user", name: "QA User", email: "qa@tomverse.app" },
        expires: "2099-01-01T00:00:00.000Z",
      }),
    });
  });
  try {
    await page.goto("/models");
    const cta = page.getByTestId("marketing-header-app-cta");
    await expect(cta).toHaveAttribute("data-session-state", "loading");
    await expect(cta).toHaveAttribute("href", "/review?lang=en");
    releaseSession();
    await expect(cta).toHaveAttribute("data-session-state", "authenticated");
    await expect(cta).toHaveAttribute("href", "/review?lang=en");
    await expect(cta).toHaveText("Back to Review");
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByTestId("marketing-menu-button").click();
    await expect(page.getByTestId("marketing-mobile-app-cta")).toHaveAttribute("href", "/review?lang=en");
  } finally {
    releaseSession();
  }
});

for (const lang of ["en", "ko"] as const) {
  test(`${lang} separates Review information from the available product entry`, async ({ page }) => {
    await prepareGuestPage(page, lang);
    await page.goto(lang === "en" ? "/" : "/ko");
    await expect(page.getByTestId("landing-hero-title")).toBeVisible();
    await expect(page.getByTestId("marketing-header-app-cta")).toHaveAttribute("data-session-state", "unauthenticated");
    const guestChatAvailable = await page.getByTestId("launch-homepage").getAttribute("data-guest-chat-trial-available") === "true";
    await expect(page.getByTestId("landing-primary-cta")).toHaveAttribute("href", `/review?lang=${lang}&entry=guest-preview`);
    await expect(page.getByTestId("landing-secondary-cta")).toHaveAttribute(
      "href", guestChatAvailable ? `${CHAT_WORKSPACE_PATH}?lang=${lang}` : `/${lang}/products/chat`
    );
    const menuReview = page.getByTestId("header-review-link");
    if (!await menuReview.isVisible()) {
      await page.getByTestId("marketing-menu-button").click();
    }
    const reviewInfo = await menuReview.isVisible() ? menuReview : page.getByTestId("mobile-review-link");
    const chatIntro = await menuReview.isVisible() ? page.getByTestId("header-chat-link") : page.getByTestId("mobile-chat-link");
    // The header goes to the Chat page; the hero's second button opens the app.
    await expect(chatIntro).toHaveAttribute("href", lang === "en" ? "/products/chat" : `/${lang}/products/chat`);
    await expect(reviewInfo).toHaveAttribute("href", `/${lang}/products/review`);
    await reviewInfo.click();
    await expect(page).toHaveURL(new RegExp(`/${lang}/products/review$`));
    // The V2 Review page: hero, demo and the two modes (quick summary, AI Review).
    await expect(page.getByTestId("review-product-page")).toBeVisible();
    await expect(page.getByTestId("review-product-title")).toBeVisible();
    await expect(page.getByTestId("review-demo-caption")).toBeVisible();
    await expect(page.locator("#modes").getByRole("tab")).toHaveCount(2);
    await expect(page.locator("#review-mode-panel")).toBeVisible();
    // A guest's Review CTA carries the preview marker (lib/productEntryDestination.ts).
    await expect(page.getByTestId("landing-primary-cta")).toHaveAttribute(
      "href", `/review?lang=${lang}&entry=guest-preview`
    );
    await page.getByTestId("landing-primary-cta").click();
    await expect(page).toHaveURL(url => url.pathname === "/review"
      && url.searchParams.get("lang") === lang
      && url.searchParams.get("entry") === "guest-preview");
    await expect(page.getByTestId("chat-input")).toBeVisible();
  });
}

test("the homepage footer retains all four Korean guide routes", async ({ page }) => {
  await prepareGuestPage(page, "ko");
  await page.goto("/ko");
  for (const slug of guides) {
    const link = page.locator(`footer a[href='/ko/${slug}']`);
    await expect(link).toHaveCount(1);
    await expect(link).toHaveAccessibleName(/.+/);
  }
  for (const slug of guides) {
    const response = await page.goto(`/ko/${slug}`);
    expect(response?.status()).toBe(200);
    await expect(page.locator("main h1")).toBeVisible();
    const canonical = await page.locator("link[rel='canonical']").getAttribute("href");
    expect(canonical).toBe(`https://tomverse.app/ko/${slug}`);
  }
});

test("Guest Chat either opens its introduction or starts the available workspace without a 404", async ({ page }) => {
  await prepareGuestPage(page, "ko");
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/ko");
  await expect(page.getByTestId("marketing-header-app-cta")).toHaveAttribute("data-session-state", "unauthenticated");
  const guestChatAvailable = await page.getByTestId("launch-homepage").getAttribute("data-guest-chat-trial-available") === "true";
  const chatHref = guestChatAvailable ? `${CHAT_WORKSPACE_PATH}?lang=ko` : "/ko/products/chat";
  await expect(page.getByTestId("header-chat-link")).toHaveAttribute("href", "/ko/products/chat");
  await expect(page.locator("footer a[href='/ko/products/chat']")).toHaveText("Tomverse Chat");
  await expect(page.getByTestId("landing-secondary-cta")).toHaveAttribute("href", chatHref);
  const destination = await page.getByTestId("landing-primary-cta").getAttribute("href");
  expect(destination).toBe("/review?lang=ko&entry=guest-preview");
  const destinationUrl = new URL(destination!, "https://tomverse.test");
  const loaded = page.waitForResponse(response => response.request().isNavigationRequest() && new URL(response.url()).pathname === destinationUrl.pathname);
  await page.getByTestId("landing-primary-cta").click();
  expect((await loaded).status()).toBe(200);
  await expect(page).toHaveURL(url => url.pathname === destinationUrl.pathname && url.search === destinationUrl.search);
  await expect(page.getByTestId("landing-hero-title")).toHaveCount(0);
});

test("the real marketing offer read is private and closed without an authenticated server session", async ({ page }) => {
  await prepareGuestPage(page, "en");
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.unroute("**/api/auth/session**");
  await page.route("**/api/auth/session**", route => route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify({ user: { id: "qa-user", name: "QA User", email: "qa@tomverse.app" }, expires: "2099-01-01T00:00:00.000Z" }),
  }));
  // Browser session mocking cannot grant the server an authenticated offer.
  const read = page.waitForResponse(response => new URL(response.url()).pathname === "/api/marketing/chat-entry");
  await page.goto("/");
  const response = await read;
  expect(response.status()).toBe(200);
  expect(await response.json()).toEqual({ offered: false });
  expect(response.headers()["cache-control"]).toContain("private");
  expect(response.headers()["cache-control"]).toContain("no-store");
  await expect(page.getByTestId("marketing-header-app-cta")).toHaveAttribute("data-session-state", "authenticated");
  await expect(page.getByTestId("marketing-header-app-cta")).toHaveAttribute("href", "/review?lang=en");
  await expect(page.getByTestId("marketing-header-app-cta")).toHaveText("Back to Review");
  await expect(page.getByTestId("header-chat-link")).toHaveAttribute("href", "/products/chat");
  // A signed-in visitor is not told they can compare without signing up.
  await expect(page.getByTestId("landing-hero-signup-note")).toHaveCount(0);
  await expect(page.getByTestId("landing-primary-cta")).toHaveAttribute("href", "/review?lang=en");
});

test("an offered account opens Chat from the hero's Chat button", async ({ page }) => {
  await prepareGuestPage(page, "ko");
  await mockAuthenticatedApi(page);
  await page.context().addCookies([{ name: "__tomverse_e2e_chat_workspace", value: "1", url: "http://127.0.0.1:3114" }]);
  await page.route("**/api/marketing/chat-entry", route => route.fulfill({
    status: 200, contentType: "application/json", body: JSON.stringify({ offered: true }),
  }));
  await page.goto("/ko");
  const chat = page.getByTestId("landing-secondary-cta");
  await expect(chat).toHaveAccessibleName(homeV2Content.ko.hero.secondary);
  await expect(chat).toHaveAttribute("href", `${CHAT_WORKSPACE_PATH}?lang=ko`);
  await expect(page.getByTestId("landing-primary-cta")).toHaveAccessibleName(homeV2Content.ko.hero.primary);
  await expect(page.getByTestId("landing-hero-signup-note")).toHaveCount(0);
  const loaded = page.waitForResponse(response => response.request().isNavigationRequest() && new URL(response.url()).pathname === CHAT_WORKSPACE_PATH);
  await chat.click();
  expect((await loaded).status()).toBe(200);
  await expect(page).toHaveURL(url => url.pathname === CHAT_WORKSPACE_PATH && url.searchParams.get("lang") === "ko");
});

test("a marketing Review entry preserves an authenticated organizer preference", async ({ page }) => {
  await prepareGuestPage(page, "en");
  await mockAuthenticatedApi(page);
  await page.route("**/api/marketing/chat-entry", route => route.fulfill({
    status: 200, contentType: "application/json", body: JSON.stringify({ offered: false }),
  }));
  await page.goto("/");
  await expect(page.getByTestId("marketing-header-app-cta")).toHaveAttribute("data-session-state", "authenticated");
  await expect(page.getByTestId("landing-primary-cta")).toHaveAttribute("href", "/review?lang=en");
  await page.evaluate(() => localStorage.setItem("tomverse_sidebar_organizer_v1", "expanded"));
  await page.getByTestId("landing-primary-cta").click();
  await expect(page).toHaveURL(url => url.pathname === "/review" && !url.searchParams.has("entry"));
  await expect(page.getByTestId("chat-input")).toBeVisible();
  await expect.poll(() => page.evaluate(() => localStorage.getItem("tomverse_sidebar_organizer_v1"))).toBe("expanded");
});

test("resolving a session preserves the chosen Smart Adaptive mode and the mounted hero", async ({ page }) => {
  await prepareGuestPage(page, "en");
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.unroute("**/api/auth/session**");
  let releaseSession!: () => void;
  const sessionReady = new Promise<void>(resolve => { releaseSession = resolve; });
  await page.route("**/api/auth/session**", async route => {
    await sessionReady;
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({
      user: { id: "qa-user", name: "QA User", email: "qa@tomverse.app" }, expires: "2099-01-01T00:00:00.000Z",
    }) });
  });
  try {
    await page.goto("/");
    await expect(page.getByTestId("marketing-header-app-cta")).toHaveAttribute("data-session-state", "loading");
    const title = page.getByTestId("landing-hero-title");
    const originalTitle = await title.elementHandle();
    expect(originalTitle).not.toBeNull();
    const tabs = page.locator("#chat").getByRole("tab");
    await tabs.nth(1).click();
    await expect(tabs.nth(1)).toHaveAttribute("aria-selected", "true");
    releaseSession();
    await expect(page.getByTestId("marketing-header-app-cta")).toHaveAttribute("data-session-state", "authenticated");
    await expect(tabs.nth(1)).toHaveAttribute("aria-selected", "true");
    expect(await title.evaluate((element, original) => element === original, originalTitle)).toBe(true);
  } finally {
    releaseSession();
  }
});

test("the API tool tabs switch the sample settings with the keyboard without calling an AI", async ({ page }) => {
  await prepareGuestPage(page, "en");
  let providerRequests = 0;
  await page.route("**/api/chat", route => {
    providerRequests += 1;
    return route.fulfill({ status: 409, body: "{}" });
  });
  await page.goto("/");
  const api = page.locator("#api");
  const tabs = api.getByRole("tab");
  const panel = api.getByRole("tabpanel");
  await expect(tabs).toHaveCount(6);
  await tabs.nth(0).click();
  await expect(tabs.nth(0)).toHaveAttribute("aria-selected", "true");
  await expect(panel).toContainText("~/.codex/config.toml");
  await expect(panel).toContainText("https://tomverse.app/api/code/v1");
  await page.keyboard.press("ArrowRight");
  await expect(tabs.nth(1)).toBeFocused();
  await expect(tabs.nth(1)).toHaveAttribute("aria-selected", "true");
  await expect(panel).toContainText("ANTHROPIC_BASE_URL");
  await expect(panel).toContainText("https://tomverse.app/api/code/anthropic");
  await page.keyboard.press("ArrowLeft");
  await expect(tabs.nth(0)).toHaveAttribute("aria-selected", "true");
  await expect(panel).toContainText("~/.codex/config.toml");
  expect(providerRequests).toBe(0);
});

for (const width of [320, 390, 1440]) {
  test(`homepage content remains readable at ${width}px with 200% text scale`, async ({ page }) => {
    await prepareGuestPage(page, "ko");
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/ko");
    await page.evaluate(async () => {
      await document.fonts.ready;
      document.documentElement.style.fontSize = "32px";
    });
    const outside = await page.locator("main").evaluate(main => {
      const viewport = document.documentElement.clientWidth;
      return Array.from(main.querySelectorAll("h1,h2,h3,p,a,button")).filter(node => {
        if (node.closest("[aria-hidden='true']")) return false;
        const box = node.getBoundingClientRect();
        return box.width > 0 && (box.left < -1 || box.right > viewport + 1);
      }).map(node => ({ tag: node.tagName, text: node.textContent?.slice(0, 60) }));
    });
    expect(outside).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth))
      .toBeLessThanOrEqual(width + 1);
  });
}

test("hero motion can be turned off without hiding its content", async ({ page }, testInfo) => {
  await prepareGuestPage(page, "en");
  if (testInfo.project.name.startsWith("mobile")) await page.setViewportSize({ width: 320, height: 800 });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/");
  const hero = page.locator("section[aria-labelledby='landing-hero-title']");
  const control = page.getByTestId("launch-motion-toggle");
  await expect(control).toHaveAccessibleName("Pause animation");
  expect(await control.evaluate(node => parseFloat(getComputedStyle(node).fontSize))).toBeGreaterThanOrEqual(14);
  const target = (await control.boundingBox())!;
  expect(target.width).toBeGreaterThanOrEqual(44);
  expect(target.height).toBeGreaterThanOrEqual(44);
  await control.focus();
  await expect(control).toBeFocused();
  await expect.poll(() => hero.evaluate(element => element.getAnimations({ subtree: true }).length)).toBeGreaterThan(0);
  await control.click();
  await expect(control).toHaveAttribute("aria-pressed", "true");
  await expect(control).toHaveAccessibleName("Resume animation");
  expect(await hero.evaluate(element => element.getAnimations({ subtree: true }).length)).toBe(0);
  await expect(page.getByTestId("landing-hero-title")).toBeVisible();
  await expect(page.getByTestId("landing-primary-cta")).toBeVisible();
  await control.click();
  await expect(control).toHaveAttribute("aria-pressed", "false");
  await expect.poll(() => hero.evaluate(element => element.getAnimations({ subtree: true }).length)).toBeGreaterThan(0);
});

test("the hero headline remains visible for a full cycle after its entrance completes", async ({ page }) => {
  await prepareGuestPage(page, "en");
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/");
  const title = page.getByTestId("landing-hero-title");
  await expect(title).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(2000);
  const observation = await title.evaluate(async element => {
    const spans = Array.from(element.querySelectorAll(":scope > span"));
    const violations: Array<{ elapsed: number; opacities: string[] }> = [];
    const started = performance.now();
    let samples = 0;
    while (performance.now() - started < 4600) {
      const opacities = spans.map(span => getComputedStyle(span).opacity);
      if (opacities.some(opacity => opacity !== "1")) violations.push({ elapsed: Math.round(performance.now() - started), opacities });
      samples += 1;
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    return { spanCount: spans.length, samples, violations };
  });
  expect(observation.spanCount).toBe(2);
  expect(observation.samples).toBeGreaterThanOrEqual(40);
  expect(observation.violations).toEqual([]);
});

test("reduced motion exposes a complete static hero and local design assets", async ({ page }) => {
  await prepareGuestPage(page, "ko");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/ko");
  await expect(page.getByTestId("landing-primary-cta")).toBeVisible();
  for (const image of await page.locator('main img[loading="lazy"]').all()) {
    await image.scrollIntoViewIfNeeded();
  }
  await expect.poll(() => page.locator("main img").evaluateAll(images =>
    images.filter(image => !(image as HTMLImageElement).complete || !(image as HTMLImageElement).naturalWidth)
      .map(image => image.getAttribute("src"))
  )).toEqual([]);
  expect(await page.locator("main").evaluate(main => main.getAnimations({ subtree: true }).length)).toBe(0);
});
