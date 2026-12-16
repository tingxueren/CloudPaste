// Run on a clean build. Only the generated static files may leave the test job.
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const assert = require("node:assert/strict");
const startFixture = require("./layout/fixture.cjs");
const checkBehavior = require("./behavior/index.cjs");
const checkUpdates = require("./pwa/updates.cjs");
const checkLayout = require("./layout/run.cjs");
const frontend = path.resolve(__dirname, "..");
const backend = path.resolve(frontend, "../backend");
const reports = path.join(__dirname, "test-results");

function command(cwd, cmd, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, {
      cwd,
      stdio: "inherit",
      env: {
        ...process.env,
        WRANGLER_SEND_METRICS: "false",
        VITE_APP_ENV: "production",
        VITE_ENABLE_DEVTOOLS: "false",
      },
    });
    child.on("error", reject);
    child.on("exit", (status, signal) =>
      status === 0 ? resolve() : reject(Error(cmd + " " + args.join(" ") + " exited " + (signal || status))),
    );
  });
}

async function checkInteractions(port) {
  const tests = fs
    .readdirSync(__dirname)
    .filter((f) => f.endsWith(".cjs") && f !== "release.cjs")
    .sort();
  assert.ok(tests.length >= 6, "Missing interaction tests");
  for (const test of tests) {
    console.log("Running", test);
    await command(__dirname, process.execPath, [test, String(port)]);
  }
}

async function check(dist, bundle) {
  const normal = await startFixture(dist, bundle, false);
  try {
    const stress = await startFixture(dist, bundle, true);
    try {
      // Keep the two serial suites independent without overloading the CI runner.
      const results = await Promise.allSettled([
        (async () => {
          await checkInteractions(normal.port);
          await checkBehavior(dist, bundle, reports);
          await checkUpdates(dist, bundle);
        })(),
        (async () => {
          await checkLayout("desktop", normal, reports);
          for (const stage of ["mobile", "webkit", "dialogs"]) await checkLayout(stage, stress, reports);
        })(),
      ]);
      const failures = results.filter((r) => r.status === "rejected").map((r) => r.reason);
      if (failures.length) throw new AggregateError(failures, "Release checks failed");
    } finally {
      await stress.close();
    }
  } finally {
    await normal.close();
  }
}

async function main() {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "cloudpaste-qa-"));
  try {
    const out = process.env.RELEASE_DIST ? path.resolve(process.env.RELEASE_DIST) : path.join(temp, "dist");
    assert.ok(!fs.existsSync(out), "Use a new RELEASE_DIST directory");
    const worker = path.join(temp, "worker");
    await command(backend, "npm", ["test"]);
    await command(frontend, "npm", ["run", "build", "--", "--outDir", out]);
    await command(backend, process.execPath, [
      "node_modules/wrangler/bin/wrangler.js",
      "deploy",
      "--dry-run",
      "--outdir",
      worker,
    ]);
    await check(out, path.join(worker, "unified-entry.js"));
    console.log("Release checks passed");
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}
main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
