import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import test from "node:test";
import ts from "typescript";

function load(path) {
  const compiledModule = { exports: {} };
  runInNewContext(ts.transpileModule(readFileSync(new URL(path, import.meta.url), "utf8"), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText, { module: compiledModule, exports: compiledModule.exports });
  return compiledModule.exports;
}
const { revisePreferences } = load("../app/preference-editing.ts");
const { OutsideCatalog } = load("../app/outside-food.ts");
const catalog = new OutsideCatalog(JSON.parse(readFileSync(new URL("../public/assets/outside-foods.json", import.meta.url), "utf8")));
const definitions = Object.values(catalog.questions);
const plain = value => JSON.parse(JSON.stringify(value));
const history = [
  { id: "temperature", choices: ["hot"] },
  { id: "taste", choices: ["savory"] },
  { id: "flavor_style", choices: [] },
  { id: "meal_shape", choices: ["rice_dishes", "noodles_pastries"] },
  { id: "rice_dish_type", choices: ["dish"] },
  { id: "dish_category", choices: ["meat"] },
];

test("editing an early independent preference keeps later answers and skipped questions", () => {
  const before = plain(history);
  const updated = revisePreferences(history, "temperature", ["cold"], definitions);
  assert.deepEqual(plain(updated), [{ id: "temperature", choices: ["cold"] }, ...before.slice(1)]);
  assert.deepEqual(history, before, "opening an editor must not mutate saved answers");
  const skipped = revisePreferences(history, "flavor_style", ["rich"], definitions);
  assert.deepEqual(plain(skipped[2]), { id: "flavor_style", choices: ["rich"] });
  assert.equal(skipped.length, history.length);
});

test("changing a food branch removes its dependent questions and retains unrelated preferences", () => {
  const updated = revisePreferences(history, "meal_shape", ["light"], definitions);
  assert.deepEqual(plain(updated), [...history.slice(0,3), { id: "meal_shape", choices: ["light"] }]);
  const result = catalog.explore(updated.map(answer => ({ question_id: answer.id, option_ids: answer.choices })), true);
  assert.ok(result.count > 0);
  assert.ok(result.ids.every(id => catalog.byId.get(id).tags.category.some(category => ["中式糕点与甜食", "烘焙甜点", "甜品", "小吃与零食", "饮品"].includes(category))));
  assert.ok(!result.ids.some(id => catalog.byId.get(id).name === "红烧肉"));
});

test("keeping a selected parent branch keeps its specific answers, including multiple choices", () => {
  const updated = revisePreferences(history, "meal_shape", ["rice_dishes"], definitions);
  assert.deepEqual(plain(updated.slice(4)), history.slice(4));
  const narrowed = revisePreferences(history, "rice_dish_type", ["rice"], definitions);
  assert.ok(!narrowed.some(answer => answer.id === "dish_category"));
  assert.deepEqual(plain(narrowed.find(answer => answer.id === "meal_shape")), history[3]);
});

test("clearing a parent to any also removes hidden restrictions from descendants", () => {
  const updated = revisePreferences(history, "meal_shape", [], definitions);
  assert.deepEqual(plain(updated), [...history.slice(0,3), { id: "meal_shape", choices: [] }]);
});

test("descendants are removed through implicit ancestors that were not asked", () => {
  const questions = [
    { id: "parent", options: [{ id: "a" }, { id: "b" }] },
    { id: "implicit", parent: ["parent", "a"], options: [{ id: "detail" }] },
    { id: "leaf", parent: ["implicit", "detail"], options: [{ id: "one" }] },
    { id: "independent", options: [{ id: "yes" }] },
  ];
  const answers = [{ id: "parent", choices: ["a"] }, { id: "leaf", choices: ["one"] }, { id: "independent", choices: ["yes"] }];
  assert.deepEqual(plain(revisePreferences(answers, "parent", ["b"], questions)), [{ id: "parent", choices: ["b"] }, answers[2]]);
  assert.deepEqual(plain(revisePreferences(answers, "parent", ["a", "b"], questions)), [{ id: "parent", choices: ["a", "b"] }, ...answers.slice(1)]);
});
