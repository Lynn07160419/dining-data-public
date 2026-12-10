import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";

async function availablePort() {
  const server = createServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const port = server.address().port;
  server.close();
  await once(server, "close");
  return port;
}

test("the built gateway preserves wheel permissions and notes across a restart", { timeout: 60_000 }, async (t) => {
  const dataDirectory = await mkdtemp(join(tmpdir(), "info-hub-integration-"));
  const port = await availablePort();
  const base = `http://127.0.0.1:${port}`;
  let processUnderTest;
  let logs = "";

  async function stop() {
    if (!processUnderTest || processUnderTest.exitCode !== null || processUnderTest.signalCode !== null) return;
    const exited = once(processUnderTest, "exit");
    processUnderTest.kill("SIGTERM");
    await exited;
  }

  t.after(async () => {
    await stop();
    await rm(dataDirectory, { recursive: true, force: true });
  });

  async function start() {
    let appPort = await availablePort();
    while (appPort === port) appPort = await availablePort();
    processUnderTest = spawn(process.execPath, ["server/gateway.mjs"], {
      cwd: process.cwd(),
      env: {
        PATH: process.env.PATH,
        HOME: process.env.HOME,
        NODE_ENV: "production",
        PORT: String(port),
        INFO_HUB_APP_PORT: String(appPort),
        INFO_HUB_DATA_DIR: dataDirectory,
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    for (const stream of [processUnderTest.stdout, processUnderTest.stderr]) {
      stream.on("data", (chunk) => { logs = (logs + chunk.toString()).slice(-20_000); });
    }
    const deadline = Date.now() + 30_000;
    while (Date.now() < deadline) {
      if (processUnderTest.exitCode !== null) assert.fail(`gateway exited before becoming ready:\n${logs}`);
      try {
        const response = await fetch(base);
        if (response.status === 200) {
          assert.match(await response.text(), /饭桶北大/);
          return;
        }
      } catch {
        // The isolated gateway is still starting.
      }
      await delay(200);
    }
    assert.fail(`gateway did not become ready:\n${logs}`);
  }

  async function request(path, { method = "GET", owner = false, sync = true, body } = {}) {
    const headers = {};
    if (sync) headers["x-sync-code"] = "integration-sync";
    if (owner) headers["x-owner-code"] = "integration-owner";
    if (body) headers["content-type"] = "application/json";
    const response = await fetch(`${base}${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
    return { status: response.status, body: await response.json() };
  }

  await start();
  assert.equal((await request("/api/food-notes", { sync: false })).status, 401);
  const created = await request("/api/food-wheels", {
    method: "POST", sync: false,
    body: { title: "本地测试转盘", ownerName: "测试", syncCode: "integration-sync", ownerCode: "integration-owner" },
  });
  assert.equal(created.status, 201);
  assert.equal(created.body.wheel.isOwner, true);

  const note = { id: "integration-note", hall: "家园食堂", floor: "一层", dish: "本地测试菜", price: null, remark: "保留测试备注" };
  assert.equal((await request("/api/food-notes", { method: "POST", body: { note, author: "访客" } })).status, 403);
  const saved = await request("/api/food-notes", { method: "POST", owner: true, body: { note } });
  assert.equal(saved.status, 200);
  assert.equal(saved.body.notes[0].price, null);
  assert.equal(saved.body.notes[0].remark, "保留测试备注");

  const settings = await request("/api/food-wheel", {
    method: "PATCH", owner: true,
    body: { title: "本地测试转盘", ownerName: "测试", allowGuestEdits: true },
  });
  assert.equal(settings.status, 200);
  assert.equal(settings.body.wheel.allowGuestEdits, true);
  const guest = await request("/api/food-notes", {
    method: "POST", body: { note: { id: "guest-note", hall: "学一食堂", dish: "访客测试菜", price: 5 }, author: "访客" },
  });
  assert.equal(guest.status, 200);
  assert.equal(guest.body.notes.length, 2);

  await stop();
  await start();
  const restored = await request("/api/food-notes");
  assert.equal(restored.status, 200);
  assert.equal(restored.body.wheel.allowGuestEdits, true);
  assert.equal(restored.body.notes.length, 2);
  assert.equal(restored.body.notes.find((entry) => entry.id === "integration-note").remark, "保留测试备注");
  assert.equal((await request("/api/food-notes/guest-note", { method: "DELETE" })).body.notes.length, 1);
});
