"use client";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import WebSelect from "./web-select";
import { dishAvailabilityLabel, dishPlaceLabel } from "./dish-search";
import { findDiningPlace, type DiningCampus, type SearchableOutlet } from "./dining-geo";
import { filterCandidates, foodIdentity, menuProfile, nextQuestion, QUESTIONS, recommend, restoreHistory, scopeCandidates, type Answer, type Candidate, type FoodHistory, type PreferenceCatalog, type RecommendationDish } from "./food-recommendation";
import { loadPreferenceCatalog } from "./progressive-catalog";
import PreferenceEditor from "./preference-editor";
import { revisePreferences } from "./preference-editing";

const HISTORY_KEY = "pku-food-recommendation-history-v1";
const subscribeHistory = (notify: () => void) => {
  window.addEventListener("storage", notify);
  return () => window.removeEventListener("storage", notify);
};
const readHistory = () => {
  try { return localStorage.getItem(HISTORY_KEY) || ""; } catch { return ""; }
};
const serverHistory = () => "";
type Props = { active: boolean; dishes: RecommendationDish[]; campus: DiningCampus | "all"; loading: boolean; error: boolean; onRetry: () => void; onMap: (dish: SearchableOutlet) => void; onAllCampuses: () => void };

export default function FoodRecommendationPanel({ active, dishes, campus, loading, error, onRetry, onMap, onAllCampuses }: Props) {
  const [traits, setTraits] = useState<PreferenceCatalog | null>(null);
  const [traitsError, setTraitsError] = useState(false);
  const [retry, setRetry] = useState(0);
  const traitsRequest = useRef<{ controller: AbortController; attempt: number } | null>(null);
  const [phase, setPhase] = useState<"scope" | "quiz" | "results">("scope");
  const [hall, setHall] = useState("");
  const [floor, setFloor] = useState("");
  const [windowName, setWindowName] = useState("");
  const [onlyOpen, setOnlyOpen] = useState(false);
  const [answers, setAnswers] = useState<Answer[]>([]);
  const [draft, setDraft] = useState<string[]>([]);
  const [draftQuestion, setDraftQuestion] = useState("");
  const [historyOverride, setHistoryOverride] = useState<FoodHistory | null>(null);
  const storedHistory = useSyncExternalStore(subscribeHistory, readHistory, serverHistory);
  const [resultIds, setResultIds] = useState<string[]>([]);
  const [resultOffset, setResultOffset] = useState(0);
  const [showAll, setShowAll] = useState(false);
  const [showFavorites, setShowFavorites] = useState(false);
  const previousPhase = useRef<"scope" | "quiz" | "results">("scope");
  const [visibleCount, setVisibleCount] = useState(24);
  const [selectedDish, setSelectedDish] = useState("");
  const [message, setMessage] = useState("");
  const heading = useRef<HTMLHeadingElement>(null);
  const oldCampus = useRef(campus);
  const all = useMemo<Candidate[]>(() => dishes.map(dish => ({ dish, profile: menuProfile(dish, traits?.byId[dish.id]) })), [dishes, traits]);
  const history = useMemo(() => {
    if (historyOverride) return historyOverride;
    return restoreHistory(storedHistory, all, !loading && !error && all.length > 0);
  }, [historyOverride, loading, error, all, storedHistory]);
  const campusPool = useMemo(() => all.filter(c => campus === "all" || c.dish.campus === campus), [all, campus]);
  const halls = useMemo(() => [...new Set(campusPool.map(c => c.dish.hall))], [campusPool]);
  const floors = useMemo(() => [...new Set(campusPool.filter(c => c.dish.hall === hall).map(c => c.dish.floor).filter((v): v is string => !!v))].sort((a, b) => {
    const level = (value: string) => value.includes("地下") || /^B/i.test(value) ? -1 : Math.max(0, "一二三四五六七八九".indexOf(value[0])) + 1;
    return level(a) - level(b) || a.localeCompare(b, "zh-CN");
  }), [campusPool, hall]);
  const windows = useMemo(() => [...new Set(campusPool.filter(c => c.dish.hall === hall && (!floor || c.dish.floor === floor)).map(c => c.dish.window).filter((v): v is string => !!v))], [campusPool, hall, floor]);
  const scoped = useMemo(() => scopeCandidates(campusPool, { campus, hall, floor, window: windowName, onlyOpen }), [campusPool, campus, hall, floor, windowName, onlyOpen]);
  const filtered = useMemo(() => filterCandidates(scoped, answers), [scoped, answers]);
  const question = useMemo(() => nextQuestion(filtered, answers), [filtered, answers]);
  const selectedChoices = draftQuestion === question?.id ? draft : [];
  const candidateCount = new Set(filtered.map(c => foodIdentity(c.dish))).size;
  const scopeLabel = [campus === "all" ? "全部校区" : campus, hall, floor, windowName].filter(Boolean).join(" · ");

  useEffect(() => {
    if (!active || traits) return;
    if (traitsRequest.current && !traitsRequest.current.controller.signal.aborted && traitsRequest.current.attempt === retry) return;
    traitsRequest.current?.controller.abort();
    const controller = new AbortController();
    traitsRequest.current = { controller, attempt: retry };
    setTraitsError(false);
    loadPreferenceCatalog<PreferenceCatalog>(controller.signal).then(data => {
      if (data.schemaVersion !== 1 || !data.byId) throw new Error("invalid preferences");
      if (!controller.signal.aborted) setTraits(data);
    }).catch(() => { if (!controller.signal.aborted) setTraitsError(true); });
  }, [active, traits, retry]);
  useEffect(() => () => traitsRequest.current?.controller.abort(), []);
  useEffect(() => {
    if (oldCampus.current === campus) return;
    oldCampus.current = campus;
    setHall(""); setFloor(""); setWindowName(""); setAnswers([]); setDraft([]); setPhase("scope"); setSelectedDish(""); setShowFavorites(false);
  }, [campus]);

  const focusHeading = () => requestAnimationFrame(() => heading.current?.focus({ preventScroll: true }));
  const saveHistory = (next: FoodHistory) => {
    setHistoryOverride(next);
    try { localStorage.setItem(HISTORY_KEY, JSON.stringify(next)); } catch { setMessage("这次选择已记住；关闭页面后可能不会保留。"); }
  };
  const showResults = (nextAnswers = answers) => {
    setShowFavorites(false);
    setAnswers(nextAnswers);
    setResultIds(recommend(scoped, nextAnswers, history, all).map(c => c.dish.id));
    setResultOffset(0); setShowAll(false); setVisibleCount(24); setSelectedDish(""); setPhase("results"); setDraft([]); focusHeading();
  };
  const start = () => {
    setAnswers([]); setDraft([]); setSelectedDish("");
    if (nextQuestion(scoped, [])) { setPhase("quiz"); focusHeading(); } else showResults([]);
  };
  const advance = (skip = false) => {
    if (!question) { showResults(); return; }
    const nextAnswers = [...answers, { question: question.id, choices: skip ? [] : selectedChoices }];
    setAnswers(nextAnswers); setDraft([]);
    if (!nextQuestion(filterCandidates(scoped, nextAnswers), nextAnswers)) showResults(nextAnswers);
    else focusHeading();
  };
  const back = () => {
    if (showFavorites) { setShowFavorites(false); setPhase(previousPhase.current); setSelectedDish(""); focusHeading(); return; }
    if (!answers.length) { setPhase("scope"); setDraft([]); }
    else { setDraftQuestion(answers.at(-1)!.question); setDraft(answers.at(-1)!.choices); setAnswers(answers.slice(0,-1)); setPhase("quiz"); }
    setSelectedDish(""); focusHeading();
  };
  const reviewItems = answers.flatMap(answer => { const q = QUESTIONS.find(q => q.id === answer.question); return q ? [{id:q.id, title:q.title, selected:answer.choices, options:q.options.map(option => ({...option,description:option.detail}))}] : []; });
  const revise = (questionId: string, choices: string[]) => {
    const pending = question && selectedChoices.length ? [{id:question.id,choices:selectedChoices}] : [];
    const revised = revisePreferences([...answers.map(answer => ({id:answer.question,choices:answer.choices})),...pending], questionId, choices, QUESTIONS);
    const next = revised.filter(answer => answers.some(old => old.question === answer.id)).map(answer => ({question:answer.id,choices:answer.choices}));
    const upcoming = nextQuestion(filterCandidates(scoped,next),next);
    const nextDraft = pending.length ? revised.find(answer => answer.id === upcoming?.id && answer.id === pending[0].id) : undefined;
    setDraft([]); setDraftQuestion(""); setSelectedDish(""); setShowFavorites(false);
    if (phase === "results" || !upcoming) showResults(next);
    else { setAnswers(next); setDraftQuestion(nextDraft?.id ?? ""); setDraft(nextDraft?.choices.filter(id => upcoming.options.some(option => option.id === id)) ?? []); setPhase("quiz"); focusHeading(); }
    setMessage(next.length < answers.length ? "偏好已更新，相关的后续选择已重置。" : "偏好已更新。");
  };
  const currentResults = resultIds.flatMap(id => { const candidate = filtered.find(c => c.dish.id === id); return candidate ? [candidate] : []; });
  const favoriteResults = [...history.favorites].reverse().flatMap(id => { const candidate = all.find(c => c.dish.id === id); return candidate ? [candidate] : []; });
  const resultSlice = showFavorites ? favoriteResults.slice(0, visibleCount) : showAll ? currentResults.slice(0, visibleCount) : currentResults.slice(resultOffset, resultOffset + 4);
  const chosen = all.find(c => c.dish.id === selectedDish);
  const ready = !loading && !error && !!traits;
  const loadingFeedback = <p className="recommendation-feedback" role="status">{error || traitsError ? <>菜单暂时没有加载成功。<button type="button" className="ghost-button" onClick={() => { onRetry(); setRetry(n => n+1); }}>重新加载</button></> : campusPool.length ? "菜单继续加载中，可以先选地方。" : "正在准备菜单……"}</p>;

  return <section className="food-recommendation" hidden={!active} aria-label="帮我选吃什么">
    <div className="recommendation-heading"><div><h2 ref={heading} tabIndex={-1}>{chosen ? `就吃${chosen.dish.name}` : showFavorites ? "我的收藏" : phase === "scope" ? "今天想在哪吃？" : phase === "quiz" && question ? question.title : "这些合不合胃口？"}</h2>{!showFavorites && <p>{phase === "scope" ? "先选地方，再选口味。也可以不限定食堂。" : scopeLabel}</p>}</div><div className="outside-food-tools">
      {phase !== "scope" && <PreferenceEditor active={active} items={reviewItems} disabled={!ready} onApply={revise} />}
      {!showFavorites && favoriteResults.length > 0 && <button className="ghost-button" type="button" onClick={() => { previousPhase.current = phase; setShowFavorites(true); setPhase("results"); setSelectedDish(""); setVisibleCount(24); focusHeading(); }}>我的收藏 · {favoriteResults.length}</button>}
      {phase !== "scope" && !showFavorites && <button className="ghost-button" type="button" onClick={() => { setPhase("scope"); setSelectedDish(""); focusHeading(); }}>换个地方</button>}
    </div></div>
    {!ready && (phase !== "scope" || !campusPool.length) && loadingFeedback}
    {ready && !showFavorites && !campusPool.length ? <div className="empty-state"><p>这个校区还没有菜品菜单。</p><button className="ghost-button" onClick={onAllCampuses}>看看其他校区</button></div> : (ready || (phase === "scope" && campusPool.length > 0)) && <>
      {phase === "scope" && <div className="recommendation-scope motion-enter">
        <label>食堂楼栋<WebSelect label="推荐食堂楼栋" value={hall} options={[{ value: "", label: "所有食堂" }, ...halls.map(value => ({ value, label: value }))]} onChange={value => { setHall(value); setFloor(""); setWindowName(""); }} /></label>
        {hall && floors.length > 0 && <label>楼层<WebSelect label="推荐楼层" value={floor} options={[{value:"",label:"整栋楼"}, ...floors.map(value => ({ value, label: value }))]} onChange={value => { setFloor(value); setWindowName(""); }} /></label>}
        {hall && windows.length > 1 && <label>窗口<WebSelect label="推荐窗口" value={windowName} options={[{value:"",label:"所有窗口"}, ...windows.map(value => ({ value, label: value }))]} onChange={setWindowName} /></label>}
        <label className="recommendation-open"><input type="checkbox" checked={onlyOpen} onChange={e => setOnlyOpen(e.currentTarget.checked)} />只选正在开餐的地点</label>
        <div className="recommendation-actions"><button type="button" className="save-food" disabled={!ready || !scoped.length} onClick={start}>开始选口味</button><button type="button" className="ghost-button" disabled={!ready || !scoped.length} onClick={() => showResults([])}>直接给我推荐</button></div>
        {!ready && loadingFeedback}
        {ready && !scoped.length && <p role="status">当前范围没有正在开餐的菜品地点。可以取消开餐限制，或换个地方。</p>}
      </div>}
      {phase === "quiz" && <div className="recommendation-question motion-enter" key={question?.id ?? "done"}>
        {question ? <><div className="recommendation-progress"><span>可以多选，再点一次取消</span></div><div className="recommendation-options">{question.options.map(o => <button key={o.id} type="button" aria-pressed={selectedChoices.includes(o.id)} onClick={() => { setDraftQuestion(question.id); setDraft(selectedChoices.includes(o.id) ? selectedChoices.filter(id => id !== o.id) : [...selectedChoices,o.id]); }}><span className="recommendation-option-check" aria-hidden="true"><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m3 8 3 3 7-7"/></svg></span><strong>{o.label}</strong><small>{o.detail}</small></button>)}</div><div className="recommendation-actions"><button className="ghost-button" type="button" onClick={back}>上一步</button><button className="save-food" type="button" onClick={() => advance()}>{selectedChoices.length ? "下一步" : "都可以，下一步"}</button><button className="ghost-button" type="button" onClick={() => showResults([...answers, {question:question.id,choices:selectedChoices}])}>现在看推荐</button></div></> : <div className="recommendation-actions"><button className="save-food" type="button" onClick={() => showResults()}>查看推荐</button><button className="ghost-button" onClick={back}>返回改选</button></div>}
      </div>}
      {phase === "results" && <div className="recommendation-results motion-enter">
        {chosen ? <div className="recommendation-chosen"><p>{dishPlaceLabel(chosen.dish)}</p>{dishAvailabilityLabel(chosen.dish.availability) && <p>{dishAvailabilityLabel(chosen.dish.availability)}</p>}<div className="recommendation-actions">{findDiningPlace(chosen.dish) && <button className="save-food" type="button" onClick={() => onMap(chosen.dish)}>看看怎么走</button>}<button className="ghost-button" type="button" onClick={() => setSelectedDish("")}>再看看其他菜</button></div></div> : <>
          <p className="recommendation-count">{showFavorites ? favoriteResults.length ? `${favoriteResults.length} 道喜欢的菜` : "点一下菜名旁的心形，就能收藏。" : currentResults.length ? `${candidateCount} 种可选${showAll ? "" : "，先看看这几道"}` : "没有符合这些选择的菜，可以返回改一项。"}</p>
          <div className="recommendation-dishes">{resultSlice.map(c => {
            const status = dishAvailabilityLabel(c.dish.availability);
            const liked = history.favorites.some(id => { const item = all.find(x => x.dish.id === id); return item && foodIdentity(item.dish) === foodIdentity(c.dish); });
            return <article key={c.dish.id} className="recommendation-dish" data-recommended-dish={c.dish.id}>
              <div className="recommendation-dish-heading"><h3>{c.dish.name}</h3><button className="recommendation-favorite" type="button" aria-pressed={liked} aria-label={`${liked ? "取消收藏" : "收藏"}${c.dish.name}`} onClick={() => { const favorites = history.favorites.filter(id => { const item = all.find(x => x.dish.id === id); return !item || foodIdentity(item.dish) !== foodIdentity(c.dish); }); if (!liked) favorites.push(c.dish.id); saveHistory({...history, favorites}); }}><svg viewBox="0 0 24 24" fill={liked ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><path d="M12 20s-8-4.8-8-10.5A4.5 4.5 0 0 1 12 6a4.5 4.5 0 0 1 8 3.5C20 15.2 12 20 12 20Z" /></svg></button></div>
              <button className="dish-place-link" type="button" disabled={!findDiningPlace(c.dish)} onClick={() => onMap(c.dish)} aria-label={`在地图上查看${dishPlaceLabel(c.dish)}`}>{dishPlaceLabel(c.dish)}</button>
              <p className="dish-campus">{c.dish.campus}</p>{(c.dish.meals.length > 0 || status) && <div className="dish-meta">{c.dish.meals.length > 0 && <span>{c.dish.meals.join("、")}</span>}{status && <span className={`dish-status${c.dish.availability?.state === "open" ? " is-open" : ""}`}>{status}</span>}</div>}
              <button className="recommendation-choose" type="button" onClick={() => { saveHistory({...history, chosen:[...history.chosen.filter(id => id !== c.dish.id),c.dish.id].slice(-300)}); setSelectedDish(c.dish.id); focusHeading(); }}>就吃这个</button>
            </article>;
          })}</div>
          <div className="recommendation-actions"><button className="ghost-button" type="button" onClick={back}>{showFavorites ? "返回选择" : "返回改选"}</button>{!showFavorites && question && <button className="save-food" type="button" onClick={() => { setPhase("quiz"); setDraft([]); setShowAll(false); focusHeading(); }}>继续缩小范围</button>}{!showFavorites && currentResults.length > 4 && !showAll && <><button className="ghost-button" type="button" onClick={() => setResultOffset(offset => offset+4 >= currentResults.length ? 0 : offset+4)}>换一组</button><button className="ghost-button" type="button" onClick={() => { setVisibleCount(24); setShowAll(true); }}>查看全部 {currentResults.length} 种</button></>}{!showFavorites && showAll && <button className="ghost-button" type="button" onClick={() => { setShowAll(false); focusHeading(); }}>收起全部</button>}{((showFavorites && favoriteResults.length > visibleCount) || (!showFavorites && showAll && currentResults.length > visibleCount)) && <button className="ghost-button" type="button" onClick={() => setVisibleCount(n => n+24)}>再看一些</button>}</div>
        </>}
      </div>}
      {message && <p role="status" className="feedback">{message}</p>}
    </>}
  </section>;
}
