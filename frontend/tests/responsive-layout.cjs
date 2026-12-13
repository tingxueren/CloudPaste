// Serve a production build on loopback. Every API response is synthetic.
const assert = require("node:assert/strict");
const { chromium } = require(process.env.PLAYWRIGHT_PATH || "playwright");
const origin = "http://127.0.0.1:" + Number(process.argv[2] || 4173);
const title = "LongProjectName".repeat(12);
const item = {
  id: "fixture", slug: "fixture", title, filename: title + ".jpg", size: 68,
  mimetype: "image/jpeg", is_public: false, created_by: "admin:1", created_at: "2026-01-01T00:00:00Z",
};
const pagination = { limit: 20, offset: 0, total: 1 };

async function intercept(route) {
  const { pathname, origin: host } = new URL(route.request().url());
  if (host !== origin) return route.abort();
  if (pathname === "/config.js") return route.fulfill({ contentType: "application/javascript", body: "window.appConfig={backendUrl:location.origin}" });
  if (!pathname.startsWith("/api/")) return route.continue();
  const data = pathname.endsWith("/files") ? { files: [item], pagination }
    : pathname.endsWith("/pastes") ? { results: [item], pagination }
    : pathname.includes("settings") ? []
    : pathname.endsWith("/storage") ? [{ id: "local", name: "Fixture", storage_type: "S3", is_default: true }]
    : { enabled: false, max_upload_size: 100 };
  return route.fulfill({ json: { success: true, data } });
}

async function check(browser, locale) {
  const page = await browser.newPage({ locale, serviceWorkers: "block", viewport: { width: 390, height: 844 } });
  page.setDefaultTimeout(6000);
  const errors = [];
  page.on("pageerror", err => errors.push(err.message));
  await page.addInitScript(lang => {
    localStorage.setItem("language", lang);
    localStorage.setItem("admin_token", "fixture");
  }, locale);
  await page.route("**/*", intercept);
  try {
    for (const [path, ready] of [
      ["/upload", ".recent-actions"],
      ["/admin/text-management", 'a[href="/paste/fixture"]'],
      ["/admin/file-management", 'a[href="/file/fixture"]'],
      ["/admin/scheduled-jobs/create", ".scheduled-job-form"],
      ["/admin/dashboard", ".admin-surface h2"],
    ]) {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(origin + path);
      await page.locator(ready + ":visible").first().waitFor();
      for (const width of [320, 375, 390, 667, 768, 870, 1023, 1024, 1280, 390]) {
        await page.setViewportSize({ width, height: width === 667 ? 375 : 844 });
        await page.waitForTimeout(350); // settle the rail transition after crossing 1024
        const problem = await page.evaluate(() => {
          const root = document.documentElement;
          if (root.scrollWidth > root.clientWidth + 1) return "document overflow";
          const main = document.querySelector(".admin-main");
          if (main && main.scrollWidth > main.clientWidth + 1) return "admin overflow";
          const nav = document.querySelector(".manage-shortcuts");
          if (nav && !!nav.offsetWidth !== (innerWidth < 1024)) return "navigation breakpoint";
          for (const el of document.querySelectorAll(".app-tabs a, .recent-actions button")) {
            if (!el.offsetWidth) continue;
            const box = el.getBoundingClientRect();
            if (box.left < 0 || box.right > innerWidth + 1 || el.scrollWidth > el.clientWidth + 1) return el.innerText;
            if (el.closest(".recent-actions") && (box.height < 40 || box.height > 48)) return "wrapped action";
          }
        });
        assert.equal(problem, undefined, [locale, path, width, problem].join(" "));
        if (width >= 768) continue;
        if (path === "/upload") {
          assert.equal(await page.locator(".recent-actions button:visible").count(), 5);
        } else if (path.endsWith("management")) {
          const row = page.locator(ready + ":visible").first().locator("..");
          const controls = row.locator("button");
          assert.ok(await controls.count() >= 2);
          for (const control of await controls.all()) {
            const box = await control.boundingBox();
            assert.ok(box.width >= 14 && box.x >= 0 && box.x + box.width <= width, path + " link tools");
          }
        } else if (path.endsWith("/create")) {
          const toggle = page.getByRole("button", { name: "JSON", exact: true });
          assert.ok(await toggle.evaluate(el => el.getBoundingClientRect().right <= el.parentElement.getBoundingClientRect().right));
        }
      }
      console.log(locale, path, "resize OK");
    }
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
}

(async () => {
  const browser = await chromium.launch();
  try {
    for (const locale of ["zh-CN", "en-US"]) await check(browser, locale);
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
