import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { migrateOptionalPrice, parseNotePrice } from "../server/note-price.mjs";

test("missing prices stay null, explicit zero and numeric prices remain numbers", () => {
  for (const value of [null, undefined, "", "  "]) assert.equal(parseNotePrice(value), null);
  for (const [input, output] of [[0, 0], ["0", 0], ["3.30", 3.3], [12, 12], [9999, 9999]]) assert.equal(parseNotePrice(input), output);
  for (const value of [true, false, [], {}, -1, Infinity, "invalid", 10000]) assert.ok(Number.isNaN(parseNotePrice(value)));
});

test("nullable price migration is atomic, preserves all rows, constraints and indexes, and is repeatable", () => {
  const db = new DatabaseSync(":memory:");
  try {
    db.exec(`CREATE TABLE food_notes (id TEXT PRIMARY KEY, wheel_id TEXT NOT NULL DEFAULT 'legacy', hall TEXT NOT NULL, floor TEXT NOT NULL DEFAULT '', dish TEXT NOT NULL, price REAL NOT NULL CHECK(price >= 0 AND price <= 9999), remark TEXT NOT NULL DEFAULT '', author TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, updated_at TEXT NOT NULL DEFAULT '');
      CREATE INDEX idx_food_notes_wheel_created_at ON food_notes(wheel_id, created_at DESC);
      INSERT INTO food_notes VALUES ('priced','wheel','家园食堂','一层','肉蛋堡',5,'保留备注','Lynn','2026-12-02','2026-12-02'), ('free','wheel','','','水',0,'','','2026-12-01','');`);
    const before = db.prepare("SELECT * FROM food_notes ORDER BY id").all();
    migrateOptionalPrice(db);
    assert.deepEqual(db.prepare("SELECT * FROM food_notes ORDER BY id").all(), before);
    assert.equal(db.prepare("PRAGMA table_info(food_notes)").all().find(x => x.name === "price").notnull, 0);
    db.exec("INSERT INTO food_notes(id,hall,dish,price,created_at) VALUES ('unpriced','学一食堂','酱前肘',NULL,'2026-12-03')");
    assert.equal(db.prepare("SELECT price FROM food_notes WHERE id='unpriced'").get().price, null);
    assert.throws(() => db.exec("UPDATE food_notes SET price=-1 WHERE id='unpriced'"));
    assert.throws(() => db.exec("UPDATE food_notes SET price=10000 WHERE id='unpriced'"));
    migrateOptionalPrice(db);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM food_notes").get().n, 3);
    assert.equal(db.prepare("PRAGMA integrity_check").get().integrity_check, "ok");
    assert.ok(db.prepare("PRAGMA index_list(food_notes)").all().some(x => x.name === "idx_food_notes_wheel_created_at"));
  } finally { db.close(); }
});

test("preserves the production legacy column order data and both historical indexes", () => {
  const db = new DatabaseSync(":memory:");
  try {
    db.exec(`CREATE TABLE food_notes (id TEXT PRIMARY KEY, hall TEXT NOT NULL, floor TEXT NOT NULL DEFAULT '', dish TEXT NOT NULL, price REAL NOT NULL CHECK(price >= 0 AND price <= 9999), remark TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, wheel_id TEXT NOT NULL DEFAULT 'legacy', author TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL DEFAULT '');
      CREATE INDEX idx_food_notes_created_at ON food_notes(created_at DESC);
      CREATE INDEX idx_food_notes_wheel_created_at ON food_notes(wheel_id, created_at DESC);
      INSERT INTO food_notes VALUES ('legacy','家园食堂','一层','肉蛋堡',5,'原备注','2026-12-02','wheel','Lynn','2026-12-02');`);
    const row = {...db.prepare("SELECT * FROM food_notes").get()};
    const indexes = db.prepare("SELECT name, sql FROM sqlite_master WHERE type='index' AND sql IS NOT NULL ORDER BY name").all();
    migrateOptionalPrice(db);
    assert.deepEqual({...db.prepare("SELECT * FROM food_notes").get()},row);
    assert.deepEqual(db.prepare("SELECT name, sql FROM sqlite_master WHERE type='index' AND sql IS NOT NULL ORDER BY name").all(),indexes);
    db.exec("INSERT INTO food_notes(id,hall,dish,price,created_at) VALUES ('new','家园食堂','煎饼',NULL,'2026-12-03')");
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM food_notes").get().n,2);
  } finally { db.close(); }
});
