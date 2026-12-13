const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");
const start = require("../layout/fixture.cjs");
const openPage = require("../layout/page.cjs");
const { openScene } = require("../layout/scenes.cjs");
const { selector, routes, widths, height: viewportHeight } = require("../layout/trial.cjs");
const cases = { ...require("./admin.cjs"), ...require("./explorer.cjs"), ...require("./shares.cjs") };

// An explicit boundary: writes can only reach the in-memory Worker and the test object store.
function transport(fixture, writes, uploads) {
  return async (route, url) => {
    const req = route.request(),
      method = req.method();
    if (url.origin === fixture.site && url.pathname.startsWith("/api/")) {
      const headers = await req.allHeaders();
      for (const key of ["host", "connection", "content-length", "accept-encoding"]) delete headers[key];
      const response = await fixture.dispatch(url.href, { method, headers, body: req.postDataBuffer() ?? undefined });
      writes.push({ method, path: url.pathname, status: response.status });
      return route.fulfill({
        status: response.status,
        contentType: response.headers.get("content-type") || "application/json",
        body: Buffer.from(await response.arrayBuffer()),
      });
    }
    if (url.hostname === "storage.invalid" && ["OPTIONS", "PUT"].includes(method)) {
      if (method === "PUT") uploads.push(req.postDataBuffer());
      return route.fulfill({
        status: 200,
        headers: {
          "Access-Control-Allow-Origin": fixture.site,
          "Access-Control-Allow-Methods": "PUT",
          "Access-Control-Allow-Headers": "*",
          "Access-Control-Expose-Headers": "ETag",
          ETag: '"fixture"',
        },
      });
    }
    return route.abort();
  };
}
async function run(browser, fixture, route, width, reports) {
  const height = viewportHeight(width);
  const writes = [],
    uploads = [];
  const { p, ctx, errs } = await openPage(browser, fixture, {
    route,
    width: 390,
    intercept: transport(fixture, writes, uploads),
  });
  const covered = new Set();
  const all = p.locator(selector);
  const reopen = async () => {
    await p.setViewportSize({ width: 390, height: 844 });
    await openScene(p, route);
    await p.setViewportSize({ width, height });
    await all.first().waitFor();
  };
  try {
    await reopen();
    const inventory = await all.evaluateAll((buttons) =>
      buttons.map((b) => ({
        label:
          b.getAttribute("role") === "switch"
            ? b.parentElement.innerText.trim()
            : b.innerText.trim() || b.getAttribute("aria-label") || b.title || (b.disabled ? "搜索" : "关闭"),
        disabled: b.disabled,
      })),
    );
    const labels = inventory.map((b) => b.label);
    assert.equal(new Set(labels).size, labels.length, "ambiguous buttons: " + JSON.stringify(labels));
    assert.deepEqual(
      inventory.filter((x) => x.disabled).map((x) => x.label),
      route === "/upload" ? ["开始上传"] : route === "/mount-explorer" ? ["搜索"] : [],
    );
    const hit = async (label, control) => {
      assert.ok(labels.includes(label), label + " not found in " + JSON.stringify(labels));
      const button = control ?? all.nth(labels.indexOf(label));
      await button.click();
      covered.add(label);
    };
    await cases[route]({ p, ctx, fixture, writes, uploads, reopen, hit });
    assert.deepEqual([...covered].sort(), labels.sort());
    assert.deepEqual(errs, []);
    assert.deepEqual(
      writes.filter((r) => r.status >= 400),
      [],
    );
    assert.equal(ctx.pages().length, 1);
    return { route, width, height, buttons: labels };
  } catch (error) {
    if (route !== "/admin/key-management")
      await p
        .screenshot({
          path: path.join(
            reports,
            "behavior-" + width + "-" + (route.slice(1).replaceAll("/", "-") || "home") + ".png",
          ),
          timeout: 3000,
        })
        .catch(() => {});
    console.error(
      "FAIL",
      width,
      route,
      [...covered].join(","),
      JSON.stringify(writes),
      error.message.slice(0, 420),
      error.stack
        .split("\n")
        .filter((l) => l.includes("/behavior/"))
        .slice(0, 2),
    );
    return { route, width, height, failed: true, attempts: [...covered] };
  } finally {
    await ctx.close();
  }
}
module.exports = async function checkBehavior(dist, bundle, reports) {
  fs.mkdirSync(reports, { recursive: true });
  const browser = await chromium.launch();
  const rows = [];
  try {
    assert.deepEqual(Object.keys(cases).sort(), [...routes].sort());
    assert.equal(widths.length, 4);
    for (const width of widths) {
      const fixture = await start(dist, bundle, true);
      try {
        // Edit the seeded records before the upload flow deletes the sample file.
        for (const route of Object.keys(cases)) {
          const result = await run(browser, fixture, route, width, reports);
          rows.push(result);
          if (!result.failed) console.log("PASS", width, route, result.buttons.join(","));
        }
      } finally {
        await fixture.close();
      }
    }
    const total = rows.reduce((n, r) => n + (r.buttons?.length ?? 0), 0);
    console.log("Verified button outcomes", total, "/", 42 * widths.length);
    assert.ok(!rows.some((r) => r.failed), "Button outcome checks failed");
    assert.equal(total, 42 * widths.length);
  } finally {
    fs.writeFileSync(path.join(reports, "behavior.json"), JSON.stringify(rows, null, 2));
    await browser.close();
  }
};
