"use client";
import { useEffect, useId, useRef, useState } from "react";
import RecommendationOptions, {type RecommendationOption} from "./recommendation-options";

export type PreferenceReviewItem = {
  id: string;
  title: string;
  selected: string[];
  options: RecommendationOption[];
};

export default function PreferenceEditor({ active, items, disabled = false, onApply, onRestart }: {
  active: boolean;
  items: PreferenceReviewItem[];
  disabled?: boolean;
  onApply: (questionId: string, choices: string[]) => void;
  onRestart?: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const labelId = useId();
  const [editing, setEditing] = useState<PreferenceReviewItem | null>(null);
  const [choices, setChoices] = useState<string[]>([]);
  const focusTitle = () => requestAnimationFrame(() => title.current?.focus({ preventScroll: true }));
  useEffect(() => { if (!active) dialog.current?.close(); }, [active]);
  const close = () => dialog.current?.close();
  const open = () => { setEditing(null); dialog.current?.showModal(); focusTitle(); };
  const edit = (item: PreferenceReviewItem) => { setEditing(item); setChoices([...item.selected]); focusTitle(); };
  const save = () => {
    if (!editing) return;
    close();
    if (choices.length !== editing.selected.length || choices.some(id => !editing.selected.includes(id))) onApply(editing.id, choices);
  };

  if (!items.length && !onRestart) return null;
  return <>
    <button type="button" className="ghost-button" disabled={disabled} aria-haspopup="dialog" onClick={open}>修改偏好</button>
    <dialog ref={dialog} className="preference-editor" aria-labelledby={labelId} onClose={() => setEditing(null)}>
      <div className="preference-editor-head">
        <h2 id={labelId} ref={title} tabIndex={-1}>{editing ? editing.title : "修改偏好"}</h2>
        <button type="button" className="ghost-button preference-editor-close" aria-label="关闭修改偏好" onClick={close}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" /></svg></button>
      </div>
      <div className="preference-editor-body" key={editing?.id ?? "list"}>
        {editing ? <>
          <p className="preference-editor-hint">{editing.options.some(option=>option.group)?"每组都可以多选，不选表示都可以。":"可以多选；全部取消表示都可以。"}</p>
          <RecommendationOptions options={editing.options} selected={choices} onToggle={id=>setChoices(old=>old.includes(id)?old.filter(value=>value!==id):[...old,id])}/>
          <div className="recommendation-actions preference-editor-actions">
            <button type="button" className="save-food" onClick={save}>保存修改</button>
            <button type="button" className="ghost-button" onClick={() => { setEditing(null); focusTitle(); }}>返回题目</button>
          </div>
        </> : <>
          <p className="preference-editor-hint">{items.length ? "点一道题，直接修改答案。" : "可以清空这次选择，重新开始。"}</p>
          <div className="preference-editor-list">{items.map(item => <button type="button" key={item.id} onClick={() => edit(item)}>
            <span><strong>{item.title}</strong><small>{item.selected.length ? item.options.filter(option => item.selected.includes(option.id)).map(option => option.label).join("、") : "都可以"}</small></span>
            <span className="preference-editor-link" aria-hidden="true">修改 <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6"><path d="m6 3 5 5-5 5" /></svg></span>
          </button>)}</div>
        </>}
      </div>
      {!editing && onRestart && <div className="preference-editor-footer">
        <button type="button" className="ghost-button" onClick={() => { close(); onRestart(); }}>重新开始</button>
        <span>清空本次选择，保留收藏</span>
      </div>}
    </dialog>
  </>;
}
