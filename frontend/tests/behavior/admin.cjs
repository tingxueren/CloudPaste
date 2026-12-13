const assert = require("node:assert/strict");
const hidden = (el) => el.waitFor({ state: "hidden" });
const named = (p, label) => p.locator(".safe-dialog").getByRole("button", { name: label, exact: true });
async function dismiss({ p, hit, reopen, writes }, input, close = true) {
  const initial = await input.inputValue();
  const before = writes.length;
  for (const label of close ? ["关闭", "取消"] : ["取消"]) {
    await input.fill("discard-me");
    await hit(label);
    await hidden(p.locator(".safe-dialog"));
    await reopen();
    assert.equal(await input.inputValue(), initial, "discarded edit reappeared");
    assert.equal(writes.length, before, "dismiss must not write");
  }
}
async function save({ p, hit, writes }, label = "创建", expected = 1) {
  const before = writes.length;
  await hit(label, named(p, label));
  await hidden(p.locator(".safe-dialog"));
  assert.equal(writes.length, before + expected, "unexpected number of writes");
  assert.ok(writes.at(-1).status >= 200 && writes.at(-1).status < 300);
}
function edit(file) {
  return async (test) => {
    const { p, fixture, reopen } = test;
    const input = p.getByPlaceholder(file ? /文件的描述信息/ : /添加备注信息/);
    await dismiss(test, input, !file);
    const remark = file ? "saved file note" : "saved text note";
    await input.fill(remark);
    await save(test, file ? "保存" : "保存修改");
    const item = await fixture.read(
      file ? "select remark,is_public from files where slug=?" : "select remark,is_public from pastes where slug=?",
      file ? "qa-file" : "qa-text",
    );
    assert.equal(item.remark, remark);
    assert.equal(item.is_public, 0);
    await reopen();
    assert.equal(await input.inputValue(), remark);
  };
}
module.exports = {
  "/admin/file-management": edit(true),
  "/admin/text-management": edit(false),
  async "/admin/dashboard"({ p, hit }) {
    const url = p.url();
    await hit("关闭菜单");
    await hidden(p.locator(".manage-drawer"));
    assert.equal(p.url(), url);
  },
  async "/admin/fs-meta-management"(test) {
    const { p, hit, fixture } = test;
    const input = p.getByPlaceholder("/claw");
    await dismiss(test, input);
    for (const label of ["路径选择", "选择路径"]) {
      await hit(label);
      await p.locator(".safe-dialog .tree-item").first().waitFor();
      await hit("基本信息", named(p, "基本信息"));
      await input.waitFor();
    }
    await input.fill("/documents/example");
    await p.getByPlaceholder(/顶部说明/).fill("QA notes");
    await save(test);
    const row = await fixture.read("select header_markdown from fs_meta where path=?", "/documents/example");
    assert.equal(row.header_markdown, "QA notes");
    await p.getByText("/documents/example", { exact: true }).filter({ visible: true }).first().waitFor();
  },
  async "/admin/key-management"(test) {
    const { p, hit, fixture } = test;
    const input = p.getByPlaceholder(/输入密钥名称/);
    await dismiss(test, input);
    await p.locator("#mount-view").check();
    await p.locator(".safe-dialog button").filter({ hasText: /路径/ }).first().click();
    await p.locator(".safe-dialog .tree-item").first().waitFor();
    await hit("基本信息", named(p, "基本信息"));
    await input.waitFor();
    await p.locator("#mount-view").uncheck();
    await input.fill("qa-key");
    await save(test, "创建", 2);
    const row = await fixture.read("select id from api_keys where name=?", "qa-key");
    assert.deepEqual(test.writes.slice(-2), [
      { method: "POST", path: "/api/admin/api-keys", status: 201 },
      { method: "PUT", path: "/api/admin/api-keys/" + row.id + "/storage-acl", status: 200 },
    ]);
    await p.reload();
    await p.getByText("qa-key", { exact: true }).filter({ visible: true }).first().waitFor();
  },
  async "/admin/mount-management"(test) {
    const { p, fixture } = test;
    const input = p.locator(".safe-dialog #name");
    await dismiss(test, input);
    await input.fill("QA-Extra");
    await p.locator("#storage_type").selectOption("S3");
    const sid = await fixture.read("select id from storage_configs where name=?", "QA-R2");
    await p.locator("#storage_config_id").selectOption(String(sid.id));
    await p.locator("#mount_path").fill("/extra");
    await save(test);
    const row = await fixture.read("select name,storage_config_id from storage_mounts where mount_path=?", "/extra");
    assert.equal(row.name, "QA-Extra");
    assert.equal(row.storage_config_id, sid.id);
    await p.getByText("/extra", { exact: true }).filter({ visible: true }).first().waitFor();
  },
};
