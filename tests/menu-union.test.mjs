import assert from "node:assert/strict";
import test from "node:test";
import { mergeMenuUnion } from "../build/merge-menu-union.mjs";

const original = (name = "测试菜", window = "主食") => ({originalCanteen: "家园二层", originalWindow: window, originalName: name});
const dish = {
  id: "existing-id", name: "测试菜", campus: "燕园校区", canteen: "家园食堂", floor: "二层", window: "主食",
  evidenceStatus: "menu_snapshot", menuListed: true, sourceMenuDate: "2026-12-02",
  mealLabels: ["早餐"], mealEvidence: [], honors: [{type: "十佳菜肴", year: 2025, evidence: [{originalLabel: "2025年度十佳菜肴"}]}],
  tagValues: {spiciness: ["不辣"]}, tagConflicts: [], aliases: ["旧别名"],
  sourceObservations: [{...original(), sourceId: "original"}], userSupplements: [],
};
const base = () => ({datasetRole: "main", date: "2026-12-02", evidenceStatuses: {}, inclusionPolicy: {}, sources: [], summary: {totalDishLocations: 1}, dishes: [structuredClone(dish)]});
const row = (id, name = "测试菜", window = "主食", mealLabels = ["午餐"]) => ({
  campus: "燕园校区", canteen: "家园食堂", floor: "二层", window, name,
  observation: {...original(name, window), sourceId: "second-capture", observationId: id, menuDate: "2026-12-03", mealLabels, honors: [], rawRecordRef: {file: "fixture.json", row: id}},
});
const batch = observations => ({date: "2026-12-03", generatedAt: "2026-12-03T00:00:00.000Z", observations, sources: [{id: "second-capture"}], coverage: {strategy: "additive_union"}});

test("merges repeated dates additively and preserves original IDs, names, honors and aliases", () => {
  const before = base();
  const input = batch([row("a"), row("b"), row("c", "新菜")]);
  const {catalog, report} = mergeMenuUnion(before, input);
  assert.equal(report.addedRecords, 1);
  assert.equal(report.deletedRecords, 0);
  assert.equal(catalog.dishes[0].id, "existing-id");
  assert.deepEqual(catalog.dishes[0].mealLabels, ["早餐", "午餐"]);
  assert.deepEqual(catalog.dishes[0].honors, dish.honors);
  assert.deepEqual(catalog.dishes[0].aliases, dish.aliases);
  assert.deepEqual(before, base(), "Input is not mutated");
  const rerun = mergeMenuUnion(catalog, input);
  assert.deepEqual(rerun.catalog, catalog, "Repeated import is idempotent");
  assert.equal(rerun.report.addedRecords, 0);
  assert.equal(rerun.report.appendedObservations, 0);
});

test("keeps same-name dishes at different windows and never drops absent original dishes", () => {
  const {catalog} = mergeMenuUnion(base(), batch([row("a", "新菜", "新疆"), row("b", "新菜", "江南")]));
  assert.equal(catalog.dishes.length, 3);
  assert.equal(catalog.dishes[0].id, "existing-id");
  assert.equal(catalog.dishes.filter(dish => dish.name === "新菜").length, 2);
});

test("uses original source location to match an existing record with an enriched floor", () => {
  const input = row("a");
  input.floor = null;
  const {catalog} = mergeMenuUnion(base(), batch([input]));
  assert.equal(catalog.dishes.length, 1);
  assert.equal(catalog.dishes[0].floor, "二层");
});

test("unconfirmed meals and preference tags are not inferred from a dish name", () => {
  const {catalog} = mergeMenuUnion(base(), batch([row("a", "麻辣土豆", "新疆", [])]));
  const added = catalog.dishes[1];
  assert.deepEqual(added.mealLabels, []);
  assert.deepEqual(added.tagValues, {});
  assert.equal(added.dishServingNow, null);
  assert.throws(() => mergeMenuUnion(base(), batch([row("b", "新菜", "新疆", ["supper"])])));
  assert.throws(() => mergeMenuUnion({...base(), datasetRole: "history"}, batch([])));
});

test("keeps user supplements intact and adds independently observed honors by year", () => {
  const input = base();
  input.dishes[0].userSupplements = [{id: "USER", text: "用户补充"}];
  const addition = row("a");
  addition.observation.honors = [{label: "2024年度十佳菜肴", text: "2024十佳"}];
  const {catalog} = mergeMenuUnion(input, batch([addition]));
  assert.deepEqual(catalog.dishes[0].userSupplements, input.dishes[0].userSupplements);
  assert.deepEqual(catalog.dishes[0].honors.map(item => item.year), [2025, 2024]);
});

test("imports a user-supplied location once without inventing menu evidence, meals or windows", () => {
  const input = {...batch([]), userSupplements: [{id:"USER-CHICKEN",sourceType:"user_supplement",requestText:"加上艺园一层的黄焖鸡米饭",name:"黄焖鸡米饭",campus:"燕园校区",canteen:"艺园食堂",floor:"一层"}]};
  const {catalog} = mergeMenuUnion(base(), input);
  const added = catalog.dishes.at(-1);
  assert.equal(added.evidenceStatus, "user_supplement");
  assert.equal(added.menuListed, false);
  assert.equal(added.window, null);
  assert.deepEqual(added.mealLabels, []);
  assert.deepEqual(added.sourceObservations, []);
  assert.deepEqual(mergeMenuUnion(catalog, input).catalog, catalog);
});
