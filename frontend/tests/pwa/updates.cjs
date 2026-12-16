const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");
const startFixture = require("../layout/fixture.cjs");

function releases(dist) {
  const html = fs.readFileSync(path.join(dist, "index.html"), "utf8");
  const worker = fs.readFileSync(path.join(dist, "sw.js"), "utf8");
  const entry = /url:"index.html",revision:"[^"]+"/;
  assert.match(worker, entry);
  const state = { version: 1, missing: 0, checks: 0 };
  state.serve = (pathname, response) => {
    const send = (type, body) => {
      response.writeHead(200, { "Content-Type": type, "Cache-Control": "no-store" }).end(body);
      return true;
    };
    if (pathname === "/sw.js") {
      state.checks++;
      const current = worker.replace(entry, `url:"index.html",revision:"test-${state.version}"`);
      if (state.delay) {
        state.requested.resolve();
        state.delay.promise.then(() => send("application/javascript", current));
        return true;
      }
      return send("application/javascript", current);
    }
    if (pathname === "/assets/AdminLoginView-oldBuild.js" || (state.broken && /^\/assets\/AdminLoginView-.*\.js$/.test(pathname))) {
      state.missing++;
      return send("text/html", html);
    }
    if (!path.extname(pathname) || pathname === "/index.html") {
      return send("text/html", html.replace("<head>", `<head><meta name="release" content="${state.version}">`));
    }
    return false;
  };
  return state;
}

const loaded = (page, version) => page.locator(`meta[name=release][content="${version}"]`).waitFor({ state: "attached" });
const resume = (page) => page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));

