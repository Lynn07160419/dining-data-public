import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import test from "node:test";
import ts from "typescript";
const source=readFileSync(new URL("../app/outside-categories.ts",import.meta.url),"utf8");
const mod={exports:{}};
runInNewContext(ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText,{module:mod,exports:mod.exports});
const {CategoryCatalog,CATEGORY_QUESTIONS}=mod.exports;
const data=JSON.parse(readFileSync(new URL("../public/assets/outside-categories.json",import.meta.url),"utf8"));
const catalog=new CategoryCatalog(data);
const plain=value=>JSON.parse(JSON.stringify(value));
const answer=(question_id,...option_ids)=>({question_id,option_ids});

test("the 120 agreed directions are unique and are not individual menu records",()=>{
  assert.equal(data.categories.length,120);
  assert.equal(new Set(data.categories.map(row=>row.id)).size,120);
  for(const name of ["川渝火锅","东北菜","韩式烤肉","烤串","汉堡炸鸡","螺蛳粉","包子","寿司","奶茶"])assert.ok(data.categories.some(row=>row.name===name),name);
  assert.ok(!data.categories.some(row=>["红烧肉","宫保鸡丁","毛氏红烧肉"].includes(row.name)));
  assert.ok(data.categories.every(row=>row.attributes.purpose?.length&&row.attributes.direction?.length));
});

test("questions can exclude known conflicts while unknown and both-sided categories stay",()=>{
  const sample=[
    {id:"a",name:"带汤",group:"测试",description:"",rank:2,common:false,attributes:{broth:["with"]}},
    {id:"b",name:"不带汤",group:"测试",description:"",rank:1,common:false,attributes:{broth:["without"]}},
    {id:"c",name:"属性未确定",group:"测试",description:"",rank:9,common:false,attributes:{}},
    {id:"d",name:"两种都有",group:"测试",description:"",rank:3,common:false,attributes:{broth:["with","without"]}},
    {id:"e",name:"另一个带汤",group:"测试",description:"",rank:4,common:false,attributes:{broth:["with"]}},
  ];
  const mini=new CategoryCatalog({schemaVersion:1,categories:sample});
  assert.equal(mini.question(sample,[]).id,"broth");
  assert.deepEqual(plain(mini.filtered([answer("broth","with")]).map(row=>row.name)),["带汤","属性未确定","两种都有","另一个带汤"]);
  assert.deepEqual(plain(mini.filtered([answer("broth","without")]).map(row=>row.name)),["不带汤","属性未确定","两种都有"]);
  const ranked=mini.ranked(mini.filtered([answer("broth","with")]),{favorites:["c"],chosen:[]},[answer("broth","with")]);
  assert.equal(ranked[0].name,"属性未确定","a missing label must not push a category below a known match");
});

test("unknown options participate in useful questions like explicitly flexible options",()=>{
  const sample=[
    ...Array.from({length:4},(_,index)=>({id:`soup${index}`,name:`带汤${index}`,group:"测试",description:"",rank:0,common:false,attributes:{broth:["with"]}})),
    {id:"unknown",name:"汤汁未确定",group:"测试",description:"",rank:0,common:false,attributes:{}},
  ];
  const mini=new CategoryCatalog({schemaVersion:1,categories:sample});
  const question=mini.question(sample,[]);
  assert.equal(question.id,"broth");
  assert.deepEqual(plain(question.options.map(({id,count})=>[id,count])),[["with",5],["without",1]]);
  assert.deepEqual(plain(mini.filtered([answer("broth","without")]).map(row=>row.id)),["unknown"]);
  assert.equal(mini.question([sample[4]],[]),undefined,"a question that cannot narrow anything is skipped");
});

test("every category can be reached without treating missing attributes as conflicts",()=>{
  for(const target of catalog.rows){
    const answers=[];
    for(let step=0;step<15;step++){
      const state=catalog.explore(answers);
      if(state.phase!=="question")break;
      const question=state.question,profiles=catalog.eligibleProfiles(target,answers);
      assert.ok(question.options.length>=2&&question.options.length<=5,question.id);
      const choice=question.options.find(option=>{
        const dim=question.id==="taste"&&["spicy","mild"].includes(option.id)?"spice":question.id;
        return profiles.some(profile=>!profile[dim]?.length||profile[dim].includes(option.id));
      })??question.options[0];
      answers.push(answer(question.id,choice.id));
      assert.ok(catalog.filtered(answers).some(row=>row.id===target.id),`${target.name}: ${question.id}`);
    }
    const state=catalog.explore(answers);
    assert.notEqual(state.phase,"question",target.name);
    assert.ok(state.ids.includes(target.id),target.name);
  }
});

