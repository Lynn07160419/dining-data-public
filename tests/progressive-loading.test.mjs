import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import { runInNewContext } from "node:vm";
import { gzipSync, gunzipSync } from "node:zlib";
import ts from "typescript";

const source = name => readFileSync(new URL(`../app/${name}.ts`, import.meta.url), "utf8");
const asset = name => readFileSync(new URL(`../public/assets/${name}`, import.meta.url));
const nativeRequire = createRequire(import.meta.url);
function load(name, extra = {}) {
  const compiledModule = { exports: {} };
  runInNewContext(ts.transpileModule(source(name), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText, {
    module: compiledModule, exports: compiledModule.exports, require: nativeRequire,
    TextDecoder, ReadableStream, Response, AbortController, AbortSignal, DecompressionStream, URL,
    ...extra,
  });
  return compiledModule.exports;
}
const tick = () => new Promise(resolve => setImmediate(resolve));
const encode = text => new TextEncoder().encode(text);
const dish = (id, name = "小米粥") => ({ id, name, aliases: [], campus: "燕园校区", hall: "家园食堂", floor: "一层", window: "家常汤粥", meals: ["早餐"] });
const header = total => JSON.stringify({ schemaVersion: 1, menuDate: "2026-12-03", total }) + "\n";
const row = value => JSON.stringify(value) + "\n";

test("the first dish appears before the response ends, including split Chinese bytes", async () => {
  const { readDishStream } = load("progressive-catalog");
  let controller;
  const stream = new ReadableStream({ start(c) { controller = c; } });
  const updates = [];
  const task = readDishStream(stream, progress => updates.push(progress));
  const first = encode(header(2) + row(dish("one")));
  const split = first.indexOf(encode("小")[0]) + 1;
  controller.enqueue(first.slice(0, split));
  await tick();
  assert.equal(updates.length, 0, "partial UTF-8 and JSON must not leak into the UI");
  controller.enqueue(first.slice(split));
  await tick();
  assert.equal(updates[0].catalog.records[0].name, "小米粥");
  assert.equal(updates[0].loaded, 1);
  assert.equal(updates[0].complete, false);
  controller.enqueue(encode(row(dish("two", "黄焖鸡米饭"))));
  controller.close();
  await task;
  assert.equal(updates.at(-1).complete, true);
  assert.equal(updates.at(-1).loaded, 2);
  assert.equal(updates[0].catalog.records.length, 1, "later chunks do not mutate visible snapshots");
});

test("incomplete or duplicated data never claims to be fully loaded", async () => {
  const { readDishStream } = load("progressive-catalog");
  for (const text of [header(2) + row(dish("one")), header(2) + row(dish("one")) + row(dish("one")), header(1) + row(dish("one")) + row(dish("two"))]) {
    const updates = [];
    await assert.rejects(readDishStream(new Response(text).body, value => updates.push(value)), /catalog/);
    assert.equal(updates.some(value => value.complete), false);
  }
});

test("cancelling a stalled stream ends promptly and stops publishing", async () => {
  const { readDishStream } = load("progressive-catalog");
  let controller, cancelled = false;
  const signal = new AbortController(), updates = [];
  const task = readDishStream(new ReadableStream({ start(c) { controller = c; }, cancel() { cancelled = true; } }), value => updates.push(value), signal.signal);
  controller.enqueue(encode(header(2) + row(dish("one"))));
  await tick();
  assert.equal(updates.length, 1);
  signal.abort();
  await assert.rejects(task, error => error.name === "AbortError");
  assert.equal(cancelled, true);
  assert.equal(updates.length, 1);
});

test("compressed catalogue failure falls back only before displaying any records", async () => {
  const requests = [];
  const data = header(1) + row(dish("one"));
  const { loadDishCatalog } = load("progressive-catalog", { fetch: async (path, options) => {
    requests.push(path); assert.equal(options.cache, "no-store");
    return new Response(path.endsWith(".bin") ? "invalid gzip" : data);
  } });
  const updates = [];
  await loadDishCatalog(value => updates.push(value));
  assert.deepEqual(requests, ["/assets/dish-catalog.ndjson.bin", "/assets/dish-catalog.ndjson"]);
  assert.equal(updates.at(-1).complete, true);

  let fetches = 0;
  const partial = load("progressive-catalog", { fetch: async () => { fetches++; return new Response(gzipSync(header(2) + row(dish("one")))); } });
  const partialUpdates = [];
  await assert.rejects(partial.loadDishCatalog(value => partialUpdates.push(value)), /incomplete/);
  assert.ok(partialUpdates.some(value => value.loaded === 1));
  assert.equal(fetches, 1, "do not flash/restart an already displayed partial list");
});

test("older browsers receive the same complete menu without decompression support", async () => {
  const requests = [];
  const { loadDishCatalog } = load("progressive-catalog", { DecompressionStream: undefined, fetch: async path => { requests.push(path); return new Response(header(1) + row(dish("one"))); } });
  const updates = [];
  await loadDishCatalog(value => updates.push(value));
  assert.deepEqual(requests, ["/assets/dish-catalog.ndjson"]);
  assert.equal(updates.at(-1).catalog.records[0].name, "小米粥");
});

test("derived assets preserve every source record and keep the first question identical", () => {
  const original = JSON.parse(asset("dish-catalog.json"));
  const lines = asset("dish-catalog.ndjson").toString().trim().split("\n").map(line => JSON.parse(line));
  assert.equal(lines[0].total, original.records.length);
  assert.equal(lines[0].menuDate, original.menuDate);
  const byId = items => [...items].sort((a, b) => a.id.localeCompare(b.id));
  assert.deepEqual(byId(lines.slice(1)), byId(original.records));
  assert.equal(gunzipSync(asset("dish-catalog.ndjson.bin")).toString(), asset("dish-catalog.ndjson").toString());
  assert.deepEqual(JSON.parse(gunzipSync(asset("dish-preferences.bin"))), JSON.parse(asset("dish-preferences.json")));
  assert.ok(asset("dish-catalog.ndjson.bin").length < asset("dish-catalog.json").length * .2);
  const { OutsideCatalog } = load("outside-food");
  const first = new OutsideCatalog(JSON.parse(asset("outside-foods.json"))).explore([]);
  const preview = JSON.parse(asset("outside-food-preview.json"));
  assert.equal(preview.count, first.count);
  assert.deepEqual(preview.question, JSON.parse(JSON.stringify(first.question)));
  assert.ok(asset("outside-food-preview.json").length < 2048);
  const locations = new Set(lines.slice(1, 65).map(row => `${row.hall}/${row.floor}/${row.window}`));
  assert.ok(locations.size > 20, "early batches do not consist of one window's entire menu");
});

test("map warmup and opening share code/config work, then retry failed requests", async () => {
  let fetches = 0, imports = 0, release;
  const links = [];
  const document = { querySelector: () => links[0] ?? null, createElement: () => ({ dataset: {} }), head: { append: link => links.push(link) } };
  const resources = load("map-resources", {
    document, require: id => { assert.equal(id, "leaflet"); imports++; return { map() {} }; },
    fetch: async path => { assert.equal(path, "/assets/dining-map-settings.json"); fetches++; return new Promise(resolve => { release = resolve; }); },
  });
  resources.warmMapResources();
  const first = resources.loadMapResources(), second = resources.loadMapResources();
  assert.equal(first, second);
  await tick();
  assert.equal(fetches, 1); assert.equal(imports, 1);
  release(new Response(JSON.stringify({ tileUrl: "https://tile.openstreetmap.org/{z}/{x}/{y}.png", maxZoom: 19 })));
  await first;
  resources.warmMapResources();
  await tick();
  assert.equal(fetches, 1);
  assert.equal(links.length, 1);
  assert.equal(links[0].rel, "preconnect");
  assert.equal(links[0].href, "https://tile.openstreetmap.org");
  const attempts = load("map-resources", { require: () => ({}), fetch: async () => { throw new Error("offline"); } });
  await assert.rejects(attempts.loadMapResources(), /offline/);
  assert.notEqual(attempts.loadMapResources(), first);
  await assert.rejects(attempts.loadMapResources(), /offline/);
});

test("speculative map work is viewport/idle based and respects data saving", () => {
  let observe = 0, disconnect = 0, callback, idle, warmed = 0;
  const setup = connection => load("map-resources", {
    navigator: { connection }, document: { visibilityState: "visible", readyState: "complete" },
    window: { requestIdleCallback: cb => { idle = cb; return 1; }, clearTimeout() {}, cancelIdleCallback() {}, removeEventListener() {} },
    IntersectionObserver: class { constructor(cb) { callback = cb; } observe() { observe++; } disconnect() { disconnect++; } },
  });
  for (const connection of [{ saveData: true }, { effectiveType: "2g" }, { effectiveType: "slow-2g" }]) setup(connection).scheduleMapWarmup({}, () => warmed++);
  assert.equal(observe, 0);
  const cleanup = setup({ effectiveType: "4g" }).scheduleMapWarmup({}, () => warmed++);
  assert.equal(observe, 1); assert.equal(warmed, 0);
  callback([{ isIntersecting: true }]);
  assert.equal(disconnect, 1); assert.equal(warmed, 0);
  idle(); assert.equal(warmed, 1);
  cleanup(); idle(); assert.equal(warmed, 1);
});

test("map starts at the requested viewport and only refreshes changed popup labels", () => {
  const map = readFileSync(new URL("../app/dining-map.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(map, /\}\)\.setView\(CAMPUS_MAPS\["燕园校区"\]/);
  assert.match(map, /trackResize: false/);
  assert.match(map, /updateWhenIdle: true/);
  assert.match(map, /updateWhenZooming: false/);
  assert.ok(map.indexOf("tiles.current.addTo(instance)") > map.indexOf("instance.fitBounds("));
  assert.match(map, /if \(node.textContent !== label\)/);
  assert.match(map, /\[hasOpened, loadAttempt\]/, "closing/reopening does not recreate the map");
  assert.match(map, /viewportKey\}\|\$\{points.length \? "results" : "empty"\}/, "streaming new pins does not reset a user's map position");
  assert.match(map, /setReady\(\+\+mapRevision.current\)/, "every replacement map triggers the viewport effect even with retained React state");
  assert.match(map, /!instance \|\| !fittedViewKey.current \|\| !mapCanMeasure/);
  assert.doesNotMatch(source("map-resources"), /fetch\(.*tileUrl|tileLayer\(|\.png/);
});

test("loading does not discard in-flight work, history, or early answers", () => {
  const page = readFileSync(new URL("../app/page.tsx", import.meta.url), "utf8");
  const recommendation = readFileSync(new URL("../app/food-recommendation-panel.tsx", import.meta.url), "utf8");
  const outside = readFileSync(new URL("../app/outside-food-panel.tsx", import.meta.url), "utf8");
  assert.match(page, /previous.attempt === catalogRetry/);
  assert.match(page, /useEffect\(\(\) => \(\) => \{ catalogRequest.current\?\.controller.abort\(\); \}, \[\]\)/);
  assert.match(page, /catalogState === "ready"\)/, "fuzzy matches wait for an actually complete catalogue");
  assert.match(recommendation, /restoreHistory\(storedHistory, all, !loading && !error && all.length > 0\)/);
  assert.match(outside, /e.data.requestId!==serial.current/);
  assert.match(outside, /disabled=\{waitingForQuestion\}/);
});
