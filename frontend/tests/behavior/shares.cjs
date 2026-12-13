const assert = require("node:assert/strict");
async function privacy({ p, hit }, isPublic) {
  const states = () =>
    p
      .locator(".share-settings .privacy button")
      .evaluateAll((items) => items.map((b) => b.getAttribute("aria-pressed")));
  assert.deepEqual(await states(), ["true", "false"]);
  await hit("公开", p.locator(".privacy button").last());
  assert.deepEqual(await states(), ["false", "true"]);
  if (isPublic) return;
  await hit("私密", p.locator(".privacy button").first());
  assert.deepEqual(await states(), ["true", "false"]);
}
async function verifyShare({ p, fixture }, kind, isPublic) {
  const link = p.locator('.share-link-box a[href*="/' + kind + '/"]').first();
  await link.waitFor({ state: "attached" });
  const url = new URL(await link.getAttribute("href"), fixture.site);
  assert.equal(url.origin, fixture.site);
  const slug = url.pathname.split("/").at(-1);
  assert.ok(slug);
  const endpoint = (kind === "file" ? "/api/share/get/" : "/api/paste/") + slug;
  const guest = await fixture.dispatch(endpoint);
  if (isPublic) {
    assert.equal(guest.status, 200);
    assert.equal((await guest.json()).data.slug, slug);
  } else assert.ok([401, 403, 404].includes(guest.status), "private " + kind + " accessible to guest: " + guest.status);
  const owner = await fixture.dispatch(endpoint, { headers: { authorization: "Bearer " + fixture.auth } });
  assert.equal(owner.status, 200);
  const { data } = await owner.json();
  assert.equal(data.slug, slug);
  assert.equal(Number(data.is_public), Number(isPublic));
  return data;
}
// Sample the rendered module centers, so a valid image for the wrong link cannot pass.
async function checkQr(image, url) {
  const { size, data } = require("qrcode").create(url).modules;
  const pixels = await image.evaluate(async (img, size) => {
    await img.decode();
    const canvas = document.createElement("canvas");
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const context = canvas.getContext("2d");
    context.drawImage(img, 0, 0);
    const rgba = context.getImageData(0, 0, canvas.width, canvas.height).data;
    const center = (i) => Math.floor(((i + 2.5) * canvas.width) / (size + 4)); // two-module margin
    return Array.from({ length: size * size }, (_, i) =>
      Number(rgba[4 * (center(Math.floor(i / size)) * canvas.width + center(i % size))] < 128),
    );
  }, size);
  assert.ok(Buffer.from(pixels).equals(Buffer.from(data)), "QR code does not encode the share link");
}
async function recent(test) {
  const { p, ctx, fixture, hit } = test;
  const url = fixture.site + "/file/qa-file";
  const actions = p.locator(".recent-actions:visible");
  const dialog = p.locator(".safe-dialog:visible");
  await ctx.grantPermissions(["clipboard-read", "clipboard-write"], { origin: fixture.site });
  async function copy(label) {
    await p.evaluate(() => navigator.clipboard.writeText(""));
    await hit(label);
    for (let i = 0; i < 60; i++) {
      const result = await p.evaluate(() => navigator.clipboard.readText());
      if (result) return result;
      await p.waitForTimeout(50);
    }
    throw Error("empty clipboard " + label);
  }
  assert.equal(await copy("复制链接"), url);
  const direct = new URL(await copy("复制直链"));
  assert.equal(direct.origin, fixture.site);
  assert.ok(direct.pathname.startsWith("/api/s/qa-file/"));
  const owner = await ctx.request.get(direct.href, {
    headers: { authorization: "Bearer " + fixture.auth },
    maxRedirects: 0,
  });
  assert.equal(owner.status(), 200);
  assert.deepEqual(await owner.body(), fixture.png);
  const guest = await ctx.request.get(direct.href, { maxRedirects: 0 });
  assert.ok([401, 403, 404].includes(guest.status()), "anonymous download: " + guest.status());
  await hit("二维码");
  await dialog.getByText(url, { exact: true }).waitFor();
  await dialog.locator("img").waitFor();
  await checkQr(dialog.locator("img"), url);
  await dialog.locator("button").first().click();
  await dialog.waitFor({ state: "hidden" });
  await hit("打开");
  await p.waitForURL(url);
  await p.waitForFunction(() => document.querySelector(".file-container img")?.naturalWidth > 0);
  await p.goBack();
  await p.waitForURL(fixture.site + "/upload");
  await actions.waitFor();
  await hit("删除", actions.getByRole("button", { name: "删除", exact: true }));
  await dialog.locator("button.bg-red-600").click();
  await actions.waitFor({ state: "hidden" });
  assert.equal(await fixture.read("select id from files where slug=?", "qa-file"), null);
}
// Repeat the same buttons with both access policies. Only distinct targets count.
async function share(test, file) {
  const { p, fixture, hit, uploads } = test;
  if (file) await recent(test);
  for (const isPublic of [false, true]) {
    if (isPublic) {
      await p.reload();
      await test.reopen();
    }
    await privacy(test, isPublic);
    const value = isPublic ? "shared" : "private";
    if (file) {
      const name = value + ".png";
      await p
        .locator("#uppy-share-dashboard input[type=file]")
        .first()
        .setInputFiles({ name, mimeType: "image/png", buffer: fixture.png });
      await p.locator(".uppy-Dashboard-Item-name").filter({ hasText: name }).waitFor();
      await hit("开始上传", p.locator(".share-settings").getByRole("button", { name: "开始上传" }));
      const item = await verifyShare(test, "file", isPublic);
      assert.equal(item.filename, name);
      assert.deepEqual(uploads, isPublic ? [fixture.png, fixture.png] : [fixture.png]);
    } else {
      await p.locator(".composer textarea").first().fill(value);
      await hit("创建分享", p.locator(".share-settings").getByRole("button", { name: "创建分享" }));
      const item = await verifyShare(test, "paste", isPublic);
      assert.equal(item.content, value);
    }
  }
}
module.exports = { "/": (test) => share(test, false), "/upload": (test) => share(test, true) };