test("the questions are about preferences, not restaurant or cuisine categories",()=>{
  assert.deepEqual(plain(CATEGORY_QUESTIONS.map(q=>q.id)),["temperature","taste","meal_pace","flavor_style","broth","spice"]);
  assert.equal(catalog.explore([]).question?.id,"temperature");
  assert.ok(CATEGORY_QUESTIONS.every(q=>q.options.length<=5));
});

test("taste and spice are selected together, with OR within a group and AND between groups",()=>{
  const step=catalog.explore([answer("temperature","hot")]);
  assert.equal(step.question.id,"taste");
  assert.deepEqual(plain(step.question.options.map(option=>[option.id,option.group])),[["savory","甜咸"],["sweet","甜咸"],["other","甜咸"],["spicy","辣度"],["mild","辣度"]]);
  const has=(name,...choices)=>catalog.filtered([answer("taste",...choices)]).some(row=>row.name===name);
  assert.ok(has("川渝火锅","spicy"));
  assert.ok(!has("川渝火锅","mild"));
  assert.ok(has("猪肚鸡","spicy")&&has("猪肚鸡","mild"),"unknown spice remains eligible for both choices");
  assert.ok(has("川渝火锅","savory","spicy"));
  assert.ok(!has("川渝火锅","savory","mild"));
  assert.ok(has("川渝火锅","savory","sweet","spicy"),"taste selections are alternatives");
  assert.ok(!has("川渝火锅","sweet","spicy"),"sweet and spicy both constrain the same serving style");
  assert.ok(has("川渝火锅","spicy","mild")&&has("潮汕牛肉火锅","spicy","mild"),"spicy and mild can both be selected");
  assert.match(catalog.card("category:披萨",[answer("taste","savory","spicy")]).description,/香辣/);
  const continued=catalog.explore([answer("temperature","hot"),answer("taste","savory")]);
  assert.notEqual(continued.question?.id,"spice","spice is not asked again later");
});

test("only a useful group is displayed when taste or spice cannot narrow the candidates",()=>{
  const sample=Array.from({length:5},(_,index)=>({id:String(index),name:`类别${index}`,group:"测试",description:"",rank:1,common:false,
    attributes:{taste:["savory"],spice:[index<3?"spicy":"mild"]}}));
  const mini=new CategoryCatalog({schemaVersion:1,categories:sample});
  const question=mini.question(sample,[]);
  assert.equal(question.id,"taste");
  assert.deepEqual(plain(question.options.map(option=>option.id)),["spicy","mild"]);
});

test("a real hot savory flow asks further preferences without excluding flexible categories",()=>{
  assert.equal(catalog.explore([]).question.id,"temperature");
  const hot=[answer("temperature","hot")];
  assert.equal(catalog.explore(hot).question.id,"taste");
  const hotSavory=[...hot,answer("taste","savory")];
  assert.equal(catalog.explore(hotSavory).question.id,"meal_pace");
  const noPacePreference=[...hotSavory,answer("meal_pace")];
  assert.equal(catalog.explore(noPacePreference).question.id,"flavor_style");
  const clear=[...noPacePreference,answer("flavor_style","light")];
  const names=catalog.filtered(clear).map(row=>row.name);
  assert.ok(names.includes("家常菜"));
  assert.ok(names.includes("潮汕牛肉火锅"));
  assert.ok(!names.includes("川菜"));
  assert.ok(catalog.filtered([...hotSavory,answer("flavor_style","rich")]).some(row=>row.name==="家常菜"));
  assert.ok(!names.includes("东北菜"),"典型东北菜口味浓厚，选择清爽时不应保留");
  assert.equal(catalog.explore(clear).question.id,"broth");
  const rich=[...noPacePreference,answer("flavor_style","rich")];
  for(const choice of ["with","without"])assert.ok(catalog.filtered([...rich,answer("broth",choice)]).some(row=>row.name==="东北菜"));
});

