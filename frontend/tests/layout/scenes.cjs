const actions = {
  "/": ".share-options summary",
  "/upload": ".share-options summary",
  "/mount-explorer": ".mount-header-actions > button:first-child",
  "/mount-explorer/documents": ".mount-header-actions > button:nth-child(2)",
  "/admin/fs-meta-management": "新建元信息",
  "/admin/key-management": "创建新密钥",
  "/admin/mount-management": "新建挂载点",
  "/admin/file-management": "button.text-green-600:visible,button.dark\\:text-green-400:visible",
  "/admin/text-management": "button.text-indigo-600:visible",
  "/admin/dashboard": ".manage-shortcuts button:visible",
  "/file/qa-file": "编辑信息",
  "/paste/qa-text": "编辑内容",
};
async function openScene(p, route, extra) {
  const act = extra || actions[route];
  if (!act) throw Error("No action");
  const el = /^[\u4e00-\u9fff]/.test(act) ? p.getByRole("button", { name: act }) : p.locator(act);
  await el.first().click({ timeout: 8000 });
  await p.waitForTimeout(450);
}

module.exports = { actions, openScene };
