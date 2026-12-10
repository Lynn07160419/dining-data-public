import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import test from "node:test";
import { runInNewContext } from "node:vm";
import ts from "typescript";

const require = createRequire(import.meta.url);
const source = await readFile(new URL("../app/dining-map.tsx", import.meta.url), "utf8");
const resources = await readFile(new URL("../app/map-resources.ts", import.meta.url), "utf8");
const compiledModule = { exports: {} };
const javascript = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } }).outputText;
runInNewContext(javascript, { module: compiledModule, exports: compiledModule.exports, require: (id) => id.startsWith("./") ? {} : require(id) });
const map = compiledModule.exports;

test("unknown map hours never become a closed marker", () => {
  const entries = (...states) => states.map((state) => ({ hall: "测试食堂", state, stateLabel: "", schedule: "" }));
  assert.equal(map.mapPinState(entries("unknown")), "unknown");
  assert.equal(map.mapPinState(entries("finished", "unknown")), "unknown");
  assert.equal(map.mapPinState(entries("uncertain", "pending")), "unknown");
  assert.equal(map.mapPinState([]), "unknown");
  assert.equal(map.mapPinState(entries("closed", "reservation")), "other");
  assert.equal(map.mapPinState(entries("finished", "later")), "later");
  assert.equal(map.mapPinState(entries("unknown", "open")), "open");
});

test("collapsed and zero-size maps are not measured", () => {
  assert.equal(map.mapCanMeasure(true, 320, 280), true);
  for (const values of [[false, 320, 280], [true, 0, 280], [true, 320, 0], [true, -1, 280], [true, Infinity, 280]]) {
    assert.equal(map.mapCanMeasure(...values), false);
  }
  assert.match(source, /activeRef\.current = active/);
  assert.match(source, /mapCanMeasure\(activeRef\.current, rect\.width, rect\.height\)/);
  assert.match(source, /if \(resizedExistingView && !canvasResized\) return/);
  assert.match(source, /if \(lastPositionKey\.current === drawnPositionKey\) return/);
});

test("opening-status updates retain marker geometry and an already-open popup", () => {
  const point = { place: { id: "hall-1", lat: 39.99, lon: 116.31 }, entries: [{ hall: "测试食堂", outlet: "一层", state: "open", stateLabel: "正在开餐", schedule: "11:00—13:00" }] };
  const args = ["燕园校区", 17, undefined, { width: 320, height: 280 }];
  const key = map.mapMarkerLayoutKey([point], ...args);
  const changedStatus = { ...point, entries: [{ ...point.entries[0], state: "finished", stateLabel: "今日结束" }] };
  assert.equal(map.mapMarkerLayoutKey([changedStatus], ...args), key);
  const changedFloor = { ...point, entries: [{ ...point.entries[0], outlet: "二层" }] };
  assert.notEqual(map.mapMarkerLayoutKey([changedFloor], ...args), key);
  assert.notEqual(map.mapMarkerLayoutKey([point], "燕园校区", 18, undefined, args[3]), key);
  assert.notEqual(map.mapMarkerLayoutKey([point], ...args.slice(0, 3), { width: 600, height: 280 }), key);
  assert.match(source, /if \(renderedLayoutKey\.current === layoutKey\)/);
  assert.match(source, /if \(popupChanged && popup && pin\.marker\.isPopupOpen\(\)\) updateMapPopupWithoutPan\(popup\)/);
  assert.match(source, /if \(node\.textContent !== label\)/);
});

test("popup refresh suppresses auto-pan and restores the existing policy", () => {
  let updates = 0;
  const popup = { options: { autoPan: true }, update() { assert.equal(this.options.autoPan, false); updates++; } };
  map.updateMapPopupWithoutPan(popup);
  assert.equal(updates, 1);
  assert.equal(popup.options.autoPan, true);
  const failingPopup = { options: { autoPan: undefined }, update() { throw new Error("test"); } };
  assert.throws(() => map.updateMapPopupWithoutPan(failingPopup), /test/);
  assert.equal(failingPopup.options.autoPan, undefined);
});

