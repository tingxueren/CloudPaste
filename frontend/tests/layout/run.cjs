const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { chromium, webkit } = require("playwright");
const measure = require("./measure.cjs");
const trial = require("./trial.cjs");
const { actions, openScene } = require("./scenes.cjs");

const routes = [
  "/",
  "/upload",
  "/mount-explorer",
  "/mount-explorer/documents",
  "/file/qa-file",
  "/paste/qa-text",
  ...[
    "login",
    "dashboard",
    "text-management",
    "file-management",
    "key-management",
    "mount-management",
    "fs-meta-management",
    "storage",
    "scheduled-jobs",
    "scheduled-jobs/create",
    "account",
    "backup",
    "tasks",
    "fs-index",
    "settings/global",
    "settings/webdav",
    "settings/preview",
    "settings/site",
    "scheduled-jobs/cleanup_upload_sessions/edit",
  ].map((p) => "/admin/" + p),
];
const openPage = require("./page.cjs");

function matrix(stage) {
  const jobs = [];
  const add = (route, widths, lang = "zh-CN", options = {}) => jobs.push({ stage, route, widths, lang, ...options });
  if (stage === "dialogs") {
    for (const route of Object.keys(actions)) {
      if (route !== "/admin/file-management") add(route, [390, 320, 430, 667, 844, 390], undefined, { scene: true });
      if (trial.routes.includes(route)) add(route, trial.widths, undefined, { scene: true, trialButtons: true });
    }
    for (const title of ["上传", "任务列表", "新建文件夹"]) {
      add("/mount-explorer/documents", [390, 320, 667, 844, 390], undefined, { scene: true, panel: title });
    }
  } else {
    const widths = {
      desktop: [
        1440, 1100, 1024, 1023, 970, 960, 900, 870, 820, 768, 767, 700, 640, 639, 540, 430, 390, 375, 360, 320, 390,
        768, 1280,
      ],
      mobile: [390, 320, 375, 430, 844, 740, 667, 390],
      webkit: [390, 320, 667, 844, 390],
    }[stage];
    for (const lang of ["zh-CN", "en-US"]) for (const route of routes) add(route, widths, lang);
  }
  return jobs;
}

async function check(browser, fixture, job, artifacts) {
  const { stage, lang, widths, route, scene, trialButtons, panel } = job;
  const mobile = stage !== "desktop";
  const { ctx, p, errs } = await openPage(browser, fixture, { lang, mobile, width: widths[0], route });
  try {
    if (scene) await openScene(p, route, panel ? 'button[title="' + panel + '"]' : null);
    let clicks = 0,
      disabled = 0;
    for (const width of widths) {
      const height = mobile ? trial.height(width) : width >= 1200 ? 910 : width < 600 ? 740 : 675;
      await p.setViewportSize({ width, height });
      await p.waitForTimeout(scene ? 400 : stage === "webkit" ? 310 : 180);
      let row = await p.evaluate(measure);
      // Distinguish a rail or chart transition from a layout that stays clipped.
      if (row.problems.length) {
        await p.waitForTimeout(450);
        row = await p.evaluate(measure);
      }
      assert.equal(row.route, route);
      assert.equal(row.w, width);
      if (mobile)
        assert.ok(await p.evaluate(() => navigator.standalone && matchMedia("(display-mode: standalone)").matches));
      assert.ok(row.controls > 0, "Empty page");
      assert.deepEqual(errs, []);
      if (row.problems.length) throw Error(JSON.stringify(row.problems.slice(0, 5)));
      if (panel) {
        const el = p.locator(".fixed.inset-0:visible > div:not(.absolute,.fixed)").first();
        await el.waitFor();
        const box = await el.boundingBox();
        assert.ok(
          box && box.y >= 0 && box.y + box.height <= height + 1,
          "Offscreen " + panel + " " + JSON.stringify(box),
        );
      }
      if (trialButtons) {
        const result = await trial(p, route, width, height);
        assert.deepEqual(result.fail, []);
        clicks += result.ok;
        disabled += result.skip;
      }
    }
    assert.deepEqual(errs, []);
    return { clicks, disabled };
  } catch (error) {
    const { width, height } = p.viewportSize();
    const id = [
      stage,
      lang,
      route.replaceAll("/", "_"),
      panel || (trialButtons ? "trial" : "view"),
      width,
      height,
    ].join("-");
    await p.screenshot({ path: path.join(artifacts, id + ".png"), timeout: 5000 }).catch(() => {});
    throw Error(id + " " + error.message.slice(0, 1200), { cause: error });
  } finally {
    await ctx.close();
  }
}

module.exports = async function run(stage, fixture, artifacts) {
  fs.mkdirSync(artifacts, { recursive: true });
  const jobs = matrix(stage);
  const expected = jobs.reduce((n, j) => n + j.widths.length, 0);
  const browser =
    stage === "webkit"
      ? await webkit.launch({ executablePath: process.env.WEBKIT_EXECUTABLE_PATH })
      : await chromium.launch();
  const failures = [];
  let measured = 0,
    clicks = 0,
    disabled = 0;
  try {
    await Promise.all(
      Array.from({ length: 3 }, async () => {
        while (jobs.length && failures.length < 6) {
          const job = jobs.shift();
          try {
            const result = await check(browser, fixture, job, artifacts);
            measured += job.widths.length;
            clicks += result.clicks;
            disabled += result.disabled;
          } catch (error) {
            const message = [stage, job.lang, job.route, error.message].join(" ");
            console.error(message);
            failures.push(message);
          }
        }
      }),
    );
  } finally {
    await browser.close();
  }
  const result = { stage, expected, measured, clicks, disabled, failures };
  fs.writeFileSync(path.join(artifacts, stage + ".json"), JSON.stringify(result, null, 2));
  console.log(stage, measured + "/" + expected, "checks,", clicks, "trial clicks,", disabled, "disabled");
  assert.equal(failures.length, 0, "Layout regressions in " + stage);
  assert.equal(measured, { desktop: 1150, mobile: 400, webkit: 250, dialogs: 121 }[stage], "Incomplete page matrix");
  if (stage === "dialogs") {
    assert.equal(clicks, 160, "Incomplete trial checks");
    assert.equal(disabled, 8, "Unexpected disabled controls");
  }
};
