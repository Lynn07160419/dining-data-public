import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { runInNewContext } from "node:vm";
import test from "node:test";
import ts from "typescript";

const page = readFileSync(new URL("../app/page.tsx", import.meta.url), "utf8");
const syntax = ts.createSourceFile("page.tsx", page, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const nativeRequire = createRequire(import.meta.url);
const compilerOptions = { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX };
const plain = (value) => JSON.parse(JSON.stringify(value));

function loadApp(globals = {}) {
  const cache = new Map();
  function load(name) {
    if (cache.has(name)) return cache.get(name).exports;
    const tsPath = new URL(`../app/${name}.ts`, import.meta.url);
    let source = readFileSync(existsSync(tsPath) ? tsPath : new URL(`../app/${name}.tsx`, import.meta.url), "utf8");
    source = source.replaceAll("import.meta.url", JSON.stringify(new URL(`../app/${name}.tsx`, import.meta.url).href));
    if (name === "page") source += "\nexport { localISODate, localTime, isQueryDate, isQueryTime, prefersReducedMotion, scrollToElement, availabilityForNote, validFoodNotes, requestFoodWheel, outlets, WHEEL_SPIN_DURATION, wheelLandingRotation };";
    const compiledModule = { exports: {} };
    cache.set(name, compiledModule);
    runInNewContext(ts.transpileModule(source, { compilerOptions }).outputText, {
      ...globals, module: compiledModule, exports: compiledModule.exports,
      require: (specifier) => specifier.startsWith("./") ? load(specifier.slice(2)) : nativeRequire(specifier),
    });
    return compiledModule.exports;
  }
  return load("page");
}

// Execute the actual component action with controlled dependencies. This tests
// race handling and local state changes without a browser or a real API write.
function action(name, bindings) {
  let initializer;
  function visit(node) {
    if (ts.isVariableDeclaration(node) && node.name.getText(syntax) === name) initializer = node.initializer;
    ts.forEachChild(node, visit);
  }
  visit(syntax);
  assert.ok(initializer, `finds the implementation of ${name}`);
  if (ts.isCallExpression(initializer)) initializer = initializer.arguments[0];
  assert.ok(ts.isArrowFunction(initializer), `${name} is a testable action`);
  const context = { ...bindings };
  runInNewContext(ts.transpileModule(`globalThis.subject = ${initializer.getText(syntax)};`, { compilerOptions }).outputText, context);
  return context.subject;
}

function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

function connectionFixture() {
  const pending = deferred();
  const state = {}, calls = [], storage = new Map();
  const bindings = {
    requestGeneration: { current: 0 }, settingsDirty: { current: false }, savedDrafts: { current: new Map() }, draftNoteId: { current: null },
    FOOD_NOTES_SYNC_CODE_KEY: "sync-code", FoodNotesApiError: class extends Error {},
    window: { localStorage: { setItem: (key, value) => storage.set(key, value), getItem: (key) => storage.get(key), removeItem: (key) => storage.delete(key) } },
    requestFoodWheel: () => pending.promise,
    applyPayload: (payload) => calls.push(payload),
  };
  for (const key of ["SyncState", "SyncError", "ActiveSyncCode", "ActiveOwnerCode", "SyncCodeInput", "SwitchingWheel", "Choice", "PendingDelete", "Hall", "Floor", "Dish", "Price", "Remark", "EditingNoteId", "FeedbackArea", "Message", "WheelPanel"]) bindings[`set${key}`] = (value) => { state[key] = value; };
  return { bindings, pending, state, calls, storage };
}

const app = loadApp();

test("network failures use Chinese copy and preserve the sync code for an immediate retry", async () => {
  const networkApp = loadApp({ Headers, AbortSignal, fetch: async () => { throw new TypeError("Failed to fetch"); } });
  await assert.rejects(networkApp.requestFoodWheel("local-qa-sync"), error => error.status === 0 && /检查网络后重试/.test(error.message) && !/Failed to fetch/.test(error.message));
  const fixture = connectionFixture();
  fixture.storage.set("sync-code", "local-qa-sync");
  const task = action("connectWithCode", fixture.bindings)("local-qa-sync");
  fixture.pending.reject(new Error("暂时无法连接转盘，请检查网络后重试。"));
  await task;
  assert.equal(fixture.storage.get("sync-code"), "local-qa-sync");
  assert.equal(fixture.state.SyncCodeInput, "local-qa-sync");
  assert.equal(fixture.state.SyncState, "locked");
  assert.match(page, /syncError \? "重试打开" : "打开"/);
});

test("old 学五 note labels remain readable, editable and schedule-matched without rewriting their stored source", () => {
  const old = { id: "old-xuewu", hall: "学五食堂", floor: "面食、西餐米粉、二层快餐", dish: "测试菜", price: null, remark: "", createdAt: "2026-12-03T00:00:00Z" };
  const result = app.validFoodNotes([old])[0];
  assert.equal(result.floor, "面食、西餐米粉、快餐");
  assert.equal(old.floor, "面食、西餐米粉、二层快餐");
  assert.equal(app.availabilityForNote(old, "2026-12-03", "12:00", 4).label, "正在开餐");
  assert.ok(app.outlets.filter(x => x.hall === "学五食堂").every(x => !x.outlet?.includes("二层")));
});

test("closing an editor asks before discarding and cannot interrupt an in-flight save", () => {
  const state = {}, settingsDirty = { current: false };
  const bindings = { actionBusy: { current: false }, wheelPanel: "editor", noteDirty: true, settingsDirty, wheel: { title: "测试", ownerName: "QA", allowGuestEdits: false }, releasePasswordFocus() {}, resetEditor() { state.reset = true; } };
  for (const key of ["PendingAction", "WheelPanel", "PendingDelete", "OwnerCodeInput", "OwnerCodeConfirmation", "WheelTitleInput", "OwnerNameInput", "GuestEditsDraft"]) bindings[`set${key}`] = value => { state[key] = value; };
  action("closeWheelPanel", bindings)();
  assert.equal(state.PendingAction.area, "dialog");
  assert.equal(state.reset, undefined);
  state.PendingAction.run();
  assert.equal(state.reset, true);
  assert.equal(state.WheelPanel, null);
  const blocked = { ...bindings, actionBusy: { current: true }, setPendingAction: () => assert.fail("saving must not close"), resetEditor: () => assert.fail("saving must not discard") };
  action("closeWheelPanel", blocked)();
});

test("unlocking from add-dish continues in the editor with the existing permission checks", async () => {
  const state = {}, payload = { wheel: { canEdit: true, isOwner: true }, notes: [] };
  const bindings = { wheelPanel: "editor", ownerCodeInput: "qa-owner-code", activeSyncCode: "qa-sync-code", requestGeneration: { current: 1 }, releasePasswordFocus() {}, beginAction: () => 1, finishAction() {}, requestFoodWheel: async () => payload, importLegacyNotes: async (_sync, _owner, value) => value, applyPayload: value => { state.payload = value; } };
  for (const key of ["FeedbackArea", "Message", "ActiveOwnerCode", "OwnerCodeInput"]) bindings[`set${key}`] = value => { state[key] = value; };
  await action("unlockOwner", bindings)({ preventDefault() {} });
  assert.equal(state.payload, payload);
  assert.equal(state.FeedbackArea, "editor");
  assert.equal(state.ActiveOwnerCode, "qa-owner-code");
  assert.match(page, /wheelPanel === "editor" && wheel\?\.canEdit/);
  assert.match(page, /wheelPanel === "editor" && !wheel\?\.canEdit/);
});

test("cancelling an existing note edit returns to its contents rather than an empty add form", () => {
  const state = {};
  action("cancelEditing", { resetEditor: () => { state.reset = true; }, setWheelPanel: value => { state.panel = value; }, setMessage: value => { state.message = value; } })();
  assert.deepEqual(state, { reset: true, panel: "contents", message: "" });
});

test("accepts complete valid date/time input without committing an incomplete or normalized-invalid value", () => {
  for (const value of ["2026-12-02", "2024-02-29", "2026-01-01"]) assert.equal(app.isQueryDate(value), true, value);
  for (const value of ["", "2026", "2026-12", "2026-2-1", "2026-02-29", "2026-02-30", "2026-13-01", "2026-00-01", "2026-12-32"]) assert.equal(app.isQueryDate(value), false, value);
  for (const value of ["00:00", "06:05", "12:30", "23:59"]) assert.equal(app.isQueryTime(value), true, value);
  for (const value of ["", "12:", "6:05", "24:00", "23:60", "12:00:00"]) assert.equal(app.isQueryTime(value), false, value);
  assert.match(page, /if \(isQueryDate\(value\)\) selectDate\(value\)/);
  assert.match(page, /if \(isQueryTime\(value\)\) setTime\(value\)/);
  assert.match(page, /onBlur=\{\(\) => setDateDraft\(date\)\}/);
  assert.match(page, /onBlur=\{\(\) => setTimeDraft\(time\)\}/);
});

test("map focus follows actual filter changes and remains for unchanged selections", () => {
  const cases = [
    ["selectCampus", "campus", "燕园校区", "学院路校区", "setCampus"],
    ["selectQuery", "query", "家园", "农园", "setQuery"],
    ["selectSort", "sortMode", "status", "distance", "setSortMode"],
    ["selectOpenOnly", "nearbyOpenOnly", false, true, "setNearbyOpenOnly"],
  ];
  for (const [name, key, original, changed, setter] of cases) {
    let focus = { placeId: "one", request: 1 }, selected;
    const bindings = { [key]: original, setMapFocus: value => { focus = value; }, [setter]: value => { selected = value; } };
    const select = action(name, bindings);
    select(original);
    assert.equal(focus.placeId, "one", `${name} preserves focus for the same selection`);
    select(changed);
    assert.equal(focus, null, `${name} clears focus for a changed selection`);
    assert.equal(selected, changed);
  }
});

test("date changes keep a valid map focus but clear a no-longer-visible place", () => {
  let focus = { placeId: "new-hall", request: 1 }, date;
  const bindings = {
    campus: "燕园校区", visitorMode: true,
    outlets: [{ placeId: "new-hall", campus: "燕园校区", visitor: true, announcementFrom: "2026-12-10" }],
    campusOf: outlet => outlet.campus, findDiningPlace: outlet => ({ id: outlet.placeId }),
    setDate: value => { date = value; }, setMapFocus: update => { focus = update(focus); },
  };
  const selectDate = action("selectDate", bindings);
  selectDate("2026-12-11");
  assert.equal(date, "2026-12-11");
  assert.equal(focus.placeId, "new-hall");
  selectDate("2026-12-09");
  assert.equal(date, "2026-12-09");
  assert.equal(focus, null);
});

test("uses Beijing date and time across midnight and regardless of the input offset", () => {
  const cases = [
    ["2026-12-01T15:59:00Z", "2026-12-01", "23:59"],
    ["2026-12-01T16:00:00Z", "2026-12-02", "00:00"],
    ["2026-12-31T20:15:00Z", "2027-01-01", "04:15"],
    ["2026-12-02T08:30:00-08:00", "2026-12-03", "00:30"],
    ["2026-12-02T08:30:00+08:00", "2026-12-02", "08:30"],
  ];
  for (const [instant, date, time] of cases) {
    assert.equal(app.localISODate(new Date(instant)), date, instant);
    assert.equal(app.localTime(new Date(instant)), time, instant);
  }
  assert.match(page, /查询时间（北京时间）/);
  assert.match(page, /if \(!liveNow\) return/);
});

test("notes bind to their actual floor and never borrow an open neighboring floor", () => {
  const at = (hall, floor, time) => app.availabilityForNote({ hall, floor }, "2026-12-02", time, 3);
  assert.equal(at("农园食堂", "一层", "13:30").label, "17:00 开始开餐");
  assert.equal(at("农园食堂", "三层", "13:30").label, "正在开餐");
  assert.equal(at("燕南美食", "B1", "19:30").label, "今日结束");
  assert.equal(at("燕南美食", "咖啡厅", "19:30").label, "正在开餐");
  for (const [hall, floor] of [["不存在的食堂", ""], ["农园食堂", "九层"], ["燕南美食", ""], ["家园食堂", "九层"]]) assert.equal(at(hall, floor, "12:00"), null, `${hall}/${floor}`);
});

test("unknown note schedules have no status while known reservation rules remain visible", () => {
  const fixtures = [
    { hall: "测试待恢复", pending: true },
    { hall: "测试未确认", uncertain: true },
  ].map((item) => ({ ...item, outlet: "一层", periods: [] }));
  app.outlets.push(...fixtures);
  try {
    for (const fixture of fixtures) assert.equal(app.availabilityForNote({ hall: fixture.hall, floor: "一层" }, "2026-12-02", "12:00", 3), null);
  } finally { app.outlets.splice(-fixtures.length); }
  assert.equal(app.availabilityForNote({ hall: "和园餐厅", floor: "二层" }, "2026-12-02", "12:00", 3).label, "需预订");
  assert.match(page, /\{availability && <span className=\{`food-availability/);
  assert.doesNotMatch(page, /开餐时间未收录|开餐状态待确认|固定营业时间待确认/);
});

test("serializes writes and ignores an old action's completion", () => {
  const state = {}, bindings = { actionBusy: { current: false }, requestGeneration: { current: 7 }, setWorking: (value) => { state.working = value; }, setFeedbackArea: (value) => { state.area = value; } };
  const begin = action("beginAction", bindings), finish = action("finishAction", bindings);
  assert.equal(begin("editor"), 8);
  assert.equal(begin("owner"), null);
  assert.deepEqual(state, { working: true, area: "editor" });
  finish(7);
  assert.equal(bindings.actionBusy.current, true);
  assert.equal(state.working, true);
  finish(8);
  assert.equal(bindings.actionBusy.current, false);
  assert.equal(state.working, false);
});

test("late wheel responses cannot restore a superseded session or erase its stored sync code", async () => {
  for (const reject of [false, true]) {
    const fixture = connectionFixture();
    fixture.storage.set("sync-code", "NEWERCODE");
    const task = action("connectWithCode", fixture.bindings)("OLDCODE8");
    fixture.bindings.requestGeneration.current++;
    if (reject) fixture.pending.reject(new Error("old network failure"));
    else fixture.pending.resolve({ wheel: { title: "旧转盘", ownerSetupRequired: false }, notes: [] });
    await task;
    assert.equal(fixture.calls.length, 0);
    assert.equal(fixture.state.ActiveSyncCode, undefined);
    assert.equal(fixture.state.SyncState, "connecting", "a stale response must not overwrite newer state");
    assert.equal(fixture.state.SyncError, "");
    assert.equal(fixture.storage.get("sync-code"), "NEWERCODE");
  }
});

test("switching wheels stores the complete draft and supports cancelling without losing the current wheel", () => {
  const state = {}, savedDrafts = { current: new Map() }, requestGeneration = { current: 4 };
  const draft = { hall: "家园食堂", floor: "一层", dish: "肉蛋堡", price: "5", remark: "少放酱", editingNoteId: "", draftId: "new-draft-id" };
  const bindings = { ...draft, noteDirty: true, draftNoteId: { current: draft.draftId }, actionBusy: { current: false }, activeSyncCode: "SYNCCODE", savedDrafts, requestGeneration, settingsDirty: { current: false }, releasePasswordFocus() {}, cancelSpin() {} };
  for (const key of ["SwitchingWheel", "WheelPanel", "EntryMode", "OwnerCodeInput", "OwnerCodeConfirmation", "WheelTitleInput", "CreateStep", "Message", "SyncError", "SyncState"]) bindings[`set${key}`] = (value) => { state[key] = value; };
  const disconnect = action("disconnectDevice", bindings);
  disconnect();
  assert.deepEqual(plain(savedDrafts.current.get("SYNCCODE")), draft);
  assert.equal(state.SyncState, "locked");
  assert.equal(state.SwitchingWheel, true);
  assert.equal(state.EntryMode, "view");
  assert.equal(requestGeneration.current, 5);
  action("cancelSwitch", { ...bindings, wheel: { title: "原转盘" } })();
  assert.equal(state.SyncState, "ready");
  assert.equal(state.SwitchingWheel, false);
  assert.equal(requestGeneration.current, 6, "cancelling invalidates any pending switch response");
  bindings.actionBusy.current = true;
  disconnect();
  assert.equal(requestGeneration.current, 6, "cannot switch while a write is active");
  bindings.actionBusy.current = false;
  action("disconnectDevice", { ...bindings, noteDirty: false })();
  assert.equal(savedDrafts.current.has("SYNCCODE"), false, "a clean editor removes an obsolete cached draft");
});

test("reopening the same wheel restores its draft rather than a different wheel's input", async () => {
  const fixture = connectionFixture();
  const draft = { hall: "家园食堂", floor: "一层", dish: "肉蛋堡", price: "5", remark: "少放酱", editingNoteId: "", draftId: "retry-draft-id" };
  fixture.bindings.savedDrafts.current.set("SYNCCODE", draft);
  fixture.bindings.savedDrafts.current.set("OTHERONE", { ...draft, dish: "另一道菜" });
  const task = action("connectWithCode", fixture.bindings)(" SYNCCODE ");
  fixture.pending.resolve({ wheel: { title: "转盘", ownerSetupRequired: false }, notes: [] });
  await task;
  for (const [key, value] of Object.entries(draft).filter(([key]) => key !== "draftId")) assert.equal(fixture.state[key[0].toUpperCase() + key.slice(1)], value);
  assert.equal(fixture.bindings.draftNoteId.current, "retry-draft-id");
  assert.equal(fixture.state.ActiveSyncCode, "SYNCCODE");
  assert.equal(fixture.state.WheelPanel, null);
  assert.equal(fixture.state.ActiveOwnerCode, "");
  assert.equal(fixture.state.SyncState, "ready");
});

test("leaving owner mode revokes local owner privileges immediately even when refreshing fails", async () => {
  for (const [allowGuestEdits, ownerSetupRequired, canEdit] of [[false, false, false], [true, false, true], [true, true, false]]) {
    const pending = deferred(), state = { wheel: { isOwner: true, allowGuestEdits, ownerSetupRequired, canEdit: true } };
    const bindings = {
      beginAction: () => 1, requestGeneration: { current: 1 }, settingsDirty: { current: true }, activeSyncCode: "SYNCCODE",
      setActiveOwnerCode: (value) => { state.ownerCode = value; }, setOwnerCodeInput: (value) => { state.ownerInput = value; },
      setWheel: (update) => { state.wheel = update(state.wheel); }, setMessage: (value) => { state.message = value; },
      requestFoodWheel: () => pending.promise, applyPayload: () => assert.fail("failed refresh must not reapply an owner session"), finishAction: (generation) => { state.finished = generation; },
    };
    const task = action("lockOwnerMode", bindings)();
    assert.equal(state.ownerCode, "");
    assert.equal(state.ownerInput, "");
    assert.equal(state.wheel.isOwner, false);
    assert.equal(state.wheel.canEdit, canEdit);
    assert.equal(bindings.settingsDirty.current, false);
    pending.reject(new Error("offline"));
    await task;
    assert.equal(state.wheel.isOwner, false);
    assert.equal(state.wheel.canEdit, canEdit);
    assert.equal(state.finished, 1);
    assert.match(state.message, /已退出主人模式/);
  }
});

test("guest editing is a settings draft until explicitly saved, and discarding never silently runs", () => {
  const settingsDirty = { current: false }, selected = [];
  action("updateGuestEditing", { settingsDirty, setGuestEditsDraft: (value) => selected.push(value) })({ currentTarget: { checked: true } });
  assert.deepEqual(selected, [true]);
  assert.equal(settingsDirty.current, true);
  assert.match(page, /allowGuestEdits: guestEditsDraft/);
  let pending, runs = 0;
  action("confirmDiscard", { noteDirty: true, setPendingAction: (value) => { pending = value; } })("放弃修改", () => { runs++; }, "editor");
  assert.equal(runs, 0);
  assert.equal(pending.area, "editor");
  pending.run();
  assert.equal(runs, 1);
  action("confirmDiscard", { noteDirty: false, setPendingAction: () => assert.fail("clean forms should not prompt") })("继续", () => { runs++; });
  assert.equal(runs, 2);
  assert.doesNotMatch(page, /window\.confirm\(/);
  assert.match(page, /pendingDelete === note\.id/);
  assert.match(page, />保留<\/button>/);
});

test("a saved settings draft no longer triggers a stale before-unload warning", () => {
  const settingsDirty = { current: true };
  const warn = action("warn", { settingsDirty, noteDirty: false, hasOtherDrafts: () => false });
  const event = () => ({ prevented: false, preventDefault() { this.prevented = true; } });
  const dirty = event();
  warn(dirty);
  assert.equal(dirty.prevented, true);
  assert.equal(dirty.returnValue, "");
  settingsDirty.current = false;
  const saved = event();
  warn(saved);
  assert.equal(saved.prevented, false, "the installed handler checks the current dirty ref after save");
  assert.equal(saved.returnValue, undefined);
  const note = event();
  action("warn", { settingsDirty, noteDirty: true, hasOtherDrafts: () => false })(note);
  assert.equal(note.prevented, true, "an unsaved note still receives protection");
});

test("leaving wheel B still protects an unsaved draft cached for wheel A", () => {
  const savedDrafts = { current: new Map([["WHEEL_A", { dish: "未保存的菜", draftId: "draft-a" }]]) };
  const hasOtherDrafts = action("hasOtherDrafts", { savedDrafts, activeSyncCode: "WHEEL_B" });
  const warn = action("warn", { settingsDirty: { current: false }, noteDirty: false, hasOtherDrafts });
  const first = { prevented: false, preventDefault() { this.prevented = true; } };
  assert.equal(hasOtherDrafts(), true);
  warn(first);
  assert.equal(first.prevented, true);
  assert.equal(first.returnValue, "");
  savedDrafts.current.delete("WHEEL_A");
  const saved = { prevented: false, preventDefault() { this.prevented = true; } };
  warn(saved);
  assert.equal(saved.prevented, false, "saving or discarding the other wheel's draft removes the warning");
  savedDrafts.current.set("WHEEL_B", { dish: "当前转盘草稿" });
  assert.equal(hasOtherDrafts(), false, "the active wheel is handled by noteDirty instead of a stale cache entry");
});

test("retrying an ambiguously timed-out new note reuses its id instead of adding a duplicate", async () => {
  const state = {}, requests = [], serverNotes = new Map();
  let uuids = 0;
  const draftNoteId = { current: null }, savedDrafts = { current: new Map([["SYNCCODE", { dish: "肉蛋堡" }]]) };
  const bindings = {
    hall: "家园食堂", floor: "一层", dish: " 肉蛋堡 ", price: "5", remark: " 少放酱 ",
    notes: [], editingNoteId: "", guestName: "", wheel: { canEdit: true, isOwner: true, ownerName: "Lynn" },
    activeSyncCode: "SYNCCODE", activeOwnerCode: "OWNERCODE", draftNoteId, savedDrafts,
    actionBusy: { current: false }, requestGeneration: { current: 0 },
    crypto: { randomUUID: () => `draft-${++uuids}` },
    setWorking: (value) => { state.working = value; }, setFeedbackArea: (value) => { state.area = value; }, setMessage: (value) => { state.message = value; },
    applyPayload: (payload) => { state.payload = payload; },
    requestFoodWheel: async (_syncCode, _ownerCode, init) => {
      assert.equal(init.method, "POST");
      const { note } = JSON.parse(init.body);
      requests.push(note);
      serverNotes.set(note.id, note);
      if (requests.length === 1) throw new Error("response timed out after the server saved the note");
      return { wheel: bindings.wheel, notes: [...serverNotes.values()] };
    },
  };
  for (const field of ["Hall", "Floor", "Dish", "Price", "Remark", "EditingNoteId"]) bindings[`set${field}`] = (value) => { state[field] = value; };
  bindings.beginAction = action("beginAction", bindings);
  bindings.finishAction = action("finishAction", bindings);
  bindings.resetEditor = action("resetEditor", bindings);
  const save = action("saveNote", bindings);
  const event = { preventDefault() {} };
  await save(event);
  assert.equal(serverNotes.size, 1);
  assert.equal(draftNoteId.current, "draft-1");
  assert.equal(state.Dish, undefined, "a failed request does not clear the form");
  assert.equal(savedDrafts.current.has("SYNCCODE"), true);
  assert.equal(state.working, false);
  await save(event);
  assert.deepEqual(requests.map((note) => note.id), ["draft-1", "draft-1"]);
  assert.equal(serverNotes.size, 1, "retry updates the existing row instead of creating a second dish");
  assert.equal(uuids, 1);
  assert.equal(state.payload.notes.length, 1);
  assert.equal(state.payload.notes[0].dish, "肉蛋堡");
  assert.equal(state.payload.notes[0].remark, "少放酱");
  assert.equal(state.Dish, "");
  assert.equal(draftNoteId.current, null, "a confirmed save ends this draft's retry identity");
  assert.equal(savedDrafts.current.has("SYNCCODE"), false);
  await action("saveNote", { ...bindings, dish: "小米粥", price: "2" })(event);
  assert.equal(requests.at(-1).id, "draft-2");
  assert.equal(serverNotes.size, 2, "a subsequent distinct new dish gets its own identity");
  await action("saveNote", { ...bindings, dish: "煎饼", price: "  " })(event);
  assert.equal(requests.at(-1).price, null, "an omitted price is not converted to zero");
  await action("saveNote", { ...bindings, dish: "免费汤", price: "0" })(event);
  assert.equal(requests.at(-1).price, 0, "an explicitly entered zero stays visible as zero");
  assert.match(page, /价格（选填）/);
  assert.match(page, /choice\.price !== null/);
  assert.match(page, /note\.price !== null/);
  assert.match(page, /setPrice\(String\(note\.price \?\? ""\)\)/);
});

test("reduced-motion wheel results appear immediately and every note remains eligible", () => {
  const notes = [{ id: "closed", dish: "已收餐的菜" }, { id: "open", dish: "开餐中的菜" }];
  const state = {}, pendingChoice = { current: null };
  const math = Object.create(Math); math.random = () => 0;
  action("spin", {
    Math: math, notes, spinning: false, pendingChoice, spinTimer: { current: null }, WHEEL_SPIN_DURATION: app.WHEEL_SPIN_DURATION,
    wheelLandingRotation: app.wheelLandingRotation, setRotation: (update) => { state.rotation = update(0); },
    prefersReducedMotion: () => true, finishSpin: () => { state.choice = pendingChoice.current; pendingChoice.current = null; },
    setSpinning: () => assert.fail("reduced motion should not enter a timed spin"),
    window: { setTimeout: () => assert.fail("reduced motion should not wait for the animation") },
  })();
  assert.equal(state.choice.id, "closed");
  assert.ok(Number.isFinite(state.rotation));
});

test("normal wheel uses its shared duration and a second press reveals the existing result", () => {
  const state = {}, pendingChoice = { current: null }, spinTimer = { current: null }, callbacks = [];
  const finishSpin = () => { state.choice = pendingChoice.current; pendingChoice.current = null; };
  const bindings = {
    notes: [{ id: "dish" }], spinning: false, pendingChoice, spinTimer, WHEEL_SPIN_DURATION: app.WHEEL_SPIN_DURATION,
    setRotation() {}, wheelLandingRotation: app.wheelLandingRotation, prefersReducedMotion: () => false, finishSpin,
    setSpinning: (value) => { state.spinning = value; }, window: { setTimeout: (callback, duration) => { callbacks.push(callback); state.duration = duration; return 42; } },
  };
  action("spin", bindings)();
  assert.equal(state.spinning, true);
  assert.equal(state.duration, app.WHEEL_SPIN_DURATION + 30);
  assert.ok(app.WHEEL_SPIN_DURATION > 0 && app.WHEEL_SPIN_DURATION <= 3000);
  assert.equal(spinTimer.current, 42);
  action("spin", { ...bindings, spinning: true })();
  assert.equal(state.choice.id, "dish");
  assert.equal(callbacks.length, 1, "the second press does not choose a new dish or queue another animation");
  assert.match(page, /onTransitionEnd=\{\(event\) => \{ if \(event\.propertyName === "transform"\) finishSpin\(\); \}\}/);
});

test("programmatic scrolling respects reduced motion and safely accepts an absent target", () => {
  for (const reduced of [false, true]) {
    const runtime = loadApp({ window: { matchMedia: () => ({ matches: reduced }) } });
    let options;
    runtime.scrollToElement({ scrollIntoView: (value) => { options = value; } }, "center");
    assert.deepEqual(plain(options), { behavior: reduced ? "instant" : "smooth", block: "center" });
    assert.doesNotThrow(() => runtime.scrollToElement(null));
  }
});
