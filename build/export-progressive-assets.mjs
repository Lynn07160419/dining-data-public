import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { gzipSync } from "node:zlib";
import ts from "typescript";

const assets = new URL("../public/assets/", import.meta.url);
const catalog = JSON.parse(await readFile(new URL("dish-catalog.json", assets), "utf8"));
assert.equal(catalog.schemaVersion, 1);
assert.equal(new Set(catalog.records.map(dish => dish.id)).size, catalog.records.length);
// Round-robin locations in the stream so the first batches cover the campus,
// rather than making visitors wait through one building's entire breakfast menu.
const locations = new Map();
for (const dish of catalog.records) {
  const key = [dish.campus, dish.hall, dish.floor, dish.window].join("\0");
  if (!locations.has(key)) locations.set(key, []);
  locations.get(key).push(dish);
}
const rows = [], groups = [...locations.values()];
for (let index = 0; rows.length < catalog.records.length; index++) for (const group of groups) if (group[index]) rows.push(group[index]);
const stream = [JSON.stringify({ schemaVersion: 1, menuDate: catalog.menuDate, total: rows.length }), ...rows.map(dish => JSON.stringify(dish))].join("\n") + "\n";
await writeFile(new URL("dish-catalog.ndjson", assets), stream);
await writeFile(new URL("dish-catalog.ndjson.bin", assets), gzipSync(stream));
const preferences = await readFile(new URL("dish-preferences.json", assets));
await writeFile(new URL("dish-preferences.bin", assets), gzipSync(preferences));
const source = await readFile(new URL("../app/outside-food.ts", import.meta.url), "utf8");
const js = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;
const { OutsideCatalog } = await import(`data:text/javascript;base64,${Buffer.from(js).toString("base64")}`);
const outside = new OutsideCatalog(JSON.parse(await readFile(new URL("outside-foods.json", assets), "utf8")));
const first = outside.explore([]);
assert.equal(first.phase, "question");
const preview = { schemaVersion: 1, phase: first.phase, count: first.count, total: 0, question: first.question, cards: [], offset: 0 };
await writeFile(new URL("outside-food-preview.json", assets), JSON.stringify(preview));
console.log(JSON.stringify({ dishes: rows.length, catalogJSONBytes: Buffer.byteLength(stream), catalogDownloadBytes: gzipSync(stream).length, preferenceDownloadBytes: gzipSync(preferences).length, outsidePreviewBytes: Buffer.byteLength(JSON.stringify(preview)) }));
