import type {CategoryAnswer,CategoryCard} from "./outside-categories";

export const CATEGORY_STORAGE_KEY="pku-outside-category-v3";
const LAST_CATEGORY_KEY="pku-outside-category-v2";
const PREVIOUS_CATEGORY_KEY="pku-outside-category-v1";
const LEGACY_FOOD_KEY="pku-outside-food-v1";
type View="journey"|"home"|"favorites";
export type CategorySaved={answers:CategoryAnswer[];draft:string[];draftQuestion:string;favorites:CategoryCard[];chosen:{id:string;foodId:string}[];view:View;finish:boolean;legacyPending:string[]};
export const emptyCategoryState=():CategorySaved=>({answers:[],draft:[],draftQuestion:"",favorites:[],chosen:[],view:"journey",finish:false,legacyPending:[]});

type Stored=Partial<CategorySaved>;
const isCategory=(item:{id?:unknown;foodId?:unknown}|null|undefined)=>typeof item?.id==="string"&&item.id.startsWith("category:")&&item.foodId===item.id;
const read=(storage:Pick<Storage,"getItem">,key:string):Stored|null=>{
  const raw=storage.getItem(key);
  if(!raw)return null;
  try{return JSON.parse(raw) as Stored|null;}catch{return null;}
};
const favorites=(value:unknown)=>Array.isArray(value)?value.filter(isCategory).slice(0,500) as CategoryCard[]:[];
const chosen=(value:unknown)=>Array.isArray(value)?value.filter(isCategory).slice(0,500) as CategorySaved["chosen"]:[];
const strings=(value:unknown)=>Array.isArray(value)?value.filter((item):item is string=>typeof item==="string").slice(0,500):[];

const normalize=(current:Stored):CategorySaved=>({
  ...emptyCategoryState(),...current,answers:(current.answers??[]).slice(0,15),favorites:favorites(current.favorites),chosen:chosen(current.chosen),
  draft:strings(current.draft),draftQuestion:typeof current.draftQuestion==="string"?current.draftQuestion:"",
  view:current.view&&["journey","home","favorites"].includes(current.view)?current.view:"journey",finish:current.finish===true,legacyPending:strings(current.legacyPending)
});

// Older journeys stored spice as a separate question. Combine it into taste
// without deleting the original v2 state or changing the other answers.
function mergeSpice(state:CategorySaved):CategorySaved{
  const answers=state.answers.filter(answer=>answer&&typeof answer.question_id==="string"&&Array.isArray(answer.option_ids));
  const taste=answers.find(answer=>answer.question_id==="taste"),spice=answers.find(answer=>answer.question_id==="spice");
  const spiceDraft=state.draftQuestion==="spice"?state.draft:null;
  if(!spice&&!spiceDraft)return {...state,answers};
  const spiceChoices=spiceDraft??spice?.option_ids??[];
  if(state.draftQuestion==="taste"&&!taste){
    return {...state,answers:answers.filter(answer=>answer.question_id!=="spice"),draft:[...new Set([...state.draft,...spiceChoices])]};
  }
  const first=answers.findIndex(answer=>answer.question_id==="taste"||answer.question_id==="spice");
  const merged={question_id:"taste",option_ids:[...new Set([...(taste?.option_ids??[]),...spiceChoices])]};
  const combined=answers.filter(answer=>answer.question_id!=="taste"&&answer.question_id!=="spice");
  combined.splice(first<0?combined.length:first,0,merged);
  return {...state,answers:combined,...(spiceDraft?{draft:[],draftQuestion:""}:{})};
}

export function restoreCategoryState(storage:Pick<Storage,"getItem">):CategorySaved{
  const current=read(storage,CATEGORY_STORAGE_KEY);
  if(current&&Array.isArray(current.answers)&&Array.isArray(current.favorites)&&Array.isArray(current.chosen))return normalize(current);
  const last=read(storage,LAST_CATEGORY_KEY);
  if(last&&Array.isArray(last.answers)&&Array.isArray(last.favorites)&&Array.isArray(last.chosen))return mergeSpice(normalize(last));
  const previous=read(storage,PREVIOUS_CATEGORY_KEY);
  if(previous&&Array.isArray(previous.favorites)&&Array.isArray(previous.chosen))return {
    ...emptyCategoryState(),favorites:favorites(previous.favorites),chosen:chosen(previous.chosen),legacyPending:strings(previous.legacyPending)
  };
  // Older dish favorites only migrate if the worker can identify an exact
  // category name. The old storage is deliberately left untouched.
  const old=read(storage,LEGACY_FOOD_KEY);
  return {...emptyCategoryState(),legacyPending:Array.isArray(old?.favorites)?old.favorites.map(item=>item?.name).filter((name):name is string=>typeof name==="string").slice(0,500):[]};
}