test("meal pace narrows typical formats and keeps flexible or unclassified categories",()=>{
  const names=(...choices)=>catalog.filtered([answer("meal_pace",...choices)]).map(row=>row.name);
  const quick=names("quick"),leisure=names("leisure");
  assert.ok(quick.includes("盖浇饭")&&quick.includes("兰州牛肉面")&&quick.includes("汉堡炸鸡"));
  assert.ok(!quick.includes("川渝火锅")&&!quick.includes("韩式烤肉"));
  assert.ok(leisure.includes("川渝火锅")&&leisure.includes("韩式烤肉"));
  assert.ok(!leisure.includes("盖浇饭")&&!leisure.includes("兰州牛肉面"));
  for(const name of ["家常菜","烤串","杭帮菜"])assert.ok(quick.includes(name)&&leisure.includes(name),name);
  assert.equal(names("quick","leisure").length,catalog.rows.length);
  const context=[answer("temperature","hot"),answer("taste","savory")];
  const choices=catalog.explore(context).question.options;
  for(const option of choices)assert.equal(option.count,catalog.filtered([...context,answer("meal_pace",option.id)]).length);
});

test("a single meal-pace preference surfaces its typical formats without penalizing unknown versus flexible",()=>{
  const sample=[
    {id:"direct",name:"适合快餐",group:"测试",description:"",rank:1,common:false,attributes:{meal_pace:["quick"]}},
    {id:"flex",name:"两种都行",group:"测试",description:"",rank:2,common:false,attributes:{meal_pace:["quick","leisure"]}},
    {id:"unknown",name:"未标节奏",group:"测试",description:"",rank:3,common:false,attributes:{}},
  ];
  const mini=new CategoryCatalog({schemaVersion:1,categories:sample});
  const quick=[answer("meal_pace","quick")];
  assert.deepEqual(plain(mini.ranked(mini.filtered(quick),{favorites:[],chosen:[]},quick).map(row=>row.id)),["direct","unknown","flex"]);
  const both=[answer("meal_pace","quick","leisure")];
  assert.deepEqual(plain(mini.ranked(mini.filtered(both),{favorites:[],chosen:[]},both).map(row=>row.id)),["unknown","flex","direct"]);
  for(const pace of ["quick","leisure"]){
    const state=catalog.explore([answer("temperature","hot"),answer("taste","savory"),answer("meal_pace",pace)],true);
    assert.ok(state.ids.slice(0,4).every(id=>plain(catalog.byId.get(id).attributes.meal_pace).join()===pace));
  }
});

test("multiple temperature selections combine, then the taste choice narrows them",()=>{
  const answers=[answer("temperature","hot","cold"),answer("taste","savory")];
  assert.deepEqual(plain(catalog.cleanAnswers(answers)),answers);
  const rows=catalog.filtered(answers);
  assert.ok(rows.some(row=>row.name==="川渝火锅"));
  assert.ok(rows.some(row=>row.name==="凉面"));
  assert.ok(!rows.some(row=>row.name==="蛋糕"));
  assert.ok(rows.every(row=>row.attributes.taste.includes("savory")));
});

test("common hot and cold drinks remain in both choices without mixing incompatible styles",()=>{
  for(const name of ["奶茶","咖啡","果茶","糖水甜品"]){
    const row=catalog.rows.find(item=>item.name===name);
    assert.ok(catalog.filtered([answer("temperature","hot")]).includes(row),name);
    assert.ok(catalog.filtered([answer("temperature","cold")]).includes(row),name);
  }
  const tea=catalog.rows.find(item=>item.name==="茶餐厅");
  assert.ok(catalog.filtered([answer("temperature","cold"),answer("taste","sweet")]).includes(tea));
  assert.ok(!catalog.filtered([answer("temperature","cold"),answer("taste","savory")]).includes(tea));
  assert.ok(catalog.filtered([answer("temperature","hot"),answer("taste","savory")]).includes(tea));
});

test("personalized ranking uses the serving style that matches this meal",()=>{
  const sample=[
    {id:"old",name:"之前喜欢的汤",group:"历史",rank:1,common:false,attributes:{temperature:["hot"],taste:["savory"],broth:["with"]}},
    {id:"mixed",name:"有热汤和凉甜品",group:"其他",rank:2,common:false,attributes:{temperature:["hot","cold"],taste:["savory","sweet"],broth:["with","without"]},profiles:[{temperature:["hot"],taste:["savory"],broth:["with"]},{temperature:["cold"],taste:["sweet"],broth:["without"]}]},
    {id:"soup",name:"凉甜汤",group:"其他",rank:1,common:false,attributes:{temperature:["cold"],taste:["sweet"],broth:["with"]}},
  ];
  const mini=new CategoryCatalog({schemaVersion:1,categories:sample});
  const answers=[answer("temperature","cold"),answer("taste","sweet")];
  const results=mini.ranked(mini.filtered(answers),{favorites:[],chosen:["old"]},answers);
  assert.deepEqual(plain(results.map(row=>row.id)),["soup","mixed"]);
});

