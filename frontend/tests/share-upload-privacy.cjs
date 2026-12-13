// Run against a local frontend preview. All storage and API requests are intercepted.
const assert = require("node:assert/strict");
const { chromium } = require(process.env.PLAYWRIGHT_PATH || "playwright");

const origin = "http://127.0.0.1:" + Number(process.argv[2] || 4173);
const storage = { id: "local", name: "Test", storage_type: "S3", is_default: true };
const batch = (index) => ({
  name: "file-" + index + ".txt",
  buffer: Buffer.from("sample " + index),
  mimeType: "text/plain",
});

async function verify(browser, width, mode) {
  const page = await browser.newPage({
    viewport: { width, height: 844 },
    isMobile: width < 768,
    hasTouch: width < 768,
    locale: "zh-CN",
    serviceWorkers: "block",
  });
  page.setDefaultTimeout(8000);
  const writes = [];
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.addInitScript(() => localStorage.setItem("admin_token", "fixture"));
  let finishCommit;
  let commitGate;
  let invalidRecord = false;
  const passwords = [];
  await page.route("**/*", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname;
    const ok = (data) => route.fulfill({ json: { success: true, data } });
    if (url.origin !== origin) return route.abort();
    if (path === "/config.js") return route.fulfill({ contentType: "application/javascript", body: "window.appConfig={backendUrl:location.origin}" });
    if (!path.startsWith("/api/")) return route.continue();
    if (path === "/api/system/max-upload-size") return ok({ max_upload_size: 100 });
    if (path === "/api/storage") return ok([storage]);
    if (path === "/api/files") return ok({ files: [], pagination: { total: 0, offset: 0, limit: 20 } });
    if (path.includes("settings")) return ok([]);
    if (path === "/api/share/presign") {
      const { filename } = request.postDataJSON();
      return ok({ filename, key: filename, storage_config_id: storage.id, uploadUrl: origin + "/api/object" });
    }
    if (path === "/api/object") return route.fulfill({ status: 200, headers: { etag: '"test"' } });
    if (path === "/api/share/commit" || path === "/api/share/upload") {
      let isPublic;
      if (path.endsWith("/commit")) {
        isPublic = request.postDataJSON().is_public;
        passwords.push(request.postDataJSON().password);
        await commitGate;
      } else if (request.method() === "PUT") {
        const options = JSON.parse(Buffer.from(request.headers()["x-share-options"], "base64").toString());
        isPublic = options.is_public;
        passwords.push(options.password);
      } else {
        const form = await new Response(request.postDataBuffer(), { headers: { "Content-Type": request.headers()["content-type"] } }).formData();
        isPublic = JSON.parse(form.get("is_public"));
        passwords.push(form.get("password"));
      }
      if (invalidRecord) return ok({});
      writes.push(isPublic);
      const slug = "result-" + writes.length;
      return ok({ id: slug, slug, filename: slug + ".txt", is_public: isPublic });
    }
    return ok({ enabled: false });
  });

  try {
    await page.goto(origin + "/upload", { waitUntil: "networkidle" });
    if (mode !== "presigned") {
      await page.locator(".upload-options summary").click();
      await page.locator('.upload-options input[value="' + mode + '"]').check();
      await page.locator(".upload-options summary").click();
    }
    const submit = page.locator(".share-settings .btn-primary");
    const intent = [true, false, true, false];
    for (const [index, isPublic] of intent.entries()) {
      assert.equal(await page.locator(".privacy button").first().getAttribute("aria-pressed"), "true");
      const file = batch(index);
      await page.locator("#uppy-share-dashboard input[type=file]").first().setInputFiles(file);
      await page.locator(".uppy-Dashboard-Item-name").filter({ hasText: file.name }).waitFor();
      if (isPublic) await page.locator(".privacy button").last().click();
      const password = page.locator(".password-field input");
      assert.equal(await password.inputValue(), "");
      if (index === 0) {
        await password.fill("手写🪁");
        await page.locator(".password-field button").click();
        assert.equal(await password.getAttribute("type"), "text");
        await page.locator(".password-field button").click();
        assert.equal(await password.getAttribute("type"), "password");
      }
      if (mode === "presigned") commitGate = new Promise((resolve) => { finishCommit = resolve; });
      const started = mode === "presigned" && page.waitForRequest("**/api/share/commit");
      await submit.click();
      if (started) {
        await started;
        assert.equal(await page.locator(".share-link-box a").count(), index);
        assert.equal(await submit.isDisabled(), true);
        finishCommit();
      }
      await page.locator('.share-link-box a[href$="result-' + (index + 1) + '"]').first().waitFor({ state: "attached" });
      assert.deepEqual(writes, intent.slice(0, index + 1));
    }
    assert.deepEqual(passwords, ["手写🪁", "", "", ""]);
    invalidRecord = true;
    commitGate = Promise.resolve();
    const unsaved = batch(intent.length);
    await page.locator("#uppy-share-dashboard input[type=file]").first().setInputFiles(unsaved);
    await page.locator(".uppy-Dashboard-Item-name").filter({ hasText: unsaved.name }).waitFor();
    await submit.click();
    await page.locator(".upload-composer > [role=alert]").waitFor();
    assert.equal(await page.locator(".share-link-box a").count(), intent.length);
    invalidRecord = false;
    await submit.click();
    await page.locator('.share-link-box a[href$="result-5"]').waitFor();
    assert.deepEqual(writes, [...intent, false]);
    assert.deepEqual(errors, []);
    assert.equal(page.context().pages().length, 1);
    console.log(width, mode, "verified", writes);
  } finally {
    finishCommit?.();
    await page.close();
  }
}

(async () => {
  const browser = await chromium.launch(process.env.CHROME_CHANNEL ? { channel: process.env.CHROME_CHANNEL } : {});
  try {
    for (const width of [390, 1440]) {
      for (const mode of ["presigned", "stream", "form"]) await verify(browser, width, mode);
    }
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
