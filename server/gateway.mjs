import { spawn } from "node:child_process";
import { createHmac, randomBytes, randomUUID, scryptSync, timingSafeEqual } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer, request as createProxyRequest } from "node:http";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { migrateOptionalPrice, parseNotePrice } from "./note-price.mjs";

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const listenHost = process.env.INFO_HUB_LISTEN_HOST || "127.0.0.1";
const listenPort = readPort(process.env.PORT, 3000);
const appHost = process.env.INFO_HUB_APP_HOST || "127.0.0.1";
const appPort = readPort(process.env.INFO_HUB_APP_PORT, 3001);
const dataDirectory = process.env.INFO_HUB_DATA_DIR || "/var/lib/info-hub";
const legacySyncCodeFile = process.env.INFO_HUB_SYNC_CODE_FILE || join(dataDirectory, "sync-code");
const authSecretFile = process.env.INFO_HUB_AUTH_SECRET_FILE || join(dataDirectory, "auth-secret");
const databaseFile = process.env.INFO_HUB_DATABASE_FILE || join(dataDirectory, "notes.sqlite");
const legacyWheelId = "legacy-default";

mkdirSync(dataDirectory, { recursive: true, mode: 0o700 });
const authSecret = loadOrCreateAuthSecret();
const legacySyncCode = loadLegacySyncCode();
const database = new DatabaseSync(databaseFile);

prepareDatabase();
prepareLegacyWheel();

const findWheelStatement = database.prepare(`
  SELECT id, owner_code_hash AS ownerCodeHash, title, owner_name AS ownerName,
         allow_guest_edits AS allowGuestEdits, created_at AS createdAt, updated_at AS updatedAt
  FROM food_wheels
  WHERE sync_code_key = ?
`);
const getWheelStatement = database.prepare(`
  SELECT id, owner_code_hash AS ownerCodeHash, title, owner_name AS ownerName,
         allow_guest_edits AS allowGuestEdits, created_at AS createdAt, updated_at AS updatedAt
  FROM food_wheels
  WHERE id = ?
`);
const createWheelStatement = database.prepare(`
  INSERT INTO food_wheels (
    id, sync_code_key, owner_code_hash, title, owner_name, allow_guest_edits, created_at, updated_at
  ) VALUES (?, ?, ?, ?, ?, 0, ?, ?)
`);
const claimOwnerStatement = database.prepare(`
  UPDATE food_wheels
  SET owner_code_hash = ?, owner_name = ?, updated_at = ?
  WHERE id = ? AND owner_code_hash IS NULL
`);
const updateWheelStatement = database.prepare(`
  UPDATE food_wheels
  SET title = ?, owner_name = ?, allow_guest_edits = ?, updated_at = ?
  WHERE id = ?
`);
const listNotesStatement = database.prepare(`
  SELECT id, hall, floor, dish, price, remark, author,
         created_at AS createdAt, updated_at AS updatedAt
  FROM food_notes
  WHERE wheel_id = ?
  ORDER BY created_at DESC, id DESC
`);
const saveNoteStatement = database.prepare(`
  INSERT INTO food_notes (
    id, wheel_id, hall, floor, dish, price, remark, author, created_at, updated_at
  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  ON CONFLICT(id) DO UPDATE SET
    hall = excluded.hall,
    floor = excluded.floor,
    dish = excluded.dish,
    price = excluded.price,
    remark = excluded.remark,
    author = excluded.author,
    updated_at = excluded.updated_at
  WHERE food_notes.wheel_id = excluded.wheel_id
`);
const deleteNoteStatement = database.prepare("DELETE FROM food_notes WHERE id = ? AND wheel_id = ?");
const countNotesStatement = database.prepare("SELECT COUNT(*) AS count FROM food_notes WHERE wheel_id = ?");
const failedAttempts = new Map();
const successfulCreations = new Map();

const vinextCli = join(projectRoot, "node_modules", "vinext", "dist", "cli.js");
const appProcess = spawn(process.execPath, [vinextCli, "start", "--hostname", appHost, "--port", String(appPort)], {
  cwd: projectRoot,
  env: { ...process.env, PORT: String(appPort) },
  stdio: "inherit",
});

let shuttingDown = false;
appProcess.once("exit", (code, signal) => {
  if (shuttingDown) return;
  console.error(`[info-hub] Web application stopped (${signal || code || "unknown"}).`);
  server.close(() => process.exit(code || 1));
});

