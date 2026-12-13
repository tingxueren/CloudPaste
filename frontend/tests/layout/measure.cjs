module.exports = function measure() {
  const w = document.documentElement.clientWidth,
    h = innerHeight,
    cl = (e) => (typeof e.className === "string" ? e.className.split(" ").slice(0, 3).join(".") : e.tagName);
  const q = (e) => getComputedStyle(e),
    rect = (e) => e.getBoundingClientRect(),
    show = (e) =>
      e &&
      !!e.getClientRects().length &&
      q(e).visibility === "visible" &&
      q(e).opacity !== "0" &&
      !e.closest("[inert],[hidden]"),
    width = (e) => Math.round(rect(e).width),
    tag = (e) => (e.tagName + ":" + cl(e)).slice(0, 50);
  const label = (e) =>
    (
      e.getAttribute("title") ||
      e.getAttribute("aria-label") ||
      e.getAttribute("placeholder") ||
      e.innerText ||
      e.textContent ||
      ""
    )
      .trim()
      .replace(/\s+/g, " ")
      .slice(0, 36);
  const problems = [],
    scrolls = [],
    seen = new Set();
  function note(k, e, n) {
    const key = k + " " + tag(e) + " " + label(e);
    if (seen.has(key)) return;
    seen.add(key);
    const r = rect(e);
    problems.push([
      k,
      tag(e),
      label(e),
      Math.round(n),
      [r.x, r.y, r.width, r.height].map(Math.round),
      e.parentElement ? tag(e.parentElement) : "-",
    ]);
  }
  function bounded(e) {
    for (let p = e.parentElement; p && p !== document.body; p = p.parentElement) {
      let css = q(p);
      if (["scroll", "auto"].includes(css.overflowX) && p.scrollWidth > p.clientWidth + 2) return true;
      if (css.position === "fixed") break;
    }
    return false;
  }
  const doc = document.scrollingElement;
  if (doc.scrollWidth > w + 2) note("doc", doc, doc.scrollWidth - w);
  const main = document.querySelector(".admin-main"),
    bar = document.querySelector(".app-tabs"),
    top = document.querySelector(".bar-inner");
  if (show(main) && main.scrollWidth > main.clientWidth + 2) note("admin", main, main.scrollWidth - main.clientWidth);
  const els = [
    ...document.querySelectorAll(
      "button,a[href],summary,label,h1,h2,h3,h4,input:not([type=hidden]),select,textarea,[role=button],[role=switch],.admin-surface,.workspace,.app-tabs,.bar-inner,.identity,.header,.file-actions,.composer-top,.share-settings,.manage-shortcuts,.uppy-Dashboard-inner,.private-preview,.vditor-toolbar,.fixed,.sticky,.file-item",
    ),
  ].filter(show);
  const headroom = parseInt(q(doc).getPropertyValue("--qa-inset-top")) || 0;
  const footroom = parseInt(q(doc).getPropertyValue("--qa-inset-bottom")) || 0;
  const side = parseInt(q(doc).getPropertyValue("--qa-inset-side")) || 0;
  let interactive = [];
  for (const el of els) {
    const r = rect(el),
      cs = q(el);
    if (
      r.width < 2 ||
      r.height < 2 ||
      cs.clipPath !== "none" ||
      (el.closest("details:not([open])") && !el.closest("summary"))
    )
      continue;
    if (el.closest(".sr-only,.vditor-hint,.vditor-panel,.visually-hidden") || el.matches("input[type=file]")) continue;
    const btn = el.matches("button,a[href],summary,[role=button],[role=switch]"),
      control = el.matches("input,select,textarea");
    if (btn || control) {
      interactive.push(el);
      for (let node = el.parentElement; node && node !== document.body; node = node.parentElement) {
        const st = q(node),
          box = rect(node);
        if (st.overflowX === "auto" || st.overflowX === "scroll") break;
        if (
          (st.overflowX === "hidden" || st.overflowX === "clip") &&
          box.width > 0 &&
          el.offsetWidth > 8 &&
          r.width > 8 &&
          cs.position !== "fixed" &&
          cs.position !== "absolute"
        ) {
          const v = Math.max(box.left - r.left, r.right - box.right);
          if (v > 4) {
            note("clip", el, v);
            break;
          }
        }
      }
    }
    if (r.left < -3 || r.right > w + 3) {
      if (!bounded(el) && r.right > 0 && r.left < w + 150 && !el.matches(".fixed"))
        note("edge", el, Math.max(r.right - w, -r.left));
    }
    if (
      !control &&
      el.scrollWidth > el.clientWidth + 3 &&
      el.clientWidth > 4 &&
      !el.matches(".truncate") &&
      cs.textOverflow !== "ellipsis" &&
      cs.display !== "inline"
    ) {
      if (["auto", "scroll"].includes(cs.overflowX)) scrolls.push(tag(el));
      else if (!el.matches("label")) note("wide", el, el.scrollWidth - el.clientWidth);
    }
    if (
      btn &&
      el.scrollHeight > el.clientHeight + 4 &&
      el.clientHeight > 5 &&
      !el.matches(".truncate") &&
      cs.display !== "inline" &&
      cs.overflowY !== "auto"
    )
      note("tall", el, el.scrollHeight - el.clientHeight);
    if (btn || el.matches("h1,h2,h3,h4,label")) {
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      for (let t = walker.nextNode(); t; t = walker.nextNode()) {
        let text = t.textContent.trim(),
          par = t.parentElement;
        if (
          text.length < 2 ||
          !show(par) ||
          par.closest("svg,.sr-only,.truncate,.vditor-tooltipped__n") ||
          q(par).textOverflow === "ellipsis"
        )
          continue;
        const range = new Range();
        range.selectNodeContents(t);
        const lines = [...range.getClientRects()].filter((v) => v.width > 1 && v.height > 1);
        if (!lines.length) continue;
        const n = new Set(lines.map((l) => Math.round(l.top))).size;
        if ((n >= 3 && text.length <= 22) || (n >= 2 && text.length <= 5 && /[\u4e00-\u9fff]/.test(text)))
          note("wrap", el, n);
        if (btn && cs.display !== "inline") {
          const exceed = Math.max(
            ...lines.map((l) => Math.max(r.left - l.left, l.right - r.right, r.top - l.top, l.bottom - r.bottom)),
          );
          if (exceed > 3 && cs.overflow === "visible") note("spill", el, exceed);
        }
      }
      if (btn)
        for (const svg of el.querySelectorAll("svg"))
          if (show(svg) && width(svg) < 8 && rect(svg).height > 10) note("icon", el, width(svg));
    }
  }
  interactive = interactive.filter(
    (e) => rect(e).width > 12 && rect(e).height > 10 && !e.closest("details:not([open])") && !e.matches(".fixed"),
  );
  for (const el of interactive) {
    const r = rect(el);
    if (
      r.right <= 0 ||
      r.left >= w ||
      r.width < 10 ||
      r.top < 0 ||
      r.bottom > h ||
      el.closest(".vditor,.uppy-Dashboard") ||
      el.matches("input[type=radio],input[type=checkbox]")
    )
      continue;
    const x = r.x + r.width / 2,
      y = r.y + r.height / 2;
    if (x < 0 || x >= w) continue;
    const hit = document.elementFromPoint(x, y);
    if (
      hit &&
      el.contains(hit) &&
      !el.closest(".vditor") &&
      el.closest(".fixed,.sticky,.app-bar") &&
      (x < side || x > w - side || y < headroom || y > h - footroom)
    )
      note("notch", el, y);
    if (
      hit?.closest(".fixed") &&
      hit.closest(".fixed") !== el.closest(".fixed") &&
      Number(q(hit.closest(".fixed")).zIndex) >= 45
    )
      continue;
    if (
      hit &&
      hit !== el &&
      !el.contains(hit) &&
      !hit.contains(el) &&
      !el.disabled &&
      q(el).pointerEvents !== "none" &&
      !hit.closest(
        ".fixed.inset-0,.app-bar,.app-tabs,.manage-shortcuts,.vditor,.uppy-Dashboard,.manage-rail,.manage-drawer,[role=dialog]",
      )
    ) {
      let b = hit.closest("button,a,summary,input,textarea,select,[role=button]");
      if (b && !b.contains(el) && !el.contains(b) && b.parentElement !== el.parentElement?.closest("label"))
        note("overlap", el, r.width);
    }
  }
  return {
    w,
    h,
    viewport: window.visualViewport?.width,
    route: location.pathname,
    controls: interactive.length,
    problems,
    scrolls,
    top: show(top) ? width(top) : 0,
    nav: show(bar) ? [width(bar), Math.round(rect(bar).top), Math.round(rect(bar).bottom)] : [],
    admin: show(main) ? [Math.round(rect(main).left), width(main)] : null,
  };
};
