import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import test from "node:test";
import ts from "typescript";
const compiledModule = { exports: {} };
const diversityModule = { exports: {} };
const diversitySource = readFileSync(new URL("../app/recommendation-diversity.ts", import.meta.url), "utf8");
runInNewContext(ts.transpileModule(diversitySource, {compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText, {module:diversityModule,exports:diversityModule.exports});
const source = readFileSync(new URL("../app/food-recommendation.ts", import.meta.url), "utf8");
runInNewContext(ts.transpileModule(source, {compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText, { module: compiledModule, exports:compiledModule.exports, require: name => {
  assert.equal(name,"./recommendation-diversity");
  return diversityModule.exports;
} });
const logic = compiledModule.exports;
const catalog = JSON.parse(readFileSync(new URL("../public/assets/dish-catalog.json", import.meta.url), "utf8"));
const traits = JSON.parse(readFileSync(new URL("../public/assets/dish-preferences.json", import.meta.url), "utf8"));
const candidates = catalog.records.map(dish => ({dish,profile:logic.menuProfile(dish,traits.byId[dish.id])}));
const make = (id, profile={}, extra={}) => ({dish:{id,name:id,campus:"燕园校区",hall:"家园食堂",floor:"三层",window:"中式简餐",meals:["午餐"],aliases:[],...extra},profile:{temperature:[],spice:[],taste:[],richness:[],kind:[],meat:[],broth:[],...profile}});
const ids = list => Array.from(list,c => c.dish.id);

test("uses only menu tags for every approved main-catalogue location", () => {
  assert.ok(candidates.length>=2568);
  assert.equal(Object.keys(traits.byId).length,candidates.length);
  assert.deepEqual(Object.keys(traits.byId).sort(),catalog.records.map(dish=>dish.id).sort());
  assert.equal(traits.menuDate,catalog.menuDate);
  for(const c of candidates) assert.ok(traits.byId[c.dish.id]);
  const chicken = candidates.find(c => c.dish.name === "鸡汤馄饨面" && c.dish.hall === "农园食堂");
  assert.deepEqual(Array.from(chicken.profile.spice),["none"]);
  assert.deepEqual(Array.from(chicken.profile.kind),["noodle"]);
  assert.equal(logic.menuProfile({name:"可乐鸡翅"}).kind.includes("drink"),false);
  assert.equal(logic.menuProfile({name:"面包"}).kind.includes("noodle"),false);
});
test("campus, building, floor and window constraints are never silently relaxed", () => {
  const scope = {campus:"燕园校区",hall:"家园食堂",floor:"三层",window:"中式简餐"};
  const pool = logic.scopeCandidates(candidates,scope);
  assert.ok(pool.length>0);
  assert.ok(pool.every(c=>c.dish.hall===scope.hall && c.dish.floor===scope.floor && c.dish.window===scope.window));
  assert.equal(logic.scopeCandidates(candidates,{campus:"学院路校区"}).length,0);
  assert.equal(logic.scopeCandidates(candidates,{campus:"all",hall:"不存在"}).length,0);
  const open = logic.scopeCandidates([make("a",{},{availability:{state:"open"}}),make("b",{},{availability:{state:"finished"}}),make("c")],{campus:"all",onlyOpen:true});
  assert.deepEqual(ids(open),["a"]);
});
test("OR choices and AND questions keep unknown experiences without admitting known conflicts", () => {
  const pool=[make("hot sweet",{temperature:["hot"],taste:["sweet"]}),make("cold sour",{temperature:["cold"],taste:["sour"]}),make("unknown",{}),make("hot savory",{temperature:["hot"],taste:["savory"]})];
  const answers=[{question:"temperature",choices:["hot","cold"]},{question:"taste",choices:["sweet","sour"]}];
  assert.deepEqual(ids(logic.filterCandidates(pool,answers)),["hot sweet","cold sour","unknown"]);
  assert.equal(logic.confirmedReasons(pool[2].profile,answers).length,0);
  assert.equal(logic.filterCandidates([make("unknown category")],[{question:"family",choices:["rice"]}]).length,0);
});
test("refining rice never removes the separately selected noodle branch", () => {
  const pool=[make("rice",{kind:["rice"]}),make("dish",{kind:["dish"]}),make("noodle",{kind:["noodle"]})];
  assert.deepEqual(ids(logic.filterCandidates(pool,[{question:"family",choices:["rice","noodle"]},{question:"rice_kind",choices:["rice"]}])),["rice","noodle"]);
});
test("questions have useful choices, continue beyond six and stop within fifteen", () => {
  const answers=[]; let pool=candidates;
  for(let i=0;i<15;i++) {
    const q=logic.nextQuestion(pool,answers);
    if(!q)break;
    assert.ok(q.options.length>=2 && q.options.length<=4);
    assert.ok(!answers.some(a=>a.question===q.id));
    answers.push({question:q.id,choices:q.options.map(o=>o.id)});pool=logic.filterCandidates(candidates,answers);
  }
  assert.ok(answers.length>6&&answers.length<=15);
  assert.equal(logic.nextQuestion(pool,answers),null);
  assert.equal(logic.MAX_QUESTIONS,15);
  assert.equal(logic.nextQuestion([make("only",{temperature:["hot"]})],[]),null);
});
test("recommendations deduplicate names, prioritize evidence and open locations, and remain stable", () => {
  const pool=[make("a",{taste:["sweet"]},{name:"蛋糕",availability:{state:"finished"}}),make("b",{taste:["sweet"]},{name:"蛋糕",availability:{state:"open"}}),make("c",{},{name:"未知"})];
  const answers=[{question:"taste",choices:["sweet"]}];
  const result=logic.recommend(pool,answers,{favorites:[],chosen:[]});
  assert.deepEqual(ids(result),["b","c"]);
  assert.deepEqual(ids(logic.recommend(pool,answers,{favorites:[],chosen:[]})),ids(result));
  assert.deepEqual(ids(pool),["a","b","c"]);
});
test("history is idempotent and cannot override current explicit preferences", () => {
  const pool=[make("sweet",{kind:["dessert"],taste:["sweet"]}),make("savory",{kind:["rice"],taste:["savory"]})];
  const history=logic.cleanHistory({favorites:["sweet","sweet","missing"],chosen:["sweet","sweet"]},pool);
  assert.deepEqual(Array.from(history.favorites),["sweet"]);
  assert.deepEqual(ids(logic.recommend(pool,[{question:"taste",choices:["savory"]}],history)),["savory"]);
  assert.equal(logic.similarity(make("x").profile,make("y").profile),0);
});
test("partial menus retain saved history until the complete catalogue is available", () => {
  const pool=[make("present"),make("later")];
  const stored=JSON.stringify({favorites:["present","later","later",42],chosen:["later","missing"]});
  const partial=logic.restoreHistory(stored,pool.slice(0,1),false);
  assert.deepEqual(Array.from(partial.favorites),["present","later"]);
  assert.deepEqual(Array.from(partial.chosen),["later","missing"]);
  const complete=logic.restoreHistory(stored,pool,true);
  assert.deepEqual(Array.from(complete.favorites),["present","later"]);
  assert.deepEqual(Array.from(complete.chosen),["later"]);
  for(const broken of ["", "not json", "null", "[]"]) assert.equal(logic.restoreHistory(broken,pool,true).favorites.length,0);
});
test("balances familiar choices with discoveries while keeping stronger matches first", () => {
  const pool = ["a","b","c","d","e","f"].map(id => make(id,{kind:["rice"],taste:["savory"]}));
  const result = logic.recommend(pool,[],{favorites:["a","b","c"],chosen:[]});
  assert.deepEqual(ids(result).slice(0,4),["a","b","d","e"]);
  assert.equal(logic.similarity({...make("x").profile,ingredients:["土豆"]},{...make("y").profile,ingredients:["土豆"]}),2);
});
test("direct recommendations spread similar names and retain ingredients for later browsing", () => {
  const entries = [
    ["爱琴海虾仁披萨","pastry","家园西餐"], ["鹌鹑蛋","dish","麻辣香锅"],
    ["鹌鹑蛋红烧肉","dish","副食窗口"], ["鹌鹑蛋烧肉","dish","江南"],
    ["奥尔良鸡排饭","rice","精品套餐"], ["八宝粥","soup","主食"], ["北京炸酱面","noodle","面条"],
  ];
  const pool = entries.map(([name,kind,window]) => make(name,{kind:[kind]},{window,availability:{state:"open"}}));
  const result=logic.recommend(pool,[],{favorites:[],chosen:[]});
  assert.equal(result.slice(0,4).filter(c=>c.dish.name.includes("鹌鹑蛋")).length,1);
  assert.ok(new Set(result.slice(0,4).flatMap(c=>c.profile.kind)).size>=3);
  assert.equal(result.at(-1).dish.name,"鹌鹑蛋");
  assert.deepEqual(ids(result).sort(),ids(pool).sort());
});
test("diversity never crosses explicit-match or open-state tiers", () => {
  const answers=[{question:"taste",choices:["savory"]},{question:"spice",choices:["mild"]}];
  const pool=[
    make("鹌鹑蛋",{kind:["dish"],taste:["savory"],spice:["mild"]},{window:"麻辣香锅",availability:{state:"open"}}),
    make("红烧肉",{kind:["dish"],taste:["savory"],spice:["mild"]},{availability:{state:"finished"}}),
    make("牛肉面",{kind:["noodle"],taste:["savory"]},{availability:{state:"open"}}),
    make("不符合口味",{kind:["rice"],taste:["sweet"]},{availability:{state:"open"}}),
  ];
  const result=logic.recommend(pool,answers,{favorites:["牛肉面"],chosen:[]});
  assert.deepEqual(ids(result),["鹌鹑蛋","红烧肉","牛肉面"]);
  assert.equal(logic.recommend(logic.scopeCandidates(pool,{campus:"all",onlyOpen:true}),answers,{favorites:[],chosen:[]}).some(c=>c.dish.availability.state!=="open"),false);
});
test("full-menu matching and ranking complete without long-list rendering or a server request", () => {
  const start=performance.now();
  const answers=[{question:"spice",choices:["none"]},{question:"family",choices:["noodle"]}];
  const result=logic.recommend(candidates,answers,{favorites:[],chosen:[]});
  const elapsed=performance.now()-start;
  assert.ok(result.length>0);
  assert.ok(elapsed<500,`local matching took ${elapsed.toFixed(1)}ms`);
  const fullHistory={favorites:candidates.slice(0,300).map(c=>c.dish.id),chosen:candidates.slice(300,600).map(c=>c.dish.id)};
  const historyStart=performance.now();
  logic.recommend(candidates,[],fullHistory);
  assert.ok(performance.now()-historyStart<500,"long browsing history must not repeatedly score identical profiles");
});
test("recommendation maps focus on the chosen place and the hall link returns to visible results", () => {
  const page=readFileSync(new URL("../app/page.tsx",import.meta.url),"utf8");
  assert.match(page,/hidden=\{notesOpen \|\| \(recommendOpen && \(outsideDining \|\| !focusedPlace\)\)\}/);
  assert.match(page,/if \(recommendOpen\) selectView\("all"\); selectQuery\(hall\)/);
});
