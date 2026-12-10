import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("food attributes stay in the recommendation engine, not in result or selected-food UI", () => {
  const outside = read("app/outside-food-panel.tsx"), canteen = read("app/food-recommendation-panel.tsx");
  assert.doesNotMatch(outside, /food\.badges|selected\.badges|food\.reasons|outside-food-traits|recommendation-reasons/);
  assert.doesNotMatch(canteen, /confirmedReasons|recommendation-reasons/);
  assert.match(read("app/outside-food.ts"), /badges/);
  assert.match(read("app/food-recommendation.ts"), /confirmedReasons/);
});

test("both recommendation lists can return from all results without losing the current questionnaire", () => {
  const outside = read("app/outside-food-panel.tsx"), canteen = read("app/food-recommendation-panel.tsx");
  for (const source of [outside, canteen]) assert.match(source, /收起全部/);
  assert.match(outside, /setShowAll\(false\);page\(0,4\);focus\(\)/);
  assert.match(canteen, /setShowAll\(false\); focusHeading\(\)/);
  assert.match(canteen, /我的收藏 · \{favoriteResults.length\}/);
  assert.match(canteen, /!showFavorites && !campusPool.length/);
  assert.match(canteen, /setPhase\(previousPhase.current\)/);
});

test("desktop navigation has a reserved column and wheel results are its sibling, not below the wheel", () => {
  const css = read("app/globals.css"), page = read("app/page.tsx");
  assert.match(css, /\.guide-navigation-row > nav \{ grid-column: 2; grid-row: 1; \}/);
  assert.match(css, /\.guide-navigation-row > nav, \.campus-filter \{ grid-column: 1; grid-row: auto; \}/);
  assert.match(css, /grid-template-areas: "wheel result"/);
  assert.match(css, /grid-template-areas: "wheel" "result"/);
  assert.match(page, /<\/button>\s*<\/div>\s*<div className="spin-result"/);
  assert.match(page, /choice.remark && <span className="spin-choice-remark"/);
});

test("wheel utilities are opt-in dialogs with keyboard-safe menus and protected unsaved work", () => {
  const page = read("app/page.tsx"), css = read("app/globals.css"), menu = read("app/web-select.tsx");
  for (const action of ["contents", "editor", "owner"]) assert.ok(page.includes(`onClick={() => openWheelPanel("${action}")}`));
  assert.match(page, /<dialog ref=\{dialog\}/);
  assert.match(page, /node.showModal\(\)/);
  assert.match(page, /node.close\(\)/);
  assert.match(page, /returnFocus.focus\(\{ preventScroll: true \}\)/);
  assert.match(page, /\[open, focusKey\]/);
  assert.match(page, /aria-label="关闭窗口" disabled=\{busy\}/);
  assert.match(page, /discardPrompt\("dialog"\)/);
  assert.match(menu, /trigger.current\?\.closest\("dialog"\) \?\? document.body/);
  const reducedMotion = css.slice(css.indexOf("@media (prefers-reduced-motion: reduce) { .bowl-icon"));
  assert.match(reducedMotion, /\.wheel-dialog\[open\], \.wheel-dialog::backdrop[^{}]*\{ animation: none; \}/);
});

test("the ready wheel sizes its disc to remaining viewport space without scroll-locking the page", () => {
  const page = read("app/page.tsx"), css = read("app/wheel-screen.css");
  assert.match(read("app/layout.tsx"), /import "\.\/wheel-screen.css"/);
  assert.match(page, /className=\{notesOpen \? "wheel-screen" : undefined\}/);
  assert.match(page, /data-ready=\{syncState === "ready"\}/);
  assert.match(css, /height: 100dvh/);
  assert.match(css, /grid-template-rows: auto minmax\(0, 1fr\) auto/);
  assert.match(css, /container-type: size/);
  assert.match(css, /100cqh - 72px/);
  assert.match(css, /100cqh - 64px/);
  assert.match(css, /orientation: landscape/);
  assert.match(css, /min-height: 44px/);
  assert.doesNotMatch(css, /(?:body|main|\.wheel-screen)\s*\{[^}]*overflow:\s*hidden/);
  assert.doesNotMatch(page, /<h3>不知道吃什么？<\/h3>/);
});

test("compact wheel keeps date controls and full result text accessible in named dialogs", () => {
  const page = read("app/page.tsx"), css = read("app/wheel-screen.css");
  assert.match(page, /const queryFields = <div className="query-fields">/);
  assert.match(page, /修改开餐时间/);
  assert.match(page, /title="选择开餐时间"/);
  assert.match(page, /onClick=\{\(\) => openWheelPanel\("result"\)\}/);
  assert.match(page, /aria-label=\{`查看\$\{choice.dish\}的完整信息`\}/);
  assert.match(page, /wheelPanel === "result" && choice && <article className="wheel-result-details"/);
  assert.match(page, /choice.remark && <p className="food-remark">\{choice.remark\}<\/p>/);
  assert.match(page, /const titleId = useId\(\)/);
  assert.match(page, /aria-labelledby=\{titleId\}/);
  assert.match(css, /-webkit-line-clamp: 2/);
  assert.match(css, /\.wheel-result-details \.food-remark \{[^}]*white-space: pre-wrap/);
});
