import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { attachmentImageBase64, attachmentImageFixture } from "./attachmentImageFixture";
import { selectProduct } from "./workspaceNavigation";

for (const product of ["chat", "review"] as const) test(`${product} previews selected and saved images without showing their filenames`, async ({ page, context }) => {
  await page.addInitScript(() => localStorage.setItem("tomverse-language", "en"));
  await page.route("**/src/main.tsx", async route => {
    const response = await route.fetch();
    const fixture = `window.previewReads = []; transport.attachmentImage = async id => { window.previewReads.push(id); return new Blob([Uint8Array.from(atob(${JSON.stringify(attachmentImageBase64)}), digit => digit.charCodeAt(0))], {type: "image/png"}); };`;
    await route.fulfill({ response, body: (await response.text()).replace("createRoot(container).render(", fixture + "createRoot(container).render(") });
  });
  await page.route("https://tomverse.app/**", route => route.abort());
  await page.goto("/");
  await page.getByRole("button", { name: "Continue with Tomverse", exact: true }).click();
  if (product === "review") await selectProduct(page, product);

  await page.getByRole("textbox").fill("What is in the photo?");
  await page.getByTestId("photo-picker").setInputFiles(attachmentImageFixture);
  const thumb = page.locator(".attachments").getByRole("button", { name: "Image preview", exact: true });
  await expect(thumb.getByRole("img", { name: "Attached image" })).toBeVisible();
  await expect(page.getByText(attachmentImageFixture.name, { exact: true })).toHaveCount(0);

  if (product === "chat") {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await thumb.click();
    const dialog = page.getByRole("dialog", { name: "Image preview", exact: true });
    const downloaded = page.waitForEvent("download");
    await dialog.getByRole("button", { name: "Save image", exact: true }).click();
    const image = await downloaded;
    expect(image.suggestedFilename()).toBe("tomverse-image.png");
    expect(await readFile((await image.path())!)).toEqual(attachmentImageFixture.buffer);
    await expect(dialog.getByRole("status")).toHaveText("Image saved.");
    await dialog.getByRole("button", { name: "Copy image", exact: true }).click();
    await expect(dialog.getByRole("status")).toHaveText("Image copied.");
    const copied = await page.evaluate(async () => {
      const [item] = await navigator.clipboard.read();
      const blob = await item.getType("image/png");
      return { type: blob.type, size: blob.size };
    });
    expect(copied.type).toBe("image/png");
    expect(copied.size).toBeGreaterThan(0);
    await page.keyboard.press("Escape");
    await expect(dialog).not.toBeVisible();
  }

  await page.getByRole("button", { name: "Send message", exact: true }).click();
  const sent = page.locator("article.user");
  await expect(sent.getByRole("img", { name: "Attached image" })).toBeVisible();
  await expect(sent).not.toContainText(attachmentImageFixture.name);
  await expect(page.getByRole("button", { name: "Send message", exact: true })).toBeVisible();
  await expect.poll(() => page.evaluate(() => (window as unknown as { previewReads: string[] }).previewReads.length)).toBeGreaterThan(0);

  await page.reload();
  if (product === "review") await selectProduct(page, product);
  await page.getByRole("button", { name: "Conversations", exact: true }).click();
  await page.getByRole("button", { name: "What is in the photo?", exact: true }).click();
  await expect(sent.getByRole("img", { name: "Attached image" })).toBeVisible();
  await sent.getByRole("button", { name: "Image preview", exact: true }).click();
  const saved = page.getByRole("dialog", { name: "Image preview", exact: true });
  await expect(saved.getByRole("button", { name: "Save image", exact: true })).toBeEnabled();
  await expect(saved.getByRole("button", { name: "Copy image", exact: true })).toBeEnabled();
  await expect(saved).not.toContainText(attachmentImageFixture.name);
});
