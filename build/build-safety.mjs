import { existsSync, readFileSync, realpathSync } from "node:fs";
import { totalmem } from "node:os";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const GIB = 1024 ** 3;
export const MIN_BUILD_MEMORY = 4 * GIB;
export const MIN_AVAILABLE_MEMORY = 2 * GIB;

function readText(path) {
  try {
    return readFileSync(path, "utf8").trim();
  } catch {
    return null;
  }
}

function finiteMemoryLimit(value) {
  if (!value || value === "max") return null;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

export function readBuildContext() {
  let cwd = process.cwd();
  try {
    cwd = realpathSync(cwd);
  } catch {
    // The path checks still apply if a checkout has just been moved.
  }
  let memoryTotal = totalmem();
  let memoryAvailable = null;
  if (process.platform === "linux") {
    const meminfo = readText("/proc/meminfo");
    const available = meminfo?.match(/^MemAvailable:\s+(\d+)\s+kB$/m);
    if (available) memoryAvailable = Number(available[1]) * 1024;
    const limits = [
      ["/sys/fs/cgroup/memory.max", "/sys/fs/cgroup/memory.current"],
      ["/sys/fs/cgroup/memory/memory.limit_in_bytes", "/sys/fs/cgroup/memory/memory.usage_in_bytes"],
    ];
    for (const [limitPath, usedPath] of limits) {
      const limit = finiteMemoryLimit(readText(limitPath));
      if (limit === null) continue;
      memoryTotal = Math.min(memoryTotal, limit);
      const usedText = readText(usedPath);
      const used = usedText === null ? NaN : Number(usedText);
      if (Number.isFinite(used) && used >= 0 && memoryAvailable !== null) {
        memoryAvailable = Math.min(memoryAvailable, Math.max(0, limit - used));
      } else {
        memoryAvailable = null;
      }
    }
  }
  return {
    cwd,
    platform: process.platform,
    productionService: existsSync("/etc/systemd/system/info-hub.service"),
    productionHost: process.env.INFO_HUB_BUILD_HOST === "production",
    productionData: process.env.INFO_HUB_DATA_DIR === "/var/lib/info-hub",
    memoryTotal,
    memoryAvailable,
  };
}

export function buildBlockReasons(context) {
  const reasons = [];
  if (context.productionService || context.productionHost || context.productionData) {
    reasons.push("生产服务器只接收预构建产物，不运行构建或包含构建的测试。");
  }
  if (/^\/var\/www\/info-hub(?:\/|$|-release(?:-|\/|$))/.test(context.cwd)) {
    reasons.push("不能在食堂正式目录或服务器发布暂存目录中构建。");
  }
  if (!Number.isFinite(context.memoryTotal) || context.memoryTotal < MIN_BUILD_MEMORY) {
    reasons.push("构建环境至少需要 4 GiB 内存；交换空间不计入。");
  }
  if (context.platform === "linux" &&
      (!Number.isFinite(context.memoryAvailable) || context.memoryAvailable < MIN_AVAILABLE_MEMORY)) {
    reasons.push("Linux 构建环境至少需要 2 GiB 可用内存，且必须能读取内存余量。");
  }
  return reasons;
}

export function assertBuildAllowed(context = readBuildContext()) {
  const reasons = buildBlockReasons(context);
  if (reasons.length === 0) return;
  throw new Error(`[BUILD_BLOCKED] ${reasons.join(" ")} 请改用本地或独立 CI 构建，参阅 deploy/README.md。`);
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  try {
    assertBuildAllowed();
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
