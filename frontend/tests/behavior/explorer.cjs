const assert = require("node:assert/strict");
module.exports = {
  async "/mount-explorer"({ p, hit }) {
    const dialog = p.locator(".safe-dialog");
    const input = dialog.getByPlaceholder("搜索文件名...");
    await hit("关闭");
    await dialog.waitFor({ state: "hidden" });
    await p.locator(".mount-header-actions > button:first-child").click();
    await input.fill("preview");
    const [response] = await Promise.all([
      p.waitForResponse((r) => new URL(r.url()).pathname === "/api/fs/search"),
      hit("搜索", dialog.locator("button:visible").last()),
    ]);
    assert.equal(response.status(), 200);
    assert.equal(new URL(response.url()).searchParams.get("q"), "preview");
    await dialog.getByText("preview.png", { exact: true }).first().waitFor();
  },
  async "/mount-explorer/documents"({ p, hit }) {
    const drawer = p.locator(".mount-settings-drawer");
    const saved = (expected) =>
      p.waitForFunction((expected) => {
        const settings = JSON.parse(localStorage.getItem("cloudpaste-explorer-settings") || "{}");
        return Object.entries(expected).every(([key, value]) => settings[key] === value);
      }, expected);
    for (const [label, value] of [
      ["网格", "grid"],
      ["图廊", "gallery"],
      ["列表", "list"],
    ]) {
      await hit(label);
      await saved({ viewMode: value });
      await p
        .locator({ list: ".file-item", grid: ".directory-grid", gallery: ".gallery-view" }[value])
        .first()
        .waitFor();
    }
    const names = () =>
      p
        .locator(".file-item__name-text")
        .evaluateAll((els) => els.map((el) => el.dataset.name).filter((name) => name.includes(".")));
    const checkboxes = p.locator(".file-item__checkbox");
    const actions = p.locator(".file-item__actions");
    await actions.first().waitFor({ state: "attached" });
    await checkboxes.first().waitFor({ state: "attached" });
    assert.deepEqual(await names(), ["note.txt", "preview.png"]);
    const defaults = { sortOrder: "asc", viewMode: "list" };
    for (const [label, key] of [
      ["显示勾选框", "showCheckboxes"],
      ["显示操作按钮", "showActionButtons"],
      ["文件夹优先", "foldersFirst"],
      ["启用动画", "animationsEnabled"],
    ]) {
      await hit(label);
      await saved({ [key]: false });
      if (key === "showCheckboxes") await checkboxes.first().waitFor({ state: "detached" });
      if (key === "showActionButtons") await actions.first().waitFor({ state: "detached" });
      if (key === "animationsEnabled")
        await p.waitForFunction(
          () => document.documentElement.style.getPropertyValue("--explorer-animation-duration") === "0ms",
        );
      defaults[key] = true;
    }
    await hit("升序");
    await saved({ sortOrder: "desc" });
    await drawer.getByText("降序").waitFor();
    assert.deepEqual(await names(), ["preview.png", "note.txt"]);
    await hit("恢复默认设置");
    await saved(defaults);
    await drawer.getByText("升序").waitFor();
    assert.deepEqual(await names(), ["note.txt", "preview.png"]);
    await actions.first().waitFor({ state: "attached" });
    await checkboxes.first().waitFor({ state: "attached" });
    await hit("关闭");
    await drawer.waitFor({ state: "hidden" });
    await p.locator(".mount-explorer-main .file-item").first().waitFor();
  },
};
