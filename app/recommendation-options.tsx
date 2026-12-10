"use client";

export type RecommendationOption={id:string;label:string;description:string;group?:string};

export default function RecommendationOptions({options,selected,onToggle,disabled=false}:{
  options:RecommendationOption[];selected:string[];onToggle:(id:string)=>void;disabled?:boolean;
}){
  const buttons=(items:RecommendationOption[])=><div className="recommendation-options">{items.map(option=><button type="button" key={option.id} aria-pressed={selected.includes(option.id)} disabled={disabled} onClick={()=>onToggle(option.id)}>
    <span className="recommendation-option-check" aria-hidden="true"><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m3 8 3 3 7-7"/></svg></span>
    <strong>{option.label}</strong><small>{option.description}</small>
  </button>)}</div>;
  if(!options.some(option=>option.group))return buttons(options);
  const groups=[...new Set(options.map(option=>option.group??""))];
  return <div className="recommendation-option-groups">{groups.map(group=><fieldset key={group} className="recommendation-option-group" data-option-group={group}>
    <legend>{group}</legend>{buttons(options.filter(option=>(option.group??"")===group))}
  </fieldset>)}</div>;
}
