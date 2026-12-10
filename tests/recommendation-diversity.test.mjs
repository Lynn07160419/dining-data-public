import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import test from "node:test";
import ts from "typescript";

const compiledModule = { exports: {} };
const source = readFileSync(new URL("../app/recommendation-diversity.ts", import.meta.url), "utf8");
runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, { module: compiledModule, exports: compiledModule.exports });
const { diversifyRecommendationTier: arrange } = compiledModule.exports;
const make = (name, kind = "dish", extra = {}) => ({ dish: { id: name, name, campus: "燕园校区", hall: "家园食堂", window: "热菜", meals: [], ...extra }, profile: { temperature: [], spice: [], taste: [], richness: [], meat: [], broth: [], kind: [kind], ingredients: [] } });
const names = list => Array.from(list, c => c.dish.name);

test("cold-start groups spread closely named dishes without dropping any", () => {
  const pool = [make("爱琴海虾仁披萨", "pastry"), make("鹌鹑蛋", "dish", { window: "麻辣香锅" }), make("鹌鹑蛋红烧肉"), make("鹌鹑蛋烧肉"), make("奥尔良鸡排饭", "rice"), make("八宝粥", "soup"), make("北京炸酱面", "noodle")];
  const result = arrange(pool);
  assert.equal(result.slice(0, 4).filter(c => c.dish.name.includes("鹌鹑蛋")).length, 1);
  assert.ok(new Set(result.slice(0, 4).flatMap(c => c.profile.kind)).size >= 3);
  assert.equal(result.at(-1).dish.name, "鹌鹑蛋");
  assert.deepEqual(names(result).sort(), names(pool).sort());
});

test("plain accompaniments follow prepared dishes but cooked ingredient names remain eligible", () => {
  const pool = [make("米饭", "rice"), make("土豆片", "dish", { window: "麻辣烫" }), make("鹌鹑蛋烧肉"), make("醋溜土豆片"), make("鸡蛋灌饼", "pastry"), make("牛肉面", "noodle")];
  const result = arrange(pool);
  assert.ok(result.slice(0, 4).every(c => !["米饭", "土豆片"].includes(c.dish.name)));
  assert.ok(result.some(c => c.dish.name === "醋溜土豆片"));
  assert.equal(result.length, pool.length);
});

test("does not assume a bare ingredient is a raw topping outside the relevant windows", () => {
  const pool = [make("豆腐", "dish", { window: "家常菜" })];
  assert.deepEqual(names(arrange(pool)), ["豆腐"]);
  assert.deepEqual(names(arrange([make("米饭", "rice"), make("鹌鹑蛋", "dish", { window: "香锅" })])).sort(), ["米饭", "鹌鹑蛋"].sort());
});

test("keeps two familiar choices and two discoveries where available", () => {
  const pool = ["a", "b", "c", "d", "e", "f"].map(name => make(name, "rice"));
  const result = arrange(pool, new Set(["a", "b", "c"]));
  assert.deepEqual(names(result).slice(0, 4), ["a", "b", "d", "e"]);
  assert.deepEqual(names(result).slice(4), ["c", "f"]);
});

test("each following group can diversify and all-familiar pools also work", () => {
  const pool = ["奥尔良鸡排", "奥尔良鸡排饭", "奥尔良鸡腿", "奥尔良鸡腿饭", "白菜炖豆腐", "白菜豆腐汤", "刀削面", "豆沙包", "宫保鸡丁", "红烧肉", "鸡蛋炒饭", "紫菜汤"].map((name, i) => make(name, ["dish", "rice", "pastry", "soup"][i % 4]));
  for (const favorites of [new Set(), new Set(pool.map(c => c.dish.id))]) {
    const result = arrange(pool, favorites);
    assert.equal(new Set(names(result)).size, pool.length);
    assert.ok(result.slice(0, 4).filter(c => c.dish.name.startsWith("奥尔良")).length < 4);
    assert.deepEqual(names(arrange(pool, favorites)), names(result));
  }
});

test("is stable, non-mutating, and handles empty or very narrow scopes", () => {
  assert.deepEqual(names(arrange([])), []);
  const pool = [make("红烧肉"), make("红烧肉丸"), make("红烧排骨")];
  const before = JSON.stringify(pool);
  const result = arrange(pool);
  assert.equal(JSON.stringify(pool), before);
  assert.deepEqual(names(arrange(pool)), names(result));
  assert.equal(result.length, 3);
  assert.ok(result.every(c => pool.includes(c)));
});

test("full-menu diversity stays within the local interaction budget", () => {
  const catalog = JSON.parse(readFileSync(new URL("../public/assets/dish-catalog.json", import.meta.url), "utf8"));
  const pool = catalog.records.map(d => make(d.name, "dish", d));
  const started = performance.now();
  const result = arrange(pool, new Set(pool.slice(0, 300).map(c => c.dish.id)));
  const elapsed = performance.now() - started;
  assert.equal(result.length, pool.length);
  assert.equal(new Set(result.map(c => c.dish.id)).size, pool.length);
  assert.ok(elapsed < 350, `diversity pass took ${elapsed.toFixed(1)} ms`);
});
