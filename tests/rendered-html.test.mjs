import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import test from "node:test";
import { runInNewContext } from "node:vm";
import ts from "typescript";

async function render() {
  const workerUrl = new URL("../dist/server/index.js", import.meta.url);
  workerUrl.searchParams.set("test", `${process.pid}-${Date.now()}`);
  const { default: handler } = await import(workerUrl.href);

  return handler(
    new Request("http://localhost/", {
      headers: { accept: "text/html" },
    }),
  );
}

test("server-renders the dining hall guide and shared-wheel entry", async () => {
  const response = await render();
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /^text\/html\b/i);

  const html = await response.text();
  assert.match(html, /<title>饭桶北大<\/title>/i);
  assert.match(html, /<h1[^>]*aria-label="饭桶北大"/);
  assert.doesNotMatch(html, /<title>食堂开餐查询<\/title>|<h1>此刻，去哪儿吃？<\/h1>/);
  assert.doesNotMatch(html, /查询各校区食堂与餐车的开餐时间/);
  assert.match(html, /查食堂/);
  assert.match(html, /校外游客可进/);
  assert.doesNotMatch(html, /查询校外/);
  assert.match(html, />转盘</);
  assert.match(html, /学院路校区/);
  assert.match(html, /昌平 200 号校区/);
  assert.match(html, /北京大学医学部/);
  assert.match(html, /跃进厅/);
  assert.match(html, /禾园食堂/);
  assert.match(html, /点菜大厅及 12 间包间/);
  assert.doesNotMatch(html, /零点餐厅及 12 间雅间/);
  assert.match(html, /护理楼餐车/);
  assert.doesNotMatch(html, /class="notice"|馨园食堂和昌平 200 号食堂均不对校外游客开放/);
  assert.doesNotMatch(html, /class="summary"|class="selected-date"|class="cart-info"/);
  assert.doesNotMatch(html, /寒假夜宵|寒假期间不停伙|查看 2026 年寒假安排/);
  assert.match(html, /aria-label="用餐视图"/);
  assert.match(html, /id="food-notes"/);
  assert.match(html, /输入同步码查看对应转盘/);
  assert.doesNotMatch(html, /同步码负责找到转盘/);
  assert.match(html, /Lynn 丨 w\.n\.j@stu\.pku\.edu\.cn/);
  assert.doesNotMatch(html, /已纳入学院路校区医学部食堂/);
  assert.doesNotMatch(html, /笔记仅保存在当前设备的浏览器中/);
  assert.doesNotMatch(html, /暑期|暑假|暑期停餐/);
});