test("representative flavors stay distinct from exceptional alternatives",()=>{
  const pot=catalog.rows.find(row=>row.name==="川渝火锅");
  assert.deepEqual(plain(pot.attributes.flavor_style),["rich"]);
  assert.deepEqual(plain(pot.attributes.spice),["spicy"]);
  assert.ok(!catalog.filtered([answer("flavor_style","light")]).includes(pot));
  assert.ok(!catalog.filtered([answer("spice","mild")]).includes(pot));
  assert.ok(catalog.filtered([answer("flavor_style","rich"),answer("spice","spicy")]).includes(pot));
  const fish=catalog.rows.find(row=>row.name==="酸菜鱼");
  assert.ok(!catalog.filtered([answer("spice","mild")]).includes(fish));
  assert.ok(catalog.filtered([answer("spice","spicy")]).includes(fish));
});

test("mainstream alternatives remain eligible on each side of a preference",()=>{
  for(const [name,dimension] of [["东北菜","broth"],["家常菜","broth"],["重庆小面","broth"],["桂林米粉","broth"]]){
    const row=catalog.rows.find(item=>item.name===name);
    for(const choice of ["with","without"])assert.ok(catalog.filtered([answer(dimension,choice)]).includes(row),`${name}: ${choice}`);
  }
  for(const name of ["汉堡炸鸡","韩式炸鸡"]){
    const row=catalog.rows.find(item=>item.name===name);
    for(const choice of ["spicy","mild"])assert.ok(catalog.filtered([answer("spice",choice)]).includes(row),`${name}: ${choice}`);
  }
  const sushi=catalog.rows.find(item=>item.name==="寿司");
  assert.ok(catalog.filtered([answer("temperature","ambient")]).includes(sushi));
});

test("a category must satisfy a combination in the same representative serving style",()=>{
  const lobster=catalog.rows.find(item=>item.name==="小龙虾");
  for(const [flavor,spice] of [["light","mild"],["rich","mild"],["rich","spicy"]]){
    assert.ok(catalog.filtered([answer("flavor_style",flavor),answer("spice",spice)]).includes(lobster),`${flavor} ${spice}`);
  }
  assert.ok(!catalog.filtered([answer("flavor_style","light"),answer("spice","spicy")]).includes(lobster));
  assert.ok(!catalog.filtered([answer("broth","with")]).includes(lobster));
  assert.ok(catalog.filtered([answer("broth","without")]).includes(lobster));
  const tea=catalog.rows.find(item=>item.name==="茶餐厅");
  assert.ok(catalog.filtered([answer("temperature","hot"),answer("taste","savory"),answer("broth","with")]).includes(tea));
  assert.ok(catalog.filtered([answer("temperature","cold"),answer("taste","sweet"),answer("broth","without")]).includes(tea));
  assert.ok(!catalog.filtered([answer("temperature","cold"),answer("taste","sweet"),answer("broth","with")]).includes(tea));
});

test("a flavor that cannot be represented reliably is retained for either answer",()=>{
  const tripeChicken=catalog.rows.find(row=>row.name==="猪肚鸡");
  for(const choice of ["light","rich"])assert.ok(catalog.filtered([answer("flavor_style",choice)]).includes(tripeChicken));
  for(const choice of ["mild","spicy"])assert.ok(catalog.filtered([answer("spice",choice)]).includes(tripeChicken));
});

test("all categories with an empty preference remain eligible for every choice in that dimension",()=>{
  const dimensions=["temperature","taste","flavor_style","broth","spice"];
  for(const row of catalog.rows)for(const dimension of dimensions){
    if(row.attributes[dimension]?.length)continue;
    for(const option of CATEGORY_QUESTIONS.find(question=>question.id===dimension).options){
      assert.ok(catalog.filtered([answer(dimension,option.id)]).includes(row),`${row.name}: ${dimension} ${option.id}`);
    }
  }
});