const server = createServer(async (request, response) => {
  try {
    const requestUrl = new URL(request.url || "/", `http://${request.headers.host || "localhost"}`);
    if (requestUrl.pathname.startsWith("/api/food-")) {
      await handleFoodRequest(request, response, requestUrl);
      return;
    }
    proxyToApplication(request, response);
  } catch (error) {
    console.error("[info-hub] Request failed:", error);
    const statusCode = Number.isInteger(error?.statusCode) ? error.statusCode : 500;
    sendJson(response, statusCode, { error: statusCode === 500 ? "服务器暂时无法处理请求。" : error.message });
  }
});

server.listen(listenPort, listenHost, () => {
  console.log(`[info-hub] Gateway running at http://${listenHost}:${listenPort}`);
});

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => shutdown(signal));
}

function readPort(value, fallback) {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 && parsed < 65536 ? parsed : fallback;
}

function loadOrCreateAuthSecret() {
  const environmentSecret = process.env.INFO_HUB_AUTH_SECRET?.trim();
  if (environmentSecret) return environmentSecret;

  try {
    const savedSecret = readFileSync(authSecretFile, "utf8").trim();
    if (savedSecret.length >= 32) return savedSecret;
  } catch {
    // The secret is created below on the first run.
  }

  const newSecret = randomBytes(32).toString("hex");
  writeFileSync(authSecretFile, `${newSecret}\n`, { encoding: "utf8", mode: 0o600, flag: "wx" });
  return newSecret;
}

function loadLegacySyncCode() {
  const environmentCode = process.env.INFO_HUB_SYNC_CODE?.trim();
  if (environmentCode) return environmentCode;
  try {
    const savedCode = readFileSync(legacySyncCodeFile, "utf8").trim();
    return savedCode.length >= 6 && savedCode.length <= 200 ? savedCode : "";
  } catch {
    return "";
  }
}

