import { CategoryCatalog, type CategoryAnswer, type CategoryData, type CategoryResult } from "./outside-categories";
let catalog:CategoryCatalog|null=null, loading:Promise<CategoryCatalog>|null=null;
let result:CategoryResult|null=null, answers:CategoryAnswer[]=[];
let showPreferenceHints=true;
async function load(){
  if(catalog)return catalog;
  if(!loading)loading=fetch("/assets/outside-categories.json",{cache:"no-store"}).then(async response=>{
    if(!response.ok)throw new Error("用餐类别暂时没有加载成功");
    return new CategoryCatalog(await response.json() as CategoryData);
  }).then(value=>catalog=value).catch(error=>{loading=null;throw error;});
  return loading;
}
self.onmessage=async(event:MessageEvent)=>{
  const {requestId,kind,...input}=event.data;
  try{
    const c=await load();
    const history=c.cleanHistory(input.history);
    const migrated=c.migrateFavorites(history);
    history.favorites=[...new Set([...history.favorites,...migrated])];
    if(kind==="favorites"){
      answers=c.cleanAnswers(input.answers);
      showPreferenceHints=false;
      result={phase:"results",count:history.favorites.length,ids:history.favorites};
    }else if(kind!=="page"){
      answers=c.cleanAnswers(input.answers);
      showPreferenceHints=true;
      result=input.home?c.forYou(answers,history):c.explore(answers,!!input.finish,history);
    }
    if(!result)throw new Error("请重新选择偏好");
    const offset=Math.max(0,input.offset??0),limit=Math.min(24,Math.max(1,input.limit??4));
    self.postMessage({requestId,kind,result:{...result,questions:Object.values(c.questions),ids:undefined,total:result.ids.length,cards:result.ids.slice(offset,offset+limit).map(id=>c.card(id,showPreferenceHints?answers:[])),offset},answers,dropped:Math.max(0,(Array.isArray(input.answers)?input.answers.length:answers.length)-answers.length),migrated:migrated.map(id=>c.card(id))});
  }catch(error){self.postMessage({requestId,error:error instanceof Error?error.message:"用餐类别暂时没有加载成功"});}
};
