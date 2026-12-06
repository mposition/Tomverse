import { test, expect } from "@playwright/test";
import { prepareGuestPage, mockAuthenticatedApi, expectNoHorizontalOverflow } from "./support/app-fixtures";
import { installChatModelStub, restoreActiveConversation, setDeterministicTheme } from "./support/chat-state-fixtures";
import { expectAccessibleContrast } from "./support/ui-audit";

test.setTimeout(120_000);
const tools = [{ name: "search", mode: "read" }, { name: "create_note", mode: "confirm" }];
test.beforeEach(async ({ page, baseURL }) => {
  await prepareGuestPage(page, "ko", "studio", "studio"); await mockAuthenticatedApi(page);
  await page.context().addCookies([{ name: "__tomverse_e2e_auth", value: "1", url: baseURL! },
    { name: "__tomverse_e2e_chat_workspace", value: "1", url: baseURL! }]);
});

for (const theme of ["light", "dark"] as const) {
  test(`plugin consent reserves readable space above provider cards in ${theme}`, async ({ page, baseURL, isMobile }) => {
    await page.setViewportSize({ width: isMobile ? 320 : 1440, height: 900 });
    const account = await mockAuthenticatedApi(page);
    account.theme = theme;
    await setDeterministicTheme(page, theme);
    await page.context().addCookies([{ name: "__tomverse_e2e_analytics", value: "1", url: baseURL! }]);
    await page.setExtraHTTPHeaders({ "cf-ipcountry": "DE" });
    let writes = 0;
    await page.route("**/api/mcp/**", route => {
      if (route.request().method() !== "GET") writes++;
      return route.fulfill({ json: { enabled: false, servers: [], connections: [], invocations: [] } });
    });
    await page.goto("/plugins?lang=ko");
    const notice = page.getByTestId("marketing-consent-slot").getByTestId("chat-consent-notice");
    await expect(notice).toBeVisible();
    // #4451: the phone sentence states the consent condition; desktop keeps its longer copy.
    await expect(notice).toContainText(isMobile ? "동의하면 사용·유입 경로 통계를 수집합니다" : "기능 사용·유입 경로 통계를 수집해", { useInnerText: true });
    const github = page.locator('[data-testid="plugin-card"][data-provider="github"] h3');
    await github.evaluate(element => element.scrollIntoView({ block: "center", behavior: "instant" }));
    expect(await github.evaluate(element => {
      const rect = element.getBoundingClientRect();
      const notice = document.querySelector('[data-testid="chat-consent-notice"]')!.getBoundingClientRect();
      return notice.bottom <= rect.top && element.contains(document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2));
    })).toBe(true);
    await notice.scrollIntoViewIfNeeded();
    expect(await notice.getByRole("link").evaluate(element => element.getClientRects().length)).toBe(1);
    await notice.getByTestId("analytics-consent-decline").click();
    await expect(notice).toHaveCount(0);
    const settingsButton = page.getByTestId("marketing-consent-slot").getByTestId("analytics-settings-button");
    await expect(settingsButton).toBeVisible();
    await settingsButton.click();
    await expect(notice).toBeVisible();
    await expectNoHorizontalOverflow(page);
    expect(writes).toBe(0);
  });
}

test("plugin cards explain capabilities before opening details", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await page.route("**/api/mcp/**", route => route.fulfill({ json: { enabled: false, servers: [], connections: [], invocations: [] } }));
  await page.goto("/plugins?lang=ko");
  const search = page.getByRole("textbox", { name: "플러그인 검색" });
  await expect(page.getByTestId("plugin-card").first()).toBeVisible();
  for (const [provider, explanation] of [["Aiven", "데이터베이스·스트리밍"], ["Airwallex", "결제 API 문서"], ["GitHub", "저장소·이슈·PR"]]) {
    await search.fill(provider);
    const card = page.getByTestId("plugin-card").filter({ has: page.getByRole("heading", { name: provider, exact: true }) });
    await expect(card.getByTestId("plugin-capability")).toContainText(explanation);
    await expect(card.getByTestId("plugin-capability")).toBeVisible();
    await expectNoHorizontalOverflow(page);
  }
});