test("Node build scripts and styles are present for the /dining/ asset rewrite", async () => {
  const html = await (await render()).text();
  const assets = [...new Set([...html.matchAll(/(?:src|href)="(\/_next\/static\/[^"?#]+)"/g)].map(match => match[1]))];
  assert.ok(assets.some(asset => asset.endsWith(".js")));
  assert.ok(assets.some(asset => asset.endsWith(".css")));
  for (const asset of assets) {
    assert.ok((await readFile(new URL(`../dist/client${asset}`, import.meta.url))).length > 0, asset);
    const deployed = asset.replace("/_next/", "/dining/_next/");
    assert.equal(new URL(deployed, "https://example.test/dining/").pathname, `/dining${asset}`);
    assert.doesNotMatch(deployed, /\/dining\/dining\//);
  }
});

test("uses the same 饭桶北大 brand in the app, offline page and project introduction", async () => {
  const [layout, page, offline, readme] = await Promise.all([
    readFile(new URL("../app/layout.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../食堂开餐查询.html", import.meta.url), "utf8"),
    readFile(new URL("../README.md", import.meta.url), "utf8"),
  ]);
  const brand = "饭桶北大";
  assert.equal(layout.match(/title:\s*"([^"]+)"/)?.[1], brand);
  assert.ok(layout.match(/description:\s*"([^"]+)"/)?.[1].includes(brand), "the search description uses the public brand");
  assert.equal(page.match(/<h1[^>]*aria-label="([^"]+)"/)?.[1], brand);
  assert.equal(offline.match(/<title>([^<]+)<\/title>/)?.[1], brand);
  assert.equal(offline.match(/<h1>([^<]+)<\/h1>/)?.[1], brand);
  assert.equal(readme.split(/\r?\n/, 1)[0], `# ${brand}`);
});

test("uses the approved spoon wordmark and a compact spoon tab icon with subpath-compatible assets", async () => {
  const html = await (await render()).text();
  const assetPath = "/assets/fantong-beida-wordmark.png";
  assert.match(html, /<svg[^>]+class="brand-logo"[^>]+viewBox="300 215 1640 365"[^>]+aria-hidden="true"/);
  assert.match(html, /<image[^>]+href="\/assets\/fantong-beida-wordmark\.png"[^>]+width="2172"[^>]+height="724"/);
  assert.doesNotMatch(html, /dining-logo-swallow|燕子衔筷|校园用餐指南/);
  const iconLinks = html.match(/<link\b[^>]+rel="(?:icon|shortcut icon)"[^>]*>/g) ?? [];
  assert.equal(iconLinks.length, 2);
  for (const icon of iconLinks) assert.ok(icon.includes('href="/favicon.svg"'));
  const favicon = await readFile(new URL("../public/favicon.svg", import.meta.url), "utf8");
  assert.match(favicon, /viewBox="0 0 64 64"/);
  assert.doesNotMatch(favicon, /<image|href=/, "the small icon is self-contained");
  const [original, built] = await Promise.all([
    readFile(new URL(`../public${assetPath}`, import.meta.url)),
    readFile(new URL(`../dist/client${assetPath}`, import.meta.url)),
  ]);
  assert.equal(original.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
  assert.equal(original[25], 6, "preserves the approved PNG's RGBA transparency");
  assert.deepEqual(built, original, "ships the approved image without redrawing it");
});

test("renders three exclusive navigation tabs and keeps visitors as a dining filter", async () => {
  const response = await render();
  const html = await response.text();
  const navigation = html.match(/<div class="view-switcher"[\s\S]*?<\/nav>/)?.[0] ?? "";
  assert.equal((navigation.match(/role="tab"/g) ?? []).length, 3);
  assert.equal((navigation.match(/aria-selected="true"/g) ?? []).length, 1);
  assert.match(navigation, /id="view-tab-all"[^>]+aria-selected="true"/);
  assert.match(navigation, /class="view-icon"/);
  assert.match(html, /id="view-panel"[^>]+aria-labelledby="view-tab-all"/);
  const page = await readFile(new URL("../app/page.tsx", import.meta.url), "utf8");
  assert.match(page, /const activeView: GuideView = recommendOpen \? "recommend" : notesOpen \? "wheel" : "all"/);
  assert.match(page, /setNotesOpen\(view === "wheel"\)/);
  assert.match(page, /aria-pressed=\{visitorMode\} onClick=\{toggleVisitorMode\}/);
  assert.match(html, /aria-pressed="false"[^>]*>校外游客可进</);
  assert.match(page, /onClick=\{\(\) => selectView\(view.id\)\}/);
  assert.doesNotMatch(page, /quick-actions|feature-button|返回全部食堂查询|一键查询校外游客食堂/);
});

test("renders expandable dining groups with line-art bowls and reduced-motion support", async () => {
  const html = await (await render()).text();
  const app = await loadDiningLogic();
  const states = app.outlets.map((outlet) => app.evaluate(outlet, app.INITIAL_QUERY_DATE, app.INITIAL_QUERY_TIME, 1).state);
  const expectedGroups = [
    ["open", states.includes("open")],
    ["later", states.includes("later")],
    ["unavailable", states.some((state) => !["open", "later"].includes(state))],
  ];
  for (const kind of ["open", "later", "unavailable"]) {
    if (!expectedGroups.find(([group]) => group === kind)[1]) {
      assert.ok(!html.includes(`id="result-toggle-${kind}"`), `omits the empty ${kind} group`);
      continue;
    }
    // Unavailable halls start collapsed so the first screen shows only places you can go to.
    assert.match(html, new RegExp(`id="result-toggle-${kind}"[^>]+aria-expanded="${kind !== "unavailable"}"[^>]+aria-controls="result-content-${kind}"`));
    assert.match(html, new RegExp(`class="result-content motion-enter" id="result-content-${kind}"`));
  }
  assert.equal((html.match(/class="bowl-icon is-full"/g) ?? []).length, expectedGroups.filter(([kind, shown]) => shown && kind !== "unavailable").length);
  assert.match(html, /class="bowl-icon is-full"[^>]+fill="none"[^>]+aria-hidden="true"/);
  assert.match(html, /class="bowl-front-rim"/);
  const [page, css] = await Promise.all([
    readFile(new URL("../app/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/globals.css", import.meta.url), "utf8"),
  ]);
  assert.match(page, /setExpanded\(\(value\) => !value\)/);
  assert.match(page, /hidden=\{!expanded\}/);
  for (const kind of ["open", "later", "unavailable"]) assert.ok(page.includes(`groups.${kind}.length > 0 && <ResultSection`), `does not render empty ${kind} groups`);
  assert.match(css, /\.bowl-icon\.is-empty \.bowl-rice, \.bowl-icon\.is-empty \.bowl-steam \{ display: none; \}/);
  assert.match(css, /\.bowl-icon\.is-full \.bowl-back-rim \{ display: none; \}/);
  assert.match(css, /@keyframes bowl-steam/);
  assert.match(css, /prefers-reduced-motion: reduce[^\n]+bowl-steam path \{ animation: none; \}/);
});

test("keeps the wheel first and moves contents, editing and owner controls into an explicit dialog", async () => {
  const [page, css] = await Promise.all([
    readFile(new URL("../app/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/globals.css", import.meta.url), "utf8"),
  ]);
  const panel = page.slice(page.indexOf('return <section id="food-notes"'));
  const positions = ['className="wheel-card"', 'className="spin-result"', '<WheelDialog', 'id="food-notes-list"', 'className="notes-form"', 'className={`owner-access'].map((marker) => panel.indexOf(marker));
  assert.ok(positions.every((position) => position >= 0));
  assert.deepEqual(positions, [...positions].sort((a, b) => a - b));
  assert.match(css, /\.notes-layout[^\n]+grid-template-areas: "wheel result"/);
  assert.match(css, /\.notes-layout[^\n]+grid-template-areas: "wheel" "result"/);
  assert.doesNotMatch(css, /grid-template-areas: "editor wheel"|grid-template-areas: "wheel" "editor"/);
  assert.match(page, /\[wheelPanel, setWheelPanel\] = useState<"contents" \| "editor" \| "owner" \| "result" \| null>\(null\)/);
  assert.match(page, /wheelPanel === "contents" && <div id="food-notes-list"/);
  assert.match(page, /wheelPanel === "editor" && wheel\?\.canEdit/);
  assert.match(page, /node\.showModal\(\)/);
  assert.match(page, /onCancel=\{\(event\) => \{ event.preventDefault\(\)/);
  assert.match(css, /clamp\(34px, 3\.5vw, 44px\)/);
  assert.match(css, /clamp\(26px, 7vw, 30px\)/);
  assert.match(css, /\.brand-logo[^\n]+width: 244px; height: auto/);
  assert.match(css, /\.notes-form[^\n]+grid-template-columns: minmax\(0,1fr\) minmax\(0,1fr\)/);
  assert.doesNotMatch(css, /\.notes-form \{ grid-template-columns: minmax\(0,1fr\);/);
  assert.match(page, /scrollToElement\(notesFormRef\.current, "center"\)/);
});

test("keeps separate wheels and owner access on the protected server database", async () => {
  const [page, offline, gateway, service, installer] = await Promise.all([
    readFile(new URL("../app/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../食堂开餐查询.html", import.meta.url), "utf8"),
    readFile(new URL("../server/gateway.mjs", import.meta.url), "utf8"),
    readFile(new URL("../deploy/info-hub.service", import.meta.url), "utf8"),
    readFile(new URL("../deploy/install-sync-service.sh", import.meta.url), "utf8"),
  ]);

  assert.match(page, /X-Sync-Code/);
  assert.match(page, /encodeURIComponent/);
  assert.match(page, /X-Owner-Code/);
  assert.match(page, /\/api\/food-notes/);
  assert.match(page, /\/api\/food-wheels/);
  assert.doesNotMatch(page, /setItem\(FOOD_NOTES_KEY/);
  assert.match(page, /visitorRule: "dinner-weekend"/);
  assert.match(page, /outlet\.visitor && outlet\.visitorPrimary !== false/);
  assert.match(page, /campus: "学院路校区"/);
  assert.match(page, /campus: "昌平 200 号校区"/);
  assert.doesNotMatch(page, /campus: "昌平校区"/);
  assert.match(page, /outlet: "三层教师餐厅"[^\n]+visitor: true/);
  assert.match(page, /outlet: "三层中餐厅"[^\n]+visitor: true/);
  assert.match(page, /昌平校区 200 号食堂"[^\n]+07:00[^\n]+08:30[^\n]+11:00[^\n]+12:30[^\n]+17:00[^\n]+18:30/);
  assert.doesNotMatch(page, /昌平校区 200 号食堂"[^\n]+uncertain: true/);
  assert.match(page, /勺园中餐厅"[^\n]+11:00[^\n]+14:00[^\n]+17:00[^\n]+21:00/);
  assert.doesNotMatch(page, /勺园中餐厅"[^\n]+uncertain: true/);
  assert.match(page, /hall: "跃进厅", outlet: "一层学生食堂"/);
  assert.match(page, /快乐食间餐厅现已升级为禾园食堂/);
  assert.match(page, /勺园中餐厅"[^\n]+visitorNote: "游客开放：早餐、午餐及晚餐"/);
  assert.doesNotMatch(page, /62757343|62757344|查看勺园官方介绍|查看 2024 年时间参考/);
  assert.doesNotMatch(page, /原开餐表|原快乐食间餐厅|较新的校内生活指南|按现名标为/);
  assert.match(page, /function availabilityForNote/);
  assert.match(page, /Math\.floor\(Math\.random\(\) \* notes\.length\)/);
  assert.match(page, /const WHEEL_START_ANGLE = -90/);
  assert.match(page, /segmentCenter = WHEEL_START_ANGLE \+ \(selectedIndex \+ 0\.5\) \* step/);
  assert.match(page, /wheelLandingRotation\(current, notes\.length, index\)/);
  assert.match(page, /const formData = new FormData\(form\)/);
  assert.match(page, /const continueCreate =/);
  assert.match(page, /createStep === "details"/);
  assert.match(page, /下一步：设置访问码/);
  assert.doesNotMatch(page, /这一步只显示普通文本框，可以直接使用中文输入法/);
  assert.match(page, /function releasePasswordFocus/);
  assert.match(page, /activeElement\.type === "password"/);
  assert.match(page, /const updateGuestEditing =/);
  assert.match(page, /const allowGuestEdits = event\.currentTarget\.checked/);
  assert.doesNotMatch(page, /setWheel\(\(current\) =>[^\n]+event\.currentTarget\.checked/);
  assert.match(page, /转盘名称<input name="wheelTitle" type="text"[^\n]+defaultValue=/);
  assert.match(page, /owner-settings[\s\S]{0,500}转盘名称<input name="wheelTitle" type="text"[^\n]+defaultValue=\{wheel\.title\}[^\n]+onPointerDown=\{releasePasswordFocus\}/);
  assert.doesNotMatch(page, /defaultValue=\{wheel\.title\}[^\n]+autoFocus/, "opening an owner wheel must not jump past its display to the settings");
  assert.doesNotMatch(page, /转盘名称<input name="wheelTitle"[^\n]+(?:lang=|inputMode=)/);
  assert.match(page, /菜名<input type="text" aria-label="菜名"/);
  assert.doesNotMatch(page, /菜名<input[^\n]+(?:lang=|inputMode=)/);
  assert.match(page, /同步码至少需要 8 个字符，目前是/);
  assert.match(page, /主人码至少需要 8 个字符，目前是/);
  assert.match(page, /转一下，从全部菜品中选这一餐。/);
  assert.match(page, /choice\.remark && <span className="spin-choice-remark">备注：\{choice\.remark\}<\/span>/);
  assert.match(page, /当前没有编辑权限，输入主人码后即可添加菜品。/);
  assert.match(page, /访客可编辑菜品；修改名称和权限需进入主人模式。/);
  assert.doesNotMatch(page, /点一下转盘，让它替你决定|当前显示游客食堂与开放状态|已保存到服务器，其他电脑刷新后也能看到/);
  assert.doesNotMatch(page, /暑期|暑假|close: \[|reopen: \[|state: "stopped"|cart-warning/);
  assert.match(page, /saturdayPeriods: \[\]/);
  assert.match(page, /SNzQW7Lg7h-Hp3xJ3unh4Q/);
  assert.doesNotMatch(page, /2026-01-12|2026-03-01|寒假夜宵|寒假期间不停伙|9 月 10 日试营业|9 月 14 日正式开业|9 月 10 日早餐起/);
  assert.doesNotMatch(offline, /2026-01-12|2026-03-01|寒假夜宵|寒假期间不停伙|9 月 10 日试营业|9 月 14 日正式开业|9 月 10 日早餐起/);
  assert.match(offline, /foodHallGroups=/);
  assert.match(offline, /campus:'昌平 200 号校区',halls:\['昌平校区 200 号食堂'\]/);
  assert.match(offline, /"跃进厅\|三层教师餐厅":\{visitor:true/);
  assert.match(offline, /"跃进厅\|三层中餐厅":\{visitor:true/);
  assert.match(offline, /餐饮中心公布的常规开餐时间/);
  assert.match(offline, /\["勺园中餐厅","",\[P\("07:00","09:00","早餐"\),P\("11:00","14:00","午餐"\),P\("17:00","21:00","晚餐"\)\]/);
  assert.match(offline, /"勺园中餐厅\|":\{visitor:true,visitorRule:"all",visitorNote:"游客开放：早餐、午餐及晚餐"\}/);
  assert.doesNotMatch(offline, /62757343|62757344|查看勺园官方介绍|查看 2024 年时间参考/);
  assert.match(offline, /学院路校区的学生食堂位于跃进厅一楼/);
  assert.match(offline, /快乐食间餐厅现已升级为禾园食堂/);
  assert.doesNotMatch(offline, /原开餐表|原快乐食间餐厅|较新的校内生活指南|按现名标为/);
  assert.match(offline, /Lynn 丨 w\.n\.j@stu\.pku\.edu\.cn/);
  assert.match(offline, /function availabilityForFoodNote/);
  assert.match(offline, /Math\.floor\(Math\.random\(\)\*foodNotesData\.length\)/);
  assert.match(offline, /WHEEL_START_ANGLE=-90/);
  assert.match(offline, /segmentCenter=WHEEL_START_ANGLE\+\(selectedIndex\+\.5\)\*step/);
  assert.match(offline, /wheelLandingRotation\(wheelRotation,foodNotesData\.length,index\)/);
  assert.match(offline, /全部笔记都会参与随机/);
  assert.match(offline, /food-availability availability-/);
  assert.doesNotMatch(offline, /独立离线版|已纳入学院路校区医学部食堂/);
  assert.doesNotMatch(offline, /暑期|暑假|close:x\[3\]|reopen:x\[4\]|state:'stopped'|6 月 19 日停伙/);

  assert.match(gateway, /from "node:sqlite"/);
  assert.match(gateway, /timingSafeEqual/);
  assert.match(gateway, /createHmac/);
  assert.match(gateway, /scryptSync/);
  assert.match(gateway, /CREATE TABLE IF NOT EXISTS food_wheels/);
  assert.match(gateway, /CREATE TABLE IF NOT EXISTS food_notes/);
  assert.match(gateway, /allow_guest_edits/);
  assert.match(gateway, /"127\.0\.0\.1"/);

  assert.match(service, /User=infohub/);
  assert.match(service, /INFO_HUB_DATA_DIR=\/var\/lib\/info-hub/);
  assert.match(installer, /chmod 0600 "\$sync_code_file"/);
  assert.match(installer, /可直接在网页中创建转盘/);
});

async function loadDiningModules() {
  const sources = new Map(await Promise.all(["page", "dining-geo", "dining-map", "web-select", "dish-search", "food-recommendation", "recommendation-diversity", "recommendation-options", "food-recommendation-panel", "outside-food-panel", "outside-food", "outside-category-storage", "preference-editor", "preference-editing", "map-resources", "progressive-catalog"].map(async (name) => [name, await readFile(new URL(`../app/${name}.${["dining-geo", "dish-search", "food-recommendation", "recommendation-diversity", "outside-food", "outside-category-storage", "preference-editing", "map-resources", "progressive-catalog"].includes(name) ? "ts" : "tsx"}`, import.meta.url), "utf8")])));
  const cache = new Map();
  const nativeRequire = createRequire(import.meta.url);
  function load(name) {
    if (cache.has(name)) return cache.get(name);
    let source = sources.get(name);
    assert.ok(source, name);
    source = source.replaceAll("import.meta.url", JSON.stringify(new URL(`../app/${name}.tsx`, import.meta.url).href));
    if (name === "page") source += "\nexport { outlets, evaluate, availabilityForNote, HALL_GROUPS, FLOOR_OPTIONS, nearbyDiningResults, titleOutletFor, INITIAL_QUERY_DATE, INITIAL_QUERY_TIME };";
    const compiled = ts.transpileModule(source, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
    }).outputText;
    const compiledModule = { exports: {} };
    cache.set(name, compiledModule.exports);
    runInNewContext(compiled, { module: compiledModule, exports: compiledModule.exports, require: (specifier) => specifier.startsWith("./") ? load(specifier.slice(2)) : nativeRequire(specifier) });
    return compiledModule.exports;
  }
  return { app: load("page"), geo: load("dining-geo"), map: load("dining-map") };
}

async function loadDiningLogic() { return (await loadDiningModules()).app; }

async function loadOfflineDiningLogic() {
  const html = await readFile(new URL("../食堂开餐查询.html", import.meta.url), "utf8");
  const script = html.match(/<script>([\s\S]*?)<\/script>/)?.[1];
  assert.ok(script);
  const prefix = script.slice(0, script.indexOf("  const dateEl="));
  const evaluation = script.slice(script.indexOf("  function periodsFor("), script.indexOf("  function card("));
  const noteAvailability = script.split("\n").find((line) => line.trimStart().startsWith("function availabilityForFoodNote("));
  assert.ok(noteAvailability);
  const context = {
    dateEl: { value: "2026-11-23" },
    timeEl: { value: "12:00" },
    mins: (time) => { const [hour, minute] = time.split(":").map(Number); return hour * 60 + minute; },
  };
  runInNewContext(`${prefix}\n${evaluation}\n${noteAvailability}\nthis.dining = { outlets: data, evaluate, availabilityForFoodNote };`, context);
  return { ...context.dining, context };
}

test("updates the five meeting-center restaurants without treating group bookings as regular opening", async () => {
  const app = await loadDiningLogic();
  const offline = await loadOfflineDiningLogic();
  const date = "2026-11-23";
  const day = new Date(`${date}T12:00:00`);
  const cases = [
    ["勺园中餐厅", "07:00", "open"], ["勺园中餐厅", "08:59", "open"],
    ["勺园中餐厅", "09:00", "later"], ["勺园中餐厅", "11:00", "open"],
    ["勺园中餐厅", "14:00", "later"], ["勺园中餐厅", "17:00", "open"],
    ["勺园中餐厅", "21:00", "finished"],
    ["勺园西餐厅", "09:00", "later"], ["勺园西餐厅", "10:59", "later"],
    ["勺园西餐厅", "11:00", "open"], ["勺园西餐厅", "14:00", "open"],
    ["勺园西餐厅", "20:59", "open"], ["勺园西餐厅", "21:00", "finished"],
    ["怡园中餐厅", "10:59", "later"], ["怡园中餐厅", "11:00", "open"],
    ["怡园中餐厅", "14:00", "later"], ["怡园中餐厅", "17:00", "open"],
    ["怡园中餐厅", "21:00", "finished"],
    ["时光西餐厅", "06:29", "later"], ["时光西餐厅", "06:30", "open"],
    ["时光西餐厅", "09:29", "open"], ["时光西餐厅", "09:30", "reservation"],
    ["时光西餐厅", "12:00", "reservation"], ["时光西餐厅", "18:00", "reservation"],
    ["和园餐厅", "06:30", "later"], ["和园餐厅", "07:00", "open"],
    ["和园餐厅", "08:59", "open"], ["和园餐厅", "09:00", "reservation"],
    ["和园餐厅", "12:00", "reservation"], ["和园餐厅", "18:00", "reservation"],
  ];
  for (const [hall, time, expected] of cases) {
    const outlet = app.outlets.find((item) => item.hall === hall);
    const offlineOutlet = offline.outlets.find((item) => item.hall === hall);
    assert.ok(outlet, hall);
    assert.ok(offlineOutlet, hall);
    assert.equal(app.evaluate(outlet, date, time, day.getDay()).state, expected, `app ${hall} ${time}`);
    assert.equal(offline.evaluate(offlineOutlet, day, time).state, expected, `offline ${hall} ${time}`);
  }
  const chinese = app.outlets.find((item) => item.hall === "勺园中餐厅");
  assert.equal(chinese.note, "点菜大厅及 12 间包间");
  assert.equal(offline.outlets.find((item) => item.hall === "勺园中餐厅").note, "点菜大厅及 12 间包间");
  assert.equal(app.evaluate(chinese, date, "08:00", day.getDay(), true).state, "open");
  for (const hall of ["怡园中餐厅", "时光西餐厅", "和园餐厅"]) {
    assert.ok(app.HALL_GROUPS[0].halls.includes(hall));
    assert.notEqual(app.outlets.find((item) => item.hall === hall).visitor, true, "payment methods do not establish unrestricted visitor access");
  }
  for (const source of [app, offline]) {
    const heRestaurant = source.outlets.find((item) => item.hall === "和园餐厅");
    assert.equal(heRestaurant.location, "中关新园 2 号楼二层");
    assert.equal(heRestaurant.outlet, "二层");
  }
  assert.deepEqual([...app.FLOOR_OPTIONS["和园餐厅"]], ["二层"]);
  const offlineHtml = await readFile(new URL("../食堂开餐查询.html", import.meta.url), "utf8");
  assert.match(offlineHtml, /'和园餐厅':\['二层'\]/);
  assert.doesNotMatch(offlineHtml, /具体楼栋待核对/);
});

test("shows known reservation-only status for notes and renders the new restaurants in the existing layout", async () => {
  const app = await loadDiningLogic();
  const offline = await loadOfflineDiningLogic();
  for (const hall of ["时光西餐厅", "和园餐厅"]) {
    const note = { hall, floor: "" };
    const availability = app.availabilityForNote(note, "2026-11-23", "12:00", 1);
    assert.equal(availability.tone, "closed");
    assert.equal(availability.label, "需预订");
    const offlineAvailability = offline.availabilityForFoodNote(note);
    assert.equal(offlineAvailability.tone, "unknown");
    assert.equal(offlineAvailability.label, "午晚餐需团体预订");
  }
  const html = await (await render()).text();
  const cards = [...html.matchAll(/<article class="hall-card[\s\S]*?<\/article>/g)].map((match) => match[0]);
  for (const hall of ["怡园中餐厅", "时光西餐厅", "和园餐厅"]) {
    const card = cards.find((item) => item.includes(hall));
    assert.ok(card, hall);
    if (hall !== "怡园中餐厅") assert.match(card, /state-reservation[\s\S]*需预订/);
    if (hall === "和园餐厅") assert.match(card, /中关新园 2 号楼二层/);
  }
  assert.doesNotMatch(html, />餐厅官方介绍<\/a>/);
});

test("maps every existing outlet to a reviewed point in the correct campus", async () => {
  const { app, geo } = await loadDiningModules();
  assert.equal(geo.DINING_PLACES.length, 29);
  assert.equal(new Set(geo.DINING_PLACES.map((place) => place.id)).size, 29);
  assert.equal(Object.keys(geo.CAMPUS_MAPS).length, 4);
  for (const outlet of app.outlets) {
    const point = geo.findDiningPlace(outlet);
    assert.ok(point, `${outlet.hall} ${outlet.outlet ?? ""}`);
    assert.ok(geo.validGeoPoint(point));
    assert.equal(point.campus, outlet.campus ?? "燕园校区");
    assert.ok(point.lat > 39.9 && point.lat < 40.3 && point.lon > 116.1 && point.lon < 116.4);
    assert.match(point.osm, /^(node|way|relation)\/\d+$/);
  }
  const village = geo.DINING_PLACES.filter((place) => ["怡园中餐厅", "时光西餐厅", "和园餐厅"].includes(place.hall));
  assert.equal(new Set(village.map((place) => place.mapGroup)).size, 1);
  assert.equal(geo.DINING_PLACES.filter((place) => place.approximate).length, 4);
});

test("searches Chinese names, floor shortcuts, aliases and pinyin before using typo matching", async () => {
  const { app, geo } = await loadDiningModules();
  for (const query of ["家园", "jiayuan", "JIAYUAN"]) {
    const result = geo.searchDiningOutlets(app.outlets, query);
    assert.equal(result.fuzzy, false);
    assert.equal(result.items.length, app.outlets.filter((item) => item.hall === "家园食堂").length);
    assert.ok(result.items.every((item) => item.hall === "家园食堂"));
  }
  for (const query of ["家园四层", "家园4", "家园食堂 四楼", "家园食堂四层"]) {
    const result = geo.searchDiningOutlets(app.outlets, query);
    assert.equal(result.fuzzy, false, query);
    assert.equal(result.items.length, 3, query);
    assert.ok(result.items.every((item) => item.hall === "家园食堂" && item.outlet.startsWith("四层")));
  }
  for (const [query, hall, floor] of [["火锅", "家园食堂", "四层愉火锅"], ["医学部 清真", "学7餐厅"], ["北医 面包", "面包房"], ["shiguang", "时光西餐厅"], ["农园3楼", "农园食堂", "三层"]]) {
    const result = geo.searchDiningOutlets(app.outlets, query);
    assert.equal(result.fuzzy, false, query);
    assert.equal(result.items.length, 1, query);
    assert.equal(result.items[0].hall, hall);
    if (floor) assert.equal(result.items[0].outlet, floor);
  }
  const approximate = geo.searchDiningOutlets(app.outlets, "家圆");
  assert.equal(approximate.fuzzy, true);
  assert.ok(approximate.items.length > 0);
  assert.ok(approximate.items.every((item) => item.hall === "家园食堂"));
  assert.equal(geo.searchDiningOutlets(app.outlets, "不存在的餐厅987654321").items.length, 0);
  assert.equal(geo.searchDiningOutlets(app.outlets, "").items.length, app.outlets.length);
});

test("calculates straight-line distances and performs stable global nearest ordering", async () => {
  const { app, geo } = await loadDiningModules();
  assert.equal(geo.distanceMeters({ lat: 0, lon: 0 }, { lat: 0, lon: 0 }), 0);
  assert.ok(Math.abs(geo.distanceMeters({ lat: 0, lon: 0 }, { lat: 1, lon: 0 }) - 111195) < 1);
  assert.equal(geo.distanceMeters({ lat: NaN, lon: 0 }, { lat: 0, lon: 0 }), undefined);
  assert.equal(geo.distanceMeters({ lat: 91, lon: 0 }, { lat: 0, lon: 0 }), undefined);
  const origin = geo.DINING_PLACES.find((place) => place.hall === "跃进厅");
  const source = [...app.outlets, { hall: "未知地点" }];
  const before = JSON.stringify(source);
  const sorted = geo.nearestOutlets(source, origin);
  assert.equal(JSON.stringify(source), before);
  assert.ok(sorted.slice(0, 4).every((item) => item.hall === "跃进厅" && item.distanceMeters === 0));
  assert.equal(sorted.at(-1).hall, "未知地点");
  assert.equal(sorted.at(-1).distanceMeters, undefined);
  for (let index = 1; index < sorted.length; index++) assert.ok((sorted[index - 1].distanceMeters ?? Infinity) <= (sorted[index].distanceMeters ?? Infinity));
  assert.equal(geo.formatDistance(undefined), "");
  assert.equal(geo.formatDistance(8), "约30米内");
  assert.equal(geo.formatDistance(181), "约180米");
  assert.equal(geo.formatDistance(1530), "约1.5公里");
});

test("requests geolocation explicitly and handles permission, timeout and invalid positions", async () => {
  const { geo } = await loadDiningModules();
  let calls = 0, options;
  const point = await geo.requestDiningLocation({ getCurrentPosition(success, _error, nextOptions) { calls++; options = nextOptions; success({ coords: { latitude: 39.99, longitude: 116.3, accuracy: 25 } }); } });
  assert.equal(calls, 1);
  assert.equal(point.lat, 39.99);
  assert.equal(point.lon, 116.3);
  assert.equal(point.accuracy, 25);
  assert.equal(options.enableHighAccuracy, true);
  assert.equal(options.timeout, 10000);
  assert.equal(options.maximumAge, 60000);
  await assert.rejects(geo.requestDiningLocation(), /不支持定位/);
  await assert.rejects(geo.requestDiningLocation({ getCurrentPosition(_success, error) { error({ code: 1 }); } }), /未获得定位授权/);
  await assert.rejects(geo.requestDiningLocation({ getCurrentPosition(_success, error) { error({ code: 3 }); } }), /定位超时/);
  await assert.rejects(geo.requestDiningLocation({ getCurrentPosition(success) { success({ coords: { latitude: 999, longitude: 0 } }); } }), /定位信息无效/);
});

test("clusters nearby map points transitively without losing or reordering entries", async () => {
  const { geo } = await loadDiningModules();
  const points = [{ id: "a", x: 0, y: 0 }, { id: "b", x: 30, y: 0 }, { id: "c", x: 60, y: 0 }, { id: "d", x: 200, y: 200 }];
  const before = JSON.stringify(points);
  const groups = geo.clusterNearbyPoints(points, (point) => point, 44);
  assert.equal(groups.length, 2);
  assert.deepEqual([...groups[0]].map((point) => point.id), ["a", "b", "c"]);
  assert.deepEqual([...groups[1]].map((point) => point.id), ["d"]);
  assert.equal(JSON.stringify(points), before);
  assert.equal(geo.clusterNearbyPoints([], (point) => point).length, 0);
});

test("renders compact search and optional maps without collecting or storing a visitor's location", async () => {
  const html = await (await render()).text();
  assert.match(html, /type="search"[^>]+aria-label="检索菜品或食堂"/);
  assert.match(html, /aria-label="结果排序：离我最近"[^>]+aria-pressed="false"/);
  assert.match(html, />离我最近</);
  assert.doesNotMatch(html, /定位附近食堂|class="locate-button"/);
  assert.match(html, /aria-expanded="false"[^>]+aria-controls="dining-map-panel"/);
  assert.doesNotMatch(html, /class="location-privacy"/, "does not show location instructions before a location action");
  const [page, map, settings] = await Promise.all([
    readFile(new URL("../app/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/dining-map.tsx", import.meta.url), "utf8"),
    readFile(new URL("../public/assets/dining-map-settings.json", import.meta.url), "utf8"),
  ]);
  assert.equal((page.match(/navigator\.geolocation/g) ?? []).length, 1);
  assert.match(page, /\(locating \|\| position\) && <p className="location-privacy">位置仅用于本页计算，不保存到后台。/);
  assert.doesNotMatch(page, /setItem\([^\n]*(?:position|latitude|longitude)/i);
  assert.doesNotMatch(map, /nominatim|watchPosition|dangerouslySetInnerHTML/);
  assert.match(map, /textContent = hall/);
  assert.match(map, /requestAnimationFrame|onSelectHall/);
  assert.match(map, /map\.current\?\.remove\(\)/);
  assert.match(map, /circleMarker\(\[position\.lat, position\.lon\]/);
  assert.match(map, /referrerPolicy: "strict-origin-when-cross-origin"/);
  assert.doesNotMatch(map, /反馈地图位置|fixthemap/);
  assert.match(map, /按上方校区切换地图，点击标点查看餐厅。/);
  assert.equal(JSON.parse(settings).tileUrl, "https://tile.openstreetmap.org/{z}/{x}/{y}.png");
});

test("keeps search, sorting and location controls in the warm header while the map stays with results", async () => {
  const html = await (await render()).text();
  const hero = html.match(/<section class="hero">([\s\S]*?)<\/section>/)?.[1];
  assert.ok(hero, "renders the existing header");
  assert.match(hero, /role="search" aria-label="菜品与食堂检索"/);
  assert.match(hero, /aria-label="检索菜品或食堂"/);
  assert.match(hero, /aria-label="结果排序：离我最近"/);
  assert.match(hero, /aria-label="选择校区"/);
  assert.doesNotMatch(hero, /class="location-privacy"/);
  assert.doesNotMatch(hero, /class="dining-map-section"/);
  const results = html.slice(html.indexOf('id="view-panel"'));
  assert.match(results, /class="dining-map-section"/);
  assert.doesNotMatch(results, /aria-label="检索菜品或食堂"|aria-label="结果排序/);
  assert.equal((html.match(/aria-label="检索菜品或食堂"/g) ?? []).length, 1);
});

test("keeps the three views in the top bar and campus chips with the search", async () => {
  const html = await (await render()).text();
  const topbar = html.match(/<header class="topbar">([\s\S]*?)<\/header>/)?.[1];
  assert.ok(topbar, "renders a top bar");
  assert.match(topbar, /aria-label="饭桶北大"/);
  assert.match(topbar, /aria-label="用餐功能"/);
  assert.equal((topbar.match(/role="tab"/g) ?? []).length, 3);
  assert.match(topbar, /class="ghost-button wheel-time-trigger hero-time-trigger"/);
  const hero = html.match(/<section class="hero">([\s\S]*?)<\/section>/)?.[1] ?? "";
  const campus = hero.match(/aria-label="选择校区">([\s\S]*?)<\/div>/)?.[1] ?? "";
  assert.equal((campus.match(/class="chip campus-tab"/g) ?? []).length, 5);
  assert.equal((campus.match(/aria-pressed="true"/g) ?? []).length, 1);
  assert.ok(hero.indexOf('aria-label="检索菜品或食堂"') < hero.indexOf('aria-label="选择校区"'));
  const css = await readFile(new URL("../app/refresh.css", import.meta.url), "utf8");
  assert.match(css, /\.main-nav \{\s*position: fixed;/, "phones get a bottom tab bar");
  assert.match(css, /\.topbar \{\s*position: sticky;/);
});

test("centers map-cluster numbers without being overridden by Leaflet's marker display rule", async () => {
  const css = await readFile(new URL("../app/globals.css", import.meta.url), "utf8");
  assert.match(css, /\.dining-map-canvas \.map-nearby-cluster \{[^}]*display: grid; place-items: center;/);
  assert.match(css, /\.map-nearby-cluster b \{[^}]*margin: 0;[^}]*line-height: 1;/);
});

test("uses website-owned menus for sorting, halls and floors with keyboard and outside-click support", async () => {
  const [page, select, html] = await Promise.all([
    readFile(new URL("../app/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/web-select.tsx", import.meta.url), "utf8"),
    render().then((response) => response.text()),
  ]);
  assert.doesNotMatch(page, /<select\b|<option\b/);
  assert.equal((page.match(/<WebSelect\b/g) ?? []).length, 2);
  assert.match(html, /aria-label="结果排序：离我最近"/);
  assert.match(select, /createPortal/);
  assert.match(select, /role=\{menu \? "menu" : "listbox"\}/);
  assert.match(select, /entry\.action \? "menuitem" : "menuitemradio"/);
  assert.match(select, /"ArrowDown", "ArrowUp", "Home", "End"/);
  assert.match(select, /isComposing/);
  assert.match(select, /document\.addEventListener\("pointerdown", outside, true\)/);
  assert.match(page, />更新位置<\/button>/);
  assert.match(page, />清除定位<\/button>/);
  assert.doesNotMatch(page, /className="locate-button"/);
});

test("keeps the visual system consistent without decorative boxes, numbering or header watermarks", async () => {
  const [page, css, select, html] = await Promise.all([
    readFile(new URL("../app/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/globals.css", import.meta.url), "utf8"),
    readFile(new URL("../app/web-select.tsx", import.meta.url), "utf8"),
    render().then((response) => response.text()),
  ]);
  // 2026-12-08 改版：页头改为一行顶栏，日期时间在“今天 HH:MM”弹窗中修改。
  assert.match(html, /<header class="topbar">/);
  assert.match(html, /class="brand-heading"/);
  assert.match(html, /aria-label="[^"]+，修改开餐时间"/);
  assert.match(page, /aria-label="回到此刻"/, "the time dialog keeps the return-to-now control");
  assert.doesNotMatch(page, /className="card-number"/);
  assert.doesNotMatch(css, /\.hero::after|content: "食"|@keyframes rise/);
  assert.match(css, /--field-radius: 12px/);
  assert.match(css, /--content-width: 1120px/);
  assert.match(css, /\.hero-heading \{ display: grid;/);
  assert.match(css, /\.notes-editor-section \{ max-width: 800px;/);
  assert.match(css, /\.owner-access \{[^\n]+max-width: 800px;/);
  assert.match(css, /\.query-reset-label \{ display: none; \}/);
  assert.match(select, /transform: upwards \? "translateY\(-100%\)" : ""/);
  const luminance = (hex) => {
    const components = hex.match(/[\da-f]{2}/gi).map((part) => parseInt(part, 16) / 255).map((n) => n <= .04045 ? n / 12.92 : ((n + .055) / 1.055) ** 2.4);
    return components[0] * .2126 + components[1] * .7152 + components[2] * .0722;
  };
  const contrast = (a, b) => { const values = [luminance(a), luminance(b)].sort((a, b) => b - a); return (values[0] + .05) / (values[1] + .05); };
  const tokens = (block) => Object.fromEntries([...block.matchAll(/--([a-z-]+): (#[\da-f]{6});/g)].map((match) => [match[1], match[2]]));
  const light = tokens(css.match(/:root\s*\{([^}]+)\}/)?.[1] ?? "");
  const dark = tokens(css.match(/@media \(prefers-color-scheme: dark\)\s*\{\s*:root\s*\{([^}]+)\}/)?.[1] ?? "");
  assert.notEqual(light.cream, dark.cream, "dark mode has a distinct page surface");
  for (const [mode, variables] of Object.entries({ light, dark })) {
    for (const name of ["ink", "muted", "accent", "label"]) assert.ok(contrast(variables[name], variables.cream) >= 4.5, `${mode}: ${name} remains readable on the page background`);
    for (const background of ["#963f52", "#752b40"]) assert.ok(contrast(variables["on-accent"], background) >= 4.5, `${mode}: primary-button text remains readable across the gradient`);
  }
  assert.match(css, /color: var\(--on-accent\)/);
  // 改版层（refresh.css）的页面底色同样要保证正文、次要文字和强调色清晰可读。
  const refresh = await readFile(new URL("../app/refresh.css", import.meta.url), "utf8");
  assert.doesNotMatch(refresh, /border-bottom: 1px solid|border-top: 1px solid/, "the redesign groups content with space and surfaces, not divider lines");
  const page6 = (block) => block.match(/--page: (#[\da-f]{6});/)?.[1];
  const lightPage = page6(refresh.match(/:root\s*\{([^}]+)\}/)?.[1] ?? ""), darkPage = page6(refresh.match(/@media \(prefers-color-scheme: dark\)\s*\{\s*:root\s*\{([^}]+)\}/)?.[1] ?? "");
  assert.ok(lightPage && darkPage);
  for (const [variables, background, mode] of [[light, lightPage, "light"], [dark, darkPage, "dark"]]) {
    for (const name of ["ink", "muted", "accent"]) assert.ok(contrast(variables[name], background) >= 4.5, `${mode}: ${name} remains readable on the redesigned page`);
  }
});

test("provides a compact phone layout without hiding schedule details or limiting zoom", async () => {
  const [page, css, select, html] = await Promise.all([
    readFile(new URL("../app/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/globals.css", import.meta.url), "utf8"),
    readFile(new URL("../app/web-select.tsx", import.meta.url), "utf8"),
    render().then((response) => response.text()),
  ]);
  assert.match(css, /\.dining-search-controls \{ grid-template-columns: minmax\(0,1fr\);/);
  assert.match(html, /class="search-icon"[^>]+aria-hidden="true"/);
  assert.match(html, /type="search"[^>]+aria-label="检索菜品或食堂"/);
  assert.match(html, /class="meal-label">早餐<\/span>[^<]*<span class="meal-hours">06:50—08:30<\/span>/);
  assert.match(html, /class="schedule-context">周日及周一至周五/);
  assert.ok((html.match(/class="meal-hours"/g) ?? []).length > 80, "retains each meal's time range");
  assert.match(css, /\.schedule-period \{ display: flex; flex-direction: column;/);
  assert.match(css, /\.hall-map-link \{[^\n]+width: 44px; height: 44px;/);
  assert.match(css, /\.map-zoom-controls button \{ width: 44px; height: 44px;/);
  assert.match(css, /\.notes-form \.note-hall-field, \.notes-form \.note-floor-field \{ grid-column: 1 \/ -1;/);
  assert.match(css, /\.food-actions \{ position: static; order: 1;/);
  assert.match(css, /\.spin-button \{ width: min\(100%, 280px\); min-height: 52px;/);
  assert.match(page, /className="note-hall-field"/);
  assert.match(select, /window\.visualViewport/);
  assert.match(select, /visualViewport\?\.addEventListener\("resize", update\)/);
  assert.match(select, /visualViewport\?\.removeEventListener\("resize", update\)/);
  const themeColors = (html.match(/<meta\b[^>]*>/g) ?? []).filter((tag) => tag.includes('name="theme-color"'));
  assert.equal(themeColors.length, 2, "provides separate browser theme colors for light and dark mode");
  for (const [mode, color] of [["light", "#f0e5e0"], ["dark", "#201a1d"]]) {
    const tag = themeColors.find((entry) => entry.includes(`media="(prefers-color-scheme: ${mode})"`));
    assert.ok(tag?.includes(`content="${color}"`), `${mode} browser chrome matches the page theme`);
  }
  assert.doesNotMatch(html, /user-scalable=no|maximum-scale=1/);
});

test("fits map popup content within small canvases while reserving space for its pin and close control", async () => {
  const { map } = await loadDiningModules();
  for (const [width, height] of [[288, 280], [328, 280], [358, 354], [398, 360], [796, 360]]) {
    const size = map.mapPopupSize(width, height);
    assert.ok(size.maxWidth + 64 <= width);
    assert.ok(size.maxHeight + 112 <= height);
    assert.ok(size.maxWidth <= 300);
    assert.ok(size.maxHeight <= 240);
  }
  assert.equal(map.mapPopupSize(288, 280).maxHeight, 168);
});

test("keeps map controls outside popups and recomputes markers on a canvas resize", async () => {
  const [map, css] = await Promise.all([
    readFile(new URL("../app/dining-map.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/globals.css", import.meta.url), "utf8"),
  ]);
  assert.doesNotMatch(map, /L\.control\.zoom\(/);
  assert.ok(map.indexOf('className="map-zoom-controls"') < map.indexOf('className="dining-map-canvas"'));
  for (const label of ["缩小地图", "放大地图", "关闭地图详情"]) assert.ok(map.includes(label));
  assert.match(map, /new ResizeObserver\(scheduleResize\)/);
  assert.match(map, /observer\?\.disconnect\(\)/);
  assert.match(map, /removeEventListener\("resize", scheduleResize\)/);
  assert.match(map, /cancelAnimationFrame\(resizeFrame\)/);
  assert.match(map, /resizedExistingView && !focusKey && !\(campus === "all" && instance\.getZoom\(\) < 13\)/);
  assert.match(map, /focusKey, mapSize\]/);
  assert.match(map, /reopenPopup\?\.openPopup\(\)/);
  assert.match(map, /fadeAnimation: false/);
  // 标点是“圆点＋名字”的胶囊：宽度随名字变化，高度 28px；校区总览标签仍为 44px 高。
  assert.match(map, /iconSize: \[pillWidth\(name\), 28\]/);
  assert.match(map, /iconSize: \[width, 28\]/);
  assert.match(map, /iconSize: \[width, 44\]/);
  assert.match(map, /clusterOverlappingLabels\(points/);
  assert.match(css, /\.leaflet-popup-close-button \{ width: 44px; height: 44px;/);
  assert.match(css, /\.dining-map-popup \{ padding-right: 28px;/);
  assert.match(css, /\.ghost-button \{[^\n]*min-width: 44px; min-height: 44px;/);
  assert.match(css, /\.edit-food, \.delete-food \{ min-width: 44px; min-height: 44px;/);
});

test("preserves every opening period and date qualifier in the mobile-friendly markup", async () => {
  const [html, { app }] = await Promise.all([render().then((response) => response.text()), loadDiningModules()]);
  const actual = [...html.matchAll(/<p class="schedule">([\s\S]*?)<\/p>/g)].map((match) => match[1].replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim()).sort();
  const expected = Array.from(app.outlets, (outlet) => {
    const item = app.evaluate(outlet, "2026-09-14", "12:00", 1);
    return (item.scheduleLabel || item.periods.map((period) => `${period.label ? `${period.label} ` : ""}${period.start}—${period.end}`).join(" · ")).split(" · ").join(" ").trim();
  }).filter(Boolean).sort();
  assert.deepEqual(actual, expected);
});

test("focuses a card map on only its restaurant and includes an optional visitor location", async () => {
  const { app, geo } = await loadDiningModules();
  const before = JSON.stringify(app.outlets);
  for (const hall of ["怡园中餐厅", "时光西餐厅", "和园餐厅"]) {
    const place = geo.DINING_PLACES.find((entry) => entry.hall === hall);
    const selected = geo.outletsAtDiningPlace(app.outlets, place.id);
    assert.ok(selected.length > 0);
    assert.ok(selected.every((entry) => entry.hall === hall), "does not include neighboring restaurants in the same building");
  }
  const cart = geo.outletsAtDiningPlace(app.outlets, "cart-erjiao");
  assert.equal(cart.length, 1);
  assert.equal(cart[0].outlet, "二教北侧");
  const place = geo.DINING_PLACES.find((entry) => entry.id === "jiayuan");
  const syntheticPosition = { lat: 39.99, lon: 116.30 };
  assert.deepEqual(Array.from(geo.diningMapViewportPoints([place], syntheticPosition), (point) => [...point]), [[place.lat, place.lon], [39.99, 116.30]]);
  assert.equal(geo.diningMapViewportPoints([place], { lat: NaN, lon: 0 }).length, 1);
  assert.equal(JSON.stringify(app.outlets), before);
  const [page, map] = await Promise.all([readFile(new URL("../app/page.tsx", import.meta.url), "utf8"), readFile(new URL("../app/dining-map.tsx", import.meta.url), "utf8")]);
  assert.match(page, /className="hall-map-link"/);
  assert.match(page, /onLocate=\{\(\) => \{ void locate\(false\); \}\}/);
  assert.match(map, /focusKey \? position : null/);
  assert.match(map, /!focusKey && campus === "all"/);
  assert.match(map, /if \(!focusKey\) instance\.setView/);
});

test("collapses campus groups independently and removes redundant card titles and introduction links", async () => {
  const { app } = await loadDiningModules();
  for (const hall of ["怡园中餐厅", "时光西餐厅", "和园餐厅"]) {
    const item = app.outlets.find((entry) => entry.hall === hall);
    assert.equal(app.titleOutletFor(item), "");
    assert.ok(item.sources.some((source) => source.label === "餐厅官方介绍"), "retains provenance in the underlying data");
  }
  assert.equal(app.titleOutletFor(app.outlets.find((entry) => entry.hall === "家园食堂")), "一层");
  const html = await (await render()).text();
  assert.doesNotMatch(html, />餐厅官方介绍<\/a>/);
  const controls = [...html.matchAll(/class="campus-collapse"[^>]+aria-expanded="true"[^>]+aria-controls="([^"]+)"/g)].map((match) => match[1]);
  assert.ok(controls.length >= 4);
  assert.equal(new Set(controls).size, controls.length);
  for (const id of controls) assert.ok(html.includes(`id="${id}"`));
  const css = await readFile(new URL("../app/globals.css", import.meta.url), "utf8");
  assert.match(css, /\.cards\[hidden\] \{ display: none; \}/);
});

test("optionally limits nearest results to outlets open at the selected date and time", async () => {
  const app = await loadDiningLogic();
  const items = app.outlets.map((outlet) => app.evaluate(outlet, "2026-11-23", "12:00", 1, false));
  const before = JSON.stringify(items);
  const position = { lat: 39.987022, lon: 116.3017449 };
  const all = app.nearbyDiningResults(items, position, false);
  const onlyOpen = app.nearbyDiningResults(items, position, true);
  assert.equal(all.length, items.length);
  assert.ok(all.some((item) => item.state !== "open"));
  assert.ok(onlyOpen.length > 0 && onlyOpen.length < all.length);
  const key = (item) => `${item.hall}|${item.outlet ?? ""}`;
  assert.deepEqual(Array.from(onlyOpen, key), Array.from(all.filter((item) => item.state === "open"), key));
  assert.ok(onlyOpen.every((item) => item.state === "open"));
  assert.equal(JSON.stringify(items), before, "does not mutate the original schedule results");
  assert.deepEqual(Array.from(app.nearbyDiningResults(items, null, true), key), Array.from(items.filter((item) => item.state === "open"), key));
  assert.equal(app.nearbyDiningResults([], position, true).length, 0);
  const page = await readFile(new URL("../app/page.tsx", import.meta.url), "utf8");
  assert.match(page, /\[nearbyOpenOnly, setNearbyOpenOnly\] = useState\(false\)/);
  assert.match(page, /sortMode === "distance" && <button type="button" className="chip chip-toggle" aria-pressed=\{nearbyOpenOnly\}/);
});
