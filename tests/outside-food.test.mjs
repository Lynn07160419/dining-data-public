import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import {gunzipSync} from "node:zlib";
import {fileURLToPath} from "node:url";
import test from "node:test";
import ts from "typescript";
const compiledModule={exports:{}};
runInNewContext(ts.transpileModule(readFileSync(new URL("../app/outside-food.ts",import.meta.url),"utf8"),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText,{module:compiledModule,exports:compiledModule.exports});
const data=JSON.parse(readFileSync(new URL("../public/assets/outside-foods.json",import.meta.url),"utf8"));
const catalog=new compiledModule.exports.OutsideCatalog(data);
const fixtures=JSON.parse(readFileSync(new URL("./fixtures/outside-food-parity.json",import.meta.url),"utf8"));
test("imports only the approved outside-food catalogue and keeps versions separate",()=>{
  assert.equal(data.foodCount,7032);assert.equal(data.profileCount,8894);
  assert.ok(!data.columns.includes("sources")&&!data.columns.includes("steps"));
  assert.ok(catalog.rows.some(r=>!Object.keys(r.attributes).length));
  const compressed=readFileSync(new URL("../public/assets/outside-foods.bin",import.meta.url));
  assert.ok(compressed.length<900000);
  assert.deepEqual(gunzipSync(compressed),readFileSync(new URL("../public/assets/outside-foods.json",import.meta.url)));
});

test("reviewed deli food is reachable through snacks without widening all meat dishes",()=>{
  const snack=[{question_id:"meal_shape",option_ids:["light"]},{question_id:"light_kind",option_ids:["cake"]},{question_id:"treat_kind",option_ids:["snack"]}];
  const rows=catalog.filtered(snack);
  const names=new Set(rows.map(r=>r.name));
  for(const name of ["酱鸭脖","卤味拼盘","卤鸭翅","酱鸭翅","卤鸭掌","泡椒鸭掌","盐水鸭掌"])assert.ok(names.has(name),name);
  for(const name of ["红烧肉","啤酒鸭翅","宫保鸡丁"])assert.ok(!names.has(name),name);
  const necks=rows.filter(r=>r.name==="酱鸭脖");
  assert.equal(necks.length,2);
  assert.equal(new Set(necks.map(r=>r.foodId)).size,1);
  assert.ok(necks.every(r=>r.findAt.includes("卤味店")&&r.mealIdea.includes("小吃")));
  const result=catalog.explore(snack,true);
  assert.equal(result.ids.map(id=>catalog.byId.get(id)).filter(r=>r.name==="酱鸭脖").length,1);
  const mealIds=new Set(catalog.filtered([{question_id:"meal_shape",option_ids:["rice_dishes"]}]).map(r=>r.id));
  assert.ok(necks.every(r=>mealIds.has(r.id)),"the existing meal route remains available");
});

test("the deli entry point preserves each version's temperature, flavor and broth constraints",()=>{
  const snack={question_id:"treat_kind",option_ids:["snack"]};
  const ids=(question,option)=>new Set(catalog.filtered([snack,{question_id:question,option_ids:[option]}]).map(r=>r.id));
  const cold=ids("temperature","cold");
  assert.ok(cold.has("cfg_98f841ee9d1b4fcebf03"),"the menu version keeps its own unknown temperature");
  assert.ok(!cold.has("cfg_a103a6c6f918f64e683f"),"the recorded hot recipe cannot satisfy cold");
  assert.ok(cold.has("cfg_0b8b9356993265bf0422"),"the separately documented cold duck feet remain available");
  assert.ok(!ids("temperature","hot").has("cfg_0b8b9356993265bf0422"));
  assert.ok(!ids("flavor_style","rich").has("cfg_22d98c000f8f2c1c9ef2"));
  assert.ok(!ids("broth","with").has("cfg_a103a6c6f918f64e683f"));
  assert.equal(catalog.byId.get("cfg_98f841ee9d1b4fcebf03").variant,"黑鸭风味卤鸭脖");
  assert.ok(!catalog.rows.some(r=>r.name==="绝味鸭脖"));
});

test("compressed data decodes in the worker and an unavailable archive falls back to JSON",async()=>{
  const workerSource=readFileSync(new URL("../app/outside-food-worker.ts",import.meta.url),"utf8");
  for(const failArchive of [false,true]){
    const replies=[],requests=[];const self={postMessage:value=>replies.push(value)};
    runInNewContext(ts.transpileModule(workerSource,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText,{self,exports:{},require:()=>compiledModule.exports,Response,DecompressionStream,fetch:async(url,options)=>{
      requests.push(url);assert.equal(options.cache,"no-store");
      if(url.endsWith(".bin"))return new Response(failArchive?null:readFileSync(new URL("../public/assets/outside-foods.bin",import.meta.url)),{status:failArchive?404:200});
      return new Response(JSON.stringify(data));
    }});
    await self.onmessage({data:{requestId:1,kind:"explore",answers:[]}});
    assert.equal(replies[0].result.phase,"question");
    assert.deepEqual(requests,failArchive?["/assets/outside-foods.bin","/assets/outside-foods.json"]:["/assets/outside-foods.bin"]);
  }
});

test("the production static-file server exposes the compressed download as a normal binary asset",async()=>{
  const {StaticFileCache}=await import("../node_modules/vinext/dist/server/static-file-cache.js");
  const cache=await StaticFileCache.create(fileURLToPath(new URL("../dist/client/",import.meta.url)));
  const entry=cache.lookup("/assets/outside-foods.bin");
  assert.ok(entry,".gz files are reserved variants, so the download must use .bin");
  assert.equal(entry.original.headers["Content-Type"],"application/octet-stream");
  assert.equal(entry.original.headers["Content-Encoding"],undefined);
  assert.deepEqual(gunzipSync(readFileSync(entry.original.path)),readFileSync(new URL("../public/assets/outside-foods.json",import.meta.url)));
});
test("retains the original 今天吃什么 filtering and ranking while allowing a longer interview",()=>{
  for(const {payload,home,expected}of fixtures){
    const answers=payload.answers;
    const hash=createHash("sha256").update(catalog.filtered(answers).map(r=>r.id).sort().join("\n")).digest("hex");
    assert.equal(hash,expected.filteredHash,JSON.stringify(answers));
    // The imported six-question flow is intentionally extended. Its eligible
    // dishes and ranking remain a golden reference for the same preferences.
    const result=home?catalog.forYou(answers,payload):catalog.explore(answers,expected.phase!=="question");
    assert.equal(result.count,expected.count);
    if(expected.phase!=="question"){
      assert.equal(result.phase,expected.phase,JSON.stringify(answers));
      assert.equal(JSON.stringify(result.ids.slice(0,32)),JSON.stringify(expected.firstIds),"ranking "+JSON.stringify(answers));
      if(expected.possibleCount!==null)assert.equal(result.possibleCount,expected.possibleCount);
    }
  }
});

test("continues after six answers and narrows the same dish version by ingredients and preparation",()=>{
  const preferences={temperature:"hot",taste:"savory",flavor_style:"rich",meal_shape:"rice_dishes",rice_dish_type:"dish",broth:"without",dish_category:"meat",ingredient_family:"animal",protein_type:"meat",meat_type:"beef",cooking_style:"dry",dry_method:"stir_fry"};
  const answers=[],trace=[];
  for(let i=0;i<15;i++){
    const state=catalog.explore(answers);
    if(state.phase!=="question")break;
    const q=state.question;
    assert.ok(q.options.length>=2&&q.options.length<=4);
    const wanted=preferences[q.id];
    const selected=q.options.some(o=>o.id===wanted)?[wanted]:[];
    trace.push({question:q.id,count:state.count});
    answers.push({question_id:q.id,option_ids:selected});
  }
  const result=catalog.explore(answers);
  assert.equal(result.phase,"results");
  assert.ok(answers.length>6&&answers.length<=15,JSON.stringify(trace));
  assert.ok(answers.some(a=>a.question_id==="meat_type"&&a.option_ids.includes("beef")),JSON.stringify(trace));
  assert.ok(!answers.some(a=>a.question_id==="ingredient_family"),"a meat-only category already answers the broad ingredient-family question");
  assert.ok(result.count>0&&result.count<trace[6].count,JSON.stringify(trace));
  assert.equal(JSON.stringify(catalog.cleanAnswers(JSON.parse(JSON.stringify(answers)))),JSON.stringify(answers));
  for(const id of result.ids){
    const row=catalog.byId.get(id);
    assert.ok(!catalog.support(row,answers).includes(0),row.name);
    assert.ok(row.tags.ingredient_group.includes("牛肉"),row.name);
    if(row.tags.method?.length)assert.ok(row.tags.method.includes("炒"),row.name);
  }
});

test("early results can resume with all answers intact and the interview stops within fifteen",()=>{
  const answers=[];
  for(let i=0;i<15;i++){
    const state=catalog.explore(answers);
    if(state.phase!=="question")break;
    const q=state.question;
    answers.push({question_id:q.id,option_ids:q.options.map(o=>o.id)});
  }
  assert.equal(answers.length,15);
  assert.equal(catalog.explore(answers).phase,"results");
  assert.equal(catalog.explore(answers).canRefine,false);
  assert.equal(catalog.cleanAnswers(answers).length,15);
  const early=answers.slice(0,7);
  assert.equal(catalog.explore(early,true).canRefine,true);
  assert.equal(catalog.explore(early).phase,"question");
  assert.ok(!early.some(a=>a.question_id===catalog.explore(early).question.id));
});

test("unknown preparation remains eligible, known conflicting preparation cannot leak through",()=>{
  const base=catalog.rows.find(r=>r.tags.method?.includes("炒"));
  const rows=[
    {...base,id:"confirmed",foodId:"confirmed",tags:{...base.tags,method:["炒"]}},
    {...base,id:"unknown",foodId:"unknown",tags:{...base.tags,method:[]}},
    {...base,id:"conflict",foodId:"conflict",tags:{...base.tags,method:["蒸"]}},
  ];
  const mini=new compiledModule.exports.OutsideCatalog({...data,foodCount:3,profileCount:3,profiles:rows.map(r=>data.columns.map(key=>r[key]))});
  const answers=[{question_id:"cooking_style",option_ids:["dry"]},{question_id:"dry_method",option_ids:["stir_fry"]}];
  assert.deepEqual(Array.from(mini.filtered(answers),r=>r.id),["confirmed","unknown"]);
  assert.deepEqual(Array.from(mini.explore(answers).ids),["confirmed","unknown"]);
  assert.equal(mini.explore([]).phase,"results","small pools need no filler questions");
});

test("refining a meat branch preserves a separately selected seafood branch",()=>{
  const answers=[{question_id:"ingredient_family",option_ids:["animal"]},{question_id:"protein_type",option_ids:["meat","seafood"]},{question_id:"meat_type",option_ids:["beef"]}];
  const rows=catalog.filtered(answers);
  assert.ok(rows.some(r=>r.tags.ingredient_group.includes("牛肉")));
  assert.ok(rows.some(r=>r.tags.ingredient_group.includes("鱼类")));
  assert.ok(rows.every(r=>r.tags.ingredient_group.some(v=>["牛肉","鱼类","虾蟹","贝类与软体海鲜"].includes(v))));
});

test("a known specific preparation ranks before a dish with that preparation unknown",()=>{
  const base=catalog.rows.find(r=>r.tags.method?.includes("炒"));
  const rows=[
    {...base,id:"known-preparation",foodId:"known-preparation",rank:0,attributes:{},tags:{...base.tags,method:["炒"]}},
    {...base,id:"unknown-preparation",foodId:"unknown-preparation",rank:99,attributes:{flavor_style:"浓郁"},tags:{...base.tags,method:[]}},
  ];
  const mini=new compiledModule.exports.OutsideCatalog({...data,foodCount:2,profileCount:2,profiles:rows.map(r=>data.columns.map(key=>r[key]))});
  const answers=[{question_id:"flavor_style",option_ids:["rich"]},{question_id:"cooking_style",option_ids:["dry"]},{question_id:"dry_method",option_ids:["stir_fry"]}];
  assert.deepEqual(Array.from(mini.explore(answers).ids),["known-preparation","unknown-preparation"]);
});
test("favorites and choices count once, removing favorites removes their effect",()=>{
  const id=catalog.rows[0].id;
  assert.equal(JSON.stringify(catalog.forYou([],{favorites:[id,id],chosen:[id,id]})),JSON.stringify(catalog.forYou([],{favorites:[id],chosen:[id]})));
  assert.equal(JSON.stringify(catalog.cleanHistory({favorites:["missing",id,id],chosen:[]})),JSON.stringify({favorites:[id],chosen:[]}));
  assert.equal(catalog.cleanAnswers([{question_id:"invalid",option_ids:[]}]).length,0);
});

test("the worker loads once, pages without duplicates and preserves answers in favorites",async()=>{
  const replies=[];let fetches=0;
  const self={postMessage:value=>replies.push(value)};
  const workerSource=readFileSync(new URL("../app/outside-food-worker.ts",import.meta.url),"utf8");
  runInNewContext(ts.transpileModule(workerSource,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText,{self,exports:{},require:()=>compiledModule.exports,fetch:async(url,options)=>{assert.equal(url,"/assets/outside-foods.json");assert.equal(options.cache,"no-store");fetches++;return{ok:true,json:async()=>data};}});
  const answers=fixtures.find(f=>f.payload.answers.length===2).payload.answers;
  await self.onmessage({data:{requestId:1,kind:"explore",answers,finish:true}});
  const first=replies.at(-1).result;
  assert.equal(first.cards.length,4);
  await self.onmessage({data:{requestId:2,kind:"page",offset:4,limit:24}});
  const second=replies.at(-1).result;
  assert.equal(second.cards.length,24);
  assert.equal(new Set([...first.cards,...second.cards].map(c=>c.id)).size,28);
  await self.onmessage({data:{requestId:3,kind:"favorites",answers,history:{favorites:[first.cards[0].id],chosen:[]}}});
  assert.equal(replies.at(-1).result.total,1);
  assert.equal(JSON.stringify(replies.at(-1).answers),JSON.stringify(catalog.cleanAnswers(answers)));
  assert.equal(fetches,1);
});

test("outside mode reuses the site's visual language and hides irrelevant controls without unmounting progress",()=>{
  const panel=readFileSync(new URL("../app/outside-food-panel.tsx",import.meta.url),"utf8");
  const page=readFileSync(new URL("../app/page.tsx",import.meta.url),"utf8");
  assert.match(panel,/new Worker\(new URL\("\.\/outside-categories-worker\.ts",import\.meta\.url\)/);
  assert.match(panel,/className="food-recommendation outside-food-panel" hidden=\{!active\}/);
  assert.match(panel,/response.total>response.cards.length/);
  assert.match(panel,/if\(saved.view!=="journey"\)\{run\(\{\.\.\.saved,view:"journey"\}\);return;\}/);
  assert.match(page,/outsideHasOpened && <OutsideFoodPanel active=\{recommendOpen && outsideDining\}/);
  assert.match(page,/\{!\(recommendOpen && outsideDining\) && timeTrigger\("hero-time-trigger"\)\}/);
  assert.match(page,/loadDishCatalog\(/);
  const canteenPanel=readFileSync(new URL("../app/food-recommendation-panel.tsx",import.meta.url),"utf8");
  assert.match(canteenPanel,/loadPreferenceCatalog<PreferenceCatalog>\(controller.signal\)/);
  assert.doesNotMatch(panel,/<iframe|window\.open/);
  assert.ok(!panel.includes("/assets/outside-food-preview.json"));
});