test("a missing value in one serving style matches every option without erasing its known attributes",()=>{
  const sample=[{id:"mixed",name:"不同吃法",group:"测试",description:"",rank:1,common:false,
    attributes:{temperature:["hot","cold"],taste:["savory","sweet"],spice:["mild"]},
    profiles:[
      {temperature:["hot"],taste:["savory"],spice:["mild"]},
      {temperature:["cold"],taste:["sweet"],spice:[]},
    ]}];
  const mini=new CategoryCatalog({schemaVersion:1,categories:sample});
  for(const spice of ["spicy","mild"]){
    const answers=[answer("temperature","cold"),answer("taste","sweet"),answer("spice",spice)];
    assert.ok(mini.filtered(answers).some(row=>row.id==="mixed"),spice);
    assert.ok(mini.explore(answers,true).ids.includes("mixed"),spice);
    assert.ok(mini.forYou(answers,{favorites:[],chosen:[]}).ids.includes("mixed"),spice);
  }
  assert.equal(mini.filtered([answer("temperature","cold"),answer("taste","savory")]).length,0,"an unknown spice must not override the known taste");
  assert.equal(mini.filtered([answer("temperature","hot"),answer("taste","savory"),answer("spice","spicy")]).length,0,"the hot style is known to be mild");
});

test("every unclassified serving-style attribute permits every option with the same style's other attributes",()=>{
  let combinations=0;
  for(const row of catalog.rows){
    for(const variant of row.profiles?.length?row.profiles:[{}]){
      const profile={...row.attributes,...variant};
      for(const question of CATEGORY_QUESTIONS){
        if(profile[question.id]?.length)continue;
        const others=CATEGORY_QUESTIONS.filter(item=>item.id!==question.id&&profile[item.id]?.length)
          .map(item=>answer(item.id,profile[item.id][0]));
        for(const option of question.options){
          combinations++;
          assert.ok(catalog.filtered([...others,answer(question.id,option.id)]).includes(row),`${row.name}: ${question.id} ${option.id}`);
        }
      }
    }
  }
  assert.ok(combinations>0);
});

test("representative food styles are not excluded by an overly narrow tag combination",()=>{
  const selected=(name,...answers)=>catalog.filtered(answers).some(row=>row.name===name);
  assert.ok(selected("桂林米粉",answer("temperature","cold"),answer("broth","without")));
  assert.ok(selected("桂林米粉",answer("temperature","hot"),answer("broth","with")));
  assert.ok(selected("馄饨",answer("temperature","cold"),answer("flavor_style","light"),answer("spice","spicy")));
  assert.ok(selected("馄饨",answer("temperature","cold"),answer("flavor_style","rich"),answer("spice","mild")));
  assert.ok(selected("饺子",answer("broth","with"),answer("spice","spicy")));
  assert.ok(selected("湖北菜",answer("flavor_style","rich"),answer("broth","with"),answer("spice","mild")));
  assert.ok(selected("湖北菜",answer("flavor_style","light"),answer("broth","with"),answer("spice","spicy")));
  assert.ok(selected("西北菜",answer("flavor_style","light"),answer("spice","spicy")));
  assert.ok(selected("新疆菜",answer("flavor_style","rich"),answer("broth","with"),answer("spice","spicy")));
  assert.ok(selected("新疆菜",answer("temperature","cold"),answer("spice","spicy")));
  assert.ok(selected("鱼火锅",answer("flavor_style","light"),answer("spice","spicy")));
  assert.ok(selected("凉面",answer("flavor_style","light"),answer("spice","mild")));
  assert.ok(selected("凉皮",answer("spice","mild")));
  assert.ok(selected("奶茶",answer("temperature","hot"),answer("taste","other")));
  assert.ok(selected("奶茶",answer("temperature","cold"),answer("taste","other")));
  assert.ok(!selected("新疆菜",answer("temperature","cold"),answer("broth","with")),"cold chicken is not a soup");
  assert.ok(!selected("川渝火锅",answer("spice","mild")),"the representative hotpot flavor remains spicy");
});

