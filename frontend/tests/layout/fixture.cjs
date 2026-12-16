const { Miniflare, convertV4MiniflareOptions, Log, LogLevel } = require("node:module").createRequire(
  require.resolve("../../../backend/package.json"),
)("miniflare");
const fs = require("fs"),
  http = require("http"),
  crypto = require("crypto"),
  path = require("path");
const { gzipSync } = require("zlib");
const assert = require("node:assert/strict");
const { once } = require("node:events");
module.exports = async function startFixture(dist, bundle, stress, serveStatic) {
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l2kAAAAASUVORK5CYII=",
    "base64",
  );
  const mf = new Miniflare(
    convertV4MiniflareOptions({
      log: new Log(LogLevel.NONE),
      modules: true,
      script: fs.readFileSync(bundle, "utf8"),
      compatibilityDate: "2025-09-01",
      compatibilityFlags: ["nodejs_compat"],
      cf: false,
      workflows: { JOB_WORKFLOW: { name: "job-workflow", className: "JobWorkflow" } },
      d1Databases: ["DB"],
      bindings: { ENCRYPTION_SECRET: crypto.randomUUID(), ADMIN_TOKEN_EXPIRY_DAYS: "7" },
      async outboundService(req) {
        const u = new URL(req.url);
        if (u.hostname !== "storage.invalid") return new Response("external disabled", { status: 403 });
        const prefix = u.searchParams.get("prefix") || "";
        const list = prefix
          ? ""
          : "<CommonPrefixes><Prefix>资料/</Prefix></CommonPrefixes><Contents><Key>preview.png</Key><Size>" +
            png.length +
            "</Size><LastModified>2026-01-03T02:03:04.000Z</LastModified></Contents><Contents><Key>note.txt</Key><Size>4</Size><LastModified>2026-01-03T02:03:04.000Z</LastModified></Contents>";
        if (u.searchParams.has("list-type"))
          return new Response(
            '<?xml version="1.0"?><ListBucketResult xmlns="http://s3.amazonaws.com/doc/2006-03-01/"><IsTruncated>false</IsTruncated>' +
              list +
              "</ListBucketResult>",
            { headers: { "Content-Type": "application/xml" } },
          );
        const text = u.pathname.endsWith(".txt");
        return new Response(req.method === "HEAD" ? null : text ? "text" : png, {
          headers: {
            "Content-Type": text ? "text/plain" : "image/png",
            "Content-Length": String(text ? 4 : png.length),
            ETag: '"fixture"',
          },
        });
      },
    }),
  );
  let site = "http://127.0.0.1";
  let auth;
  async function call(endpoint, data, method = data ? "POST" : "GET", token = auth) {
    const r = await mf.dispatchFetch(site + endpoint, {
      method,
      headers: { ...(token ? { authorization: "Bearer " + token } : {}), "content-type": "application/json" },
      body: data ? JSON.stringify(data) : undefined,
    });
    assert.ok(r.ok, method + " " + endpoint + " returned " + r.status);
    const j = await r.json();
    assert.notEqual(j.success, false, endpoint);
    return j.data;
  }
  try {
    await call("/api/admin/settings?group=4&metadata=false");
    const db = await mf.getD1Database("DB");
    const execute = (query, ...args) =>
      db
        .prepare(query)
        .bind(...args)
        .run();
    await execute(
      "UPDATE admins SET username=?,password=?",
      "tester",
      crypto.createHash("sha256").update("qa-fixture-only").digest("hex"),
    );
    const login = await call("/api/admin/login", { username: "tester", password: "qa-fixture-only" });
    auth = login.token;
    if (!auth) throw Error("bad fixture");
    const admin = (await db.prepare("select id from admins limit 1").first()).id;
    await call("/api/storage", {
      name: "QA-R2",
      storage_type: "S3",
      provider_type: "Cloudflare R2",
      endpoint_url: "https://storage.invalid",
      region: "auto",
      bucket_name: "fixture",
      access_key_id: "local-fixture",
      secret_access_key: "local-fixture-only",
      is_default: true,
      path_style: 1,
    });
    const sid = (await db.prepare("select id from storage_configs limit 1").first()).id;
    await call("/api/mount/create", {
      name: "QA",
      mount_path: "/documents",
      storage_type: "S3",
      storage_config_id: sid,
      is_active: true,
    });
    await execute(
      "insert into files (id,slug,filename,storage_config_id,storage_type,storage_path,mimetype,size,is_public,created_by) values (?,?,?,?,?,?,?,?,?,?)",
      "fixture",
      "qa-file",
      "preview.png",
      sid,
      "S3",
      "preview.png",
      "image/png",
      png.length,
      0,
      admin,
    );
    await execute(
      "insert into pastes(id,slug,title,content,is_public,created_by) values(?,?,?,?,?,?)",
      "qa-text",
      "qa-text",
      "本地测试",
      "# 仅用于测试",
      0,
      admin,
    );
    if (stress) {
      await execute("update files set filename=?", "IMG_20261213_" + "TravelPhoto".repeat(8) + ".HEIC.jpg");
      await execute(
        "update pastes set title=?,content=?",
        "Test" + "Workspace".repeat(10),
        "# 标题\n\n" + "LongExample".repeat(18),
      );
    }
    const mount = await db.prepare("select id from storage_mounts where mount_path='/documents'").first();
    await execute(
      "insert into fs_search_index_state(mount_id, status,updated_at_ms) values(?, 'ready',?) on conflict(mount_id) do update set status='ready'",
      mount.id,
      Date.now(),
    );
    await execute(
      "insert into fs_search_index_entries(mount_id,fs_path,name,size) values(?, '/documents/preview.png','preview.png',?)",
      mount.id,
      png.length,
    );
    const listing = await call("/api/fs/list?path=%2Fdocuments&refresh=true");
    assert.ok(
      listing.items.some((item) => item.name === "preview.png"),
      "S3 mount fixture is missing",
    );
    const guest = await mf.dispatchFetch(site + "/api/fs/list?path=%2Fdocuments");
    assert.equal(guest.status, 401);
    const types = {
      ".html": "text/html",
      ".js": "application/javascript",
      ".css": "text/css",
      ".json": "application/json",
      ".webmanifest": "application/manifest+json",
      ".svg": "image/svg+xml",
      ".png": "image/png",
      ".woff2": "font/woff2",
    };
    const server = http.createServer(async (req, res) => {
      try {
        const u = new URL(req.url, site),
          p = u.pathname;
        if (req.headers.host !== new URL(site).host || u.origin !== site) return res.writeHead(400).end();
        if (p === "/config.js")
          return res
            .writeHead(200, { "Content-Type": types[".js"] })
            .end("window.appConfig={backendUrl:location.origin}");
        if (p.startsWith("/api/") || p.startsWith("/dav/") || p.startsWith("/s/")) {
          if (!["GET", "HEAD", "OPTIONS"].includes(req.method)) return res.writeHead(405).end();
          const headers = { ...req.headers };
          delete headers.host;
          delete headers.connection;
          delete headers["content-length"];
          delete headers["accept-encoding"];
          const r = await mf.dispatchFetch(site + p + u.search, { method: req.method, headers });
          const hs = Object.fromEntries(r.headers);
          delete hs["content-encoding"];
          delete hs["transfer-encoding"];
          delete hs["content-length"];
          res.writeHead(r.status, hs);
          res.end(Buffer.from(await r.arrayBuffer()));
          return;
        }
        if (serveStatic && serveStatic(p, res)) return;
        const f = path.resolve(dist, "." + (path.extname(p) ? p : "/index.html"));
        if (!f.startsWith(path.resolve(dist) + "/") || !fs.existsSync(f)) return res.writeHead(404).end();
        res
          .writeHead(200, {
            "Content-Type": types[path.extname(f)] || "application/octet-stream",
            "Content-Encoding": "gzip",
            "Cache-Control": p.startsWith("/assets/") ? "public,max-age=86400" : "no-store",
          })
          .end(gzipSync(fs.readFileSync(f)));
      } catch (e) {
        console.log("QA request error", String(e).slice(0, 92));
        if (!res.headersSent) res.writeHead(500);
        res.end();
      }
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const port = server.address().port;
    site = "http://127.0.0.1:" + port;
    return {
      port,
      site,
      auth,
      png,
      read: (query, ...args) =>
        db
          .prepare(query)
          .bind(...args)
          .first(),
      // Send writes straight to the ephemeral Worker. The HTTP listener remains read-only.
      async dispatch(resource, init) {
        const url = new URL(resource, site);
        assert.equal(url.origin, site);
        assert.ok(url.pathname.startsWith("/api/"));
        return mf.dispatchFetch(url.href, init);
      },
      async close() {
        server.close();
        server.closeAllConnections();
        await mf.dispose();
      },
    };
  } catch (e) {
    await mf.dispose();
    throw e;
  }
};
