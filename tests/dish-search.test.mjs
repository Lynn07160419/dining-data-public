import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { runInNewContext } from "node:vm";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import { compactDishCatalog } from "../build/export-dish-catalog.mjs";

const nativeRequire = createRequire(import.meta.url);
const modules = new Map();
function load(name) {
  if (modules.has(name)) return modules.get(name).exports;
  const tsPath = new URL(`../app/${name}.ts`, import.meta.url);
  let source = readFileSync(existsSync(tsPath) ? tsPath : new URL(`../app/${name}.tsx`, import.meta.url), "utf8");
  source = source.replaceAll("import.meta.url", JSON.stringify(new URL(`../app/${name}.tsx`, import.meta.url).href));
  if (name === "page") source += "\nexport { outlets, evaluate, DishResults };";
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText;
  const compiledModule = { exports: {} };
  modules.set(name, compiledModule);
  runInNewContext(compiled, { module: compiledModule, exports: compiledModule.exports, require: (name) => name.startsWith("./") ? load(name.slice(2)) : nativeRequire(name) });
  return compiledModule.exports;
}
const logic = load("dish-search");
const geo = load("dining-geo");
const app = load("page");
const raw = readFileSync(new URL("../public/assets/dish-catalog.json", import.meta.url), "utf8");
const catalog = JSON.parse(raw);
const dishes = catalog.records;
const base = { id: "test", name: "测试菜", aliases: [], campus: "燕园校区", hall: "农园食堂", floor: "一层", window: "面条水饺", meals: ["午餐", "晚餐"] };
const plain = (value) => JSON.parse(JSON.stringify(value));
const withoutMeals = ({ meals, ...identity }) => { assert.ok(Array.isArray(meals)); return identity; };

test("extends the approved main catalogue without losing its original 2,568 locations or user-supplied millet porridge", () => {
  assert.ok(dishes.length >= 2568);
  assert.equal(new Set(dishes.map((dish) => dish.id)).size, dishes.length);
  const originalIdentity = dishes.slice(0, 2568).map(withoutMeals);
  assert.equal(createHash("sha256").update(JSON.stringify(originalIdentity)).digest("hex"), "fb8894d00b86a702998c506367f1f5284afc78bb5700712aa78a6c5c4c67880a");
  assert.ok(Buffer.byteLength(raw) < 750_000);
  assert.ok(dishes.some((dish) => dish.name === "小米粥" && dish.hall === "家园食堂" && dish.floor === "一层" && dish.window === "家常汤粥"));
  for (const dish of dishes) {
    assert.deepEqual(Object.keys(dish).sort(), ["id", "name", "aliases", "campus", "hall", "floor", "window", "meals"].sort());
    assert.ok(geo.findDiningPlace(dish), `${dish.id} retains a map location`);
  }
  assert.doesNotMatch(raw, /sourceObservations|publicRating|publicDetail|legacyRecords|十佳|待补充|待核实/);
});

test("finds newly captured rotating dishes and keeps different serving windows separate", () => {
  const lamb = logic.searchDishCatalog(dishes, "烤小羊腿");
  assert.equal(lamb.fuzzy, false);
  assert.ok(lamb.items.some(dish => dish.name === "烤小羊腿" && dish.hall === "家园食堂" && dish.floor === "二层" && dish.window === "新疆"));
  assert.ok(dishes.some(dish => dish.name === "地三鲜" && dish.hall === "学一食堂" && dish.window === "东厅风味组"));
  assert.ok(dishes.some(dish => dish.name === "宫爆虾球" && dish.hall === "佟园食堂"));
  assert.ok(dishes.some(dish => dish.name === "焦熘肉段" && dish.hall === "艺园食堂" && dish.meals.includes("晚餐")));
  const chicken = logic.searchDishCatalog(dishes, "黄焖鸡米饭");
  assert.equal(chicken.fuzzy, false);
  assert.equal(chicken.items.filter(dish => dish.hall === "艺园食堂" && dish.floor === "一层").length, 1);
});

test("export rejects a history dataset and retains only the minimum public fields", () => {
  assert.throws(() => compactDishCatalog({ datasetRole: "history" }));
  const source = { datasetRole: "main", date: "2026-12-02", summary: { totalDishLocations: 1 }, dishes: [{ ...base, canteen: base.hall, mealLabels: base.meals, evidenceStatus: "menu_snapshot", secret: "not exported" }] };
  const result = compactDishCatalog(source);
  assert.equal(result.records.length, 1);
  assert.equal(result.records[0].secret, undefined);
  assert.deepEqual(result.records[0].meals, base.meals);
});