test("representative soup and dry styles stay eligible without fabricating cross-style matches",()=>{
  const find=name=>catalog.rows.find(row=>row.name===name);
  const selected=(name,...answers)=>catalog.filtered(answers).includes(find(name));
  for(const broth of ["with","without"])assert.ok(selected("东北铁锅炖",answer("broth",broth)));
  for(const broth of ["with","without"])assert.ok(selected("越南菜",answer("broth",broth),answer("spice","mild")));
  assert.ok(selected("西北菜",answer("flavor_style","light"),answer("broth","without"),answer("spice","mild")),"清炖手抓羊肉");
  assert.ok(selected("西北菜",answer("flavor_style","rich"),answer("broth","without"),answer("spice","spicy")),"油泼面");
  assert.ok(selected("臊子面",answer("flavor_style","rich"),answer("spice","spicy")));
  assert.ok(!selected("臊子面",answer("flavor_style","light")));
  assert.ok(!selected("臊子面",answer("spice","mild")));
  assert.ok(selected("泰国菜",answer("flavor_style","light"),answer("broth","with"),answer("spice","spicy")),"酸辣和清爽可以同时成立");
});

test("typical spicy and mild meals exclude only their representative conflicts",()=>{
  const chosen=(dimension,value)=>catalog.filtered([answer(dimension,value)]).map(row=>row.name);
  assert.ok(chosen("spice","spicy").includes("油泼面"));
  assert.ok(!chosen("spice","mild").includes("油泼面"));
  assert.ok(!chosen("spice","mild").includes("川渝火锅"));
  assert.ok(chosen("spice","mild").includes("石锅拌饭"));
  assert.ok(chosen("spice","spicy").includes("石锅拌饭"));
  for(const name of ["黄焖鸡","咖喱饭"]){
    assert.ok(chosen("spice","mild").includes(name),name);
    assert.ok(chosen("spice","spicy").includes(name),name);
  }
  assert.ok(chosen("flavor_style","light").includes("糖水甜品"));
  assert.ok(chosen("flavor_style","rich").includes("糖水甜品"));
});

test("sweet and savory pizza match their own ordinary flavor profiles",()=>{
  const pizza=catalog.rows.find(row=>row.name==="披萨");
  const has=(...answers)=>catalog.filtered(answers).includes(pizza);
  assert.ok(has(answer("taste","sweet"),answer("spice","mild")),"榴莲披萨等常见甜披萨");
  assert.ok(has(answer("taste","savory"),answer("spice","spicy")),"香辣鸡肉披萨");
  assert.ok(!has(answer("taste","sweet"),answer("spice","spicy")),"不能把辣披萨的辣度套到甜披萨");
});

test("recommendation descriptions explain the selected representative style",()=>{
  const id="category:披萨";
  assert.match(catalog.card(id,[answer("taste","sweet")]).description,/榴莲/);
  assert.match(catalog.card(id,[answer("taste","savory"),answer("spice","spicy")]).description,/香辣/);
  assert.match(catalog.card(id,[answer("taste","sweet","other")]).description,/榴莲/,"只解释能够匹配到的多选口味");
  assert.match(catalog.card(id,[answer("taste","sweet","savory"),answer("spice","spicy")]).description,/香辣/,"多选时依其他答案保留实际匹配的做法");
  assert.equal(catalog.card(id,[answer("taste","sweet","savory")]).description,catalog.byId.get(id).description,"多选时不应只说明一个口味");
  assert.equal(catalog.card(id,[]).description,catalog.byId.get(id).description,"收藏和没有偏好时使用通用描述");
  assert.match(catalog.card("category:臊子面").description,/酸辣/);
  assert.match(catalog.card("category:饺子",[answer("broth","with")]).description,/酸汤水饺/);
  assert.match(catalog.card("category:馄饨",[answer("temperature","cold")]).description,/凉拌馄饨/);
  assert.match(catalog.card("category:桂林米粉",[answer("temperature","cold")]).description,/凉拌桂林米粉/);
  assert.match(catalog.card("category:凉皮",[answer("spice","mild")]).description,/不辣/);
  assert.match(catalog.card("category:奶茶",[answer("taste","other")]).description,/不额外加糖/);
});

