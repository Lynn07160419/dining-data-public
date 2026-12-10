// Port of 今天吃什么's source-bound preference tree. Data and scores are
// exported from that project's approved catalogue; no attributes are guessed.
export type OutsideAnswer = { question_id: string; option_ids: string[] };
export type OutsideHistory = { favorites: string[]; chosen: string[] };
export type OutsideOption = { id: string; label: string; description: string; dimension: string; values: string[]; requires?: [string, string[]][]; count?: number };
export type OutsideQuestion = { id: string; title: string; subtitle: string; options: OutsideOption[]; parent?: [string, string]; skip: string; follow_up?: boolean; scoped?: boolean };
export type OutsideFood = {
  id: string; foodId: string; name: string; variant: string | null; searchName: string; category: string; cluster: string;
  attributes: Record<string,string>; tags: Record<string,string[]>; badges: string[]; description: string; mealIdea: string; findAt: string; explanation: string;
  common: boolean; rank: number; homeRank: number;
};
export type OutsideCard = Pick<OutsideFood,"id"|"foodId"|"name"|"variant"|"searchName"|"badges"|"description"|"mealIdea"|"findAt"|"explanation"> & { possible: boolean; reasons: string[]; group?: string };
export type OutsideData = { schemaVersion: number; foodCount: number; profileCount: number; columns: string[]; profiles: unknown[][]; questions: Record<string,Omit<OutsideQuestion,"id">>; attributeDimensions: string[] };
export type OutsideResult = { phase: "question" | "results" | "empty" | "for_you"; count: number; question?: OutsideQuestion; ids: string[]; possibleCount: number; groups?: Record<string,string>; canRefine?: boolean };
type Effective = Record<string,Set<string>>;
const CONFLICT=0, POSSIBLE=1, CONFIRMED=2;
export const OUTSIDE_MAX_QUESTIONS=15;
const RESULT_TARGET=4;
const FOOD_QUESTIONS=new Set(["meal_shape","rice_dish_type","dish_category","noodle_type","soup_kind","light_kind","treat_kind","pastry_kind"]);
const refinement=(title:string,dimension:string,choices:[string,string,string,string[]][],parent?:[string,string]):Omit<OutsideQuestion,"id">=>({
  title,subtitle:"",skip:"都可以",...(parent?{parent}:{}),
  options:choices.map(([id,label,description,values])=>({id,label,description,dimension,values})),
});
// These questions reuse source-backed tags on the same concrete dish version.
// They add no inferred ingredients or preparation labels to the catalogue.
const REFINEMENTS:Record<string,Omit<OutsideQuestion,"id">>={
  dish_category:refinement("下饭菜里，更想吃哪一类？","category",[
    ["meat","肉菜","鸡鸭、猪牛羊肉做的菜",["肉类菜肴"]],
    ["seafood","鱼虾海鲜","来一道水产菜",["水产菜肴"]],
    ["vegetable","蔬菜菌菇","时蔬和菌菇做的菜",["蔬菜与菌菇"]],
    ["tofu_egg","豆腐和蛋","豆制品与蛋类菜",["豆腐与蛋菜"]],
  ],["rice_dish_type","dish"]),
  meat_type:refinement("肉类里，更想吃哪一种？","ingredient_group",[
    ["pork","猪肉","想吃猪肉做的菜",["猪肉"]],
    ["beef","牛肉","想吃牛肉做的菜",["牛肉"]],
    ["lamb","羊肉","想吃羊肉做的菜",["羊肉"]],
  ],["protein_type","meat"]),
  poultry_type:refinement("鸡肉和鸭肉，更想吃哪个？","ingredient_group",[
    ["chicken","鸡肉","鸡肉做的菜",["鸡肉"]],
    ["duck","鸭肉","鸭肉做的菜",["鸭肉"]],
  ],["protein_type","chicken"]),
  seafood_type:refinement("海鲜里，更想吃哪一种？","ingredient_group",[
    ["fish","鱼","鱼肉、鱼片或整条鱼",["鱼类"]],
    ["shrimp_crab","虾和蟹","虾蟹做的菜",["虾蟹"]],
    ["shellfish","贝类和鱿鱼等","贝类与软体海鲜",["贝类与软体海鲜"]],
  ],["protein_type","seafood"]),
  vegetable_type:refinement("蔬菜和豆蛋里，想吃什么？","ingredient_group",[
    ["vegetable","蔬菜","来点时蔬",["蔬菜"]],
    ["mushroom","菌菇","喜欢菌菇的鲜味",["菌菇"]],
    ["tofu","豆制品","豆腐、豆干等",["大豆制品"]],
    ["egg","蛋类","鸡蛋等蛋类食物",["蛋类"]],
  ],["ingredient_family","vegetable"]),
  cooking_style:refinement("哪种做法，更让你有食欲？","method",[
    ["dry","炒、煎、烤或炸","偏干香的做法",["炒","煎","烤","炸","烘焙"]],
    ["moist","蒸、炖或烧","蒸煮、慢炖或烧制",["蒸","炖煮","红烧","烧制"]],
    ["dressed","拌、腌或卤","拌菜、腌泡或卤味",["凉拌","腌泡","卤"]],
  ]),
  dry_method:refinement("这几种做法，再挑一挑？","method",[
    ["stir_fry","炒的","想吃一口炒菜",["炒"]],
    ["pan_fry","煎的","用锅煎出的香气",["煎"]],
    ["roast","烤的","烤制或烘焙",["烤","烘焙"]],
    ["deep_fry","炸的","想吃油炸的香脆",["炸"]],
  ],["cooking_style","dry"]),
  moist_method:refinement("蒸、炖、烧，更想吃哪种？","method",[
    ["steam","蒸的","喜欢蒸菜",["蒸"]],
    ["stew","炖煮的","慢慢炖煮的味道",["炖煮"]],
    ["braise","烧的","红烧等烧制菜肴",["红烧","烧制"]],
  ],["cooking_style","moist"]),
  dressed_method:refinement("拌菜和卤味里，再选一选？","method",[
    ["toss","凉拌的","调味拌着吃",["凉拌"]],
    ["pickle","腌泡的","腌渍或浸泡入味",["腌泡"]],
    ["braised","卤的","喜欢卤味",["卤"]],
  ],["cooking_style","dressed"]),
};
const intersection=(a:Iterable<string>,b:Iterable<string>)=>{const set=new Set(b);return [...a].some(v=>set.has(v));};
const compare=(a:(number|string)[],b:(number|string)[])=>{for(let i=0;i<a.length;i++){if(a[i]!==b[i])return a[i]>b[i]?1:-1;}return 0;};