test("new Jiayuan hotpot records retain lunch and dinner and use the hotpot schedule", () => {
  assert.equal(createHash("sha256").update(JSON.stringify(dishes.slice(0, 3009).map(withoutMeals))).digest("hex"), "f0c3e21a9305945baeba631a8e60b273da3a539683d2b107d239dbbf51a590e3");
  const hotpot = dishes.filter(dish => dish.hall === "家园食堂" && dish.floor === "四层" && dish.window === "愉火锅");
  assert.equal(hotpot.length, 100);
  for (const dish of hotpot) {
    assert.deepEqual(dish.meals, ["午餐", "晚餐"]);
    const outlet = logic.resolveDishOutlet(dish, app.outlets);
    assert.equal(outlet.outlet, "四层愉火锅");
    assert.equal(app.evaluate(outlet, "2026-12-04", "10:59", 5).state, "later");
    assert.equal(app.evaluate(outlet, "2026-12-04", "11:00", 5).state, "open");
    assert.equal(app.evaluate(outlet, "2026-12-04", "22:00", 5).state, "finished");
  }
  assert.ok(logic.searchDishCatalog(dishes, "重庆鸡公煲").items.some(dish => dish.window === "愉火锅"));
  assert.equal(logic.resolveDishOutlet({ ...base, hall: "家园食堂", floor: "四层", window: "小北面包房" }, app.outlets).outlet, "四层（小北面包房）");
});

test("December 7 menu additions preserve all previous locations and appear in search and recommendations", () => {
  assert.equal(createHash("sha256").update(JSON.stringify(dishes.slice(0, 3109).map(withoutMeals))).digest("hex"), "2d47dba4bcbe4748c25dfb28f988a5e8562ad113cca489aed814acb687bf4e54");
  const additions = dishes.slice(3109);
  assert.equal(additions.length, 19);
  const examples = [
    ["山药乌鸡汤", "中关园食堂", "副食", ["午餐", "晚餐"]],
    ["猪肉大葱馅饼", "中关园食堂", "主食窗口", ["早餐"]],
    ["素三鲜拌饭", "学五食堂", "售饭厅", ["午餐", "晚餐"]],
    ["口蘑烧牛肉拌面", "学五食堂", "面食快餐", ["午餐", "晚餐"]],
  ];
  const preferences = JSON.parse(readFileSync(new URL("../public/assets/dish-preferences.json", import.meta.url), "utf8"));
  for (const [name, hall, window, meals] of examples) {
    const dish = additions.find(item => item.name === name && item.hall === hall && item.window === window);
    assert.ok(dish, name);
    assert.deepEqual(dish.meals, meals);
    assert.ok(logic.searchDishCatalog(dishes, name).items.some(item => item.id === dish.id));
  }
  assert.ok(additions.every(dish => Object.hasOwn(preferences.byId, dish.id)));
});

test("finds full names, keyword fragments and recorded aliases without collapsing different locations", () => {
  for (const keyword of ["鸡汤馄饨面", "牛肉", "面", "肉末鸡蛋肠粉"]) {
    const result = logic.searchDishCatalog(dishes, keyword);
    assert.equal(result.fuzzy, false, keyword);
    assert.ok(result.items.length > 0, keyword);
  }
  const porridge = logic.searchDishCatalog(dishes, "小米粥");
  assert.ok(new Set(porridge.items.map((dish) => dish.hall)).size > 1);
  assert.equal(porridge.items.length, dishes.filter((dish) => dish.name.includes("小米粥") || dish.aliases.some((alias) => alias.includes("小米粥"))).length);
  assert.equal(logic.searchDishCatalog(dishes, "").items.length, 0);
  assert.equal(logic.searchDishCatalog(dishes, "不存在的菜987654321").items.length, 0);
});

test("tries approximate names only after no direct match and prioritizes literal hall matches", () => {
  const result = logic.searchDishCatalog(dishes, "宫宝鸡丁");
  assert.equal(result.fuzzy, true);
  assert.ok(result.items.some((dish) => dish.name.includes("宫保鸡丁")));
  const hall = geo.searchDiningOutlets(app.outlets, "家园四层");
  const combined = logic.combineDiningSearch(hall, { items: [base], fuzzy: true });
  assert.ok(combined.halls.length > 0);
  assert.equal(combined.dishes.length, 0);
  assert.equal(combined.fuzzy, false);
  const literalDish = logic.combineDiningSearch({ items: hall.items, fuzzy: true }, { items: [base], fuzzy: false });
  assert.equal(literalDish.halls.length, 0);
  assert.equal(literalDish.dishes.length, 1);
});

