// A missing preference is compatible with every option, without a ranking
// penalty. Known conflicts are excluded and separate serving styles cannot be
// combined into an unsupported match.
export type CategoryAnswer = { question_id: string; option_ids: string[] };
export type CategoryHistory = { favorites: string[]; chosen: string[]; legacyNames?: string[] };
export type CategoryOption = { id: string; label: string; description: string; group?: string; count?: number };
export type CategoryQuestion = { id: string; title: string; subtitle: string; options: CategoryOption[]; skip: string };
export type DiningCategory = { id: string; name: string; group: string; description: string; attributes: Record<string,string[]>; profiles?: Record<string,string[]>[]; recommendation_hints?: { when: Record<string,string[]>; description: string }[]; common: boolean; rank: number };
export type CategoryCard = { id: string; foodId: string; name: string; searchName: string; description: string; group: string };
export type CategoryData = { schemaVersion: number; categories: DiningCategory[] };
export type CategoryResult = { phase: "question"|"results"|"empty"|"for_you"; count: number; ids: string[]; question?: CategoryQuestion; canRefine?: boolean };
export const MAX_CATEGORY_QUESTIONS=15;

type Definition = CategoryQuestion & { priority:number };
const q=(id:string,title:string,priority:number,options:[string,string,string,string?][]):Definition=>({
  id,title,priority,subtitle:"",skip:"都可以",options:options.map(([id,label,description,group])=>({id,label,description,...(group?{group}:{})}))
});
export const CATEGORY_QUESTIONS:Definition[]=[
  q("temperature","这一口，想吃热的还是凉的？",600,[["hot","热乎一点","热腾腾地吃"],["cold","凉一点","凉着吃或冰着喝"],["ambient","常温就好","不必特意加热或冰镇"]]),
  q("taste","这次想吃什么口味？",550,[["savory","咸香的","咸鲜、酱香等口味","甜咸"],["sweet","甜一点","想吃甜甜的","甜咸"],["other","不偏甜咸","清淡或带一点苦香","甜咸"],["spicy","想吃辣","带点辣更过瘾","辣度"],["mild","不想吃辣","口味温和一些","辣度"]]),
  q("meal_pace","这顿饭想怎么安排？",525,[["quick","快点解决","简单方便，想尽快吃上"],["leisure","有空吃顿大餐","从容一点，吃得丰盛些"]]),
  q("flavor_style","口味想清爽还是浓郁？",500,[["light","清爽一点","清鲜、味道轻一些"],["rich","浓郁一点","味道足一些"]]),
  q("broth","想吃带汤的吗？",450,[["with","带汤的","有汤汁的吃法"],["without","不带汤的","偏干爽的吃法"]]),
  q("spice","这次想吃辣吗？",400,[["spicy","想吃辣","带点辣更过瘾"],["mild","不想吃辣","口味温和一些"]]),

];
const defs=new Map(CATEGORY_QUESTIONS.map(item=>[item.id,item]));
const overlaps=(a:string[],b:string[])=>a.some(value=>b.includes(value));
const dimension=(questionId:string,optionId:string)=>questionId==="taste"&&(optionId==="spicy"||optionId==="mild")?"spice":questionId;
const splitAnswer=(answer:CategoryAnswer):[string,string[]][]=>{
  const selected=new Map<string,string[]>();
  for(const id of answer.option_ids){
    const key=dimension(answer.question_id,id);
    selected.set(key,[...(selected.get(key)??[]),id]);
  }
  return [...selected];
};
const matches=(profile:Record<string,string[]>,answer:CategoryAnswer)=>splitAnswer(answer).every(([key,choices])=>{
  const values=profile[key];
  return !values?.length||overlaps(values,choices);
});