test("Korean Atlassian cards distinguish existing connections from the recommended new profile", async ({ page }) => {
  await page.route("**/api/mcp/connections", route => route.fulfill({ json: {
    enabled: true, connections: [], invocations: [], servers: [
      { id: "atlassian", name: "Atlassian", origin: "https://mcp.atlassian.com", auth: "oauth", atlassianVersion: "v1" },
      { id: "atlassian-2", name: "Atlassian · mcp.atlassian.com/v2/mcp", origin: "https://mcp.atlassian.com", auth: "oauth", atlassianVersion: "v2" },
    ],
  } }));
  await page.goto("/plugins?lang=ko");
  const search = page.getByRole("textbox", { name: "플러그인 검색" });
  await search.fill("Atlassian");
  const cards = page.locator('[data-testid="plugin-card"][data-provider="atlassian"]');
  await expect(cards).toHaveCount(2);
  const v1 = cards.filter({ has: page.getByRole("heading", { name: "Atlassian MCP v1", exact: true }) });
  const v2 = cards.filter({ has: page.getByRole("heading", { name: "Atlassian MCP v2", exact: true }) });
  await expect(v1.getByTestId("plugin-capability")).toContainText("기존 Jira·Confluence v1 연결");
  await expect(v2.getByTestId("plugin-capability")).toContainText("새 Jira·Confluence 연결에 권장");
  await expect(v1.getByText("https://mcp.atlassian.com/v1/mcp/authv2", { exact: true })).toBeVisible();
  await expect(v2.getByText("https://mcp.atlassian.com/v2/mcp", { exact: true })).toBeVisible();

  await search.fill("Atlassian MCP v2");
  await expect(cards).toHaveCount(1);
  await v2.getByRole("button", { name: "연결", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("combobox")).toHaveValue("atlassian-2");
  await expect(dialog.getByText("https://mcp.atlassian.com/v2/mcp", { exact: true })).toBeVisible();
  await expectNoHorizontalOverflow(page);
});

test("@ui-risk mobile plugin header exposes global navigation and the current page", async ({ page, isMobile }) => {
  test.skip(!isMobile, "The header menu is a mobile entry point.");
  await page.setViewportSize({ width: 320, height: 800 });
  await page.route("**/api/mcp/connections", route => route.fulfill({ json: { enabled: true, servers: [], connections: [], invocations: [] } }));
  await page.goto("/plugins?lang=ko");
  const trigger = page.getByTestId("plugin-navigation-menu");
  const navigation = page.getByTestId("plugin-mobile-navigation");
  await expect(trigger).toBeVisible();
  await trigger.click();
  await expect(navigation).toBeVisible();
  await expect(navigation.getByRole("link", { name: "플러그인", exact: true })).toHaveAttribute("aria-current", "page");
  await expect(navigation.getByRole("link", { name: "Chat", exact: true })).toHaveAttribute("href", "/chat?lang=ko");
  await expect(navigation.getByRole("link", { name: "Review", exact: true })).toHaveAttribute("href", "/review?lang=ko");
  await expect(navigation.getByRole("link", { name: "설정", exact: true })).toHaveAttribute("href", "/review?lang=ko&settings=account");
  await expectNoHorizontalOverflow(page);
  await page.keyboard.press("Escape");
  await expect(navigation).toBeHidden();
  await expect(trigger).toBeFocused();
  await trigger.press("Enter");
  await expect(navigation).toBeVisible();
  await navigation.getByRole("link", { name: "Chat", exact: true }).click();
  await expect(page).toHaveURL(/\/chat\?lang=ko$/, { timeout: 15_000 });
  await page.goto("/plugins?lang=ko");
  await trigger.click();
  await navigation.getByRole("link", { name: "설정", exact: true }).click();
  await expect(page).toHaveURL(/\/review(?:\?|$)/, { timeout: 15_000 });
  await expect(page.getByRole("dialog", { name: /User Settings|사용자 설정/ })).toBeVisible({ timeout: 10_000 });
});
for (const theme of ["light", "dark"] as const) {
  test(`@ui-risk plugin navigation drawer shows chat history and account settings in ${theme}`, async ({ page, isMobile }) => {
    test.skip(isMobile, "The navigation rail drawer is the desktop entry point.");
    await page.setViewportSize({ width: 1024, height: 800 });
    const account = await mockAuthenticatedApi(page);
    account.theme = theme;
    await setDeterministicTheme(page, theme);
    await page.route("**/api/mcp/connections", route => route.fulfill({ json: { enabled: true, servers: [], connections: [], invocations: [] } }));
    await page.goto("/plugins?lang=ko");
    await page.locator(".review-navigation-history").click();
    const drawer = page.locator(".review-history-drawer");
    const panel = drawer.getByTestId("workspace-account-panel");
    const historyLink = panel.getByRole("link", { name: "채팅 기록 열기", exact: true });
    await expect(panel).toBeVisible();
    await expect(historyLink).toHaveAttribute("href", "/chat?lang=ko");
    // The drawer is a solid surface, not a transparent layer over the blurred page.
    expect(await drawer.evaluate(node => getComputedStyle(node).backgroundColor)).not.toMatch(/^(transparent|rgba\(0, 0, 0, 0\))$/);
    await expectAccessibleContrast(historyLink, `plugin drawer history link (${theme})`);
    await page.keyboard.press("Escape");
    await expect(drawer).toBeHidden();
    // Settings in the rail reaches the settings modal that lives in the drawer's account panel.
    await page.locator(".review-navigation > button").filter({ hasText: "설정" }).click();
    await expect(page.getByRole("dialog", { name: /User Settings|사용자 설정/ })).toBeVisible({ timeout: 10_000 });
  });
}

test("@ui-risk Chat sends a connector only after an explicit conversation selection", async ({ page }) => {
  await mockAuthenticatedApi(page, { productKey: "chat", selectedModels: ["gpt-5-6-luna"], selectionMode: "manual", messages: [] });
  await restoreActiveConversation(page);
  await installChatModelStub(page, { "gpt-5-6-luna": { kind: "success", chunks: ["Synthetic connector answer."] } });
  await page.route("**/api/mcp/connections", route => route.fulfill({ json: { enabled: true, servers: [], invocations: [],
    connections: [{ id: "explicit-connection", serverId: "synthetic", name: "Synthetic workspace", status: "connected", version: 1, grants: tools, catalog: tools }] } }));
  await page.route("**/api/chat/context", route => route.fulfill({ json: { ok: true, contextBundle: null, memoryUsedCount: 0 } }));
  await page.goto("/chat?lang=ko");
  await expect(page.getByTestId("chat-textarea")).toBeVisible();
  await page.getByTestId("chat-plugin-picker").click();
  await page.getByTestId("chat-plugin-select").selectOption("explicit-connection");
  await page.keyboard.press("Escape");
  await page.getByTestId("chat-textarea").fill("Find the synthetic release owner.");
  await page.getByTestId("chat-send-button").click();
  await expect(page.getByText("Synthetic connector answer.", { exact: true })).toBeVisible();
  const requests = await page.evaluate(() => (window as unknown as { __chatModelStubRequests: Array<{ body: Record<string, unknown> }> }).__chatModelStubRequests);
  expect(JSON.stringify(requests)).toContain("explicit-connection");
  await expectNoHorizontalOverflow(page);
});
test("@ui-risk plugin inventory shows logos, explicit permissions and one-action approval", async ({ page }) => {
  let connection = { id: "local-connection", serverId: "github", name: "GitHub", status: "connected", version: 1, catalog: tools, grants: tools };
  let pending = true, approvals = 0;
  await page.route("**/api/mcp/**", async route => {
    const req = route.request();
    if (req.method() === "POST" && req.url().includes("/invocations/")) { approvals++; pending = false; return route.fulfill({ json: { status: "ok" } }); }
    if (req.method() === "DELETE") connection = { ...connection, status: "disconnected", grants: [] };
    if (req.method() === "PATCH") connection = { ...connection, version: 2, grants: req.postDataJSON().tools.map((name: string) => tools.find(t => t.name === name)) };
    if (req.method() !== "GET") return route.fulfill({ json: { status: "saved" } });
    return route.fulfill({ json: { enabled: true, servers: [{ id: "github", name: "GitHub", auth: "bearer", origin: "https://api.githubcopilot.com" }], connections: [connection],
      invocations: pending ? [{ id: "local-approval", connectionId: connection.id, toolName: "create_note", state: "pending", arguments: { text: "Synthetic note only" }, expiresAt: "2099-01-01" }] : [] } });
  });
  await page.goto("/plugins?lang=ko");
  await expect(page.getByRole("heading", { name: "플러그인", level: 1, exact: true })).toBeVisible();
  const nav = page.getByTestId("navigation-plugins"); await expect(nav).toHaveAttribute("aria-current", "page");
  await expect(page.locator('[data-testid="plugin-card"] img[src$="/plugins/providers/github.png"]')).toBeVisible();
  await page.getByTestId("plugin-card").filter({ hasText: "GitHub" }).getByRole("button", { name: "권한 관리" }).click();
  await expect(page.getByRole("checkbox").first()).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await page.screenshot({ path: test.info().outputPath("plugins-connected.png"), fullPage: true });
  const tabs = page.viewportSize()!.width < 768 ? page.locator('nav[aria-label="플러그인"]').last() : page.locator('aside nav').first();
  await tabs.getByRole("button", { name: /승인 대기/ }).click();
  await expect(page.getByTestId("plugin-approval")).toContainText("Synthetic note only");
  await page.getByRole("button", { name: "이 작업 실행 승인" }).click();
  expect(approvals).toBe(1); await expect(page.getByRole("button", { name: "이 작업 실행 승인" })).toHaveCount(0);
  await page.getByRole("button", { name: "연결 해제", exact: true }).click();
  await expect(page.getByRole("checkbox").first()).toHaveCount(0);
  await expectNoHorizontalOverflow(page);
});
test("@ui-risk add dialog clears a cancelled credential and supports dark mode", async ({ page }) => {
  await page.route("**/api/mcp/connections", route => route.fulfill({ json: { enabled: true,
    servers: [{ id: "github", name: "GitHub", auth: "bearer", origin: "https://api.githubcopilot.com" }], connections: [], invocations: [] } }));
  await page.goto("/plugins?lang=ko");
  await page.getByRole("button", { name: "MCP 연결 추가" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.getByTestId("plugin-credential").fill("synthetic-not-a-real-token");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByRole("button", { name: "MCP 연결 추가" }).click();
  await expect(page.getByTestId("plugin-credential")).toHaveValue("");
  await page.keyboard.press("Escape");
  await page.evaluate(() => document.documentElement.classList.add("dark"));
  await expectNoHorizontalOverflow(page);
  await page.screenshot({ path: test.info().outputPath("plugins-dark.png"), fullPage: true });
});

test("@ui-risk OAuth requires an explicit connect action and never asks for a token", async ({ page }) => {
  let starts = 0;
  await page.route("**/api/mcp/connections", route => route.fulfill({ json: { enabled: true,
    servers: [{ id: "github", name: "GitHub", auth: "oauth", origin: "https://api.githubcopilot.com" }], connections: [], invocations: [] } }));
  await page.route("**/api/mcp/oauth/start", route => { starts++; return route.fulfill({ json: { status: "authorization_required", authorizationUrl: "https://oauth.example/authorize?state=synthetic" } }); });
  await page.route("https://oauth.example/**", route => route.fulfill({ contentType: "text/html", body: "Synthetic authorization page" }));
  await page.goto("/plugins?lang=ko");
  expect(starts).toBe(0);
  await page.getByRole("button", { name: "MCP 연결 추가" }).click();
  await expect(page.getByTestId("plugin-credential")).toHaveCount(0);
  await expect(page.getByRole("dialog")).toContainText("서비스로 이동해");
  await page.getByRole("dialog").getByRole("button", { name: "연결", exact: true }).click();
  await page.waitForURL("https://oauth.example/authorize?state=synthetic"); expect(starts).toBe(1);
});
test("@ui-risk OAuth sends only the scopes the user chose and shows them on the connection", async ({ page }) => {
  const starts: unknown[] = [];
  let connections: unknown[] = [];
  await page.route("**/api/mcp/connections", route => route.fulfill({ json: { enabled: true,
    servers: [{ id: "linear", name: "Linear", auth: "oauth", origin: "https://mcp.linear.app", scopes: ["read", "write", "openid", "email"], defaultScopes: ["read", "write"] }],
    connections, invocations: [] } }));
  await page.route("**/api/mcp/oauth/start", route => {
    starts.push(route.request().postDataJSON());
    connections = [{ id: "scoped-connection", serverId: "linear", name: "Linear", status: "connected", version: 1, catalog: tools, grants: [], scopes: ["read", "email"] }];
    return route.fulfill({ json: { status: "connected", connection: { id: "scoped-connection", catalog: tools, version: 1 } } });
  });
  await page.goto("/plugins?lang=ko");
  await page.getByRole("button", { name: "MCP 연결 추가" }).click();
  const dialog = page.getByRole("dialog"), picker = dialog.getByTestId("plugin-scope-picker");
  await expect(picker).toContainText("허용할 권한");
  const scope = (name: string) => picker.getByRole("checkbox", { name });
  await expect(scope("read")).toBeChecked(); await expect(scope("write")).toBeChecked(); await expect(scope("email")).not.toBeChecked();
  await scope("read").uncheck(); await scope("write").uncheck();
  await expect(picker.getByRole("alert")).toHaveText("권한을 하나 이상 고르세요.");
  await expect(dialog.getByRole("button", { name: "연결", exact: true })).toBeDisabled();
  await scope("email").check(); await scope("read").check();
  await expectNoHorizontalOverflow(page);
  await dialog.getByRole("button", { name: "연결", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  expect(starts).toEqual([{ serverId: "linear", scopes: ["read", "email"] }]);
  await expect(page.getByTestId("plugin-granted-scopes")).toHaveText("허용한 권한: read, email");
});
test("@ui-risk OAuth scope picker stops at the per-connection limit", async ({ page }) => {
  const scopes = Array.from({ length: 70 }, (_, index) => `scope-${index}.read`);
  await page.route("**/api/mcp/connections", route => route.fulfill({ json: { enabled: true,
    servers: [{ id: "cloudflare", name: "Cloudflare", auth: "oauth", origin: "https://mcp.cloudflare.com", scopes, defaultScopes: [] }], connections: [], invocations: [] } }));
  await page.goto("/plugins?lang=ko");
  await page.getByRole("button", { name: "MCP 연결 추가" }).click();
  const picker = page.getByRole("dialog").getByTestId("plugin-scope-picker");
  await expect(picker.getByRole("checkbox", { checked: true })).toHaveCount(0);
  for (const scope of scopes.slice(0, 64)) await picker.getByRole("checkbox", { name: scope, exact: true }).check();
  await expect(picker.getByTestId("plugin-scope-limit")).toHaveText("한 연결에 권한은 최대 64개까지 고를 수 있습니다.");
  await expect(picker.getByRole("checkbox", { name: "scope-64.read", exact: true })).toBeDisabled();
  await picker.getByRole("checkbox", { name: "scope-0.read", exact: true }).uncheck();
  await expect(picker.getByRole("checkbox", { name: "scope-64.read", exact: true })).toBeEnabled();
  await expectNoHorizontalOverflow(page);
});
test("@ui-risk disabled preview and add dialog remain accessible without exposing credentials", async ({ page }) => {
  await page.route("**/api/mcp/connections", route => route.fulfill({ json: { enabled: false, servers: [], connections: [], invocations: [] } }));
  await page.goto("/plugins?lang=ko");
  await expect(page.getByRole("button", { name: "MCP 연결 추가" })).toBeDisabled();
  await expect(page.getByText("현재 환경에서는 연결 미리보기가 꺼져 있습니다.")).toBeVisible();
  await expect(page.getByText("대화 전체와 메모리를 자동 공유하지 않습니다.", { exact: false }).first()).toBeAttached();
  await expect(page.getByText("도구 메타데이터만으로 권한이 부여되지는 않습니다.", { exact: false }).first()).toBeAttached();
  await expect(page.getByText("저장된 인증 정보를 지웁니다.", { exact: false }).first()).toBeAttached();
  await expectNoHorizontalOverflow(page);
  await page.screenshot({ path: test.info().outputPath("plugins-disabled.png"), fullPage: true });
});

test("@ui-risk provider catalog searches both directories without presenting listings as live connections", async ({ page, isMobile }) => {
  if (isMobile) await page.setViewportSize({ width: 320, height: 800 });
  let requests = 0;
  await page.route("**/api/mcp/**", route => {
    if (route.request().method() !== "GET") requests++;
    return route.fulfill({ json: { enabled: false, servers: [], connections: [], invocations: [] } });
  });
  await page.goto("/plugins?lang=ko");
  const search = page.getByRole("textbox", { name: "플러그인 검색" });
  await search.fill("Figma");
  const card = page.getByTestId("plugin-card").filter({ has: page.getByRole("heading", { name: "Figma", exact: true }) });
  await expect(card).toBeVisible();
  for (const theme of ["light", "dark"] as const) {
    await page.locator("html").evaluate((element, value) => element.classList.toggle("dark", value === "dark"), theme);
    const category = card.locator("p").first();
    const setup = card.getByText("서버 설정 필요", { exact: true });
    await expect(category).toHaveCSS("font-size", "14px");
    await expect(setup).toHaveCSS("font-size", "13px");
    const badges = card.locator("span").filter({ hasText: /^(Codex|Claude Code)$/ });
    expect(await badges.count()).toBeGreaterThan(0);
    for (const badge of await badges.all()) await expect(badge).toHaveCSS("font-size", "12px");
    for (const text of [category, setup, ...await badges.all()]) {
      const sample = await expectAccessibleContrast(text, `${theme} plugin card text`);
      expect(sample.ratio).toBeGreaterThanOrEqual(4.5);
    }
  }
  await expect(card.locator("img")).toHaveAttribute("src", /\/plugins\/providers\/figma\.png$/);
  await expect(card.getByRole("button", { name: "연결", exact: true })).toHaveCount(0);
  await card.getByRole("button", { name: "상세 정보" }).click();
  await expect(page.getByRole("link", { name: "공급자 문서" })).toHaveAttribute("href", /^https:\/\//);
  await expect(page.getByText("원격 MCP 주소가 공개된 공급자입니다.", { exact: false })).toBeVisible();
  await search.fill("Gmail");
  await page.getByRole("combobox", { name: "디렉터리", exact: true }).selectOption("openai");
  await expect(page.getByTestId("plugin-card").filter({ hasText: "Gmail" })).toBeVisible();
  await page.getByRole("combobox", { name: "분류", exact: true }).selectOption("security");
  await expect(page.getByText("일치하는 플러그인이 없습니다.")).toBeVisible();
  expect(requests).toBe(0);
  await expectNoHorizontalOverflow(page);
  await page.getByRole("combobox", { name: "분류", exact: true }).selectOption("all");
  await page.getByRole("combobox", { name: "디렉터리", exact: true }).selectOption("all");
  await search.fill("");
  await page.screenshot({ path: test.info().outputPath("plugins-color.png"), fullPage: false });
});

test("@ui-risk a signed-in user connects their own MCP server URL and every tool needs confirmation", async ({ page }) => {
  const customId = "custom-0123456789abcdef01234567";
  const catalog = [{ name: "search", mode: "confirm" }];
  let inventory: Record<string, unknown> = { enabled: true, customEnabled: true, servers: [], connections: [], invocations: [] };
  const posts: unknown[] = [];
  await page.route("**/api/mcp/connections", route => {
    if (route.request().method() !== "POST") return route.fulfill({ json: inventory });
    const body = route.request().postDataJSON() as { custom?: { url?: string } };
    posts.push(body);
    if (body.custom?.url === "https://intranet.example.com/mcp") return route.fulfill({ status: 400, json: { code: "unsafe_address" } });
    inventory = { ...inventory, servers: [{ id: customId, name: "Team tools", auth: "bearer", origin: "https://mcp.example.com", custom: true }],
      connections: [{ id: "custom-connection", serverId: customId, name: "Team tools", status: "connected", version: 1, grants: [], catalog }] };
    return route.fulfill({ json: { id: "custom-connection", catalog, version: 1 } });
  });
  await page.goto("/plugins?lang=ko");
  const card = page.locator('[data-testid="plugin-card"][data-provider="custom"]');
  await expect(card).toContainText("내 서버 URL 입력");
  await card.getByTestId("plugin-custom-add").click();
  const dialog = page.getByRole("dialog", { name: "MCP 연결 추가" });
  await expect(dialog).toContainText("모든 도구 실행은 매번 승인해야 합니다");
  await dialog.getByTestId("plugin-custom-url").fill("https://intranet.example.com/mcp");
  await dialog.getByTestId("plugin-connect-submit").click();
  await expect(page.getByRole("alert").filter({ hasText: "사용할 수 없는 주소입니다. 공개 HTTPS MCP 서버 URL을 입력하세요." })).toBeVisible();
  await dialog.getByTestId("plugin-custom-url").fill("https://mcp.example.com/mcp");
  await dialog.getByTestId("plugin-custom-name").fill("Team tools");
  await dialog.getByTestId("plugin-custom-auth").selectOption("bearer");
  await dialog.getByTestId("plugin-credential").fill("separate-connector-token");
  await dialog.getByTestId("plugin-connect-submit").click();
  await expect(dialog).toHaveCount(0);
  expect(posts).toEqual([
    { custom: { url: "https://intranet.example.com/mcp", auth: "none" } },
    { custom: { url: "https://mcp.example.com/mcp", auth: "bearer", name: "Team tools" }, credential: "separate-connector-token" },
  ]);
  const detail = page.getByRole("complementary", { name: "권한 관리" });
  await expect(detail.getByRole("heading", { name: "Team tools" })).toBeVisible();
  await expect(detail.getByText("search", { exact: true })).toBeVisible();
  await expect(detail.getByText("매번 실행 확인", { exact: true })).toBeVisible();
  await expect(page.locator(`[data-testid="plugin-card"][data-provider="${customId}"]`)).toContainText("https://mcp.example.com");
  await expectNoHorizontalOverflow(page);
});

test("Korean Airwallex cards name the environment before opening the connection form", async ({ page }) => {
  await page.route("**/api/mcp/connections", route => route.fulfill({ json: {
    enabled: true, connections: [], invocations: [], servers: [
      { id: "airwallex", name: "Airwallex", origin: "https://mcp.sandbox.airwallex.com", auth: "oauth" },
      { id: "airwallex-2", name: "Airwallex · mcp.airwallex.com/mcp", origin: "https://mcp.airwallex.com", auth: "oauth" },
    ],
  } }));
  await page.goto("/plugins?lang=ko");
  const search = page.getByRole("textbox", { name: "플러그인 검색" });
  await search.fill("Airwallex");
  const cards = page.locator('[data-testid="plugin-card"][data-provider="airwallex"]');
  await expect(cards).toHaveCount(2);
  for (const { title, origin, id } of [
    { title: "Airwallex · 테스트 환경", origin: "https://mcp.sandbox.airwallex.com", id: "airwallex" },
    { title: "Airwallex · 운영 환경", origin: "https://mcp.airwallex.com", id: "airwallex-2" },
  ]) {
    const card = cards.filter({ has: page.getByRole("heading", { name: title, exact: true }) });
    await expect(card.getByText(origin, { exact: true })).toBeVisible();
    await card.getByRole("button", { name: "연결", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "MCP 연결 추가" });
    await expect(dialog.getByRole("combobox")).toHaveValue(id);
    await expect(dialog.locator("option:checked")).toHaveText(title);
    await expect(dialog.getByText(origin, { exact: true })).toBeVisible();
    await dialog.getByRole("button", { name: "닫기", exact: true }).click();
  }
  await expectNoHorizontalOverflow(page);
});
