import { expect, test } from "@playwright/test";
import { prepareGuestPage } from "./support/app-fixtures";

const playListing = "https://play.google.com/store/apps/details?id=app.tomverse.shell";

test("the English home and shared footer link to the Android listing", async ({ page }) => {
  await prepareGuestPage(page, "en");
  await page.goto("/");

  const mobile = page.locator("main #mobile");
  const footer = page.getByTestId("launch-marketing-footer");
  const badgeName = "Get Tomverse on Google Play";
  for (const area of [mobile, footer]) {
    const badge = area.getByRole("link", { name: badgeName });
    await expect(badge).toHaveAttribute("href", `${playListing}&hl=en`);
    const artwork = badge.getByRole("img", { name: badgeName });
    await expect(artwork).toHaveAttribute("src", "/marketing/store-and-social/google-play-en.png");
    await artwork.scrollIntoViewIfNeeded();
    await expect.poll(() => artwork.evaluate((element: HTMLImageElement) => element.naturalWidth)).toBe(646);
  }
  await expect(mobile.getByText("Android now available")).toBeVisible();
  await expect(mobile.getByText("Coming soon", { exact: true })).toBeVisible();
  await expect(footer.getByRole("link", { name: "Mobile apps", exact: true })).toBeVisible();
});

test("the Korean footer shows a localized badge and language-aware social links", async ({ page }) => {
  await prepareGuestPage(page, "ko");
  await page.setViewportSize({ width: 320, height: 850 });
  await page.goto("/ko");

  const footer = page.getByTestId("launch-marketing-footer");
  const badge = footer.getByRole("link", { name: "Google Play에서 Tomverse 다운로드" });
  await expect(badge).toHaveAttribute("href", `${playListing}&hl=ko`);
  await expect(badge.getByRole("img")).toHaveAttribute("src", "/marketing/store-and-social/google-play-ko.png");
  const social = footer.getByRole("navigation", { name: "Tomverse 소식" });
  await expect(social.getByRole("link", { name: "LinkedIn" })).toHaveAttribute("hreflang", "ko");
  await expect(social.getByRole("link", { name: "Facebook" })).toHaveAttribute("hreflang", "en");
  await expect.poll(() => footer.evaluate((element) => element.scrollWidth)).toBeLessThanOrEqual(320);
});

test("a localized product page preserves the shared store and matching social destinations", async ({ page }) => {
  await prepareGuestPage(page, "en");
  await page.goto("/zh-Hant/products/chat");

  const footer = page.getByTestId("launch-marketing-footer");
  const badge = footer.getByRole("link", { name: "在 Google Play 下載 Tomverse" });
  await expect(badge).toHaveAttribute("href", `${playListing}&hl=zh-TW`);
  const social = footer.getByRole("navigation", { name: "追蹤 Tomverse" });
  await expect(social.getByRole("link", { name: "Threads" })).toHaveAttribute("href", "https://www.threads.com/@tomverse.zh");
  await expect(social.getByRole("link", { name: "Facebook" })).toHaveAttribute("hreflang", "zh-Hant");
  await expect(social.getByRole("link", { name: "LinkedIn" })).toHaveAttribute("hreflang", "en");
});
