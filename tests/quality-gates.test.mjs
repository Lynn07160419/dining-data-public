import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import { ESLint } from "eslint";
import ts from "typescript";

function checkedFiles(configName) {
  const configPath = path.resolve(configName);
  const config = ts.readConfigFile(configPath, ts.sys.readFile);
  assert.equal(config.error, undefined);
  const parsed = ts.parseJsonConfigFileContent(config.config, ts.sys, path.dirname(configPath), undefined, configPath);
  assert.deepEqual(parsed.errors, []);
  return new Set(parsed.fileNames.map(file => path.resolve(file)));
}

test("type checking covers browser, build, Worker, D1 and example sources without deployment snapshots", () => {
  const browser = checkedFiles("tsconfig.json");
  const worker = checkedFiles("tsconfig.worker.json");
  for (const file of ["app/page.tsx", "app/dining-map.tsx", "build/sites-vite-plugin.ts", "vite.config.ts"]) assert.ok(browser.has(path.resolve(file)), file);
  for (const file of ["worker/index.ts", "db/index.ts", "examples/d1/app/api/notes/route.ts", "types/cloudflare-env.d.ts"]) assert.ok(worker.has(path.resolve(file)), file);
  assert.ok(!browser.has(path.resolve("worker/index.ts")), "Worker globals must not pollute browser types");
  assert.ok([...browser, ...worker].every(file => path.relative(process.cwd(), file).split(path.sep)[0] !== "work"), "local deployment snapshots are not project sources");
});

test("ESLint checks build scripts and keeps React rules enabled", async () => {
  const eslint = new ESLint();
  for (const file of ["app/page.tsx", "build/sites-vite-plugin.ts", "build/export-progressive-assets.mjs", "tests/ux-state.test.mjs"]) assert.equal(await eslint.isPathIgnored(path.resolve(file)), false, file);
  assert.equal(await eslint.isPathIgnored(path.resolve("work/qa/example.ts")), true);
  const config = await eslint.calculateConfigForFile(path.resolve("app/page.tsx"));
  assert.equal(config.rules["react-hooks/refs"][0], 2);
  assert.equal(config.rules["react-hooks/set-state-in-effect"][0], 2);
});
