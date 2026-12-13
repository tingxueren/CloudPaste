// Run against a local production build. All APIs and objects are intercepted.
const assert = require("node:assert/strict");
const { chromium } = require(process.env.PLAYWRIGHT_PATH || "playwright");
const origin = "http://127.0.0.1:" + Number(process.argv[2] || 4173);
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l2kAAAAASUVORK5CYII=", "base64");
const storage = { id: "local", name: "Test", storage_type: "S3", is_default: true };

async function run(browser, test) {
  const page = await browser.newPage({ serviceWorkers: "block", viewport: { width: 390, height: 844 }, locale: "zh-CN" });
  page.setDefaultTimeout(6500);
  const errors = [];
  const chunks = [];
  const isPublic = test === "public" || test === "stylesheet";
  const failedAsset = test === "stylesheet" ? /\/FileViewInfo-.*\.css$/ : /\/FileViewInfo-.*\.js$/;
  let metadata = 0, writes = 0, limits = 0, rejectChunk = isPublic;
  let rejectStorage = false;
  await page.addInitScript(() => {
    localStorage.setItem("admin_token", "fixture");
    sessionStorage.setItem("cloudpaste:perf", "1");
  });
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("**/*", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin !== origin) return route.abort();
    const path = url.pathname;
    if (path.startsWith("/assets/")) chunks.push(path);
    if (rejectChunk && failedAsset.test(path)) {
      rejectChunk = false;
      return route.abort();
    }
    const ok = (data) => route.fulfill({ json: { success: true, data } });
    if (path === "/config.js") return route.fulfill({ contentType: "application/javascript", body: "window.appConfig={backendUrl:location.origin}" });
    if (!path.startsWith("/api/")) return route.continue();
    if (request.method() !== "GET") writes++;
    if (path === "/api/storage") return rejectStorage ? route.fulfill({ status: 403, json: { success: false } }) : ok([storage]);
    if (path === "/api/system/max-upload-size") {
      limits++;
      return ok({ max_upload_size: limits === 1 ? null : limits === 2 ? 10 : 1 });
    }
    if (path === "/api/files") {
      assert.equal(url.searchParams.get("limit"), "3");
      return ok({ files: [], pagination: { total: 0, offset: 0, limit: 3 } });
    }
    if (path.includes("settings")) return ok([]);
    if (path === "/api/share/get/fixture") {
      metadata++;
      return ok({ id: "fixture", slug: "fixture", filename: "fixture.png", mimetype: "image/png", size: png.length,
        type: 5, is_public: isPublic, previewUrl: origin + "/api/s/fixture" });
    }
    if (path.startsWith("/api/s/fixture")) {
      if (!isPublic) assert.ok(request.headers().authorization);
      return route.fulfill({ contentType: "image/png", body: png });
    }
    return ok({ enabled: false });
  });
  try {
    if (test === "limit") {
      await page.goto(origin + "/upload");
      const retry = page.getByRole("button", { name: "重试", exact: true });
      await retry.waitFor();
      await page.locator(".initial-picker input").setInputFiles({ name: "fixture.txt", mimeType: "text/plain", buffer: Buffer.alloc(2 * 1024 * 1024) });
      await retry.click();
      await page.locator(".uppy-Dashboard-Item-name").waitFor();
      const submit = page.locator(".share-settings .btn-primary");
      rejectStorage = true;
      await page.evaluate(() => window.dispatchEvent(new Event("offline")));
      await submit.click();
      await retry.waitFor();
      rejectStorage = false;
      await retry.click();
      await page.locator(".share-settings .btn-primary:enabled").waitFor();
      assert.equal(await page.getByText("请选择存储配置", { exact: true }).filter({ visible: true }).count(), 0);
      await submit.click();
      await page.locator('[role="alert"]').filter({ hasText: /1\s*MB/i }).first().waitFor();
      await submit.click();
      assert.equal(limits, 4);
      assert.equal(writes, 0);
      assert.equal(await page.locator(".uppy-Dashboard-Item-name").count(), 1);
    } else {
      await page.goto(origin + "/file/fixture");
      if (isPublic) await page.getByRole("button", { name: "重试", exact: true }).click();
      await page.waitForFunction(() => [...document.images].some((img) => img.naturalWidth === 1 && img.alt === "fixture.png"));
      assert.equal(metadata, 1);
      if (isPublic) {
        assert.equal(rejectChunk, false);
        assert.ok(await page.evaluate(() => [...document.styleSheets].some(sheet => sheet.href?.includes("/FileViewInfo-"))));
      }
      assert.equal(chunks.some((path) => /MapEmbed|OfficePreviewContainer|EpubPreview/.test(path)), false);
      if (!isPublic) {
        assert.equal(chunks.some((path) => path.includes("FileViewInfo-")), false);
        await page.waitForFunction(() => performance.getEntriesByName("cloudpaste:image.frame").length);
      }
    }
    const measures = await page.evaluate(() => performance.getEntriesByType("measure").filter((item) => item.name.startsWith("cloudpaste:")).map(({ name, detail }) => [name, detail]));
    assert.ok(measures.length);
    assert.doesNotMatch(JSON.stringify(measures), /fixture|authorization|admin_token|https?:|\.png|\.txt/i);
    assert.deepEqual(errors, []);
    assert.equal(page.context().pages().length, 1);
    console.log(test, "OK");
  } finally {
    await page.close();
  }
}

(async () => {
  const browser = await chromium.launch();
  try {
    for (const test of ["private", "public", "stylesheet", "limit"]) await run(browser, test);
  } finally { await browser.close(); }
})().catch((err) => { console.error(err); process.exitCode = 1; });
