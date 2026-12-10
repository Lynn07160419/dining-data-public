import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { assertBuildAllowed, buildBlockReasons } from "../build/build-safety.mjs";

const GIB = 1024 ** 3;
const safe = {
  cwd: "/home/runner/work/dining-data",
  platform: "linux",
  productionService: false,
  productionHost: false,
  productionData: false,
  memoryTotal: 8 * GIB,
  memoryAvailable: 6 * GIB,
};

test("permits an adequately sized independent build runner", () => {
  assert.deepEqual(buildBlockReasons(safe), []);
  assert.doesNotThrow(() => assertBuildAllowed(safe));
});

test("rejects every production marker even with abundant memory", () => {
  for (const marker of ["productionService", "productionHost", "productionData"]) {
    assert.throws(() => assertBuildAllowed({ ...safe, [marker]: true }), /BUILD_BLOCKED/);
  }
});

test("rejects both live and staging paths, including their subdirectories", () => {
  for (const cwd of [
    "/var/www/info-hub",
    "/var/www/info-hub/app",
    "/var/www/info-hub-release-20261124-mobile-map-fix",
    "/var/www/info-hub-release-20261124-mobile-map-fix/build",
  ]) {
    assert.throws(() => assertBuildAllowed({ ...safe, cwd }), /服务器发布暂存目录/);
  }
});

test("rejects insufficient physical or container-limited memory", () => {
  for (const memoryTotal of [1.6 * GIB, 2 * GIB, 4 * GIB - 1, NaN]) {
    assert.throws(() => assertBuildAllowed({ ...safe, memoryTotal }), /4 GiB/);
  }
});

test("rejects insufficient or unknown Linux available memory", () => {
  for (const memoryAvailable of [66 * 1024 ** 2, 2 * GIB - 1, null, NaN]) {
    assert.throws(() => assertBuildAllowed({ ...safe, memoryAvailable }), /2 GiB/);
  }
  assert.doesNotThrow(() => assertBuildAllowed({ ...safe, memoryTotal: 4 * GIB, memoryAvailable: 2 * GIB }));
});

test("does not interpret macOS free pages as Linux MemAvailable", () => {
  assert.doesNotThrow(() => assertBuildAllowed({ ...safe, platform: "darwin", memoryAvailable: null }));
});

test("CLI rejects a production host before loading the bundler; CI is not a bypass", () => {
  const result = spawnSync(process.execPath, [fileURLToPath(new URL("../build/build-safety.mjs", import.meta.url))], {
    encoding: "utf8",
    env: { ...process.env, INFO_HUB_BUILD_HOST: "production", CI: "true" },
    timeout: 5000,
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /BUILD_BLOCKED/);
  assert.equal(result.stdout, "");
});

test("npm builds and direct Vite builds both have safety gates; runtime starts do not", () => {
  const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  assert.match(pkg.scripts.build, /^node build\/build-safety\.mjs && /);
  assert.match(pkg.scripts.test, /^npm run build && /);
  assert.equal(pkg.scripts["test:safety"], "node --test tests/build-safety.test.mjs");
  assert.doesNotMatch(pkg.scripts.start, /build-safety|vinext build/);
  const config = readFileSync(new URL("../vite.config.ts", import.meta.url), "utf8");
  assert.match(config, /if \(command === "build"\) assertBuildAllowed\(\);/);
  assert.ok(config.indexOf('if (command === "build")') < config.indexOf('await import("@cloudflare/vite-plugin")'));
});