function prepareDatabase() {
  database.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS food_wheels (
      id TEXT PRIMARY KEY,
      sync_code_key TEXT NOT NULL UNIQUE,
      owner_code_hash TEXT,
      title TEXT NOT NULL DEFAULT '我的美食转盘',
      owner_name TEXT NOT NULL DEFAULT '',
      allow_guest_edits INTEGER NOT NULL DEFAULT 0 CHECK (allow_guest_edits IN (0, 1)),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS food_notes (
      id TEXT PRIMARY KEY,
      wheel_id TEXT NOT NULL DEFAULT 'legacy',
      hall TEXT NOT NULL,
      floor TEXT NOT NULL DEFAULT '',
      dish TEXT NOT NULL,
      price REAL CHECK (price IS NULL OR (price >= 0 AND price <= 9999)),
      remark TEXT NOT NULL DEFAULT '',
      author TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT ''
    );
  `);

  const columns = new Set(database.prepare("PRAGMA table_info(food_notes)").all().map((column) => column.name));
  if (!columns.has("wheel_id")) database.exec("ALTER TABLE food_notes ADD COLUMN wheel_id TEXT NOT NULL DEFAULT 'legacy'");
  if (!columns.has("author")) database.exec("ALTER TABLE food_notes ADD COLUMN author TEXT NOT NULL DEFAULT ''");
  if (!columns.has("updated_at")) database.exec("ALTER TABLE food_notes ADD COLUMN updated_at TEXT NOT NULL DEFAULT ''");
  migrateOptionalPrice(database);

  database.exec(`
    CREATE INDEX IF NOT EXISTS idx_food_notes_wheel_created_at
    ON food_notes(wheel_id, created_at DESC);
    PRAGMA optimize;
  `);
}

function prepareLegacyWheel() {
  if (!legacySyncCode) return;
  const now = new Date().toISOString();
  database.prepare(`
    INSERT INTO food_wheels (
      id, sync_code_key, owner_code_hash, title, owner_name, allow_guest_edits, created_at, updated_at
    ) VALUES (?, ?, NULL, '吃过的好吃的', '', 0, ?, ?)
    ON CONFLICT(id) DO UPDATE SET sync_code_key = excluded.sync_code_key
  `).run(legacyWheelId, syncCodeKey(legacySyncCode), now, now);
  database.prepare("UPDATE food_notes SET wheel_id = ? WHERE wheel_id = 'legacy'").run(legacyWheelId);
}

async function handleFoodRequest(request, response, requestUrl) {
  if (requestUrl.pathname === "/api/food-wheels" && request.method === "POST") {
    await createWheel(request, response);
    return;
  }

  const syncCode = readSyncCode(request);
  if (!validSecretLength(syncCode, 6, 200)) {
    sendJson(response, 401, { error: "请输入正确的同步码。" });
    return;
  }
  if (isRateLimited(request, "sync")) {
    sendJson(response, 429, { error: "同步码尝试次数过多，请稍后再试。" });
    return;
  }

  const wheel = findWheel(syncCode);
  if (!wheel) {
    recordFailedAttempt(request, "sync");
    sendJson(response, 404, { error: "没有找到这个同步码对应的转盘。" });
    return;
  }
  clearFailedAttempts(request, "sync");

  if (requestUrl.pathname === "/api/food-wheel/owner" && request.method === "POST") {
    await claimLegacyOwner(request, response, wheel);
    return;
  }

  const ownerCode = readOwnerCode(request);
  let ownerVerified = false;
  if (ownerCode) {
    if (isRateLimited(request, "owner")) {
      sendJson(response, 429, { error: "主人码尝试次数过多，请稍后再试。" });
      return;
    }
    ownerVerified = Boolean(wheel.ownerCodeHash && verifyOwnerCode(ownerCode, wheel.ownerCodeHash));
    if (!ownerVerified) {
      recordFailedAttempt(request, "owner");
      sendJson(response, 401, { error: "主人码不正确。" });
      return;
    }
    clearFailedAttempts(request, "owner");
  }

  if (requestUrl.pathname === "/api/food-notes" && request.method === "GET") {
    sendWheel(response, wheel, ownerVerified);
    return;
  }

  if (requestUrl.pathname === "/api/food-wheel" && request.method === "PATCH") {
    if (!ownerVerified) {
      sendJson(response, 403, { error: "请输入主人码后再修改转盘设置。" });
      return;
    }
    await updateWheel(request, response, wheel);
    return;
  }

  const canEdit = ownerVerified || Boolean(wheel.allowGuestEdits);
  if (requestUrl.pathname === "/api/food-notes" && request.method === "POST") {
    if (!canEdit) {
      sendJson(response, 403, { error: "这个转盘目前只允许主人编辑。" });
      return;
    }
    await saveNotes(request, response, wheel, ownerVerified);
    return;
  }

  const deleteMatch = /^\/api\/food-notes\/([A-Za-z0-9._:-]{1,100})$/.exec(requestUrl.pathname);
  if (deleteMatch && request.method === "DELETE") {
    if (!canEdit) {
      sendJson(response, 403, { error: "这个转盘目前只允许主人编辑。" });
      return;
    }
    deleteNoteStatement.run(deleteMatch[1], wheel.id);
    sendWheel(response, getWheel(wheel.id), ownerVerified);
    return;
  }

  sendJson(response, 405, { error: "不支持这个请求。" }, { Allow: "GET, POST, PATCH, DELETE" });
}

async function createWheel(request, response) {
  if (isRateLimited(request, "create") || isCreationRateLimited(request)) {
    sendJson(response, 429, { error: "创建尝试次数过多，请稍后再试。" });
    return;
  }

  const body = await readJsonBody(request);
  const syncCode = normalizeSecret(body?.syncCode);
  const ownerCode = normalizeSecret(body?.ownerCode);
  const title = cleanText(body?.title || "我的美食转盘", 50);
  const ownerName = cleanText(body?.ownerName, 30);

  if (!validSecretLength(syncCode, 8, 80)) throw badRequest("同步码需要包含 8—80 个字符。");
  if (!validSecretLength(ownerCode, 8, 120)) throw badRequest("主人码需要包含 8—120 个字符。");
  if (syncCode === ownerCode) throw badRequest("主人码不能和同步码相同。");
  if (!title || !ownerName) throw badRequest("请填写转盘名称和主人署名。");
  if (findWheel(syncCode)) {
    recordFailedAttempt(request, "create");
    sendJson(response, 409, { error: "这个同步码已经被使用，请换一个。" });
    return;
  }

  const wheelId = randomUUID();
  const now = new Date().toISOString();
  try {
    createWheelStatement.run(wheelId, syncCodeKey(syncCode), hashOwnerCode(ownerCode), title, ownerName, now, now);
  } catch (error) {
    if (String(error?.code || error?.message).includes("SQLITE_CONSTRAINT")) {
      sendJson(response, 409, { error: "这个同步码刚刚被使用，请换一个。" });
      return;
    }
    throw error;
  }
  clearFailedAttempts(request, "create");
  recordSuccessfulCreation(request);
  sendWheel(response, getWheel(wheelId), true, 201);
}

async function claimLegacyOwner(request, response, wheel) {
  if (wheel.ownerCodeHash) {
    sendJson(response, 409, { error: "这个转盘已经设置过主人码。" });
    return;
  }
  const body = await readJsonBody(request);
  const ownerCode = normalizeSecret(body?.ownerCode);
  const ownerName = cleanText(body?.ownerName, 30);
  if (!validSecretLength(ownerCode, 8, 120)) throw badRequest("主人码需要包含 8—120 个字符。");
  if (normalizeSecret(readSyncCode(request)) === ownerCode) throw badRequest("主人码不能和同步码相同。");
  if (!ownerName) throw badRequest("请填写主人署名。");

  const result = claimOwnerStatement.run(hashOwnerCode(ownerCode), ownerName, new Date().toISOString(), wheel.id);
  if (result.changes !== 1) {
    sendJson(response, 409, { error: "这个转盘刚刚已经设置过主人码。" });
    return;
  }
  sendWheel(response, getWheel(wheel.id), true);
}

async function updateWheel(request, response, wheel) {
  const body = await readJsonBody(request);
  const title = cleanText(body?.title, 50);
  const ownerName = cleanText(body?.ownerName, 30);
  const allowGuestEdits = body?.allowGuestEdits === true ? 1 : 0;
  if (!title || !ownerName) throw badRequest("请填写转盘名称和主人署名。");
  updateWheelStatement.run(title, ownerName, allowGuestEdits, new Date().toISOString(), wheel.id);
  sendWheel(response, getWheel(wheel.id), true);
}

async function saveNotes(request, response, wheel, ownerVerified) {
  const body = await readJsonBody(request);
  const inputNotes = Array.isArray(body?.notes) ? body.notes : body?.note ? [body.note] : [];
  if (!inputNotes.length || inputNotes.length > 300) throw badRequest("一次需要提交 1—300 条有效笔记。");

  const author = ownerVerified ? wheel.ownerName : cleanText(body?.author, 30);
  if (!author) throw badRequest("请填写本次编辑使用的署名。");
  const notes = inputNotes.map((note) => validateFoodNote(note, author));

  database.exec("BEGIN IMMEDIATE");
  try {
    for (const note of notes) {
      const result = saveNoteStatement.run(
        note.id,
        wheel.id,
        note.hall,
        note.floor,
        note.dish,
        note.price,
        note.remark,
        note.author,
        note.createdAt,
        note.updatedAt,
      );
      if (result.changes !== 1) throw badRequest("这条笔记不属于当前转盘。");
    }
    const savedCount = Number(countNotesStatement.get(wheel.id)?.count || 0);
    if (savedCount > 300) throw badRequest("每个转盘最多保存 300 条内容。");
    database.exec("COMMIT");
  } catch (error) {
    database.exec("ROLLBACK");
    throw error;
  }
  sendWheel(response, getWheel(wheel.id), ownerVerified);
}

function findWheel(syncCode) {
  return findWheelStatement.get(syncCodeKey(syncCode));
}

function getWheel(wheelId) {
  return getWheelStatement.get(wheelId);
}

function listNotes(wheelId) {
  return listNotesStatement.all(wheelId);
}

function sendWheel(response, wheel, ownerVerified, statusCode = 200) {
  sendJson(response, statusCode, {
    wheel: {
      title: wheel.title,
      ownerName: wheel.ownerName,
      allowGuestEdits: Boolean(wheel.allowGuestEdits),
      canEdit: ownerVerified || Boolean(wheel.allowGuestEdits),
      isOwner: ownerVerified,
      ownerSetupRequired: !wheel.ownerCodeHash,
    },
    notes: listNotes(wheel.id),
  });
}

function validateFoodNote(input, author) {
  const note = input && typeof input === "object" ? input : {};
  const id = cleanText(note.id || randomUUID(), 100);
  const hall = cleanText(note.hall, 60);
  const floor = cleanText(note.floor, 80, true);
  const dish = cleanText(note.dish, 60);
  const remark = cleanText(note.remark, 200, true);
  const price = parseNotePrice(note.price);
  const createdAt = new Date(note.createdAt || Date.now());
  const updatedAt = new Date(note.updatedAt || Date.now());

  if (!/^[A-Za-z0-9._:-]+$/.test(id) || !hall || !dish || (price !== null && !Number.isFinite(price)) || Number.isNaN(createdAt.getTime()) || Number.isNaN(updatedAt.getTime())) {
    throw badRequest("笔记内容不完整或格式不正确。");
  }

  return { id, hall, floor, dish, price, remark, author, createdAt: createdAt.toISOString(), updatedAt: updatedAt.toISOString() };
}

function syncCodeKey(syncCode) {
  return createHmac("sha256", authSecret).update(normalizeSecret(syncCode)).digest("hex");
}

function hashOwnerCode(ownerCode) {
  const salt = randomBytes(16);
  const hash = scryptSync(ownerCode, salt, 64);
  return `${salt.toString("hex")}:${hash.toString("hex")}`;
}

function verifyOwnerCode(ownerCode, savedHash) {
  const [saltHex, expectedHex] = String(savedHash).split(":");
  if (!saltHex || !expectedHex) return false;
  try {
    const expected = Buffer.from(expectedHex, "hex");
    const actual = scryptSync(ownerCode, Buffer.from(saltHex, "hex"), expected.length);
    return actual.length === expected.length && timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

function readSyncCode(request) {
  const directCode = request.headers["x-sync-code"];
  if (typeof directCode === "string") return decodeSecretHeader(directCode);
  const authorization = request.headers.authorization || "";
  return authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
}

function readOwnerCode(request) {
  const ownerCode = request.headers["x-owner-code"];
  return typeof ownerCode === "string" ? decodeSecretHeader(ownerCode) : "";
}

function decodeSecretHeader(value) {
  try {
    return decodeURIComponent(value);
  } catch {
    return "";
  }
}

function normalizeSecret(value) {
  return typeof value === "string" ? value.trim() : "";
}

function validSecretLength(value, minimum, maximum) {
  const normalized = normalizeSecret(value);
  return normalized.length >= minimum && normalized.length <= maximum;
}

function cleanText(value, maximumLength, optional = false) {
  if (value == null && optional) return "";
  if (typeof value !== "string") return "";
  return value.trim().slice(0, maximumLength);
}

function badRequest(message) {
  return Object.assign(new Error(message), { statusCode: 400 });
}

async function readJsonBody(request) {
  const chunks = [];
  let length = 0;
  for await (const chunk of request) {
    length += chunk.length;
    if (length > 96 * 1024) throw Object.assign(new Error("请求内容过大。"), { statusCode: 413 });
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
  } catch {
    throw badRequest("请求内容不是有效的 JSON。");
  }
}

function clientAddress(request) {
  const forwarded = request.headers["x-forwarded-for"];
  const addresses = (Array.isArray(forwarded) ? forwarded : forwarded?.split(",")) || [];
  return addresses.at(-1)?.trim() || request.socket.remoteAddress || "unknown";
}

function attemptKey(request, bucket) {
  return `${bucket}:${clientAddress(request)}`;
}

function recordFailedAttempt(request, bucket) {
  const key = attemptKey(request, bucket);
  const now = Date.now();
  const previous = failedAttempts.get(key);
  const current = !previous || now - previous.startedAt > 15 * 60_000
    ? { count: 1, startedAt: now }
    : { count: previous.count + 1, startedAt: previous.startedAt };
  failedAttempts.set(key, current);
}

function isRateLimited(request, bucket) {
  const attempt = failedAttempts.get(attemptKey(request, bucket));
  return Boolean(attempt && Date.now() - attempt.startedAt <= 15 * 60_000 && attempt.count >= 10);
}

function clearFailedAttempts(request, bucket) {
  failedAttempts.delete(attemptKey(request, bucket));
}

function isCreationRateLimited(request) {
  const key = clientAddress(request);
  const cutoff = Date.now() - 60 * 60_000;
  const recent = (successfulCreations.get(key) || []).filter((timestamp) => timestamp >= cutoff);
  successfulCreations.set(key, recent);
  return recent.length >= 10;
}

function recordSuccessfulCreation(request) {
  const key = clientAddress(request);
  const recent = successfulCreations.get(key) || [];
  successfulCreations.set(key, [...recent, Date.now()]);
}

function sendJson(response, statusCode, payload, extraHeaders = {}) {
  if (response.headersSent) return;
  response.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    ...extraHeaders,
  });
  response.end(JSON.stringify(payload));
}

function proxyToApplication(request, response) {
  const headers = { ...request.headers, host: `${appHost}:${appPort}` };
  delete headers["proxy-connection"];
  const proxyRequest = createProxyRequest({
    hostname: appHost,
    port: appPort,
    path: request.url,
    method: request.method,
    headers,
  }, (proxyResponse) => {
    response.writeHead(proxyResponse.statusCode || 502, proxyResponse.headers);
    proxyResponse.pipe(response);
  });
  proxyRequest.on("error", () => {
    if (!response.headersSent) response.writeHead(502, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" });
    response.end("网页服务正在启动，请稍后刷新。");
  });
  request.pipe(proxyRequest);
}

function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  server.close(() => {
    database.close();
    process.exit(0);
  });
  appProcess.kill(signal);
  setTimeout(() => process.exit(0), 5_000).unref();
}

process.on("uncaughtException", (error) => {
  console.error("[info-hub] Uncaught error:", error);
  shutdown("SIGTERM");
});
