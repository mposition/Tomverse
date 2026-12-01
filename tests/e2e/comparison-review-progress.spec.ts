import { expect, test } from "@playwright/test";
import { mockAuthenticatedApi, prepareGuestPage, expectNoHorizontalOverflow } from "./support/app-fixtures";
import { mockComparisonReview, mockConversationHistory, openReviewConversation, reviewModels } from "./support/comparison-review-fixtures";

for (const outcome of ["dual", "primary-only", "failed"] as const) {
  test(`AI Review displays primary before a ${outcome} terminal outcome`, async ({ page }) => {
    await prepareGuestPage(page, "ko");
    await mockAuthenticatedApi(page, { selectedModels: reviewModels });
    await mockConversationHistory(page);
    const api = await mockComparisonReview(page, { withSecondary: outcome !== "primary-only" });
    const finalizes = outcome !== "failed";
    await page.addInitScript(({ finalizes }) => {
      const realFetch = window.fetch.bind(window);
      window.fetch = async (input, init) => {
        const response = await realFetch(input, init);
        if (!String(input).endsWith("/comparison-reviews") || init?.method !== "POST" || !response.ok) return response;
        const final = await response.json();
        const encoder = new TextEncoder();
        return new Response(new ReadableStream({ start(controller) {
          controller.enqueue(encoder.encode(`${JSON.stringify({ type: "primary", data: {
            ...final, id: undefined, reviewItems: undefined, persisted: false,
            result: { primary: final.result.primary, secondary: null, agreement: null },
          } })}\n`));
          (window as unknown as { finishReviewFixture: () => void }).finishReviewFixture = () => {
            controller.enqueue(encoder.encode(`${JSON.stringify(finalizes
              ? { type: "complete", data: final }
              : { type: "error", data: { error: "Final save failed", code: "COMPARISON_REVIEW_FAILED" } })}\n`));
            controller.close();
          };
        } }), { headers: { "Content-Type": "application/x-ndjson" } });
      };
    }, { finalizes });
    await page.goto("/review");
    await openReviewConversation(page);
    await page.getByRole("button", { name: "AI 답변 교차검토" }).click();
    const dialog = page.getByRole("dialog", { name: "AI 답변 교차검토" });
    await dialog.getByRole("button", { name: /교차검토 실행/ }).click();
    await expect(dialog.getByTestId("ai-review-secondary-pending")).toBeVisible();
    await expect(dialog.locator('[data-testid="ai-review-workspace"]:visible')).toBeVisible();
    await expect(dialog.getByRole("tab", { name: /검토자 2/ })).toHaveCount(0);
    const singleResult = dialog.getByTestId("ai-review-single-result");
    await expect(singleResult).toHaveCount(0);
    await expect(dialog.getByTestId("ai-review-guest-not-saved")).toHaveCount(0);
    await expectNoHorizontalOverflow(page);
    await page.evaluate(() => (window as unknown as { finishReviewFixture: () => void }).finishReviewFixture());
    await expect(dialog.getByTestId("ai-review-secondary-pending")).toHaveCount(0);
    if (outcome === "dual") {
      await expect(dialog.getByRole("tab", { name: /검토자 2/ })).toBeVisible();
    } else if (outcome === "primary-only") {
      await expect(singleResult).toHaveText("검토가 종료되었습니다. 검토자 한 명의 결과를 확인할 수 있습니다.");
      await expect(dialog.locator('[data-testid="ai-review-workspace"]:visible')).toBeVisible();
      await expect(dialog.getByTestId("comparison-review-error")).toHaveCount(0);
    } else {
      await expect(dialog.getByTestId("comparison-review-error")).toContainText("다시 실행하기 전에 검토 상태를 확인해 주세요.");
      await expect(dialog.locator('[data-testid="ai-review-workspace"]:visible')).toBeVisible();
    }
    if (outcome !== "dual") await expect(dialog.getByRole("tab", { name: /검토자 2/ })).toHaveCount(0);
    if (outcome !== "primary-only") await expect(singleResult).toHaveCount(0);
    expect(api.getRunCount()).toBe(1);
  });
}
