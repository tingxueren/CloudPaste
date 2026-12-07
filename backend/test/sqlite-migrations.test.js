import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import ts from "typescript";
import { applyMigrations } from "../src/db/migrations/runner.js";
import migrations from "../src/db/migrations/sqlite/index.js";
import { APP_SCHEMA_VERSION } from "../src/db/migrations/sqlite/engine/version.js";

function database(context) {
  const sqlite = new DatabaseSync(":memory:");
  context.after(() => sqlite.close());
  function prepare(sql, values = []) {
    return {
      bind: (...params) => prepare(sql, params),
      first: () => sqlite.prepare(sql).get(...values),
      all: () => ({ results: sqlite.prepare(sql).all(...values) }),
      run: () => sqlite.prepare(sql).run(...values),
    };
  }
  return { sqlite, db: { prepare, batch: (statements) => statements.map((statement) => statement.run()) } };
}

function checkShareDefaults(sqlite) {
  for (const table of ["files", "pastes"]) {
    const column = sqlite.prepare(`SELECT * FROM pragma_table_info(?) WHERE name = 'is_public'`).get(table);
    assert.equal(column?.notnull, 1, table);
    assert.equal(column.dflt_value, "0", table);
  }
}

test("every registered legacy migration version has an explicit implementation", () => {
  const file = new URL("../src/db/migrations/sqlite/engine/migrations.js", import.meta.url);
  const source = ts.createSourceFile(file.pathname, readFileSync(file, "utf8"), ts.ScriptTarget.Latest);
  const implementation = source.statements.find((statement) =>
    ts.isFunctionDeclaration(statement) && statement.name?.text === "runLegacyMigrationByVersion");
  const dispatch = implementation.body.statements.find(ts.isSwitchStatement);
  const cases = dispatch.caseBlock.clauses.filter(ts.isCaseClause).map((clause) => Number(clause.expression.text));
  const expected = Array.from({ length: APP_SCHEMA_VERSION }, (_, index) => index + 1);
  assert.deepEqual(cases.sort((first, second) => first - second), expected);
});

test("v35 preserves existing shares and keeps later private choices on retry", async (context) => {
  const { sqlite, db } = database(context);
  sqlite.exec("CREATE TABLE files (id TEXT PRIMARY KEY); INSERT INTO files VALUES ('legacy')");
  const migration = migrations.find(({ id }) => id === "app-v35");
  await migration.up({ db });
  assert.equal(sqlite.prepare("SELECT is_public FROM files WHERE id = 'legacy'").get().is_public, 1);
  sqlite.exec("UPDATE files SET is_public = 0 WHERE id = 'legacy'; INSERT INTO files (id) VALUES ('new')");
  await migration.up({ db });
  assert.deepEqual(sqlite.prepare("SELECT is_public FROM files ORDER BY id").all().map((row) => row.is_public), [0, 0]);
});

test("fresh SQLite adopts the complete version chain and defaults shares to private", async (context) => {
  const { sqlite, db } = database(context);
  const versions = Array.from({ length: APP_SCHEMA_VERSION }, (_, index) => `app-v${String(index + 1).padStart(2, "0")}`);
  assert.deepEqual(migrations.slice(1).map(({ id }) => id), versions);
  await applyMigrations({ db }, migrations);
  checkShareDefaults(sqlite);
  const history = () => sqlite.prepare("SELECT * FROM schema_migrations ORDER BY id").all();
  const before = history();
  assert.deepEqual(before.map(({ id }) => id), migrations.map(({ id }) => id).sort());
  const writes = sqlite.prepare("SELECT total_changes() AS count");
  const count = writes.get().count;
  await applyMigrations({ db }, migrations);
  assert.equal(writes.get().count, count);
  assert.deepEqual(history(), before);
});

test("standalone schema leaves migration records to the runner and defaults shares to private", (context) => {
  const { sqlite } = database(context);
  sqlite.exec(readFileSync(new URL("../schema.sql", import.meta.url), "utf8"));
  assert.equal(sqlite.prepare("SELECT COUNT(*) AS count FROM schema_migrations").get().count, 0);
  checkShareDefaults(sqlite);
});

test("file indexes match across runtime initialization and the standalone SQL snapshot", async (context) => {
  const runtime = database(context);
  const snapshot = database(context);
  await applyMigrations({ db: runtime.db }, migrations);
  snapshot.sqlite.exec(readFileSync(new URL("../schema.sql", import.meta.url), "utf8"));
  const indexes = (sqlite) => sqlite.prepare(`
    SELECT idx.name, idx.[unique], idx.partial, col.seqno, col.name AS column_name, col.[desc], col.coll
    FROM pragma_index_list('files') AS idx JOIN pragma_index_xinfo(idx.name) AS col
    WHERE idx.origin = 'c' AND col.key = 1 ORDER BY idx.name, col.seqno
  `).all();
  assert.deepEqual(indexes(runtime.sqlite), indexes(snapshot.sqlite));
});

test("adopt marks only the legacy version prefix and retires the legacy bookkeeping keys", async (context) => {
  const { sqlite, db } = database(context);
  sqlite.exec(readFileSync(new URL("../schema.sql", import.meta.url), "utf8"));
  sqlite.exec("INSERT INTO pastes (id, slug, content, is_public) VALUES ('old', 'old', 'sample', 0)");
  sqlite.exec("INSERT INTO system_settings (key, value) VALUES ('schema_version', '2'), ('db_initialized', '1')");
  await applyMigrations({ db }, migrations.slice(0, 1));
  const ids = sqlite.prepare("SELECT id FROM schema_migrations ORDER BY id").all().map((row) => row.id);
  assert.deepEqual(ids, [migrations[0].id, "app-v01", "app-v02"]);
  assert.equal(sqlite.prepare("SELECT COUNT(*) AS count FROM system_settings WHERE key IN ('schema_version','db_initialized')").get().count, 0);
  assert.equal(sqlite.prepare("SELECT is_public FROM pastes WHERE id = 'old'").get().is_public, 0);
});

test("a skipped migration is recorded once, while a failed migration can be retried", async (context) => {
  const { db } = database(context);
  let skipped = 0;
  let attempts = 0;
  const plan = [
    { id: "optional", up() { skipped++; return false; } },
    { id: "retry", up() { if (++attempts === 1) throw new Error("interrupted"); } },
  ];
  await assert.rejects(applyMigrations({ db }, plan), /interrupted/);
  await applyMigrations({ db }, plan);
  await applyMigrations({ db }, plan);
  assert.equal(skipped, 1);
  assert.equal(attempts, 2);
});
