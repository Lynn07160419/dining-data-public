import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

// Only the approved main catalogue is published. Raw captures, history,
// ratings and provenance stay in the local research files.
export function compactDishCatalog(source) {
  assert.equal(source.datasetRole, "main", "Only the main catalogue may be exported");
  assert.equal(source.dishes.length, source.summary.totalDishLocations);
  const records = source.dishes.map((dish) => {
    assert.ok(dish.id && dish.name && dish.campus && dish.canteen);
    assert.ok(dish.evidenceStatus === "menu_snapshot" || dish.userSupplements?.length,
      `Not a current-menu or user-supplied dish: ${dish.id}`);
    return {
      id: dish.id,
      name: dish.name,
      aliases: dish.aliases ?? [],
      campus: dish.campus,
      hall: dish.canteen,
      floor: dish.floor || null,
      window: dish.window || null,
      meals: dish.mealLabels ?? [],
    };
  });
  assert.equal(new Set(records.map((dish) => dish.id)).size, records.length);
  return { schemaVersion: 1, menuDate: source.date, records };
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const sourcePath = process.argv[2];
  assert.ok(sourcePath, "Pass the approved merged catalogue path explicitly; do not replace the union with an old daily snapshot");
  const outputPath = fileURLToPath(new URL("../public/assets/dish-catalog.json", import.meta.url));
  const catalog = compactDishCatalog(JSON.parse(await readFile(sourcePath, "utf8")));
  const text = `{"schemaVersion":1,"menuDate":${JSON.stringify(catalog.menuDate)},"records":[\n${catalog.records.map((dish) => JSON.stringify(dish)).join(",\n")}\n]}\n`;
  await writeFile(outputPath, text, "utf8");
  console.log(JSON.stringify({ outputPath, records: catalog.records.length, bytes: Buffer.byteLength(text) }));
}
