import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

// Add observations to the approved catalogue. A missing dish on another date
// is never a deletion signal, and an old name is not enough to restore history.
const normalize = value => String(value ?? "").normalize("NFKC").replace(/\s+/g, "");
const unique = values => [...new Set(values)];
const hash = value => createHash("sha256").update(value).digest("hex");
const meals = ["早餐", "午餐", "晚餐", "夜宵"];
const mealUnion = values => unique(values).sort((a, b) => meals.indexOf(a) - meals.indexOf(b));
export const catalogKey = dish => JSON.stringify([dish.campus, dish.canteen, dish.floor || null, dish.window || null, normalize(dish.name)]);
const originalKey = row => JSON.stringify([row.originalCanteen, row.originalWindow || null, normalize(row.originalName)]);

export function mergeMenuUnion(base, supplement) {
  assert.equal(base.datasetRole, "main", "History cannot be used as the base catalogue");
  assert.equal(base.dishes.length, base.summary.totalDishLocations);
  assert.match(supplement.date, /^\d{4}-\d{2}-\d{2}$/);
  const result = structuredClone(base);
  const byKey = new Map(result.dishes.map(dish => [catalogKey(dish), dish]));
  const byOriginal = new Map();
  for (const dish of result.dishes) {
    for (const observation of dish.sourceObservations ?? []) {
      const key = originalKey(observation);
      const existing = byOriginal.get(key);
      assert.ok(!existing || existing.id === dish.id, `Ambiguous original location: ${key}`);
      byOriginal.set(key, dish);
    }
  }
  const added = [], changedMeals = new Set();
  let appendedObservations = 0;
  for (const row of supplement.observations ?? []) {
    assert.ok(row.campus && row.canteen && row.name && row.observation?.originalCanteen);
    const observation = row.observation;
    assert.ok(observation.sourceId && observation.observationId && observation.menuDate && observation.rawRecordRef);
    assert.ok((observation.mealLabels ?? []).every(meal => meals.includes(meal)), "Unknown meal labels must stay in raw evidence only");
    let dish = byOriginal.get(originalKey(observation)) || byKey.get(catalogKey(row));
    if (!dish) {
      dish = {
        id: `dish-${hash(catalogKey(row)).slice(0, 16)}`,
        campus: row.campus, canteen: row.canteen, floor: row.floor || null,
        window: row.window || null, name: row.name,
        floorEvidence: row.floorEvidence ?? null, windowEvidence: row.windowEvidence ?? null,
        aliases: [], evidenceStatus: "menu_snapshot", menuListed: true,
        sourceMenuDate: observation.menuDate, mealLabels: [], mealEvidence: [],
        honors: [], tagValues: {}, tagConflicts: [], sourceObservations: [],
        legacyRecords: [], userSupplements: [], mergeNotes: [], dishServingNow: null, price: null,
      };
      result.dishes.push(dish);
      byKey.set(catalogKey(dish), dish);
      added.push(dish.id);
    }
    byOriginal.set(originalKey(observation), dish);
    if (dish.sourceObservations.some(item => item.observationId === observation.observationId)) continue;
    dish.sourceObservations.push(structuredClone(observation));
    appendedObservations++;
    const previousMeals = JSON.stringify(dish.mealLabels);
    dish.mealLabels = mealUnion([...dish.mealLabels, ...(observation.mealLabels ?? [])]);
    if (JSON.stringify(dish.mealLabels) !== previousMeals) changedMeals.add(dish.id);
    if (observation.mealLabels?.length) dish.mealEvidence.push({
      sourceId: observation.sourceId, observationId: observation.observationId,
      menuDate: observation.menuDate, labels: observation.mealLabels,
    });
    dish.sourceMenuDates = unique([
      ...(dish.sourceMenuDates ?? []), dish.sourceMenuDate, observation.menuDate,
    ].filter(Boolean)).sort();
    for (const [field, values] of Object.entries(row.tagValues ?? {})) {
      dish.tagValues[field] = unique([...(dish.tagValues[field] ?? []), ...values]);
    }
    dish.tagConflicts = Object.entries(dish.tagValues).filter(([, values]) => values.length > 1).map(([field, values]) => ({field, values}));
    for (const raw of observation.honors ?? []) {
      const years = unique(raw.label.match(/\d{4}/g) ?? []);
      for (const year of years.length ? years : [null]) {
        let honor = dish.honors.find(item => item.type === "十佳菜肴" && item.year === (year ? Number(year) : null));
        if (!honor) {
          honor = {type: "十佳菜肴", year: year ? Number(year) : null, sourceId: observation.sourceId, evidence: []};
          dish.honors.push(honor);
        }
        honor.evidence.push({observationId: observation.observationId, menuDate: observation.menuDate, originalLabel: raw.label, originalText: raw.text});
      }
    }
  }
  for (const row of supplement.userSupplements ?? []) {
    assert.ok(row.id && row.campus && row.canteen && row.name && row.requestText);
    assert.equal(row.sourceType, "user_supplement");
    assert.ok((row.mealLabels ?? []).every(meal => meals.includes(meal)));
    let dish = byKey.get(catalogKey(row));
    if (!dish) {
      dish = {
        id: `dish-${hash(catalogKey(row)).slice(0, 16)}`,
        campus: row.campus, canteen: row.canteen, floor: row.floor || null,
        window: row.window || null, name: row.name,
        floorEvidence: row.floor ? {type: "user_supplement", sourceId: row.id} : null,
        windowEvidence: row.window ? {type: "user_supplement", sourceId: row.id} : null,
        aliases: [], evidenceStatus: "user_supplement", menuListed: false,
        sourceMenuDate: null, mealLabels: [], mealEvidence: [], honors: [],
        tagValues: {}, tagConflicts: [], sourceObservations: [], legacyRecords: [],
        userSupplements: [], mergeNotes: [], dishServingNow: null, price: null,
      };
      result.dishes.push(dish);
      byKey.set(catalogKey(dish), dish);
      added.push(dish.id);
    }
    if (dish.userSupplements.some(item => item.id === row.id)) continue;
    dish.userSupplements.push(structuredClone(row));
    dish.mealLabels = mealUnion([...dish.mealLabels, ...(row.mealLabels ?? [])]);
    if (row.mealLabels?.length) dish.mealEvidence.push({sourceId: row.id, labels: row.mealLabels});
    result.userSupplementSources ??= [];
    if (!result.userSupplementSources.some(item => item.id === row.id)) result.userSupplementSources.push(structuredClone(row));
  }
  assert.equal(new Set(result.dishes.map(catalogKey)).size, result.dishes.length);
  assert.equal(new Set(result.dishes.map(dish => dish.id)).size, result.dishes.length);
  for (const old of base.dishes) {
    const current = result.dishes.find(dish => dish.id === old.id);
    assert.ok(current && catalogKey(current) === catalogKey(old), `Original location lost: ${old.id}`);
    assert.ok(old.mealLabels.every(meal => current.mealLabels.includes(meal)));
    assert.ok(old.honors.every(honor => current.honors.some(item => item.type === honor.type && item.year === honor.year)));
    assert.deepEqual(current.userSupplements.slice(0, old.userSupplements.length), old.userSupplements);
  }
  result.date = supplement.date;
  result.scope = "local catalogue union; no production wheel or note data modified";
  result.evidenceStatuses.menu_snapshot = "饭小北多日期菜单记录的并集";
  result.inclusionPolicy = {
    ...result.inclusionPolicy,
    reason: "最大范围覆盖：保留原主菜库和用户补充，按校区、食堂、楼层、窗口、菜名合并源站多日期菜单；不因某天未出现而删除。历史资料只有重新取得菜单记录才可加入。",
  };
  const sourceRows = result.dishes.flatMap(dish => dish.sourceObservations);
  const sourceDishes = result.dishes.filter(dish => dish.evidenceStatus === "menu_snapshot");
  result.summary = {
    ...result.summary,
    sourceInputRecords: sourceRows.length,
    sourceUniqueDishLocations: sourceDishes.length,
    sourceDuplicateRowsMerged: sourceRows.length - sourceDishes.length,
    sourceDuplicateGroups: sourceDishes.filter(dish => dish.sourceObservations.length > 1).length,
    sourceGroupsWithConflictingTags: sourceDishes.filter(dish => dish.tagConflicts.length).length,
    totalDishLocations: result.dishes.length,
    userSupplementDishLocations: result.dishes.filter(dish => dish.evidenceStatus === "user_supplement").length,
    totalRetainedDishLocations: result.dishes.length + (result.summary.historyDishLocations ?? 0),
    uniqueDishNames: new Set(result.dishes.map(dish => normalize(dish.name))).size,
    canteens: new Set(result.dishes.map(dish => `${dish.campus}/${dish.canteen}`)).size,
    sourceDishesWithHonors: sourceDishes.filter(dish => dish.honors.length).length,
    sourceDishAwardYearPairs: sourceDishes.reduce((n, dish) => n + dish.honors.length, 0),
    sourceDishesWithUnknownMeals: sourceDishes.filter(dish => !dish.mealLabels.length).length,
  };
  const existingSources = new Set(result.sources.map(source => source.id));
  result.sources.push(...(supplement.sources ?? []).filter(source => !existingSources.has(source.id)));
  result.coverage = supplement.coverage;
  result.generatedAt = supplement.generatedAt;
  const oldIds = new Set(base.dishes.map(dish => dish.id));
  return {
    catalog: result,
    report: {baselineRecords: base.dishes.length, addedRecords: added.length, totalRecords: result.dishes.length, addedIds: added, existingMealLabelsExpanded: [...changedMeals].filter(id => oldIds.has(id)), appendedObservations, deletedRecords: 0},
  };
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const [basePath, supplementPath, outputPath] = process.argv.slice(2);
  assert.ok(basePath && supplementPath && outputPath, "Usage: node build/merge-menu-union.mjs BASE SUPPLEMENT OUTPUT");
  const merged = mergeMenuUnion(JSON.parse(await readFile(basePath, "utf8")), JSON.parse(await readFile(supplementPath, "utf8")));
  await writeFile(outputPath, JSON.stringify(merged.catalog, null, 2) + "\n");
  await writeFile(outputPath.replace(/\.json$/, "-合并报告.json"), JSON.stringify(merged.report, null, 2) + "\n");
  console.log(JSON.stringify({...merged.report, addedIds: undefined, existingMealLabelsExpanded: merged.report.existingMealLabelsExpanded.length}));
}
