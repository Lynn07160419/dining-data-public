"use client";
import {useCallback,useEffect,useLayoutEffect,useRef,useState} from "react";
import type {CategoryCard as OutsideCard,CategoryQuestion as OutsideQuestion} from "./outside-categories";
import PreferenceEditor from "./preference-editor";
import RecommendationOptions from "./recommendation-options";
import {revisePreferences} from "./preference-editing";
import {CATEGORY_STORAGE_KEY,emptyCategoryState,restoreCategoryState,type CategorySaved as Saved} from "./outside-category-storage";

type Response={phase:"question"|"results"|"empty"|"for_you";count:number;total:number;question?:OutsideQuestion;questions?:OutsideQuestion[];cards:OutsideCard[];offset:number;canRefine?:boolean};
const empty=emptyCategoryState();
const history=(state:Saved)=>({favorites:state.favorites.map(f=>f.id),chosen:state.chosen.map(f=>f.id),legacyNames:state.legacyPending});

export default function OutsideFoodPanel({active}:{active:boolean}){
  const [saved,setSaved]=useState<Saved>(empty),[loaded,setLoaded]=useState(false),[response,setResponse]=useState<Response|null>(null);
  const [busy,setBusy]=useState(true),[error,setError]=useState(""),[message,setMessage]=useState(""),[selected,setSelected]=useState<OutsideCard|null>(null),[showAll,setShowAll]=useState(false);
  const [restartUndo,setRestartUndo]=useState<{state:Saved;selection:OutsideCard|null}|null>(null);
  const worker=useRef<Worker|null>(null),serial=useRef(0),latest=useRef(saved),activeRef=useRef(active),lastRequest=useRef<Record<string,unknown>|null>(null),heading=useRef<HTMLHeadingElement>(null),appendNext=useRef(false);
  const [retry,setRetry]=useState(0);
  useLayoutEffect(()=>{latest.current=saved;activeRef.current=active;},[saved,active]);
  const focus=()=>requestAnimationFrame(()=>{if(activeRef.current)heading.current?.focus({preventScroll:true});});
  const request=useCallback((input:Record<string,unknown>,append=false)=>{
    if(!worker.current)return;
    appendNext.current=append;lastRequest.current=input;setBusy(true);setError("");worker.current.postMessage({...input,requestId:++serial.current});
  },[]);
  const explore=useCallback((state:Saved,finish=state.finish)=>request({kind:state.view==="favorites"?"favorites":"explore",answers:state.answers,finish,home:state.view==="home",history:history(state)}),[request]);
  useEffect(()=>{
    if(!active&&!worker.current)return;
    if(worker.current)return;
    let initial=latest.current;
    if(!loaded)try{initial=restoreCategoryState(localStorage);}catch{/* A private browser still supports the questionnaire. */}
    setSaved(initial);setLoaded(true);
    const w=new Worker(new URL("./outside-categories-worker.ts",import.meta.url),{type:"module"});worker.current=w;
    w.onmessage=e=>{
      if(e.data.requestId!==serial.current)return;
      setBusy(false);
      if(e.data.error){setError(e.data.error);return;}
      const data=e.data.result as Response;
      setResponse(old=>appendNext.current&&old?{...data,cards:[...old.cards,...data.cards]}:data);
      if(e.data.dropped>0)setMessage("部分后续问题已根据新的候选范围调整。");
      setSaved(old=>({...old,answers:e.data.answers,legacyPending:[],favorites:[...old.favorites,...(e.data.migrated as OutsideCard[]).filter(item=>!old.favorites.some(f=>f.id===item.id))],...(old.view==="journey"&&!old.finish&&old.draftQuestion?{draftQuestion:data.question?.id===old.draftQuestion?old.draftQuestion:"",draft:data.question?.id===old.draftQuestion?old.draft.filter(id=>data.question!.options.some(option=>option.id===id)):[]}: {})}));
    };
    w.onerror=()=>{setBusy(false);setError("用餐类别暂时没有加载成功，请重试。");worker.current=null;w.terminate();};
    explore(initial);
    // Keep the worker and the in-progress questionnaire when switching panels.
  },[active,retry,loaded,explore]);
  useEffect(()=>()=>{serial.current++;worker.current?.terminate();worker.current=null;},[]);
  useEffect(()=>{
    if(!loaded)return;
    let cancelled=false;
    try{localStorage.setItem(CATEGORY_STORAGE_KEY,JSON.stringify(saved));}
    catch{queueMicrotask(()=>{if(!cancelled)setMessage("本次选择已保留在页面内。");});}
    return()=>{cancelled=true;};
  },[saved,loaded]);
  const update=(next:Saved)=>{setSaved(next);latest.current=next;return next;};
  const question=response?.question;
  const submittedAnswer=saved.answers.find(answer=>answer.question_id===question?.id);
  const draft=submittedAnswer?.option_ids??(question?.id===saved.draftQuestion&&Array.isArray(saved.draft)?saved.draft:[]);
  const waitingForQuestion=!!submittedAnswer||busy||!!error;
  const run=(next:Saved)=>{update(next);setSelected(null);setShowAll(false);setMessage("");setRestartUndo(null);if(worker.current)explore(next);else{setResponse(null);setRetry(v=>v+1);}focus();};
  const canRestart=saved.answers.length>0||draft.length>0||saved.finish||saved.view!=="journey"||!!selected;
  const restart=()=>{
    const previous={state:saved,selection:selected};
    run({...saved,answers:[],draft:[],draftQuestion:"",view:"journey",finish:false});
    setRestartUndo(previous);setMessage("已清空本次选择。");
  };
  const undoRestart=()=>{
    if(!restartUndo)return;
    const {answers,draft,draftQuestion,view,finish}=restartUndo.state,selection=restartUndo.selection;
    run({...saved,answers,draft,draftQuestion,view,finish});
    setSelected(selection);setMessage("已恢复刚才的选择。");
  };
  const toggleOption=(id:string)=>{
    if(!question)return;
    setRestartUndo(null);setMessage("");
    update({...saved,draftQuestion:question.id,draft:draft.includes(id)?draft.filter(value=>value!==id):[...draft,id]});
  };
  const advance=(finish=false)=>{if(!question)return;run({...saved,answers:[...saved.answers,{question_id:question.id,option_ids:draft}],draft:[],draftQuestion:"",view:"journey",finish});};
  const back=()=>{if(saved.view!=="journey"){run({...saved,view:"journey"});return;}const previous=saved.answers.at(-1);run({...saved,answers:saved.answers.slice(0,-1),draft:previous?.option_ids??[],draftQuestion:previous?.question_id??"",view:"journey",finish:false});};
  const reviewItems=saved.answers.flatMap(answer=>{const q=response?.questions?.find(q=>q.id===answer.question_id);return q?[{id:q.id,title:q.title,selected:answer.option_ids,options:q.options}]:[];});
  const revise=(questionId:string,choices:string[])=>{
    const before=saved.answers.map(answer=>({id:answer.question_id,choices:answer.option_ids}));
    const pending=question&&draft.length?[{id:question.id,choices:draft}]:[];
    const revised=revisePreferences([...before,...pending],questionId,choices,response?.questions??[]);
    const answers=revised.filter(answer=>before.some(old=>old.id===answer.id)).map(answer=>({question_id:answer.id,option_ids:answer.choices}));
    const nextDraft=pending.length?revised.find(answer=>answer.id===pending[0].id):undefined;
    run({...saved,answers,draft:nextDraft?.choices??[],draftQuestion:nextDraft?.id??"",view:"journey",finish:saved.finish||response?.phase!=="question"});
    setMessage(answers.length<before.length?"偏好已更新，相关的后续选择已重置。":"偏好已更新。");
  };
  const favorite=(food:OutsideCard)=>{
    const exists=saved.favorites.some(f=>f.foodId===food.foodId);
    update({...saved,favorites:exists?saved.favorites.filter(f=>f.foodId!==food.foodId):[food,...saved.favorites].slice(0,500)});
    setMessage(exists?`已取消收藏${food.name}`:`已收藏${food.name}`);
  };
  const choose=(food:OutsideCard)=>{update({...saved,chosen:[{id:food.id,foodId:food.foodId},...saved.chosen.filter(f=>f.foodId!==food.foodId)].slice(0,500)});setSelected(food);focus();};
  const page=(offset:number,limit:number,append=false)=>request({kind:"page",offset,limit},append);
  const copy=async(food:OutsideCard)=>{try{await navigator.clipboard.writeText(food.searchName);setMessage(`已复制“${food.searchName}”`);}catch{setMessage(`类别：${food.searchName}`);}};
  const title=selected?`就吃${selected.name}`:saved.view==="favorites"?"我的收藏":saved.view==="home"?"猜你想吃":response?.phase==="question"&&question?question.title:response?.phase==="empty"?"换一个选择试试":response?"这些合不合胃口？":"今天吃什么？";
  const cards=saved.view==="favorites"?response?.cards.filter(c=>saved.favorites.some(f=>f.foodId===c.foodId))??[]:response?.cards??[];
  const renderCard=(food:OutsideCard)=><article className="recommendation-dish outside-food-card" key={food.id} data-outside-food={food.id}>
    <div className="recommendation-dish-heading"><h3>{food.name}</h3><button type="button" className="recommendation-favorite" aria-label={`${saved.favorites.some(f=>f.foodId===food.foodId)?"取消收藏":"收藏"}${food.name}`} aria-pressed={saved.favorites.some(f=>f.foodId===food.foodId)} onClick={()=>favorite(food)}><svg viewBox="0 0 24 24" fill={saved.favorites.some(f=>f.foodId===food.foodId)?"currentColor":"none"} stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><path d="M12 20s-8-4.8-8-10.5A4.5 4.5 0 0 1 12 6a4.5 4.5 0 0 1 8 3.5C20 15.2 12 20 12 20Z"/></svg></button></div>
    <p className="outside-food-pairing">{food.description}</p>
    <button type="button" className="recommendation-choose" onClick={()=>choose(food)}>就吃这个</button>
  </article>;
  return <section className="food-recommendation outside-food-panel" hidden={!active} aria-label="吃外面的推荐" aria-busy={busy}>
    <div className="recommendation-heading"><div><h2 ref={heading} tabIndex={-1}>{title}</h2>{!selected&&<p>{response?.phase==="question"?"按你的喜好，一起找找想吃的。":"找到这一餐的方向。"}</p>}</div><div className="outside-food-tools">
      <PreferenceEditor active={active} items={reviewItems} disabled={busy} onApply={revise} onRestart={canRestart?restart:undefined}/>
      {(saved.favorites.length>0||saved.chosen.length>0)&&saved.view!=="home"&&<button type="button" className="ghost-button" onClick={()=>run({...saved,view:"home"})}>猜你想吃</button>}
      {saved.favorites.length>0&&saved.view!=="favorites"&&<button type="button" className="ghost-button" onClick={()=>run({...saved,view:"favorites"})}>我的收藏 · {saved.favorites.length}</button>}
    </div></div>
    {error&&<p role="alert" className="feedback feedback--error">{error}<button className="ghost-button" type="button" onClick={()=>worker.current&&lastRequest.current?request(lastRequest.current):setRetry(v=>v+1)}>重试</button></p>}
    {busy&&<p role="status" className="outside-food-loading">{response?"正在挑选……":"正在准备推荐……"}</p>}
    {selected?<div className="recommendation-chosen motion-enter">
      <p>{selected.description}</p>
      <div className="recommendation-actions"><button className="save-food" type="button" onClick={()=>copy(selected)}>复制类别去找店</button><button className="ghost-button" type="button" onClick={()=>favorite(selected)}>{saved.favorites.some(f=>f.foodId===selected.foodId)?"取消收藏":"收藏这个类别"}</button><button className="ghost-button" type="button" onClick={()=>{setSelected(null);focus();}}>再看看其他选择</button></div>
    </div>:<>
      {response?.phase==="question"&&question&&saved.view==="journey"&&<div className="recommendation-question motion-enter" key={question.id}>
        <div className="recommendation-progress"><span>{question.options.some(option=>option.group)?"每组都可以多选，不选表示都可以":"可以多选，再点一次取消"}</span></div>
        <RecommendationOptions options={question.options} selected={draft} disabled={waitingForQuestion} onToggle={toggleOption}/>
        <div className="recommendation-actions">{saved.answers.length>0&&<button className="ghost-button" type="button" onClick={back}>上一题</button>}<button className="save-food" type="button" disabled={waitingForQuestion} onClick={()=>advance()}>{draft.length?"下一步":"都可以，下一步"}</button><button className="ghost-button" type="button" disabled={waitingForQuestion} onClick={()=>advance(true)}>现在看推荐</button></div>
      </div>}
      {response&&response.phase!=="question"&&<div className="recommendation-results motion-enter">
        <p className="recommendation-count">{saved.view==="favorites"?(cards.length?`${saved.favorites.length} 个收藏的类别`:"点一下类别旁的心形，就能收藏。"):response.phase==="empty"?"没有符合这些偏好的类别，返回改一项即可。":saved.view==="home"?"合你口味，也尝一点新鲜。":`${response.count} 种可选${showAll||response.total<=4?"":"，先看看这几个"}`}</p>
        <div className="recommendation-dishes">{cards.map(renderCard)}</div>
        <div className="recommendation-actions"><button className="ghost-button" type="button" onClick={back}>{saved.view!=="journey"?"回到口味选择":saved.answers.length?"返回改选":"开始选口味"}</button>
          {saved.view==="journey"&&response.canRefine&&<button className="save-food" type="button" disabled={busy} onClick={()=>run({...saved,view:"journey",finish:false})}>继续缩小范围</button>}
          {saved.view==="journey"&&response.total>4&&!showAll&&<><button className="save-food" type="button" disabled={busy} onClick={()=>page(response.offset+4>=response.total?0:response.offset+4,4)}>换一组</button><button className="ghost-button" type="button" disabled={busy} onClick={()=>{setShowAll(true);page(0,24);}}>查看全部 {response.total} 种</button></>}
          {showAll&&<button className="ghost-button" type="button" disabled={busy} onClick={()=>{setShowAll(false);page(0,4);focus();}}>收起全部</button>}
          {(showAll||saved.view==="favorites")&&response.total>response.cards.length&&<button className="ghost-button" type="button" disabled={busy} onClick={()=>page(response.cards.length,24,true)}>再看一些</button>}
        </div>
      </div>}
    </>}
    {message&&<div role="status" className="feedback outside-food-feedback"><span>{message}</span>{restartUndo&&<button type="button" className="ghost-button" onClick={undoRestart}>撤销</button>}</div>}
  </section>;
}