async function check(browser, dist, bundle, mode) {
  const state = releases(dist);
  const fixture = await startFixture(dist, bundle, false, state.serve);
  const mobile = ["draft", "upload", "deferred"].includes(mode);
  const context = await browser.newContext({
    locale: "zh-CN", isMobile: mobile, hasTouch: mobile, serviceWorkers: "allow",
    viewport: mobile ? { width: 390, height: 844 } : { width: 870, height: 950 },
  });
  const page = await context.newPage();
  page.setDefaultTimeout(16000);
  let documents = 0;
  let logins = 0;
  page.on("request", (request) => { if (request.isNavigationRequest() && request.resourceType() === "document") documents++; });
  const started = Promise.withResolvers();
  const finish = Promise.withResolvers();
  try {
    if (mode === "timer") await page.clock.install();
    if (mobile) {
      await page.addInitScript((auth) => {
        Object.defineProperty(navigator, "standalone", { value: true });
        if (auth) localStorage.setItem("admin_token", auth);
      }, mode === "deferred" ? null : fixture.auth);
    }
    if (["login", "deferred", "cancel"].includes(mode)) {
      await page.route(fixture.site + "/assets/mobile-startup-*.js", async (route) => {
        const response = await route.fetch();
        const body = (await response.text()).replaceAll(/AdminLoginView-[\w-]{8}\.js/g, "AdminLoginView-oldBuild.js");
        await route.fulfill({ contentType: "application/javascript", body });
      }, { times: 1 });
    }
    await context.route("**/*", async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.origin !== fixture.site) return route.abort();
      if (request.method() === "GET") return route.continue();
      if (url.pathname === "/api/admin/login") {
        logins++;
        const response = await fixture.dispatch(url.href, {
          method: "POST", headers: { "content-type": "application/json" }, body: request.postDataBuffer(),
        });
        return route.fulfill({ status: response.status, contentType: "application/json", body: await response.text() });
      }
      if (url.pathname === "/api/share/presign") {
        started.resolve();
        await finish.promise;
        return route.fulfill({ status: 400, json: { success: false, message: "Fixture upload stopped" } });
      }
      return route.abort();
    });
    await page.goto(fixture.site + (mode === "upload" ? "/upload" : mobile ? "/" : "/mount-explorer"));
    await page.waitForFunction(() => !!navigator.serviceWorker.controller);
    await loaded(page, 1);
    if (!mobile) await page.locator(".mount-explorer-container").waitFor();
    assert.equal(documents, 1);
    const admin = page.locator('.app-tabs a[href="/admin"]');
    const notice = page.locator(".update-notice");
    if (mode === "cancel") {
      state.delay = Promise.withResolvers();
      state.requested = Promise.withResolvers();
      await admin.click();
      await Promise.race([state.requested.promise, page.waitForTimeout(8000).then(() => { throw Error("No update check"); })]);
      await page.locator('.app-tabs a[href="/"]').click();
      await page.locator(".composer").waitFor();
      state.delay.resolve();
      await page.evaluate(async () => (await navigator.serviceWorker.ready).update());
      assert.equal(new URL(page.url()).pathname, "/");
      assert.equal(state.missing, 1);
    } else if (mode === "cache") {
      const chunk = fs.readdirSync(path.join(dist, "assets")).find((name) => /^AdminLoginView-.*\.js$/.test(name));
      assert.ok(chunk);
      await page.evaluate(async (name) => {
        const cache = await caches.open("cloudpaste-build-assets");
        await cache.put("/assets/" + name, new Response("<html></html>", { headers: { "Content-Type": "text/html" } }));
      }, chunk);
      await admin.click();
      await page.locator("#username").waitFor();
      await page.waitForFunction(async (name) => {
        const cache = await caches.open("cloudpaste-build-assets");
        return (await cache.match("/assets/" + name))?.headers.get("content-type")?.includes("javascript");
      }, chunk);
    } else if (mode === "sign-in") {
      await admin.click();
      const username = page.locator("#username");
      await username.fill("tester");
      await username.blur();
      state.version++;
      await resume(page);
      await notice.waitFor();
      assert.equal(documents, 1);
      assert.equal(await username.inputValue(), "tester");
      await page.locator("#password").fill("qa-fixture-only");
      await page.locator('button[type="submit"]:visible').click();
      await page.waitForURL("**/admin/dashboard");
      await loaded(page, 2);
      await page.locator(".admin-surface > div > *:visible").first().waitFor();
      assert.equal(logins, 1);
      assert.equal(new URL(page.url()).pathname, "/admin/dashboard");
    } else if (["login", "broken", "deferred"].includes(mode)) {
      const title = page.locator(".draft-title");
      if (mode === "deferred") await title.fill("unsent title");
      state.broken = mode === "broken";
      state.version++;
      await admin.click();
      if (mode === "deferred") {
        await notice.waitFor();
        assert.equal(documents, 1);
        assert.equal(await title.inputValue(), "unsent title");
        await title.fill("");
        await title.blur();
      }
      if (mode === "broken") {
        await notice.getByText(/停止自动重试/).waitFor();
        assert.equal(state.missing, 2);
      } else {
        await loaded(page, 2);
        await page.locator("#username").fill("tester");
        await page.locator("#password").fill("qa-fixture-only");
        assert.equal(new URL(page.url()).searchParams.get("redirect"), "/admin");
        await page.locator('button[type="submit"]:visible').click();
        await page.waitForURL("**/admin/dashboard");
        await page.locator(".admin-surface > div > *:visible").first().waitFor();
        assert.equal(logins, 1);
        assert.equal(state.missing, 1);
      }
      assert.equal(await page.evaluate(async () => {
        const cache = await caches.open("cloudpaste-build-assets");
        for (const request of await cache.keys()) {
          if ((await cache.match(request)).headers.get("content-type")?.includes("text/html")) return true;
        }
        return false;
      }), false);
    } else {
      const draft = page.locator(".composer textarea");
      let second;
      if (mode === "draft") {
        await draft.fill("unsent draft");
        await draft.blur();
        second = await context.newPage();
        second.setDefaultTimeout(16000);
        await second.goto(fixture.site + "/mount-explorer");
        await second.locator(".mount-explorer-container").waitFor();
        await loaded(second, 1);
        await second.evaluate(async () => (await navigator.serviceWorker.ready).update());
      }
      if (mode === "upload") {
        await page.locator("#uppy-share-dashboard input[type=file]").first().setInputFiles({
          name: "test.png", buffer: fixture.png, mimeType: "image/png",
        });
        await page.locator(".uppy-Dashboard-Item-name").filter({ hasText: "test.png" }).waitFor();
      }
      if (mode === "offline") {
        await context.setOffline(true);
        await page.waitForFunction(() => !navigator.onLine);
        const before = state.checks;
        await resume(page);
        assert.equal(state.checks, before);
        assert.equal(documents, 1);
      }
      state.version++;
      if (mode === "timer") await page.clock.fastForward(30 * 60 * 1000);
      else if (mode === "offline") await context.setOffline(false);
      else await resume(second || page);
      if (mobile) {
        await notice.waitFor();
        assert.equal(documents, 1);
        if (mode === "draft") {
          await loaded(second, 2);
          await second.close();
          await loaded(page, 1);
          assert.equal(await draft.inputValue(), "unsent draft");
          await draft.fill("");
          await draft.blur();
        } else {
          await page.locator(".share-settings .btn-primary").click();
          await Promise.race([started.promise, page.waitForTimeout(8000).then(() => { throw Error("Upload did not start"); })]);
          await page.waitForTimeout(5500);
          assert.equal(documents, 1);
          assert.equal(await page.locator(".share-settings .btn-primary").isDisabled(), true);
        }
      }
      if (mode !== "upload") {
        await loaded(page, 2);
        await page.locator(mode === "draft" ? ".composer" : ".mount-explorer-container").waitFor();
      }
    }
    assert.equal(documents, ["upload", "cancel", "cache"].includes(mode) ? 1 : 2);
    assert.equal(context.pages().length, 1);
    console.log("PWA passed", mode, "documents", documents, "worker requests", state.checks);
  } finally {
    state.delay?.resolve();
    finish.resolve();
    await context.close();
    await fixture.close();
  }
}

module.exports = async function checkUpdates(dist, bundle) {
  const browser = await chromium.launch();
  try {
    for (const mode of ["login", "deferred", "broken", "cache", "sign-in", "idle", "draft", "upload", "timer", "cancel", "offline"]) {
      await check(browser, dist, bundle, mode);
    }
  } finally {
    await browser.close();
  }
};
