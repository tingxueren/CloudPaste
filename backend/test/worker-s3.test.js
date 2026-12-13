import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";

test("Workers can list a paginated S3 mount and deserialize an S3 error without a DOM", async (t) => {
  const cwd = fileURLToPath(new URL("../", import.meta.url));
  const out = mkdtempSync(join(tmpdir(), "cloudpaste-worker-"));
  t.after(() => rmSync(out, { recursive: true, force: true }));
  execFileSync(process.execPath, [
    "node_modules/wrangler/bin/wrangler.js", "deploy", "test/fixtures/s3-worker.mjs",
    "--config", "wrangler.toml", "--dry-run", "--outdir", out,
  ], { cwd, env: { ...process.env, WRANGLER_SEND_METRICS: "false" } });

  const cursors = [];
  const mf = new Miniflare(convertV4MiniflareOptions({
    modules: true,
    script: readFileSync(join(out, "s3-worker.js"), "utf8"),
    cf: false,
    compatibilityDate: "2025-09-01",
    compatibilityFlags: ["nodejs_compat"],
    async outboundService(request) {
      const { hostname, pathname, searchParams } = new URL(request.url);
      assert.equal(hostname, "storage.invalid");
      assert.equal(request.method, "GET");
      const headers = { "Content-Type": "application/xml" };
      if (pathname.startsWith("/denied")) {
        return new Response("<Error><Code>AccessDenied</Code><Message>Denied</Message></Error>", { status: 403, headers });
      }
      const cursor = searchParams.get("continuation-token");
      cursors.push(cursor);
      const body = cursor
        ? "<IsTruncated>false</IsTruncated><Contents><Key>照片 &amp; 资料.jpg</Key><Size>42</Size></Contents>"
        : "<IsTruncated>true</IsTruncated><NextContinuationToken>p+2</NextContinuationToken><CommonPrefixes><Prefix>中文/</Prefix></CommonPrefixes>";
      return new Response('<?xml version="1.0"?><ListBucketResult xmlns="http://s3.amazonaws.com/doc/2006-03-01/">' + body + "</ListBucketResult>", { headers });
    },
  }));
  try {
    const listing = await mf.dispatchFetch("https://worker.invalid/documents/");
    const items = await listing.json();
    assert.equal(listing.status, 200, JSON.stringify(items));
    assert.deepEqual(items, [["中文", true], ["照片 & 资料.jpg", false]]);
    assert.deepEqual(cursors, [null, "p+2"]);
    const denied = await mf.dispatchFetch("https://worker.invalid/denied");
    assert.equal(denied.status, 403);
    assert.equal((await denied.json()).name, "AccessDenied");
  } finally {
    await mf.dispose();
  }
});
