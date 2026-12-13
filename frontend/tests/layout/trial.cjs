module.exports = async (p, route, width, height) => {
  const summary = { ok: 0, skip: 0, fail: [] };
  const all = p.locator(module.exports.selector);
  for (const ctrl of await all.all()) {
    const label = (await ctrl.innerText()).slice(0, 18) || (await ctrl.getAttribute("aria-label")) || "icon";
    if (await ctrl.isDisabled()) {
      summary.skip++;
      continue;
    }
    try {
      await ctrl.click({ trial: true, timeout: 4000 });
      let r = await ctrl.boundingBox();
      const x = r.x + r.width / 2,
        y = r.y + r.height / 2;
      const landscape = width >= 640,
        side = landscape ? 47 : 0;
      if (x < side || x > width - side || y < (landscape ? 0 : 47) || y > height - (landscape ? 21 : 34))
        throw Error("inset");
      summary.ok++;
    } catch (e) {
      summary.fail.push([label, e.message.slice(0, 40)]);
    }
  }
  if (!summary.ok) throw Error("No actionable controls for " + route);
  return summary;
};

module.exports.selector =
  ".safe-dialog button:visible,.mount-settings-drawer button:visible,.share-settings button:visible,.recent-actions button:visible,.manage-drawer button:visible";

module.exports.widths = [390, 320, 667, 844];
module.exports.height = (width) => (width >= 640 ? 390 : width < 370 ? 610 : 844);
module.exports.routes = Object.keys(require("./scenes.cjs").actions).filter((route) => !route.includes("qa-"));