export class CategoryCatalog {
  rows:DiningCategory[];
  byId:Map<string,DiningCategory>;
  questions:Record<string,CategoryQuestion>;
  constructor(data:CategoryData){
    if(data.schemaVersion!==1||!Array.isArray(data.categories)||!data.categories.length)throw new Error("类别资料暂时不可用");
    this.rows=data.categories;
    this.byId=new Map(this.rows.map(row=>[row.id,row]));
    if(this.byId.size!==this.rows.length||new Set(this.rows.map(row=>row.name)).size!==this.rows.length)throw new Error("类别资料有重复");
    this.questions=Object.fromEntries(CATEGORY_QUESTIONS.map(item=>[item.id,item]));
  }
  eligibleProfiles(row:DiningCategory,answers:CategoryAnswer[]):Record<string,string[]>[]{
    const profiles=row.profiles?.length?row.profiles:[{}];
    return profiles.map(profile=>({...row.attributes,...profile})).filter(profile=>answers.every(answer=>matches(profile,answer)));
  }
  filtered(answers:CategoryAnswer[]):DiningCategory[]{return this.rows.filter(row=>this.eligibleProfiles(row,answers).length>0);}
  cleanAnswers(input:unknown):CategoryAnswer[]{
    if(!Array.isArray(input))return [];
    const used=new Set<string>(),clean:CategoryAnswer[]=[];
    for(const raw of input.slice(0,MAX_CATEGORY_QUESTIONS)){
      const definition=defs.get(raw?.question_id);
      if(!definition||used.has(definition.id)||!Array.isArray(raw.option_ids))continue;
      const options=[...new Set<string>(raw.option_ids)].filter(id=>definition.options.some(option=>option.id===id));
      if(options.length!==raw.option_ids.length)continue;
      used.add(definition.id);const answer={question_id:definition.id,option_ids:options};clean.push(answer);
    }
    return clean;
  }
  question(rows:DiningCategory[],answers:CategoryAnswer[]):CategoryQuestion|undefined{
    const used=new Set(answers.map(a=>a.question_id));let best:{score:number;question:CategoryQuestion}|undefined;
    for(const definition of CATEGORY_QUESTIONS){
      // Spice now appears in the taste question. The old definition remains
      // available solely to read previously saved answers.
      if(definition.id==="spice"||used.has(definition.id))continue;
      const candidates=definition.options.map(option=>({...option,count:rows.filter(row=>this.eligibleProfiles(row,answers).some(profile=>matches(profile,{question_id:definition.id,option_ids:[option.id]}))).length})).filter(option=>option.count>0);
      const groups=new Set(candidates.map(option=>option.group??""));
      const useful=new Set([...groups].filter(group=>{
        const options=candidates.filter(option=>(option.group??"")===group);
        return options.length>=2&&options.some(option=>option.count<rows.length);
      }));
      // A choice with unknown labels counts for every option. Hide a group
      // only when it cannot narrow the current pool.
      const options=candidates.filter(option=>useful.has(option.group??""));
      if(!options.length)continue;
      const sum=options.reduce((n,option)=>n+option.count,0);
      const reduction=1-options.reduce((n,option)=>n+option.count**2,0)/(sum*rows.length);
      const {priority,...question}=definition;
      const score=priority+reduction*20;
      if(!best||score>best.score)best={score,question:{...question,options}};
    }
    return best?.question;
  }
  cleanHistory(input:unknown):CategoryHistory{
    const value=(input??{}) as Partial<CategoryHistory>;
    const clean=(items:unknown)=>[...new Set((Array.isArray(items)?items:[]).filter((id):id is string=>typeof id==="string"&&this.byId.has(id)))].slice(0,500);
    const legacyNames=Array.isArray(value.legacyNames)?value.legacyNames.filter((name):name is string=>typeof name==="string").slice(0,500):[];
    return {favorites:clean(value.favorites),chosen:clean(value.chosen),legacyNames};
  }
  migrateFavorites(input:unknown):string[]{
    const names=new Set(this.cleanHistory(input).legacyNames);
    // Only exact names are safe. A dish such as 红烧肉 is not inferred as a cuisine.
    return this.rows.filter(row=>names.has(row.name)).map(row=>row.id);
  }
  ranked(rows:DiningCategory[],history:CategoryHistory,answers:CategoryAnswer[]=[]):DiningCategory[]{
    const records=[...history.favorites.map(id=>({id,weight:2})),...history.chosen.map(id=>({id,weight:3}))].flatMap(record=>{
      const old=this.byId.get(record.id);
      return old?[{...record,old,profiles:this.eligibleProfiles(old,[])}]:[];
    });
    const pace=answers.find(answer=>answer.question_id==="meal_pace")?.option_ids;
    const selectedPace=pace?.length===1?pace[0]:undefined;
    const scored=new Map(rows.map(row=>{
      const profiles=this.eligibleProfiles(row,answers);
      // Surface categories whose typical form directly matches the requested
      // pace. Flexible and unknown categories remain eligible and are treated
      // equally with one another.
      const directPace=selectedPace&&profiles.length>0&&profiles.every(profile=>profile.meal_pace?.length===1&&profile.meal_pace[0]===selectedPace)?1:0;
      const affinity=Math.max(0,...profiles.map(profile=>records.reduce((sum,{old,profiles:previous,weight})=>sum+weight*Math.max(0,...previous.map(other=>{
        let matched=row.group===old.group?3:0;
        for(const dim of ["direction","temperature","taste","flavor_style","broth"])if(profile[dim]?.length&&other[dim]?.length&&overlaps(profile[dim],other[dim]))matched++;
        return matched;
      })),0)));
      return [row.id,{directPace,affinity}];
    }));
    return [...rows].sort((a,b)=>scored.get(b.id)!.directPace-scored.get(a.id)!.directPace||scored.get(b.id)!.affinity-scored.get(a.id)!.affinity||Number(b.common)-Number(a.common)||b.rank-a.rank||a.id.localeCompare(b.id));
  }

