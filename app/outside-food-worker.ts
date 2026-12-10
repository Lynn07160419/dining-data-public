import { OutsideCatalog, type OutsideAnswer, type OutsideData, type OutsideResult } from "./outside-food";
let catalog:OutsideCatalog|null=null, loading:Promise<OutsideCatalog>|null=null;
let result:OutsideResult|null=null, answers:OutsideAnswer[]=[];
async function loadData():Promise<OutsideData>{
  // Precompressed locally: no server configuration or runtime compression needed.
  if(typeof DecompressionStream!=="undefined")try{
    const response=await fetch("/assets/outside-foods.bin",{cache:"no-store"});
    if(!response.ok||!response.body)throw new Error("compressed menu unavailable");
    return await new Response(response.body.pipeThrough(new DecompressionStream("gzip"))).json() as OutsideData;
  }catch{/* Older browsers and hosts can fall back to the same JSON. */}
  const response=await fetch("/assets/outside-foods.json",{cache:"no-store"});
  if(!response.ok)throw new Error("菜单暂时没有加载成功");
  return await response.json() as OutsideData;
}
async function load(){
  if(catalog)return catalog;
  if(!loading)loading=loadData().then(data=>new OutsideCatalog(data)).then(value=>catalog=value).catch(error=>{loading=null;throw error;});
  return loading;
}
self.onmessage=async(event:MessageEvent)=>{
  const {requestId,kind,...input}=event.data;
  try{
    const c=await load();
    if(kind==="favorites"){
      answers=c.cleanAnswers(input.answers);
      const ids=c.cleanHistory(input.history).favorites;
      result={phase:"results",count:ids.length,ids,possibleCount:0};
    }else if(kind!=="page"){
      answers=c.cleanAnswers(input.answers);
      result=input.home?c.forYou(answers,input.history):c.explore(answers,!!input.finish,c.cleanHistory(input.history));
    }
    if(!result)throw new Error("请重新选择口味");
    const offset=Math.max(0,input.offset??0),limit=Math.min(24,Math.max(1,input.limit??4));
    self.postMessage({requestId,kind,result:{...result,questions:Object.values(c.questions),ids:undefined,total:result.ids.length,cards:result.ids.slice(offset,offset+limit).map(id=>c.card(id,answers,result?.groups?.[id])),offset},answers,history:input.history?c.cleanHistory(input.history):undefined});
  }catch(error){self.postMessage({requestId,error:error instanceof Error?error.message:"菜单暂时没有加载成功"});}
};
