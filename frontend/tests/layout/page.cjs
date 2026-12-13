const ready = {
  "/": ".composer",
  "/upload": ".file-list .file-item",
  "/file/qa-file": ".file-container",
  "/paste/qa-text": ".paste-view",
  "/mount-explorer": ".mount-explorer-container .header",
  "/mount-explorer/documents": ".mount-explorer-main .file-item",
  "/admin/login": ".login-view input[type=password]",
  "/admin/file-management": 'a[href="/file/qa-file"]',
  "/admin/text-management": 'a[href="/paste/qa-text"]',
};

module.exports = async function openPage(
  browser,
  { site, auth },
  { lang = "zh-CN", mobile = true, width, height = 844, route, intercept },
) {
  const ctx = await browser.newContext({
    locale: lang,
    viewport: { width, height },
    isMobile: mobile,
    hasTouch: mobile,
    deviceScaleFactor: 1,
    serviceWorkers: "block",
    reducedMotion: "reduce",
  });
  await ctx.addInitScript(
    ({ lang, route, auth, mobile }) => {
      if (location.hostname !== "127.0.0.1") return;
      if (route !== "/admin/login") localStorage.setItem("admin_token", auth);
      localStorage.setItem("language", lang);
      localStorage.setItem("themeMode", mobile ? "light" : "dark");
      if (mobile) {
        Object.defineProperty(navigator, "standalone", { value: true });
        const m = window.matchMedia.bind(window);
        window.matchMedia = (s) => {
          const v = m(s);
          if (s.includes("display-mode: standalone")) Object.defineProperty(v, "matches", { value: true });
          return v;
        };
      }
    },
    { lang, route, auth, mobile },
  );
  const p = await ctx.newPage();
  p.setDefaultTimeout(12000);
  const errs = [];
  p.on("pageerror", (err) => errs.push(err.message.slice(0, 90)));
  await ctx.route("**/*", async (r) => {
    const req = r.request(),
      url = new URL(req.url());
    if (url.origin !== site || !["GET", "HEAD", "OPTIONS"].includes(req.method())) {
      if (intercept) return intercept(r, url);
      return r.abort();
    }
    if (url.pathname.endsWith(".css") && mobile) {
      const orig = await r.fetch();
      let s = await orig.text();
      s = s
        .replaceAll(/env\(safe-area-inset-top(?:,\s*0px)?\)/g, "var(--qa-inset-top)")
        .replaceAll(/env\(safe-area-inset-bottom(?:,\s*0px)?\)/g, "var(--qa-inset-bottom)")
        .replaceAll(/env\(safe-area-inset-(?:left|right)(?:,\s*0px)?\)/g, "var(--qa-inset-side)")
        .replaceAll("(display-mode:standalone)", "(min-width:0px)")
        .replaceAll("(display-mode: standalone)", "(min-width:0px)");
      return r.fulfill({ body: s, contentType: "text/css" });
    }
    return r.continue();
  });
  try {
    await p.goto(site + route, { waitUntil: "load", timeout: 30000 });
    await p
      .locator(ready[route] || ".admin-surface > div > *")
      .filter({ visible: true })
      .first()
      .waitFor();
    await p.evaluate(() => document.fonts.ready);
    if (mobile)
      await p.addStyleTag({
        content:
          ":root{--qa-inset-top:47px;--qa-inset-bottom:34px;--qa-inset-side:0px}@media (orientation:landscape){:root{--qa-inset-top:0px;--qa-inset-bottom:21px;--qa-inset-side:47px}}",
      });
    await p.waitForTimeout(500);
    return { ctx, p, errs };
  } catch (err) {
    await ctx.close();
    throw err;
  }
};