test("map motion follows reduced-motion and failures retry inline", () => {
  assert.equal(map.mapMotionOptions(true).animate, false);
  assert.equal(map.mapMotionOptions(false).animate, true);
  assert.ok(map.mapMotionOptions(false).duration <= .3);
  assert.match(source, /matchMedia\("\(prefers-reduced-motion: reduce\)"\)/);
  assert.match(source, /preference\.addEventListener\("change", update\)/);
  assert.match(source, /preference\.removeEventListener\("change", update\)/);
  assert.match(source, /await loadMapResources\(\)/);
  assert.match(resources, /fetch\("\/assets\/dining-map-settings\.json", \{ signal: AbortSignal.timeout\(15_000\), cache: "no-cache" \}\)/);
  assert.match(source, /setError\("地图暂时无法加载"\)/);
  assert.match(source, /setLoadAttempt\(\(attempt\) => attempt \+ 1\)/);
  assert.doesNotMatch(source, /地图配置暂时无法读取|地图配置无效/);
});

test("documented Nginx substitutions resolve assets once under /dining without a duplicate prefix", async () => {
  const catalog = await readFile(new URL("../app/progressive-catalog.ts", import.meta.url), "utf8");
  // Nginx also prefixes vinext's /_next/ build assets under /dining/.
  // Nginx processes the original response once, not its replacement output.
  const rewrite = (text) => text.replace(/\/_next\/|\/assets\/|"assets\//g, (match) => match === "/_next/" ? "/dining/_next/" : match === "/assets/" ? "/dining/assets/" : '"dining/assets/');
  for (const [code, file] of [[resources, "dining-map-settings.json"], [catalog, "dish-catalog.ndjson.bin"], [catalog, "dish-catalog.ndjson"], [catalog, "dish-preferences.bin"]]) {
    const path = code.match(new RegExp(`fetch\\("([^"\\n]*${file.replaceAll(".", "\\.")})"`))?.[1];
    assert.equal(path, `/assets/${file}`, `${file} uses a root-relative source path`);
    assert.equal(new URL(path, "http://127.0.0.1:3000/").pathname, `/assets/${file}`);
    const deployedLiteral = rewrite(JSON.stringify(path));
    const deployedPath = JSON.parse(deployedLiteral);
    for (const base of ["https://example.test/dining/", "https://example.test/dining/?preview=test"]) {
      const url = new URL(deployedPath, base);
      assert.equal(url.origin, "https://example.test");
      assert.equal(url.pathname, `/dining/assets/${file}`);
      assert.doesNotMatch(url.pathname, /\/dining\/dining\//);
    }
  }
  const preloadDependency = JSON.parse(rewrite('"assets/map-chunk.js"'));
  const preloadUrl = new URL(`/${preloadDependency}`, "https://example.test/dining/");
  assert.equal(preloadUrl.href, "https://example.test/dining/assets/map-chunk.js", "Vite adds only one leading slash to a rewritten relative preload dependency");
  const builtChunk = JSON.parse(rewrite('"/_next/static/chunks/example.js"'));
  assert.equal(new URL(builtChunk, "https://example.test/dining/").pathname, "/dining/_next/static/chunks/example.js");
});

test("uses Tianditu vector tiles plus Chinese labels only when a valid browser key is configured", () => {
  const compiled = { exports: {} };
  runInNewContext(ts.transpileModule(resources, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText, { module: compiled, exports: compiled.exports, require: () => ({}), URL, encodeURIComponent });
  const { mapTileSource } = compiled.exports;
  const osm = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
  for (const tianditu of [undefined, { key: "" }, { key: "not-a-key" }]) {
    const fallback = mapTileSource({ tileUrl: osm, tianditu });
    assert.equal(fallback.base, osm);
    assert.equal(fallback.label, undefined);
    assert.match(fallback.attribution, /OpenStreetMap contributors/);
  }
  const key = "0123456789abcdef0123456789abcdef";
  const source = mapTileSource({ tileUrl: osm, tianditu: { key, approval: "GS(0000)0000号<script>" } });
  assert.match(source.base, /^https:\/\/t\{s\}\.tianditu\.gov\.cn\/vec_w\/wmts\?[^ ]*LAYER=vec&[^ ]*TILEMATRIX=\{z\}&TILEROW=\{y\}&TILECOL=\{x\}&tk=0123456789abcdef0123456789abcdef$/);
  assert.match(source.label, /\/cva_w\/wmts\?[^ ]*LAYER=cva&/);
  assert.deepEqual([...source.subdomains], ["0", "1", "2", "3", "4", "5", "6", "7"]);
  assert.equal(source.maxNativeZoom, 18);
  assert.match(source.attribution, /天地图<\/a> GS\(0000\)0000号script$/);
  assert.equal(source.preconnect, "https://t0.tianditu.gov.cn");
});
