// Run against a local production build. The API and all credentials are fixtures.
const assert = require("node:assert/strict");
const { chromium } = require(process.env.PLAYWRIGHT_PATH || "playwright");
const origin = "http://127.0.0.1:" + Number(process.argv[2] || 4173);

async function test(browser, mode) {
  const page = await browser.newPage({ locale: "zh-CN", serviceWorkers: "block", viewport: { width: 390, height: 844 } });
  page.setDefaultTimeout(8000);
  const traffic = [], chunks = [], errors = [];
  const retry = mode === "list" ? /\/FileView-.*\.js$/ : /\/UppyShareUploader-.*\.js$/;
  let dropped = false;
  page.on("pageerror", error => errors.push(error.message));
  const anonymous = ["guest", "cached"].includes(mode);
  const installed = ["installed", "conserve", "guest", "denied"].includes(mode);
  await page.addInitScript(({ mode, anonymous, installed }) => {
    if (mode === "key") localStorage.setItem("api_key", "fixture-key");
    else if (!anonymous) localStorage.setItem("admin_token", "fixture");
    if (mode === "cached") localStorage.setItem("cloudpaste-guest-disabled:" + location.origin, Date.now());
    if (installed) Object.defineProperty(navigator, "standalone", { value: true });
    if (mode === "conserve") Object.defineProperty(navigator, "connection", { value: { saveData: true } });
  }, { mode, anonymous, installed });

  let resume, acknowledge;
  const beforeUI = new Promise(resolve => { resume = resolve; });
  const checked = new Promise(resolve => { acknowledge = resolve; });
  const file = { id: "fixture", filename: "fixture.txt", slug: "fixture", is_public: false, mimetype: "text/plain", size: 3 };
  const reads = path => traffic.filter(item => item.path === "/api/" + path);
  await page.route("**/*", async route => {
    const req = route.request();
    const { pathname: path, origin: dest } = new URL(req.url());
    if (dest !== origin) return route.abort();
    if (path === "/config.js") return route.fulfill({ contentType: "application/javascript", body: "window.appConfig={backendUrl:location.origin}" });
    if (path.startsWith("/assets/")) chunks.push(path);
    // A failed warm request must not poison the actual module import.
    if (["installed", "list"].includes(mode) && retry.test(path) && !dropped) {
      dropped = true;
      return route.abort();
    }
    if (mode === "switch" && /\/mobile-startup-.*\.js$/.test(path)) await beforeUI;
    if (!path.startsWith("/api/")) return route.continue();
    traffic.push({ path, auth: req.headers().authorization, method: req.method() });
    const ok = data => route.fulfill({ json: { success: true, data } });
    if (path === "/api/test/admin-token") {
      acknowledge();
      if (mode === "denied") return route.fulfill({ status: 401, json: { success: false, code: 401 } });
      if (mode === "fallback" && reads("test/admin-token").length === 1) return route.abort();
    }
    if (path === "/api/admin/settings") return ok([]);
    if (path === "/api/storage") return ok([{ id: "local", name: "Test", storage_type: "S3", is_default: true }]);
    if (path === "/api/system/max-upload-size") return ok({ max_upload_size: 100 });
    if (path === "/api/files") return ok({ files: [file], pagination: { limit: 20, offset: 0, total: 1 } });
    if (path === "/api/share/get/fixture") return ok(file);
    if (path === "/api/s/fixture") return route.fulfill({ contentType: "text/plain", body: "abc" });
    return ok({ enabled: false });
  });
  try {
    const adminPage = mode === "list" || mode === "denied";
    await page.goto(origin + (adminPage ? "/admin/file-management" : "/"), { waitUntil: "commit" });
    if (mode === "switch") {
      await Promise.race([checked, page.waitForTimeout(5000)]);
      assert.equal(reads("test/admin-token").length, 1, "validation must start before main bundle");
      await page.evaluate(() => localStorage.setItem("admin_token", "new-fixture"));
      resume();
    }
    if (mode === "list") {
      const item = page.locator('a[href="/file/fixture"]:visible').first();
      await item.waitFor();
      await page.waitForFunction(() => performance.getEntriesByType("resource").some(r => /\/FileView-[^/]+\.js$/.test(r.name)));
      assert.match(await page.locator(".admin-main").innerText(), /文件管理/);
      assert.equal(reads("share/get/fixture").length + reads("s/fixture").length, 0);
      assert.ok(dropped);
      await item.click();
      await page.locator(".private-preview pre").waitFor();
      assert.equal(reads("share/get/fixture").length, 1);
      assert.equal(reads("s/fixture").length, 1);
    } else if (mode === "denied") {
      await page.locator('input[type="password"]:visible').first().waitFor();
      assert.equal(reads("files").length, 0);
    } else {
      await page.locator(".composer textarea").waitFor();
      if (mode === "installed") await page.waitForFunction(() => performance.getEntriesByType("resource").some(r => /UppyShareUploader-.*\.js$/.test(r.name)));
      else if (installed) await page.waitForTimeout(600);
      assert.equal(chunks.some(c => c.includes("UppyShareUploader-")), mode === "installed");
      assert.equal(traffic.some(r => /\/files|\/storage|\/upload/.test(r.path)), false);
      if (mode === "installed") {
        assert.ok(dropped);
        await page.locator('.app-tabs a[href="/upload"]').click();
        await page.locator(".uppy-Dashboard").first().waitFor();
      }
    }
    assert.equal(reads("admin/settings").length, 1);
    if (mode !== "denied") {
      assert.equal(reads("public/guest-config").length, Number(mode === "guest"));
      assert.equal(reads("test/api-key").length, 0);
    }
    const expected = anonymous || mode === "key" ? [] : ["Bearer fixture"];
    if (mode === "switch") expected.push("Bearer new-fixture");
    if (mode === "fallback") expected.push("Bearer fixture");
    assert.deepEqual(reads("test/admin-token").map(r => r.auth), expected);
    assert.ok(reads("admin/settings").every(r => !r.auth));
    const writes = traffic.filter(r => r.method !== "GET").map(r => [r.method, r.path]);
    assert.deepEqual(writes, mode === "denied" ? [["POST", "/api/admin/logout"]] : []);
    assert.deepEqual(errors, []);
    console.log("startup", mode, "OK");
  } finally {
    resume();
    await page.close();
  }
}

(async () => {
  const browser = await chromium.launch();
  try {
    for (const mode of ["guest", "cached", "key", "switch", "fallback", "installed", "conserve", "list", "denied"]) await test(browser, mode);
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