test("binds schedules to the correct floor and never uses another floor or coffee shop as a fallback", () => {
  assert.equal(logic.resolveDishOutlet(base, app.outlets).outlet, "一层");
  assert.equal(logic.resolveDishOutlet({ ...base, hall: "家园食堂", floor: "四层", window: null }, app.outlets).outlet, "四层（普通食堂）");
  assert.equal(logic.resolveDishOutlet({ ...base, hall: "燕南美食", floor: "地下一层", window: null }, app.outlets).outlet, "B1");
  assert.equal(logic.resolveDishOutlet({ ...base, hall: "燕南美食", floor: null, window: null }, app.outlets), undefined);
  assert.equal(logic.resolveDishOutlet({ ...base, floor: "九层" }, app.outlets), undefined);
  assert.equal(logic.resolveDishOutlet({ ...base, campus: "学院路校区" }, app.outlets), undefined);
});

test("computes opening boundaries from the selected time, not from the captured menu snapshot", () => {
  const outlet = logic.resolveDishOutlet(base, app.outlets);
  for (const [time, expected] of [["10:59", "later"], ["11:00", "open"], ["12:59", "open"], ["13:00", "later"], ["19:00", "finished"]]) {
    assert.equal(app.evaluate(outlet, "2026-12-02", time, 3).state, expected);
  }
  const nursing = app.outlets.find((item) => item.hall === "护理楼餐车");
  assert.equal(app.evaluate(nursing, "2026-12-05", "11:10", 6).state, "closed");
});

test("orders open locations first, supports nearest sorting and restricts the open-only filter to known open locations", () => {
  const items = [{ ...base, id: "closed", hall: "家园食堂", availability: { state: "finished" } }, { ...base, id: "unknown", availability: undefined }, { ...base, id: "open", hall: "馨园食堂", campus: "新燕园校区", availability: { state: "open" } }];
  const before = JSON.stringify(items);
  assert.equal(logic.sortDishResults(items, "status", null, false)[0].id, "open");
  const position = geo.DINING_PLACES.find((place) => place.hall === "家园食堂");
  assert.equal(logic.sortDishResults(items, "distance", position, false)[0].id, "closed");
  assert.deepEqual(plain(logic.sortDishResults(items, "distance", position, true).map((dish) => dish.id)), ["open"]);
  assert.equal(JSON.stringify(items), before);
});

test("hides missing or uncertain statuses without an empty placeholder and preserves dish, place and meal text", () => {
  for (const availability of [undefined, { state: "uncertain" }, { state: "pending" }]) {
    const html = renderToStaticMarkup(React.createElement(app.DishResults, { items: [{ ...base, availability }], onMap() {} }));
    assert.match(html, /测试菜/);
    assert.match(html, /农园食堂 · 一层 · 面条水饺/);
    assert.match(html, /午餐、晚餐/);
    assert.doesNotMatch(html, /class="dish-status|待补充|待核实|待确认|未收录/);
  }
  const empty = renderToStaticMarkup(React.createElement(app.DishResults, { items: [{ ...base, meals: [] }], onMap() {} }));
  assert.doesNotMatch(empty, /class="dish-meta"/);
  const open = renderToStaticMarkup(React.createElement(app.DishResults, { items: [{ ...base, availability: { state: "open" } }], onMap() {} }));
  assert.match(open, /class="dish-status is-open">正在开餐/);
  assert.equal(logic.dishAvailabilityLabel({ state: "later", next: { start: "17:00" } }), "17:00 开始开餐");
  assert.equal(logic.dishAvailabilityLabel({ state: "reservation" }), "需预订");
});

test("keeps long result lists bounded and exposes the rest through a keyboard-accessible button", () => {
  const html = renderToStaticMarkup(React.createElement(app.DishResults, { items: dishes.slice(0, 40), onMap() {} }));
  assert.equal((html.match(/data-dish-id=/g) ?? []).length, 24);
  assert.match(html, /<button type="button" class="dish-more">显示更多菜品（还有 16 条）/);
});
