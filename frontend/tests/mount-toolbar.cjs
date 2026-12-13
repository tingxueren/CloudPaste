// Run on a local production build. Use synthetic content and block non-local requests.
const assert = require("node:assert/strict");
const { chromium } = require(process.env.PLAYWRIGHT_PATH || "playwright");
const origin = "http://127.0.0.1:" + Number(process.argv[2] || 4173);

async function check(browser, locale, theme) {
  const page = await browser.newPage({ locale, serviceWorkers: "block", viewport: { width: 870, height: 850 } });
  const errors = [];
  page.setDefaultTimeout(6000);
  page.on("pageerror", (error) => errors.push(error.message));
  await page.addInitScript(({ locale, theme }) => {
    localStorage.setItem("language", locale);
    localStorage.setItem("themeMode", theme);
    localStorage.setItem("admin_token", "fixture");
  }, { locale, theme });
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname === "/config.js") return route.fulfill({ contentType: "application/javascript", body: "window.appConfig={backendUrl:location.origin}" });
    if (!url.pathname.startsWith("/api/")) return route.continue();
    const data = url.pathname.includes("settings") ? [] : { path: "/documents", isDirectory: true, items: [], enabled: false };
    return route.fulfill({ json: { success: true, data } });
  });

  try {
    await page.goto(origin + "/mount-explorer/documents");
    const bar = page.locator(".mount-explorer-container .header").first();
    const search = bar.locator(".mount-header-actions > button").first();
    const settings = bar.locator(".mount-header-actions > button").last();
    const label = locale === "zh-CN" ? "搜索文件名..." : "Search files...";
    await search.getByText(label, { exact: true }).waitFor();
    for (const width of [870, 320, 390, 639, 640, 768, 869, 1023, 1024, 1440]) {
      await page.setViewportSize({ width, height: 850 });
      await page.waitForTimeout(250); // allow the responsive width transition to settle
      const info = await bar.evaluate((header) => {
        const [button, gear] = header.querySelectorAll(".mount-header-actions > button");
        const bounds = button.getBoundingClientRect();
        const children = [...button.children].filter((el) => el.getClientRects().length);
        return {
          fits: children.every((el) => {
            const rect = el.getBoundingClientRect();
            return rect.width >= 1 && rect.left >= bounds.left && rect.right <= bounds.right &&
              rect.top >= bounds.top && rect.bottom <= bounds.bottom;
          }),
          visible: children.map((el) => el.tagName.toLowerCase()),
          width: bounds.width,
          gap: gear.getBoundingClientRect().left - bounds.right,
          leftGap: bounds.left - header.querySelector("h2").getBoundingClientRect().right,
          right: gear.getBoundingClientRect().right,
        };
      });
      const state = JSON.stringify({ width, locale, theme, info });
      assert.ok(info.fits && info.width >= 42 && info.gap >= 4 && info.leftGap >= 0 && info.right <= width, state);
      assert.equal(info.visible.includes("span"), width >= 640, state);
      assert.equal(info.visible.includes("kbd"), width >= 1024, state);
      assert.ok(info.visible.includes("svg"), state);
      const more = bar.locator('button[aria-expanded]');
      assert.equal(await more.isVisible(), width < 768, state);
      if (width === 320 || width === 390) {
        await more.hover();
        await page.waitForTimeout(200);
        assert.equal(await more.getAttribute("aria-expanded"), "false");
        await more.click();
        const items = bar.locator(".compact-tools button");
        await items.first().waitFor();
        await items.first().hover();
        await page.waitForTimeout(350);
        assert.equal(await more.getAttribute("aria-expanded"), "true");
        assert.ok(await items.count() >= 4);
        for (const item of await items.all()) await item.click({ trial: true });
        await bar.locator("h2").click();
        await items.first().waitFor({ state: "hidden" });
      }
      if ([390, 870, 1024].includes(width)) {
        await search.click();
        const input = page.getByPlaceholder(label, { exact: true });
        await input.fill("sample");
        await page.keyboard.press("Escape");
        await input.waitFor({ state: "hidden" });
      }
    }
    await page.keyboard.press("Control+k");
    await page.getByPlaceholder(label, { exact: true }).waitFor();
    await page.keyboard.press("Escape");
    await settings.click();
    await page.getByRole("heading", { name: await settings.getAttribute("title"), exact: true }).waitFor();
    const drawer = page.locator(".mount-settings-drawer");
    for (const [width, height] of [[390, 844], [667, 375], [844, 390]]) {
      await page.setViewportSize({ width, height });
      await drawer.locator("button").first().click({ trial: true });
      await drawer.locator("button").last().click({ trial: true });
      const close = await drawer.locator("button").first().boundingBox();
      assert.ok(close.y >= 0 && close.y + close.height <= height && close.x + close.width <= width);
    }
    await drawer.locator("button").first().click();
    await drawer.waitFor({ state: "hidden" });
    if (locale === "zh-CN") {
      await page.locator('button[title="上传"]:visible').first().click();
      const panel = page.locator(".safe-dialog:visible").last();
      await panel.waitFor();
      const close = panel.locator("button").first();
      for (const width of [844, 667]) {
        await page.setViewportSize({ width, height: 390 });
        await close.click({ trial: true });
        const bounds = await close.boundingBox();
        assert.ok(bounds.y >= 0 && bounds.y + bounds.height <= 390);
      }
      await close.click();
      await panel.waitFor({ state: "hidden" });
    }
    assert.deepEqual(errors, []);
    console.log(locale, theme, "10 widths, search, shortcut and settings OK");
  } finally { await page.close(); }
}

(async () => {
  const browser = await chromium.launch();
  try {
    for (const locale of ["zh-CN", "en-US"]) {
      for (const theme of ["dark", "light"]) await check(browser, locale, theme);
    }
  } finally { await browser.close(); }
})().catch((error) => { console.error(error); process.exitCode = 1; });
