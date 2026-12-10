// Null means unrecorded; zero remains a real, explicitly recorded price.
export function parseNotePrice(value) {
  if (value == null || (typeof value === "string" && value.trim() === "")) return null;
  if (typeof value !== "number" && typeof value !== "string") return NaN;
  const price = Number(value);
  return Number.isFinite(price) && price >= 0 && price <= 9999 ? price : NaN;
}

export function migrateOptionalPrice(database) {
  const columns = database.prepare("PRAGMA table_info(food_notes)").all();
  if (!columns.find((column) => column.name === "price")?.notnull) return;
  const names = ["id", "wheel_id", "hall", "floor", "dish", "price", "remark", "author", "created_at", "updated_at"];
  if (columns.length !== names.length || columns.some((column) => !names.includes(column.name))) {
    throw new Error("Unexpected food_notes columns; refusing an unsafe migration.");
  }
  const indexes = database.prepare("SELECT name, type, sql FROM sqlite_master WHERE tbl_name = 'food_notes' AND type IN ('index', 'trigger') AND sql IS NOT NULL").all();
  const knownIndexes = new Set(["idx_food_notes_wheel_created_at", "idx_food_notes_created_at"]);
  if (indexes.some(object => object.type !== "index" || !knownIndexes.has(object.name))) throw new Error("Unexpected food_notes database objects; migration requires review.");
  database.exec("BEGIN IMMEDIATE");
  try {
    database.exec(`
      CREATE TABLE food_notes_optional_price (
        id TEXT PRIMARY KEY,
        wheel_id TEXT NOT NULL DEFAULT 'legacy',
        hall TEXT NOT NULL,
        floor TEXT NOT NULL DEFAULT '',
        dish TEXT NOT NULL,
        price REAL CHECK (price IS NULL OR (price >= 0 AND price <= 9999)),
        remark TEXT NOT NULL DEFAULT '',
        author TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL DEFAULT ''
      );
      INSERT INTO food_notes_optional_price (${names.join(", ")}) SELECT ${names.join(", ")} FROM food_notes;
      DROP TABLE food_notes;
      ALTER TABLE food_notes_optional_price RENAME TO food_notes;
    `);
    for (const index of indexes) database.exec(index.sql);
    database.exec("CREATE INDEX IF NOT EXISTS idx_food_notes_wheel_created_at ON food_notes(wheel_id, created_at DESC)");
    database.exec("COMMIT");
  } catch (error) {
    database.exec("ROLLBACK");
    throw error;
  }
}