test("worker keeps matching explanations while paging but leaves favorites generic",async()=>{
  const worker=readFileSync(new URL("../app/outside-categories-worker.ts",import.meta.url),"utf8");
  const replies=[],self={postMessage:value=>replies.push(value)};
  runInNewContext(ts.transpileModule(worker,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText,{self,exports:{},require:()=>mod.exports,fetch:async()=>({ok:true,json:async()=>data})});
  const answers=[answer("temperature","hot"),answer("taste","sweet"),answer("flavor_style","rich"),answer("broth","without")];
  const history={favorites:["category:披萨"],chosen:[]};
  await self.onmessage({data:{requestId:1,kind:"explore",answers,finish:true,history,limit:24}});
  assert.match(replies[0].result.cards.find(row=>row.name==="披萨").description,/榴莲/);
  await self.onmessage({data:{requestId:2,kind:"page",offset:0,limit:24}});
  assert.match(replies[1].result.cards.find(row=>row.name==="披萨").description,/榴莲/);
  await self.onmessage({data:{requestId:3,kind:"favorites",answers,history,limit:24}});
  assert.equal(replies[2].result.cards[0].description,catalog.byId.get("category:披萨").description);
  await self.onmessage({data:{requestId:4,kind:"page",offset:0,limit:24}});
  assert.equal(replies[3].result.cards[0].description,catalog.byId.get("category:披萨").description);
});

test("editing an earlier preference preserves later choices and retains unknown categories",()=>{
  const sample=[
    {id:"h1",name:"热的不定",group:"测试",description:"",rank:1,common:false,attributes:{temperature:["hot"],taste:["savory"]}},
    {id:"h2",name:"热的甜",group:"测试",description:"",rank:1,common:false,attributes:{temperature:["hot"],taste:["sweet"]}},
    {id:"c1",name:"凉的带汤",group:"测试",description:"",rank:1,common:false,attributes:{temperature:["cold"],taste:["savory"],broth:["with"]}},
    {id:"c2",name:"凉的不带汤",group:"测试",description:"",rank:1,common:false,attributes:{temperature:["cold"],taste:["savory"],broth:["without"]}},
    {id:"c3",name:"凉的甜",group:"测试",description:"",rank:1,common:false,attributes:{temperature:["cold"],taste:["sweet"],broth:["without"]}},
  ];
  const mini=new CategoryCatalog({schemaVersion:1,categories:sample});
  const before=[answer("temperature","cold"),answer("taste","savory"),answer("broth","with")];
  assert.deepEqual(plain(mini.cleanAnswers(before)),before);
  const edited=[answer("temperature","hot"),...before.slice(1)];
  assert.deepEqual(plain(mini.cleanAnswers(edited)),edited);
  assert.deepEqual(plain(mini.filtered(edited).map(row=>row.name)),["热的不定"]);
});

test("favorite migration uses only identical category names and history respects current selections",()=>{
  const ids=plain(catalog.migrateFavorites({favorites:[],chosen:[],legacyNames:["川菜","红烧肉","毛氏红烧肉","麻辣烫"]}));
  assert.deepEqual(ids,["category:川菜","category:麻辣烫"]);
  const answers=[answer("temperature","cold"),answer("taste","savory")];
  const history={favorites:["category:川菜","category:川菜"],chosen:["category:汉堡炸鸡","category:汉堡炸鸡"]};
  const output=catalog.forYou(answers,history);
  assert.equal(output.ids.length,4);
  assert.equal(new Set(output.ids).size,4);
  assert.ok(output.ids.every(id=>catalog.byId.get(id).attributes.temperature.includes("cold")&&catalog.byId.get(id).attributes.taste.includes("savory")));
  assert.deepEqual(plain(catalog.cleanHistory(history).favorites),["category:川菜"]);
});

test("category worker loads the new category data, paginates all candidates and retains legacy data",async()=>{
  const worker=readFileSync(new URL("../app/outside-categories-worker.ts",import.meta.url),"utf8");
  const replies=[],requests=[],self={postMessage:value=>replies.push(value)};
  runInNewContext(ts.transpileModule(worker,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText,{self,exports:{},require:()=>mod.exports,fetch:async(url)=>{requests.push(url);return {ok:true,json:async()=>data};}});
  await self.onmessage({data:{requestId:1,kind:"explore",answers:[],finish:true,history:{favorites:[],chosen:[],legacyNames:["川菜","红烧肉"]}}});
  assert.equal(replies[0].result.total,120);
  assert.equal(replies[0].result.cards.length,4);
  assert.deepEqual(plain(replies[0].migrated.map(row=>row.name)),["川菜"]);
  await self.onmessage({data:{requestId:2,kind:"page",offset:4,limit:24}});
  assert.equal(replies[1].result.cards.length,24);
  assert.equal(new Set([...replies[0].result.cards,...replies[1].result.cards].map(row=>row.id)).size,28);
  assert.deepEqual(requests,["/assets/outside-categories.json"]);
});