  explore(answers:CategoryAnswer[],finish=false,history:CategoryHistory={favorites:[],chosen:[]}):CategoryResult{
    const rows=this.filtered(answers);if(!rows.length)return {phase:"empty",count:0,ids:[]};
    const question=answers.length<MAX_CATEGORY_QUESTIONS&&rows.length>4?this.question(rows,answers):undefined;
    if(!finish&&question)return {phase:"question",count:rows.length,ids:[],question};
    return {phase:"results",count:rows.length,ids:this.ranked(rows,history,answers).map(row=>row.id),canRefine:!!question};
  }
  forYou(answers:CategoryAnswer[],input:CategoryHistory):CategoryResult{
    const history=this.cleanHistory(input),rows=this.ranked(this.filtered(answers),history,answers);
    if(!rows.length)return {phase:"empty",count:0,ids:[]};
    const touched=new Set([...history.favorites,...history.chosen]);
    const chosen=rows.slice(0,2);
    for(const row of rows)if(chosen.length<4&&!touched.has(row.id)&&!chosen.includes(row))chosen.push(row);
    for(const row of rows)if(chosen.length<4&&!chosen.includes(row))chosen.push(row);
    return {phase:"for_you",count:rows.length,ids:chosen.map(row=>row.id)};
  }
  card(id:string,answers:CategoryAnswer[]=[]):CategoryCard{
    const row=this.byId.get(id);if(!row)throw new Error("类别不存在");
    const selected=new Map(answers.flatMap(splitAnswer));
    const profiles=this.eligibleProfiles(row,answers);
    const hint=row.recommendation_hints?.find(item=>Object.entries(item.when).every(([key,values])=>{
      const choices=selected.get(key);
      return !!choices?.length&&profiles.length>0&&profiles.every(profile=>{
        const matched=(profile[key]??[]).filter(value=>choices.includes(value));
        return matched.length>0&&matched.every(value=>values.includes(value));
      });
    }));
    return {id:row.id,foodId:row.id,name:row.name,searchName:row.name,description:hint?.description??row.description,group:row.group};
  }
}
