import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
// Only the menu's public experience tags; no ratings, profiles, private actions
// or recipes from other restaurants enter this data file.
export function compactDishPreferences(main) {
  assert.equal(main.datasetRole, "main");
  assert.equal(main.dishes.length, main.summary.totalDishLocations);
  const byId = Object.fromEntries(main.dishes.map(dish => [dish.id, Object.fromEntries(["spiciness", "meatCategory", "flavor"].flatMap(key => dish.tagValues?.[key]?.length ? [[key, dish.tagValues[key]]] : []))]));
  assert.equal(Object.keys(byId).length, main.dishes.length);
  return {schemaVersion:1, menuDate:main.date, byId};
}
if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  assert.ok(process.argv[2], "Pass the same approved merged catalogue used for dish-catalog.json");
  const main = JSON.parse(await readFile(process.argv[2], "utf8"));
  const preferences = compactDishPreferences(main);
  const output = new URL("../public/assets/dish-preferences.json", import.meta.url);
  await writeFile(output, JSON.stringify(preferences) + "\n");
  console.log(JSON.stringify({output: fileURLToPath(output), records: Object.keys(preferences.byId).length}));
}