export class OutsideCatalog {
  rows: OutsideFood[]; byId: Map<string,OutsideFood>; questions: Record<string,OutsideQuestion>; dimensions:Set<string>; children=new Map<string,string>();
  constructor(data:OutsideData){
    if(data.schemaVersion!==1||!Array.isArray(data.profiles)||data.profileCount!==data.profiles.length)throw new Error("菜单数据格式有误");
    this.rows=data.profiles.map(values=>Object.fromEntries(data.columns.map((name,i)=>[name,values[i]])) as OutsideFood);
    this.byId=new Map(this.rows.map(row=>[row.id,row]));
    if(this.byId.size!==this.rows.length||new Set(this.rows.map(row=>row.foodId)).size!==data.foodCount)throw new Error("菜单数据不完整");
    this.questions=Object.fromEntries(Object.entries({...data.questions,...REFINEMENTS}).map(([id,q])=>[id,{...q,id}]));
    this.dimensions=new Set(data.attributeDimensions);
    for(const q of Object.values(this.questions))if(q.parent)this.children.set(q.parent.join(":"),q.id);
  }
  cleanAnswers(value:unknown):OutsideAnswer[]{
    if(!Array.isArray(value))return [];
    const used=new Set<string>(),result:OutsideAnswer[]=[];
    for(const a of value.slice(0,OUTSIDE_MAX_QUESTIONS)){const q=this.questions[a?.question_id];if(!q||used.has(q.id)||!Array.isArray(a.option_ids))break;
      const ids=[...new Set<string>(a.option_ids)].filter(id=>q.options.some(o=>o.id===id));
      if(ids.length!==a.option_ids.length)break;
      used.add(q.id);result.push({question_id:q.id,option_ids:ids});
    }
    try{this.effective(result);return result;}catch{return [];}
  }
  cleanHistory(value:unknown):OutsideHistory{
    const data=value as Partial<OutsideHistory>;
    const clean=(list:unknown)=>{const types=new Set<string>();return (Array.isArray(list)?list:[]).filter((id):id is string=>{const row=typeof id==="string"?this.byId.get(id):null;if(!row||types.has(row.foodId))return false;types.add(row.foodId);return true;}).slice(0,500);};
    return {favorites:clean(data?.favorites),chosen:clean(data?.chosen)};
  }
  effective(answers:OutsideAnswer[]):Effective{
    const selected=Object.fromEntries(answers.map(a=>[a.question_id,a.option_ids]));
    const result:Effective=Object.fromEntries(answers.filter(a=>a.option_ids.length).map(a=>[a.question_id,new Set(a.option_ids)]));
    for(const a of answers){if(!a.option_ids.length)continue;let q=this.questions[a.question_id];if(!q)throw new Error("无效的问题");
      while(q.parent){const [parent,branch]=q.parent;if(selected[parent]?.length&&!selected[parent].includes(branch))throw new Error("细分选择不属于已选方向");(result[parent]??=new Set()).add(branch);q=this.questions[parent];}
    }return result;
  }
  match(row:OutsideFood,o:OutsideOption):boolean{
    if(o.requires?.some(([dimension,values])=>!this.match(row,{...o,dimension,values,requires:undefined})))return false;
    return this.dimensions.has(o.dimension)?o.values.includes(row.attributes[o.dimension]):intersection(row.tags[o.dimension]??[],o.values);
  }
  choiceStatus(row:OutsideFood,o:OutsideOption):number{
    const dim=o.dimension;
    if(dim==="broth"&&["饮品","甜品"].includes(row.category))return CONFLICT;
    let status:number;
    if(this.dimensions.has(dim))status=row.attributes[dim]!==undefined?(o.values.includes(row.attributes[dim])?CONFIRMED:CONFLICT):POSSIBLE;
    else{const observed=row.tags[dim]??[];status=intersection(observed,o.values)?CONFIRMED:observed.length||["category","meal_role","ingredient_group"].includes(dim)?CONFLICT:POSSIBLE;}
    if(status===POSSIBLE&&["sweetness","savoriness","flavor"].includes(dim)&&(row.attributes.sweetness==="甜"||row.attributes.savoriness==="咸鲜"||row.tags.flavor?.length))status=CONFLICT;
    for(const [dimension,values]of o.requires??[])status=Math.min(status,this.choiceStatus(row,{...o,dimension,values,requires:undefined}));
    return status;
  }
  treeStatus(row:OutsideFood,qid:string,effective:Effective):number{
    let best=CONFLICT;
    for(const o of this.questions[qid].options){if(!effective[qid]?.has(o.id))continue;let status=this.choiceStatus(row,o);const child=this.children.get(`${qid}:${o.id}`);if(child&&effective[child])status=Math.min(status,this.treeStatus(row,child,effective));best=Math.max(best,status);if(best===CONFIRMED)break;}
    return best;
  }
  filtered(answers:OutsideAnswer[]):OutsideFood[]{const effective=this.effective(answers);const roots=Object.keys(effective).filter(id=>!this.questions[id].parent);return this.rows.filter(row=>roots.every(id=>this.treeStatus(row,id,effective)!==CONFLICT));}
  reasons(row:OutsideFood,answers:OutsideAnswer[]):string[]{
    const effective=this.effective(answers),selected=Object.fromEntries(answers.map(a=>[a.question_id,a.option_ids]));const found:Record<string,string[]>={};
    const visit=(qid:string)=>{for(const o of this.questions[qid].options){if(!effective[qid]?.has(o.id)||!this.match(row,o))continue;const child=this.children.get(`${qid}:${o.id}`);if(child&&effective[child]&&this.treeStatus(row,child,effective)===CONFLICT)continue;if(selected[qid]?.includes(o.id))(found[qid]??=[]).push(o.label);if(child&&effective[child])visit(child);}};
    for(const qid of Object.keys(effective))if(!this.questions[qid].parent)visit(qid);
    return answers.flatMap(a=>found[a.question_id]?.length?[found[a.question_id].join("、")]:[]);
  }
  question(rows:OutsideFood[],answers:OutsideAnswer[]):OutsideQuestion|undefined{
    const total=new Set(rows.map(r=>r.foodId)).size,selected=Object.fromEntries(answers.map(a=>[a.question_id,a.option_ids])),used=new Set(Object.keys(selected));let best:{score:number;q:OutsideQuestion}|undefined;
    const animalDishes=rows.every(r=>["肉类菜肴","水产菜肴"].includes(r.category));
    const applicable=(id:string):boolean=>{const parent=this.questions[id].parent;if(!parent)return true;const [pid,branch]=parent;if(pid in selected)return selected[pid].includes(branch);if(pid==="ingredient_family"&&branch==="animal"&&animalDishes)return true;const o=this.questions[pid].options.find(o=>o.id===branch)!;return applicable(pid)&&rows.every(r=>this.match(r,o));};
    for(const q of Object.values(this.questions)){
      if(used.has(q.id)||!applicable(q.id))continue;
      if(q.id==="ingredient_family"&&animalDishes)continue;
      if(q.id==="broth"&&!selected.meal_shape?.some(id=>id!=="light"))continue;
      if(["ingredient_family","protein_type","fruit_milk_type"].includes(q.id)&&rows.every(r=>r.category==="火锅与锅物"))continue;
      let scope=rows,current=q;
      while(current.parent){const [pid,branch]=current.parent;const o=this.questions[pid].options.find(o=>o.id===branch)!;scope=scope.filter(r=>this.choiceStatus(r,o)!==CONFLICT);current=this.questions[pid];}
      const scopedTotal=new Set(scope.map(r=>r.foodId)).size;if(!scopedTotal)continue;
      const covered=new Set<string>(),options:OutsideOption[]=[];
      for(const o of q.options){const positive=scope.filter(r=>this.match(r,o));if(!positive.length)continue;positive.forEach(r=>covered.add(r.foodId));
        const effective=this.effective([...answers,{question_id:q.id,option_ids:[o.id]}]);let root=q.id;while(this.questions[root].parent)root=this.questions[root].parent![0];
        const count=new Set(rows.filter(r=>this.treeStatus(r,root,effective)!==CONFLICT).map(r=>r.foodId)).size;if(count)options.push({...o,count});
      }
      if(options.length<2||!options.some(o=>o.count!<total))continue;
      const coverage=covered.size/scopedTotal;if(q.id!=="temperature"&&coverage<(q.id==="flavor_style"?.1:.25))continue;
      const sum=options.reduce((n,o)=>n+o.count!,0);const entropy=-options.reduce((n,o)=>{const p=o.count!/sum;return n+p*Math.log2(p);},0);
      const last=answers.at(-1);const follow=!!q.parent&&q.parent[0]===last?.question_id&&last.option_ids.includes(q.parent[1]);
      const priority=({temperature:500,taste:400,flavor_style:300,meal_shape:200,broth:160,ingredient_family:40,cooking_style:20}as Record<string,number>)[q.id]??(FOOD_QUESTIONS.has(q.id)?60:0);
      const reduction=1-options.reduce((n,o)=>n+o.count!**2,0)/sum/total;
      const score=priority+(follow?80:0)+reduction*10+entropy*coverage;
      if(!best||score>best.score)best={score,q:{...q,options,follow_up:follow,scoped:scopedTotal<total}};
    }return best?.q;
  }
  support(row:OutsideFood,answers:OutsideAnswer[]){const effective=this.effective(answers);return Object.keys(effective).filter(id=>!this.questions[id].parent).map(id=>this.treeStatus(row,id,effective));}
  recommend(rows:OutsideFood[],answers:OutsideAnswer[],known=new Set<string>()):string[]{
    const effective=this.effective(answers),roots=Object.keys(effective).filter(id=>!this.questions[id].parent);
    const depth=(id:string):number=>1+Math.max(0,...this.questions[id].options.filter(o=>effective[id]?.has(o.id)).map(o=>{const child=this.children.get(`${id}:${o.id}`);return child&&effective[child]?depth(child):0;}));
    const weights=roots.map(depth);
    const evidence=new Map(rows.map(r=>[r.id,roots.map(id=>this.treeStatus(r,id,effective))]));
    // A confirmed specific preparation/ingredient preference carries more
    // evidence than an unanswered detail; unknown dishes stay in the pool.
    const certainty=(r:OutsideFood)=>evidence.get(r.id)!.reduce((n,status,i)=>n+(status===CONFIRMED?weights[i]:0),0);
    const byType=new Map<string,OutsideFood>();for(const r of rows){const old=byType.get(r.foodId);if(!old||compare([certainty(r),r.rank],[certainty(old),old.rank])>0)byType.set(r.foodId,r);}
    const pool=[...byType.values()],selected:OutsideFood[]=[],types=new Set<string>(),clusters=new Set<string>();
    const append=(r:OutsideFood)=>{selected.push(r);types.add(r.foodId);clusters.add(r.cluster);};const familiar=(r:OutsideFood)=>r.common||known.has(r.foodId);
    for(const tier of [...new Set(pool.map(certainty))].sort((a,b)=>b-a)){
      const group=pool.filter(r=>certainty(r)===tier);
      for(const want of [true,true,false,false]){const all=group.filter(r=>!types.has(r.foodId));if(!all.length)break;const pref=all.filter(r=>familiar(r)===want),choices=pref.length?pref:all;append(choices.reduce((best,r)=>r.rank+(!clusters.has(r.cluster)?.24:0)>best.rank+(!clusters.has(best.cluster)?.24:0)?r:best));}
      const remaining=group.filter(r=>!types.has(r.foodId)).sort((a,b)=>b.rank-a.rank);const lanes=[remaining.filter(familiar),remaining.filter(r=>!familiar(r))];
      for(let i=0;i<Math.max(...lanes.map(l=>l.length));i++)for(const lane of lanes)if(lane[i])append(lane[i]);
    }
    const possible=(r:OutsideFood)=>evidence.get(r.id)!.includes(POSSIBLE);
    const confirmed=selected.filter(r=>!possible(r)),anchored=selected.filter(r=>possible(r)&&certainty(r)),unanchored=selected.filter(r=>possible(r)&&!certainty(r));
    if(confirmed.length&&anchored.length){const mixed=confirmed.slice(0,4);let left=4,right=0;while(left<confirmed.length&&right<anchored.length){mixed.push(anchored[right],...confirmed.slice(left,left+5));left+=5;right++;}return [...mixed,...confirmed.slice(left),...anchored.slice(right),...unanchored].map(r=>r.id);}
    return selected.map(r=>r.id);
  }
  explore(answers:OutsideAnswer[],finish=false,history:OutsideHistory={favorites:[],chosen:[]}):OutsideResult{
    const rows=this.filtered(answers),count=new Set(rows.map(r=>r.foodId)).size;
    if(!rows.length)return {phase:"empty",count:0,ids:[],possibleCount:0};
    const q=answers.length<OUTSIDE_MAX_QUESTIONS&&count>RESULT_TARGET?this.question(rows,answers):undefined;
    if(!finish&&q)return {phase:"question",count,question:q,ids:[],possibleCount:0};
    const known=new Set([...history.favorites,...history.chosen].flatMap(id=>this.byId.get(id)?.foodId??[]));const ids=this.recommend(rows,answers,known);
    return {phase:"results",count,ids,canRefine:!!q,possibleCount:ids.filter(id=>this.support(this.byId.get(id)!,answers).includes(POSSIBLE)).length};
  }
  forYou(answers:OutsideAnswer[],input:OutsideHistory):OutsideResult{
    const history=this.cleanHistory(input),favorites=history.favorites.map(id=>this.byId.get(id)!),chosen=history.chosen.map(id=>this.byId.get(id)!);const touched=new Set([...favorites,...chosen].map(r=>r.foodId));
    const rows=this.filtered(answers);if(!rows.length)return this.explore(answers,true);
    const score=(row:OutsideFood)=>{let n=0;for(const [items,weight]of [[favorites,2],[chosen,3]]as const)for(const old of items){if(row.category===old.category)n+=3*weight;if(intersection(row.tags.ingredient_group??[],old.tags.ingredient_group??[]))n+=2*weight;if(["sweetness","savoriness"].some(k=>row.attributes[k]!==undefined&&row.attributes[k]===old.attributes[k]))n+=weight;for(const k of ["temperature","flavor_style","broth"])if(row.attributes[k]!==undefined&&row.attributes[k]===old.attributes[k])n+=weight;}return n;};
    const scores=new Map(rows.map(r=>[r.id,score(r)])),personalized=touched.size>0&&[...scores.values()].some(Boolean);
    const rank=(r:OutsideFood):(number|string)[]=>personalized?[scores.get(r.id)!,r.homeRank,r.id]:[this.support(r,answers).filter(v=>v===CONFIRMED).length,Number(r.common||touched.has(r.foodId)),r.homeRank,r.id];
    const byType=new Map<string,OutsideFood>();for(const r of rows){const old=byType.get(r.foodId);if(!old||compare(rank(r),rank(old))>0)byType.set(r.foodId,r);}
    const pool=[...byType.values()].sort((a,b)=>compare(rank(b),rank(a)));const selected=pool.slice(0,2),used=new Set(selected.map(r=>r.foodId)),groups:Record<string,string>={};
    selected.forEach(r=>groups[r.id]=personalized&&scores.get(r.id)?"taste":"fallback");
    for(const r of pool.filter(r=>!touched.has(r.foodId)&&!used.has(r.foodId)).slice(0,2)){selected.push(r);used.add(r.foodId);groups[r.id]=personalized&&scores.get(r.id)?"discovery":"fallback";}
    for(const r of pool){if(selected.length>=4)break;if(!used.has(r.foodId)){selected.push(r);used.add(r.foodId);groups[r.id]=personalized&&scores.get(r.id)?"taste":"fallback";}}
    return {phase:"for_you",count:pool.length,ids:selected.map(r=>r.id),groups,possibleCount:selected.filter(r=>this.support(r,answers).includes(POSSIBLE)).length};
  }
  card(id:string,answers:OutsideAnswer[],group?:string):OutsideCard{const r=this.byId.get(id)!;return {id:r.id,foodId:r.foodId,name:r.name,variant:r.variant,searchName:r.searchName,badges:r.badges,description:r.description,mealIdea:r.mealIdea,findAt:r.findAt,explanation:r.explanation,possible:this.support(r,answers).includes(POSSIBLE),reasons:this.reasons(r,answers),group};}
}
