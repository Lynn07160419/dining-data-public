import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import test from "node:test";
import ts from "typescript";
const mod={exports:{}};
runInNewContext(ts.transpileModule(readFileSync(new URL("../app/outside-category-storage.ts",import.meta.url),"utf8"),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText,{module:mod,exports:mod.exports});
const {restoreCategoryState,CATEGORY_STORAGE_KEY}=mod.exports;
const plain=value=>JSON.parse(JSON.stringify(value));
const sample={id:"category:东北菜",foodId:"category:东北菜",name:"东北菜",searchName:"东北菜",description:"风味",group:"地方菜"};
const makeStore=values=>({getItem:key=>values[key]??null});

test("upgrading the old category questionnaire keeps favorites and history but starts the new questions",()=>{
  const old={answers:[{question_id:"direction",option_ids:["restaurant"]}],draft:["local"],draftQuestion:"restaurant",favorites:[sample],chosen:[{id:sample.id,foodId:sample.foodId}],view:"home",finish:true};
  const values={"pku-outside-category-v1":JSON.stringify(old)};
  const restored=plain(restoreCategoryState(makeStore(values)));
  assert.deepEqual(restored.answers,[]);
  assert.deepEqual(restored.draft,[]);
  assert.equal(restored.view,"journey");
  assert.equal(restored.finish,false);
  assert.deepEqual(restored.favorites,[sample]);
  assert.equal(restored.chosen[0].id,sample.id);
  assert.equal(values["pku-outside-category-v1"],JSON.stringify(old),"the previous record is not overwritten");
});

test("reload preserves in-progress answers for the new questionnaire",()=>{
  const current={answers:[{question_id:"temperature",option_ids:["cold"]}],draft:["sweet"],draftQuestion:"taste",favorites:[sample],chosen:[],view:"journey",finish:false,legacyPending:[]};
  assert.deepEqual(plain(restoreCategoryState(makeStore({[CATEGORY_STORAGE_KEY]:JSON.stringify(current)}))),current);
});

test("v2 taste and spice choices migrate into one question without losing the remaining progress",()=>{
  const old={answers:[{question_id:"temperature",option_ids:["hot"]},{question_id:"taste",option_ids:["savory"]},{question_id:"broth",option_ids:["with"]},{question_id:"spice",option_ids:["spicy"]}],draft:[],draftQuestion:"",favorites:[sample],chosen:[{id:sample.id,foodId:sample.foodId}],view:"journey",finish:true,legacyPending:[]};
  const values={"pku-outside-category-v2":JSON.stringify(old)};
  const restored=plain(restoreCategoryState(makeStore(values)));
  assert.deepEqual(restored.answers,[old.answers[0],{question_id:"taste",option_ids:["savory","spicy"]},old.answers[2]]);
  assert.deepEqual(restored.favorites,old.favorites);
  assert.deepEqual(restored.chosen,old.chosen);
  assert.equal(restored.finish,true);
  assert.equal(values["pku-outside-category-v2"],JSON.stringify(old));
});

test("a previous spice draft and a taste draft retain the user's choices on upgrade",()=>{
  const old={answers:[{question_id:"temperature",option_ids:["hot"]},{question_id:"taste",option_ids:["savory"]}],draft:["mild"],draftQuestion:"spice",favorites:[sample],chosen:[],view:"journey",finish:false,legacyPending:[]};
  const restored=plain(restoreCategoryState(makeStore({"pku-outside-category-v2":JSON.stringify(old)})));
  assert.deepEqual(restored.answers,[old.answers[0],{question_id:"taste",option_ids:["savory","mild"]}]);
  assert.equal(restored.draftQuestion,"");
  assert.deepEqual(restored.favorites,[sample]);
  const pending={...old,answers:[old.answers[0]],draft:["sweet"],draftQuestion:"taste"};
  const pendingRestored=plain(restoreCategoryState(makeStore({"pku-outside-category-v2":JSON.stringify(pending)})));
  assert.deepEqual(pendingRestored.answers,[old.answers[0]]);
  assert.deepEqual(pendingRestored.draft,["sweet"]);
  assert.equal(pendingRestored.draftQuestion,"taste");
});

test("older food favorites remain pending for exact-name category migration",()=>{
  const old={favorites:[{name:"麻辣烫"},{name:"红烧肉"}],chosen:[],answers:[]};
  const restored=plain(restoreCategoryState(makeStore({"pku-outside-food-v1":JSON.stringify(old)})));
  assert.deepEqual(restored.legacyPending,["麻辣烫","红烧肉"]);
  assert.deepEqual(restored.favorites,[]);
});
