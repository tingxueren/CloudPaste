// Run against a local production build. No live credentials or external requests.
const assert = require("node:assert/strict");
const { chromium } = require(process.env.PLAYWRIGHT_PATH || "playwright");
const origin = "http://127.0.0.1:" + Number(process.argv[2] || 4173);

async function check(browser, action, width) {
  const touch = action.startsWith("tap:");
  const page = await browser.newPage({
    serviceWorkers: "block", viewport: { width, height: 844 }, locale: "zh-CN",
    ...(touch ? { hasTouch: true, isMobile: true, userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1" } : {}),
  });
  page.setDefaultTimeout(6500);
  const errors = [];
  page.on("pageerror", (err) => errors.push(err.message));
  await page.addInitScript(() => localStorage.setItem("admin_token", "fixture"));
  let release, writes = 0;
  const gate = new Promise((resolve) => { release = resolve; });
  const job = { taskId: "fixture", name: "test job", enabled: true, handlerId: "cleanup_upload_sessions", scheduleType: "interval" };
  await page.route("**/*", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin !== origin) return route.abort();
    const path = url.pathname;
    if (path.endsWith("/lute.min.js")) await gate;
    if (path === "/config.js") return route.fulfill({ contentType: "application/javascript", body: "window.appConfig={backendUrl:location.origin}" });
    if (!path.startsWith("/api/")) return route.continue();
    const ok = (data) => route.fulfill({ json: { success: true, data } });
    if (request.method() !== "GET") {
      writes++;
      return route.fulfill({ status: 409, json: { success: false, message: "Fixture conflict" } });
    }
    if (path.includes("settings")) return ok([]);
    if (path === "/api/paste/fixture") {
      const content = action === "flowchart"
        ? ["# Fixture title", "", "~~~flowchart", "", "~~~", "", "~~~flowchart", "st=>start: Start", "e=>end: End", "st->e", "~~~"].join("\n")
        : "# Fixture title";
      return ok({ id: "fixture", slug: "fixture", content, is_public: false });
    }
    if (path === "/api/admin/scheduled/jobs") return ok({ items: [job] });
    return ok({ items: [] });
  });
  try {
    if (action === "flowchart") {
      release();
      await page.goto(origin + "/paste/fixture");
      await page.locator(".markdown-body .language-flowchart svg").first().waitFor();
      assert.equal(await page.locator(".markdown-body .language-flowchart[data-processed=true]").count(), 2);
      assert.equal(writes, 0);
    } else if (action.startsWith("list:") || touch) {
      release();
      const type = action.split(":")[1];
      await page.goto(origin + "/paste/fixture");
      await page.getByRole("button", { name: "编辑内容", exact: true }).first().click();
      const input = page.locator('.vditor-ir [contenteditable="true"]:visible').first();
      await input.getByText("Fixture title", { exact: false }).first().waitFor();
      const button = page.locator('button[data-type="' + type + '"]:visible').first();
      if (touch) await button.tap();
      else await button.click();
      const item = input.locator(type === "ordered-list" ? "ol li" : "ul li").first();
      await item.waitFor();
      assert.match(await item.textContent(), /Fixture title/);
      if (type === "check") assert.equal(await item.locator('input[type="checkbox"]').count(), 1);
      assert.equal(writes, 0);
    } else if (action === "jobs") {
      await page.goto(origin + "/admin/scheduled-jobs");
      const control = (name) => width === 390
        ? page.getByRole("button", { name, exact: true }).first()
        : page.locator('button[title="' + name + '"]:visible').first();
      for (const name of ["立即执行", "禁用", "删除"]) {
        const rejected = page.waitForResponse((r) => r.status() === 409);
        await control(name).click();
        if (name === "删除") await page.getByRole("button", { name, exact: true }).last().click();
        await rejected;
        await page.getByText("Fixture conflict", { exact: true }).last().waitFor();
        await control("禁用").waitFor();
      }
      assert.equal(writes, 3);
    } else {
      const pending = page.waitForRequest("**/lute.min.js");
      await page.goto(origin + "/paste/fixture", { waitUntil: "domcontentloaded" });
      await pending;
      await page.getByRole("button", { name: action, exact: action !== "←" }).first().click();
      const finished = page.waitForResponse("**/lute.min.js");
      release();
      await finished;
      if (action === "TXT") {
        await page.locator(".plain-text-container").waitFor();
        await page.getByRole("button", { name: "MD", exact: true }).first().click();
        await page.locator(".markdown-body h1").filter({ hasText: "Fixture title" }).first().waitFor();
      }
      if (action === "大纲") {
        await page.locator(".outline-panel").waitFor();
        await page.locator(".outline-grid-container .markdown-body h1").filter({ hasText: "Fixture title" }).first().waitFor();
        await page.getByRole("button", { name: "预览", exact: true }).first().click();
        await page.locator(".outline-panel").waitFor({ state: "detached" });
        await page.locator(".markdown-body h1").filter({ hasText: "Fixture title" }).first().waitFor();
      }
      if (action === "←") await page.waitForURL(origin + "/");
      assert.equal(writes, 0);
    }
    // Allow the deferred preview callback / rejected handler to settle.
    await page.waitForTimeout(450);
    assert.deepEqual(errors, []);
    assert.equal(page.context().pages().length, 1);
    console.log(width, action, "OK");
  } finally {
    release();
    await page.close();
  }
}

(async () => {
  const browser = await chromium.launch();
  try {
    await check(browser, "flowchart", 390);
    for (const type of ["list", "ordered-list", "check"]) {
      await check(browser, "list:" + type, 390);
      await check(browser, "tap:" + type, 390);
    }
    for (const width of [390, 1440]) {
      for (const action of ["TXT", "大纲", "←", "jobs"]) await check(browser, action, width);
    }
  } finally { await browser.close(); }
})().catch((error) => { console.error(error); process.exitCode = 1; });
