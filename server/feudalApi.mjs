import { execFile, spawn } from "node:child_process";
import { existsSync, promises as fs } from "node:fs";
import path from "node:path";
import os from "node:os";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { randomUUID } from "node:crypto";
import { brotliCompress, constants as zlibConstants, gzip } from "node:zlib";
import { casWrite } from "./revStore.mjs";
import { handleFeudalExact } from "./feudal-exact-proxy.mjs";
import { handleFeudal3dSketchTo3d } from "./feudal3dSketchTo3d.mjs";
import { handleFeudal3dAiChat } from "./feudal3dAiChat.mjs";
import { handleFeudal3dDevinChat } from "./feudal3dDevinChat.mjs";
import { handleFeudalAiPublic } from "./feudalAiPublic.mjs";
import {
  fetchJlcList,
  fetchLazyList,
  getLazy3dReferenceGlb,
  getLazy3dReferenceJob,
  startLazy3dReferenceJob,
} from "./lazy3dReference.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const execFileAsync = promisify(execFile);
const brotliCompressAsync = promisify(brotliCompress);
const gzipAsync = promisify(gzip);
const ALLOW_ORIGIN = "*";
const REPO_ROOT = path.resolve(__dirname, "../..");
const FEUDAL_ROOT = path.resolve(__dirname, "..");

/**
 * /api/chat-artifact 读项目文件走 WiFi 到平板时是最大瓶颈：四足机器人 .f3d.json 原文 9.8 MB，
 * 平板上传下来要近 20 s。JSON 这类文本按 Accept-Encoding 压一下（brotli 约 1.1 MB / gzip 1.9 MB），
 * 浏览器 fetch 会自动解压，页面读到的是同一段文本。按 路径+mtime+大小+编码 缓存，同一项目重复打开不再压。
 */
const ARTIFACT_COMPRESS_EXT = new Set([".json", ".svg", ".dxf"]);
const ARTIFACT_COMPRESS_MIN_BYTES = 1024;
const ARTIFACT_COMPRESS_CACHE_MAX = 8;
const artifactCompressedCache = new Map();

function artifactEncodingFor(req) {
  const accept = String(req.headers["accept-encoding"] || "");
  if (/\bbr\b/i.test(accept)) return "br";
  if (/\bgzip\b/i.test(accept)) return "gzip";
  return "";
}

function compressArtifact(buf, encoding) {
  return encoding === "br"
    ? brotliCompressAsync(buf, { params: { [zlibConstants.BROTLI_PARAM_QUALITY]: 5 } })
    : gzipAsync(buf, { level: 6 });
}

function stripBom(raw) {
  return raw && raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw;
}

async function readJsonFileOrNull(filePath) {
  try {
    const raw = await fs.readFile(filePath, "utf8");
    const text = stripBom(raw);
    if (!text.trim()) return null;
    return JSON.parse(text);
  } catch (err) {
    if (err && typeof err === "object" && err.code === "ENOENT") return null;
    throw err;
  }
}

async function writeJsonAtomic(filePath, value) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  await fs.writeFile(tmp, `${JSON.stringify(value, null, 2)}\n`, "utf8");
  await fs.rename(tmp, filePath);
}

function attachRev(parsed) {
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return parsed;
  const n = Number(parsed.rev);
  parsed.rev = Number.isFinite(n) ? n : 0;
  return parsed;
}

function json(res, statusCode, body) {
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Origin": ALLOW_ORIGIN,
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Access-Control-Allow-Methods": "GET, POST, PUT, OPTIONS",
  });
  res.end(JSON.stringify(body));
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => {
      try {
        const raw = Buffer.concat(chunks).toString("utf8");
        resolve(raw ? JSON.parse(raw) : {});
      } catch (err) {
        reject(err);
      }
    });
    req.on("error", reject);
  });
}

function readRawBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

async function writeGbkFile(filePath, content) {
  if (process.platform !== "win32") {
    await fs.writeFile(filePath, content, "utf8");
    return;
  }
  const tmp = `${filePath}.${process.pid}.utf8tmp`;
  await fs.writeFile(tmp, content, "utf8");
  const ps = [
    "$utf8 = New-Object System.Text.UTF8Encoding $false",
    "$enc = [Text.Encoding]::GetEncoding(936)",
    `$t = [IO.File]::ReadAllText(${JSON.stringify(tmp)}, $utf8)`,
    `[IO.File]::WriteAllText(${JSON.stringify(filePath)}, $t, $enc)`,
  ].join("; ");
  try {
    await execFileAsync("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", ps], {
      timeout: 120000,
      windowsHide: true,
    });
  } finally {
    await fs.unlink(tmp).catch(() => undefined);
  }
}


/** Agent 拉当前窗口模型图：前端 Feudal3D 页 POST 截图，GET 等待后回 PNG/JPEG */
const FEUDAL3D_VIEW_DIR = (process.env.SW_DATA_DIR ?? "E:\\my_data").trim() || "E:\\my_data"; // my_data 根每台电脑用 SW_DATA_DIR 自设，不进 git（与 C# 插件、server/*.mjs 同一变量）
const FEUDAL3D_VIEW_IMAGE = path.join(FEUDAL3D_VIEW_DIR, "feudal3d_view.png");
const FEUDAL3D_VIEW_JSON = path.join(FEUDAL3D_VIEW_DIR, "feudal3d_view.json");
const FEUDAL3D_LAST_JSON = path.join(FEUDAL3D_VIEW_DIR, "feudal3d_last.json");
/** ?doc=<key> 模型文档分档：各窗口各画各的存 feudal3d_doc_<key>.json；空/非法 key 落共享档 */
function feudal3dDocFile(raw) {
  const key = String(raw ?? "").trim();
  if (!/^[A-Za-z0-9_-]{1,80}$/.test(key)) return FEUDAL3D_LAST_JSON;
  return path.join(FEUDAL3D_VIEW_DIR, `feudal3d_doc_${key}.json`);
}
/** 浏览器没有本机读盘能力时，经 chat-proxy 列出这几处的 .f3d.json。models 与 ts-assistant 仓库放在一起。 */
const FEUDAL3D_PROJECT_DIRS = ["C:\\my_data\\feudal3d_projects", "E:\\my_data\\feudal3d_projects"];
const FEUDAL3D_MODELS_DIR = path.resolve(__dirname, "../../ts-assistant/models");
/** 源码仓库 examples/ 下的模型快照（如六足 hexapod-300mm），同样扫进「最近项目」，前端标「源码」 */
const FEUDAL3D_REPO_EXAMPLES_DIR = path.resolve(__dirname, "../examples");
/** 最近打开的项目路径。跟 feudal3d_last.json 一样落在 my_data，不进 git，所以别的保存位置也能记下来 */
const FEUDAL3D_RECENT_JSON = path.join(FEUDAL3D_VIEW_DIR, "feudal3d_recent.json");
/** 各窗口当前打开的项目。落在 my_data，按窗口 id 分开，关掉超过 12 秒没报活的窗口 */
const FEUDAL3D_OPEN_JSON = path.join(FEUDAL3D_VIEW_DIR, "feudal3d_open.json");
const FEUDAL3D_OPEN_STALE_MS = 12_000;
const FEUDAL3D_RECENT_MAX = 40;
/** 每日练习日志目录：与 Vite 中间件 vite-feudal3d-practice.ts 读写同一份（App/APK 里没有 Vite 中间件，统一走 8794） */
const FEUDAL3D_PRACTICE_DIR = path.join(FEUDAL3D_VIEW_DIR, "feudal3d_practice");
/** 草图笔画诊断日志：与 Vite 中间件 vite-feudal3d-sketch-log.ts 读写同一份 */
const FEUDAL3D_SKETCH_LOG_FILE = path.join(FEUDAL3D_VIEW_DIR, "feudal3d_sketch_log", "log.json");
const FEUDAL3D_SKETCH_LOG_MAX = 200;
/** SolidWorks 命令桥插件（cad-sw-plugin）本机端口；App/局域网页面经 8794 透传（原 vite 代理同款行为） */
const SW_COMMAND_BRIDGE_TARGET = "http://127.0.0.1:8789";

function normalizeFeudal3dProjectDir(raw) {
  const text = String(raw ?? "").trim();
  if (!text) return "";
  const resolved = path.resolve(text);
  if (!path.isAbsolute(resolved)) return null;
  return resolved;
}

function feudal3dProjectDirs(extraDirs = []) {
  const local = path.join(FEUDAL3D_VIEW_DIR, "feudal3d_projects");
  const dirs = [];
  const seen = new Set();
  const push = (dir) => {
    const text = String(dir ?? "").trim();
    if (!text) return;
    const resolved = path.resolve(text);
    const key = resolved.toLowerCase();
    if (!resolved || seen.has(key)) return;
    seen.add(key);
    dirs.push(resolved);
  };
  for (const dir of extraDirs) push(dir);
  for (const dir of [...FEUDAL3D_PROJECT_DIRS, FEUDAL3D_MODELS_DIR, FEUDAL3D_REPO_EXAMPLES_DIR, local]) push(dir);
  return dirs;
}

/** 源码仓库 examples/ 多扫一层子目录（examples/<名>/<子目录>/x.f3d.json），其余目录维持原深度 */
function feudal3dScanDepth(dir) {
  return path.resolve(dir).toLowerCase() === FEUDAL3D_REPO_EXAMPLES_DIR.toLowerCase() ? 3 : 2;
}

/** 路径是否落在源码仓库 examples/ 下，前端据此标「源码」 */
function feudal3dIsRepoModel(filePath) {
  const root = FEUDAL3D_REPO_EXAMPLES_DIR.toLowerCase();
  const t = String(filePath ?? "").trim().toLowerCase();
  return t.startsWith(`${root}${path.sep}`) || t.startsWith(`${root}/`);
}

/** 目录本身和往下 maxDepth-1 层子目录里的 .f3d.json。模型按项目分子目录时也能被列出来。 */
async function collectFeudal3dProjectFiles(dir, visit, maxDepth = 2) {
  let entries;
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const ent of entries) {
    const filePath = path.join(dir, ent.name);
    if (ent.isDirectory()) {
      if (maxDepth > 1) await collectFeudal3dProjectFiles(filePath, visit, maxDepth - 1);
      continue;
    }
    if (ent.isFile() && /\.f3d\.json$/i.test(ent.name)) await visit(filePath);
  }
}

function feudal3dSafeStem(name) {
  const stem = String(name || "未命名零件").replace(/[\\/:*?"<>|]/g, "_").replace(/\.f3d\.json$/i, "").trim().slice(0, 80);
  return stem || "未命名零件";
}


async function readFeudal3dRecentDoc() {
  const data = await readJsonFileOrNull(FEUDAL3D_RECENT_JSON);
  const rows = Array.isArray(data?.projects) ? data.projects : [];
  const out = [];
  for (const row of rows) {
    const filePath = path.resolve(String(row?.path ?? "").trim());
    const openedAt = Number(row?.openedAt);
    if (!path.isAbsolute(filePath) || !/\.f3d\.json$/i.test(filePath)) continue;
    out.push({ path: filePath, openedAt: Number.isFinite(openedAt) ? openedAt : 0 });
  }
  return out;
}

async function writeFeudal3dRecentDoc(projects) {
  await writeJsonAtomic(FEUDAL3D_RECENT_JSON, { projects: projects.slice(0, FEUDAL3D_RECENT_MAX) });
}

async function rememberFeudal3dRecentPaths(rawPaths, openedAt = Date.now()) {
  const stamp = Number.isFinite(Number(openedAt)) ? Number(openedAt) : Date.now();
  let projects = await readFeudal3dRecentDoc();
  for (const raw of rawPaths) {
    const filePath = path.resolve(String(raw ?? "").trim());
    if (!path.isAbsolute(filePath) || !/\.f3d\.json$/i.test(filePath)) continue;
    const key = filePath.toLowerCase();
    projects = [{ path: filePath, openedAt: stamp }, ...projects.filter((row) => row.path.toLowerCase() !== key)];
  }
  projects = projects.slice(0, FEUDAL3D_RECENT_MAX);
  await writeFeudal3dRecentDoc(projects);
  return projects;
}

async function ensureFeudal3dRecentDoc() {
  try {
    await fs.access(FEUDAL3D_RECENT_JSON);
    return;
  } catch {
    /* 还没有记录文件时，用现有项目目录做第一份，之后任意保存位置靠打开/保存追加 */
  }
  const seeded = [];
  for (const dir of feudal3dProjectDirs()) {
    await collectFeudal3dProjectFiles(dir, async (filePath) => {
      seeded.push({ path: filePath, openedAt: 0 });
    }, feudal3dScanDepth(dir));
  }
  await writeFeudal3dRecentDoc(seeded);
}

async function listFeudal3dProjects(extraDirs = []) {
  await ensureFeudal3dRecentDoc();
  const byKey = new Map();
  const put = (filePath, patch) => {
    const resolved = path.resolve(String(filePath ?? "").trim());
    if (!/\.f3d\.json$/i.test(resolved)) return;
    const key = resolved.toLowerCase();
    const prev = byKey.get(key);
    const repo = feudal3dIsRepoModel(resolved) || prev?.repo === true;
    byKey.set(key, {
      path: prev?.path || resolved,
      name: path.basename(resolved).replace(/\.f3d\.json$/i, ""),
      openedAt: Math.max(prev?.openedAt ?? 0, patch.openedAt ?? 0),
      mtimeMs: Math.max(prev?.mtimeMs ?? 0, patch.mtimeMs ?? 0),
      size: patch.size ?? prev?.size ?? 0,
      exists: patch.exists ?? prev?.exists ?? true,
      repo,
    });
  };
  for (const row of await readFeudal3dRecentDoc()) put(row.path, { openedAt: row.openedAt });
  for (const dir of feudal3dProjectDirs(extraDirs)) {
    await collectFeudal3dProjectFiles(dir, async (filePath) => {
      try {
        const st = await fs.stat(filePath);
        if (!st.isFile()) return;
        put(filePath, { mtimeMs: st.mtimeMs, size: st.size, exists: true });
      } catch {
        /* 跳过读不到的文件 */
      }
    }, feudal3dScanDepth(dir));
  }
  for (const row of [...byKey.values()]) {
    if (row.mtimeMs) continue;
    try {
      const st = await fs.stat(row.path);
      put(row.path, { mtimeMs: st.isFile() ? st.mtimeMs : 0, size: st.size, exists: st.isFile() });
    } catch {
      put(row.path, { exists: false });
    }
  }
  return [...byKey.values()].sort((a, b) => (b.openedAt || b.mtimeMs) - (a.openedAt || a.mtimeMs));
}

function emptyOpenSession() {
  return { rev: 0, openedAt: 0, kind: "empty", name: "", path: "", activePartId: "", parts: [] };
}

function emptyOpenDoc() {
  return { windows: {}, pending: null };
}

function normalizeInstance(raw) {
  const id = String(raw ?? "").trim();
  if (!/^[A-Za-z0-9_-]{8,80}$/.test(id)) return "";
  return id;
}

let openDocChain = Promise.resolve();
function withOpenDocLock(fn) {
  const run = openDocChain.then(fn, fn);
  openDocChain = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

function normalizeOpenParts(raw) {
  if (!Array.isArray(raw)) return [];
  const parts = [];
  for (const row of raw) {
    if (!row || typeof row !== "object") continue;
    const id = String(row.id ?? "").trim();
    const name = String(row.name ?? "").trim();
    if (!id || !name) continue;
    parts.push({ id, name, partKey: String(row.partKey ?? "") });
    if (parts.length >= 4000) break;
  }
  return parts;
}

function partsFromAssemblySnapshot(snapshot) {
  return normalizeOpenParts(
    (Array.isArray(snapshot?.components) ? snapshot.components : [])
      .filter((row) => row && !row.assembly)
      .map((row) => {
        const rawPath = String(row.path ?? "");
        const partKey = rawPath.startsWith("feudal3d:") ? rawPath.slice("feudal3d:".length) : rawPath;
        return { id: row.id, name: row.name, partKey };
      }),
  );
}

function sameOpenSession(a, b) {
  if (a.kind !== b.kind || a.name !== b.name || a.path !== b.path || a.activePartId !== b.activePartId) return false;
  if (a.parts.length !== b.parts.length) return false;
  return a.parts.every((part, index) => {
    const other = b.parts[index];
    return part.id === other.id && part.name === other.name && part.partKey === other.partKey;
  });
}

function sessionFromRaw(data) {
  if (!data || typeof data !== "object" || Array.isArray(data)) return emptyOpenSession();
  const kind = data.kind === "assembly" || data.kind === "part" ? data.kind : "empty";
  return {
    rev: Number.isFinite(Number(data.rev)) ? Number(data.rev) : 0,
    openedAt: Number.isFinite(Number(data.openedAt)) ? Number(data.openedAt) : 0,
    kind,
    name: String(data.name ?? ""),
    path: String(data.path ?? ""),
    activePartId: String(data.activePartId ?? ""),
    parts: normalizeOpenParts(data.parts),
  };
}

function normalizePending(raw, now = Date.now()) {
  if (!raw || typeof raw !== "object") return null;
  const requestId = String(raw.requestId ?? "").trim();
  const filePath = String(raw.path ?? "").trim();
  const at = Number(raw.at);
  if (!requestId || !filePath || !Number.isFinite(at) || now - at > 60_000) return null;
  return { requestId, path: filePath, activePartId: String(raw.activePartId ?? ""), at };
}

/** 旧文件是全局一份项目。多窗口之后不再把它套到每个窗口上。 */
async function readOpenDoc() {
  const data = await readJsonFileOrNull(FEUDAL3D_OPEN_JSON);
  if (!data || typeof data !== "object" || Array.isArray(data) || !data.windows || typeof data.windows !== "object") {
    return emptyOpenDoc();
  }
  const windows = {};
  for (const [key, row] of Object.entries(data.windows)) {
    const instance = normalizeInstance(key);
    if (!instance || !row || typeof row !== "object") continue;
    const session = sessionFromRaw(row);
    windows[instance] = {
      ...session,
      seenAt: Number.isFinite(Number(row.seenAt)) ? Number(row.seenAt) : 0,
      focused: !!row.focused,
    };
  }
  return { windows, pending: normalizePending(data.pending) };
}

function pruneOpenDoc(doc, now = Date.now()) {
  for (const [id, row] of Object.entries(doc.windows)) {
    if (now - (row.seenAt || 0) > FEUDAL3D_OPEN_STALE_MS) delete doc.windows[id];
  }
  if (doc.pending && now - doc.pending.at > 60_000) doc.pending = null;
  return doc;
}

async function writeOpenDoc(doc) {
  const windows = {};
  for (const [id, row] of Object.entries(doc.windows)) {
    windows[id] = {
      rev: row.rev,
      openedAt: row.openedAt,
      seenAt: row.seenAt,
      focused: !!row.focused,
      kind: row.kind,
      name: row.name,
      path: row.path,
      activePartId: row.activePartId,
      parts: row.parts,
    };
  }
  await writeJsonAtomic(FEUDAL3D_OPEN_JSON, { windows, pending: doc.pending });
}

async function publishOpenIndex(instance) {
  const doc = pruneOpenDoc(await readOpenDoc());
  const now = Date.now();
  const windows = [];
  for (const [id, row] of Object.entries(doc.windows)) {
    if (now - (row.seenAt || 0) > FEUDAL3D_OPEN_STALE_MS) continue;
    const pub = await withSourceMtime(row);
    windows.push({
      instance: id,
      rev: pub.rev,
      openedAt: pub.openedAt,
      seenAt: row.seenAt || 0,
      focused: !!row.focused,
      kind: pub.kind,
      name: pub.name,
      path: pub.path,
      activePartId: pub.activePartId,
      parts: id === instance ? pub.parts : [],
      sourceMtime: pub.sourceMtime,
    });
  }
  windows.sort((a, b) => (b.seenAt || 0) - (a.seenAt || 0));
  const session = windows.find((row) => row.instance === instance) || { ...emptyOpenSession(), sourceMtime: 0 };
  return { session, windows, pending: doc.pending };
}

/** 项目文件的修改时间不落盘。页面用它判断要不要重读模型，选中零件不会误触发重载。 */
function sessionFilePath(raw) {
  const text = String(raw ?? "").trim();
  if (text === "feudal3d:last") return "feudal3d:last";
  // 分档模型文档：feudal3d:doc/<key> 虚拟路径，窗口菜单凭它认同一文档
  if (/^feudal3d:doc\/[A-Za-z0-9_-]{1,80}$/.test(text)) return text;
  const filePath = path.resolve(text);
  if (!path.isAbsolute(filePath) || !/\.f3d\.json$/i.test(filePath)) {
    const err = new Error("path 须为 .f3d.json 绝对路径");
    err.statusCode = 400;
    throw err;
  }
  return filePath;
}

async function withSourceMtime(session) {
  let sourceMtime = 0;
  const statPath = session.path === "feudal3d:last" ? FEUDAL3D_LAST_JSON
    : session.path.startsWith("feudal3d:doc/") ? feudal3dDocFile(session.path.slice("feudal3d:doc/".length))
    : session.path;
  if (statPath) {
    try {
      sourceMtime = (await fs.stat(statPath)).mtimeMs;
    } catch {
      sourceMtime = 0;
    }
  }
  return { ...session, sourceMtime };
}

function slotFromCandidate(prev, candidate, now) {
  if (prev && prev.kind !== "empty" && sameOpenSession(prev, candidate)) {
    return { ...prev, ...candidate, seenAt: now, focused: candidate.focused };
  }
  return {
    rev: (prev?.rev || 0) + 1,
    openedAt: now,
    seenAt: now,
    focused: !!candidate.focused,
    ...candidate,
  };
}

async function resolveOpenProjectPath(snapshot, requestedPath) {
  const requested = String(requestedPath ?? "").trim();
  if (requested && path.isAbsolute(requested) && /\.f3d\.json$/i.test(requested)) return path.resolve(requested);
  // 快照里已有源码/工程绝对路径时沿用，避免无 path 的推送把 models 工程又复制进 my_data
  const fromSnap = String(snapshot?.sourcePath ?? "").trim();
  if (fromSnap && path.isAbsolute(fromSnap) && /\.f3d\.json$/i.test(fromSnap)) return path.resolve(fromSnap);
  const stem = feudal3dSafeStem(snapshot?.name);
  return path.join(FEUDAL3D_VIEW_DIR, "feudal3d_projects", `${stem}.f3d.json`);
}

/** 把外部推来的装配落到磁盘。不写进任何一个窗口，等看着屏幕的那个窗口来领。 */
async function persistAssemblyOpen(snapshot, requestedPath, activePartId) {
  const filePath = await resolveOpenProjectPath(snapshot, requestedPath);
  let exists = false;
  try {
    const st = await fs.stat(filePath);
    exists = st.isFile();
  } catch {
    exists = false;
  }
  let source = snapshot;
  if (!exists) {
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    const stored = { ...snapshot, sourcePath: filePath };
    delete stored.thumbnail;
    delete stored.thumbnailFile;
    await fs.writeFile(filePath, JSON.stringify(stored));
  } else {
    try {
      source = JSON.parse(await fs.readFile(filePath, "utf8"));
    } catch {
      source = snapshot;
    }
  }
  return {
    kind: "assembly",
    name: String(source?.name || snapshot?.name || path.basename(filePath).replace(/\.f3d\.json$/i, "")).slice(0, 200),
    path: filePath,
    activePartId: String(activePartId ?? "").slice(0, 200),
    parts: partsFromAssemblySnapshot(source),
  };
}

/** feudal3d 装配项目「打开」待办：外部工具（ZCode 等）POST 快照进来，同时写入打开记录 */
let feudal3dOpenRequest = null;
// 截图/命令按 win 路由：view waiter.win = 想要的目标窗口（"" = 任意），capture waiter.win = 轮询窗口自己
const feudal3dViewWaiters = [];
const feudal3dCaptureWaiters = [];
const feudal3dCmdQueue = []; // {cmd, win, at, taken:Set} win 非空 = 只给那个窗口；空 = 广播，每个窗口各领一次
let feudal3dViewLast = { at: 0, imagePath: "", mime: "image/png", debug: null, buf: null };

function captureNeededFor(win) {
  return feudal3dViewWaiters.some((v) => !v.win || v.win === win);
}

function commandPendingFor(win) {
  return feudal3dCmdQueue.some((c) => (!c.win || c.win === win) && !c.taken.has(win));
}

function takeFeudal3dCommand(win) {
  const now = Date.now();
  while (feudal3dCmdQueue.length && now - feudal3dCmdQueue[0].at > 60_000) feudal3dCmdQueue.shift();
  const idx = feudal3dCmdQueue.findIndex((c) => (!c.win || c.win === win) && !c.taken.has(win));
  if (idx < 0) return null;
  const entry = feudal3dCmdQueue[idx];
  if (entry.win) {
    feudal3dCmdQueue.splice(idx, 1); // 点名命令：那个窗口领走即出队
    return entry.cmd;
  }
  entry.taken.add(win || "?");
  if (entry.taken.size >= 32) feudal3dCmdQueue.splice(idx, 1); // 窗口数上限兜底
  return entry.cmd;
}

async function captureLiveView({ settleMs = 0, timeoutMs = 22_000, win = "" } = {}) {
  const settle = Math.max(0, Number(settleMs) || 0);
  if (settle > 0) {
    await new Promise((resolve) => setTimeout(resolve, settle));
  }
  return await new Promise((resolve) => {
    const timer = setTimeout(() => {
      const idx = feudal3dViewWaiters.indexOf(entry);
      if (idx >= 0) feudal3dViewWaiters.splice(idx, 1);
      resolve(null);
    }, Math.max(1000, Number(timeoutMs) || 22_000));
    const entry = { resolve, timer, win: normalizeInstance(win) };
    feudal3dViewWaiters.push(entry);
    flushFeudal3dCaptureWaiters();
  });
}

function flushFeudal3dCaptureWaiters() {
  const pending = feudal3dCaptureWaiters.splice(0);
  for (const w of pending) {
    if (captureNeededFor(w.win) || commandPendingFor(w.win)) {
      try {
        clearTimeout(w.timer);
        w.resolve(true);
      } catch {
        /* ignore */
      }
    } else {
      feudal3dCaptureWaiters.push(w); // 没它的活，继续睡
    }
  }
}

function flushFeudal3dViewWaiters(payload) {
  const srcWin = String(payload?.win ?? "");
  const pending = feudal3dViewWaiters.splice(0);
  for (const w of pending) {
    if (w.win && srcWin && w.win !== srcWin) {
      feudal3dViewWaiters.push(w); // 点名别的窗口的截图请求继续等
      continue;
    }
    try {
      clearTimeout(w.timer);
      w.resolve(payload);
    } catch {
      /* ignore */
    }
  }
}

function parseDataUrlImage(dataUrl) {
  const raw = String(dataUrl || "");
  const m = raw.match(/^data:(image\/(?:png|jpeg|jpg|webp));base64,([A-Za-z0-9+/=\s]+)$/i);
  if (!m) return null;
  const mime = m[1].toLowerCase() === "image/jpg" ? "image/jpeg" : m[1].toLowerCase();
  const buf = Buffer.from(m[2].replace(/\s+/g, ""), "base64");
  if (!buf.length) return null;
  return { mime, buf };
}

async function saveFeudal3dViewCapture(dataUrl, debug, win = "") {
  const parsed = parseDataUrlImage(dataUrl);
  if (!parsed) throw new Error("缺少有效的 data URL 截图");
  await fs.mkdir(FEUDAL3D_VIEW_DIR, { recursive: true });
  await fs.writeFile(FEUDAL3D_VIEW_IMAGE, parsed.buf);
  const snapshot = {
    at: Date.now(),
    imagePath: FEUDAL3D_VIEW_IMAGE,
    mime: parsed.mime,
    bytes: parsed.buf.length,
    debug: debug && typeof debug === "object" ? debug : null,
  };
  await fs.writeFile(FEUDAL3D_VIEW_JSON, JSON.stringify(snapshot, null, 2), "utf8");
  feudal3dViewLast = {
    at: snapshot.at,
    imagePath: snapshot.imagePath,
    mime: snapshot.mime,
    debug: snapshot.debug,
    buf: parsed.buf,
  };
  flushFeudal3dViewWaiters({ ok: true, fresh: true, win: normalizeInstance(win), ...feudal3dViewLast });
  return snapshot;
}

/** Harness 推来的临摹参考图。只存一张，页面右上角显示；不在本仓库做选图。 */
const FEUDAL3D_REF_DIR = path.join(FEUDAL3D_VIEW_DIR, "feudal3d_reference");
const FEUDAL3D_REF_META = path.join(FEUDAL3D_REF_DIR, "meta.json");
const FEUDAL3D_REF_MAX = 8 * 1024 * 1024;
let feudal3dReference = null;

function sniffImageMime(buf) {
  if (!buf || buf.length < 12) return null;
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return "image/png";
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "image/jpeg";
  if (buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x38) return "image/gif";
  if (buf.toString("ascii", 0, 4) === "RIFF" && buf.toString("ascii", 8, 12) === "WEBP") return "image/webp";
  return null;
}

function referenceExt(mime) {
  if (mime === "image/jpeg") return "jpg";
  if (mime === "image/webp") return "webp";
  if (mime === "image/gif") return "gif";
  return "png";
}

function feudal3dReferencePublic(meta) {
  if (!meta) return { success: true, empty: true };
  return {
    success: true,
    empty: false,
    id: meta.id,
    title: meta.title || "",
    note: meta.note || "",
    sourceUrl: meta.sourceUrl || "",
    mime: meta.mime,
    updatedAt: meta.updatedAt,
    imageUrl: `/api/feudal3d-reference/image?v=${encodeURIComponent(meta.id)}`,
  };
}

function queueFeudal3dReferencePing() {
  feudal3dCmdQueue.push({ cmd: "reference", win: "", at: Date.now(), taken: new Set() });
  flushFeudal3dCaptureWaiters();
}

async function loadFeudal3dReference() {
  if (feudal3dReference?.buf) return feudal3dReference;
  try {
    const meta = JSON.parse(await fs.readFile(FEUDAL3D_REF_META, "utf8"));
    const file = path.basename(String(meta?.file || ""));
    if (!meta?.id || !file) return null;
    const buf = await fs.readFile(path.join(FEUDAL3D_REF_DIR, file));
    const mime = sniffImageMime(buf);
    if (!mime) return null;
    feudal3dReference = {
      id: String(meta.id),
      title: String(meta.title || ""),
      note: String(meta.note || ""),
      sourceUrl: String(meta.sourceUrl || ""),
      mime,
      updatedAt: Number(meta.updatedAt) || 0,
      file,
      buf,
    };
    return feudal3dReference;
  } catch {
    return null;
  }
}

async function bytesFromReferenceBody(body) {
  const dataUrl = typeof body?.dataUrl === "string" ? body.dataUrl : "";
  if (dataUrl) {
    const m = dataUrl.match(/^data:(image\/(?:png|jpeg|jpg|webp|gif));base64,([A-Za-z0-9+/=\s]+)$/i);
    if (!m) throw new Error("dataUrl 须为 png/jpeg/webp/gif 的 base64");
    const buf = Buffer.from(m[2].replace(/\s+/g, ""), "base64");
    if (!buf.length) throw new Error("参考图是空的");
    if (buf.length > FEUDAL3D_REF_MAX) throw new Error("参考图超过 8MB");
    const mime = sniffImageMime(buf);
    if (!mime) throw new Error("图片数据无效");
    return { mime, buf };
  }
  const imageUrl = typeof body?.imageUrl === "string" ? body.imageUrl.trim() : "";
  if (!imageUrl) throw new Error("需要 imageUrl 或 dataUrl");
  let url;
  try {
    url = new URL(imageUrl);
  } catch {
    throw new Error("imageUrl 不是合法地址");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new Error("imageUrl 只接受 http(s)");
  const upstream = await fetch(url, { redirect: "follow", signal: AbortSignal.timeout(20000) });
  if (!upstream.ok) throw new Error(`拉取参考图失败 HTTP ${upstream.status}`);
  const buf = Buffer.from(await upstream.arrayBuffer());
  if (!buf.length) throw new Error("参考图是空的");
  if (buf.length > FEUDAL3D_REF_MAX) throw new Error("参考图超过 8MB");
  const mime = sniffImageMime(buf);
  if (!mime) throw new Error("链接内容不是 png/jpeg/webp/gif");
  return { mime, buf };
}

async function saveFeudal3dReference(body) {
  const image = await bytesFromReferenceBody(body);
  const id = randomUUID();
  const file = `image.${referenceExt(image.mime)}`;
  const meta = {
    id,
    title: String(body?.title || "").slice(0, 120),
    note: String(body?.note || "").slice(0, 500),
    sourceUrl: String(body?.sourceUrl || "").slice(0, 2000),
    mime: image.mime,
    updatedAt: Date.now(),
    file,
  };
  await fs.mkdir(FEUDAL3D_REF_DIR, { recursive: true });
  const names = await fs.readdir(FEUDAL3D_REF_DIR).catch(() => []);
  for (const name of names) {
    if (name !== "meta.json") await fs.unlink(path.join(FEUDAL3D_REF_DIR, name)).catch(() => undefined);
  }
  await fs.writeFile(path.join(FEUDAL3D_REF_DIR, file), image.buf);
  await fs.writeFile(FEUDAL3D_REF_META, JSON.stringify(meta, null, 2), "utf8");
  feudal3dReference = { ...meta, buf: image.buf };
  queueFeudal3dReferencePing();
  return feudal3dReferencePublic(meta);
}

async function clearFeudal3dReference() {
  feudal3dReference = null;
  await fs.rm(FEUDAL3D_REF_DIR, { recursive: true, force: true }).catch(() => undefined);
  queueFeudal3dReferencePing();
}

const FEUDAL3D_REF_MODEL_DIR = path.join(FEUDAL3D_VIEW_DIR, "feudal3d_reference_model");
const FEUDAL3D_REF_MODEL_FILE = path.join(FEUDAL3D_REF_MODEL_DIR, "model.bin");
const FEUDAL3D_REF_MODEL_META = path.join(FEUDAL3D_REF_MODEL_DIR, "meta.json");
const FEUDAL3D_REF_MODEL_MEASURES = path.join(FEUDAL3D_REF_MODEL_DIR, "measures.json");
const FEUDAL3D_REF_MODEL_MAX = 64 * 1024 * 1024;
let feudal3dRefModel = null;

function feudal3dReferenceModelPublic(meta) {
  if (!meta) return { success: true, empty: true };
  return {
    success: true,
    empty: false,
    id: meta.id,
    name: meta.name,
    bytes: meta.bytes,
    updatedAt: meta.updatedAt,
    url: `/api/feudal3d-reference/model/file?v=${encodeURIComponent(meta.id)}`,
  };
}

async function loadFeudal3dReferenceModel() {
  if (feudal3dRefModel?.buf) return feudal3dRefModel;
  try {
    const meta = JSON.parse(await fs.readFile(FEUDAL3D_REF_MODEL_META, "utf8"));
    const buf = await fs.readFile(FEUDAL3D_REF_MODEL_FILE);
    if (!meta?.id || !buf.length) return null;
    feudal3dRefModel = { ...meta, buf };
    return feudal3dRefModel;
  } catch {
    return null;
  }
}

async function saveFeudal3dReferenceModel(name, buf) {
  const safe = String(name || "model.stl").replace(/[\\/:*?"<>|]/g, "_").slice(0, 120);
  if (!/\.(step|stp|stl|glb|gltf)$/i.test(safe)) throw new Error("只接受 step、stp、stl、glb、gltf");
  if (!buf?.length) throw new Error("模型是空的");
  if (buf.length > FEUDAL3D_REF_MODEL_MAX) throw new Error("模型超过 64MB");
  const meta = { id: randomUUID(), name: safe, bytes: buf.length, updatedAt: Date.now() };
  await fs.mkdir(FEUDAL3D_REF_MODEL_DIR, { recursive: true });
  await fs.writeFile(FEUDAL3D_REF_MODEL_FILE, buf);
  await fs.writeFile(FEUDAL3D_REF_MODEL_META, JSON.stringify(meta), "utf8");
  // 换了模型，旧模型上保存的测量随之作废
  await fs.rm(FEUDAL3D_REF_MODEL_MEASURES, { force: true }).catch(() => undefined);
  feudal3dRefModel = { ...meta, buf };
  feudal3dCmdQueue.push({ cmd: "reference-model", win: "", at: Date.now(), taken: new Set() });
  flushFeudal3dCaptureWaiters();
  return feudal3dReferenceModelPublic(meta);
}


async function clearFeudal3dReferenceModel() {
  feudal3dRefModel = null;
  await fs.rm(FEUDAL3D_REF_MODEL_DIR, { recursive: true, force: true }).catch(() => undefined);
  feudal3dCmdQueue.push({ cmd: "reference-model", win: "", at: Date.now(), taken: new Set() });
  flushFeudal3dCaptureWaiters();
}

async function loadFeudal3dReferenceModelMeasures() {
  try {
    const data = JSON.parse(await fs.readFile(FEUDAL3D_REF_MODEL_MEASURES, "utf8"));
    if (!Array.isArray(data?.measures)) return { success: true, empty: true };
    return { success: true, measures: data.measures };
  } catch {
    return { success: true, empty: true };
  }
}

async function saveFeudal3dReferenceModelMeasures(measures) {
  if (!Array.isArray(measures)) throw new Error("measures 必须是数组");
  if (measures.length > 500) throw new Error("测量条数太多");
  await fs.mkdir(FEUDAL3D_REF_MODEL_DIR, { recursive: true });
  await fs.writeFile(
    FEUDAL3D_REF_MODEL_MEASURES,
    JSON.stringify({ measures, updatedAt: Date.now() }),
    "utf8",
  );
  return { success: true, count: measures.length };
}

function sendFeudal3dViewImage(res, buf, mime, extraHeaders = {}) {
  res.writeHead(200, {
    "Content-Type": mime || "image/png",
    "Content-Length": buf.length,
    "Cache-Control": "no-store",
    "Access-Control-Allow-Origin": ALLOW_ORIGIN,
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Access-Control-Allow-Methods": "GET, POST, PUT, OPTIONS",
    ...extraHeaders,
  });
  res.end(buf);
}


const feudal3dInterferenceReports = new Map();

/** GET 读某天练习日志，PUT/POST 写回（日期校验与响应体跟 vite-feudal3d-practice.ts 保持一致） */
async function handleFeudal3dPractice(req, res, url) {
  if (req.method === "GET") {
    const date = (url.searchParams.get("date") || "").trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      json(res, 400, { success: false, message: "需要 date=YYYY-MM-DD" });
      return true;
    }
    const file = path.join(FEUDAL3D_PRACTICE_DIR, `${date}.json`);
    try {
      const day = await readJsonFileOrNull(file);
      json(res, 200, { success: true, day: day ?? { date, sessions: [], updatedAt: Date.now() }, path: file });
    } catch (err) {
      json(res, 500, { success: false, message: err instanceof Error ? err.message : String(err) });
    }
    return true;
  }
  if (req.method === "PUT" || req.method === "POST") {
    try {
      const day = await readJsonBody(req);
      const date = String(day?.date || "").trim();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
        json(res, 400, { success: false, message: "body.date 必须是 YYYY-MM-DD" });
        return true;
      }
      const file = path.join(FEUDAL3D_PRACTICE_DIR, `${date}.json`);
      await writeJsonAtomic(file, day);
      json(res, 200, { success: true, path: file });
    } catch (err) {
      json(res, 500, { success: false, message: err instanceof Error ? err.message : String(err) });
    }
    return true;
  }
  json(res, 405, { success: false, message: "GET 或 PUT" });
  return true;
}

/** 草图笔画日志：GET 读全部，PUT/POST 追加一条（最新在前，最多 200 条），与 Vite 中间件同一份文件 */
async function handleFeudal3dSketchLog(req, res) {
  const file = FEUDAL3D_SKETCH_LOG_FILE;
  const readAll = async () => {
    try {
      const arr = JSON.parse(stripBom(await fs.readFile(file, "utf8")));
      return Array.isArray(arr) ? arr : [];
    } catch {
      return [];
    }
  };
  if (req.method === "GET") {
    json(res, 200, { success: true, entries: await readAll(), path: file });
    return true;
  }
  if (req.method === "PUT" || req.method === "POST") {
    try {
      const entry = await readJsonBody(req);
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) throw new Error("body 必须是 JSON 对象");
      const entries = await readAll();
      entries.unshift({ ...entry, at: typeof entry.at === "number" ? entry.at : Date.now() });
      const trimmed = entries.slice(0, FEUDAL3D_SKETCH_LOG_MAX);
      await writeJsonAtomic(file, trimmed);
      json(res, 200, { success: true, count: trimmed.length, path: file });
    } catch (err) {
      json(res, 500, { success: false, message: err instanceof Error ? err.message : String(err) });
    }
    return true;
  }
  json(res, 405, { success: false, message: "GET 或 PUT" });
  return true;
}

/** 透传到本机 SolidWorks 命令桥（127.0.0.1:8789），去掉 /api/sw-command-bridge 前缀，与原 vite 代理一致 */
async function handleSwCommandBridge(req, res, url) {
  const upstreamPath = url.pathname.slice("/api/sw-command-bridge".length) || "/";
  const target = `${SW_COMMAND_BRIDGE_TARGET}${upstreamPath}${url.search}`;
  try {
    const raw = req.method === "GET" || req.method === "HEAD" ? null : await readRawBody(req);
    const upstream = await fetch(target, {
      method: req.method === "GET" || req.method === "HEAD" ? req.method : "POST",
      headers: { "Content-Type": "application/json; charset=utf-8" },
      body: raw && raw.length ? raw : undefined,
    });
    const buf = Buffer.from(await upstream.arrayBuffer());
    res.writeHead(upstream.status, {
      "Content-Type": upstream.headers.get("content-type") || "application/json; charset=utf-8",
      "Access-Control-Allow-Origin": ALLOW_ORIGIN,
      "Cache-Control": "no-store",
    });
    res.end(buf);
  } catch (err) {
    json(res, 502, { success: false, message: `SolidWorks 插件桥（${SW_COMMAND_BRIDGE_TARGET}）不可达：${err instanceof Error ? err.message : String(err)}` });
  }
  return true;
}

export async function handleFeudal3dApi(req, res) {
  const rawUrlPath = String(req.url || "").split("?")[0];
  if (req.method === "OPTIONS" && (rawUrlPath.startsWith("/api/feudal") || rawUrlPath.startsWith("/api/sw-command-bridge"))) {
    res.writeHead(204, {
      "Access-Control-Allow-Origin": ALLOW_ORIGIN,
      "Access-Control-Allow-Headers": "Content-Type, Authorization",
      "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
    });
    res.end();
    return true;
  }

  if (
    String(req.url || "").split("?")[0].replace(/\/+$/, "") === "/api/feudal3d-ai"
    || String(req.url || "").split("?")[0].startsWith("/api/feudal3d-ai/")
  ) {
    const handled = await handleFeudalAiPublic(req, res, {
      json,
      readJsonBody,
      viewDir: FEUDAL3D_VIEW_DIR,
      rememberRecent: rememberFeudal3dRecentPaths,
      persistAssemblyOpen,
      withOpenDocLock,
      readOpenDoc,
      pruneOpenDoc,
      writeOpenDoc,
      captureLiveView,
      allowOrigin: ALLOW_ORIGIN,
    });
    if (handled) return true;
  }
  if (await handleFeudalExact(req, res)) return true;
  {
    const feudal3dUrl = new URL(req.url || "", "http://127.0.0.1");
    const feudal3dPath = feudal3dUrl.pathname.replace(/\/+$/, "") || "/";
    if (feudal3dPath === "/api/feudal3d-practice") {
      return await handleFeudal3dPractice(req, res, feudal3dUrl);
    }
    if (feudal3dPath === "/api/feudal3d-sketch-log") {
      return await handleFeudal3dSketchLog(req, res);
    }
    if (feudal3dPath === "/api/feudal3d-sketch-to-3d") {
      return await handleFeudal3dSketchTo3d(req, res, json);
    }
    if (feudal3dPath === "/api/feudal3d-ai-chat") {
      return await handleFeudal3dAiChat(req, res, json);
    }
    if (feudal3dPath === "/api/feudal3d-devin-chat" || feudal3dUrl.pathname.startsWith("/api/feudal3d-devin-chat/")) {
      return await handleFeudal3dDevinChat(req, res, { json, readJsonBody, url: feudal3dUrl });
    }
    if (feudal3dUrl.pathname.startsWith("/api/sw-command-bridge")) {
      return await handleSwCommandBridge(req, res, feudal3dUrl);
    }
    if (feudal3dPath === "/api/chat-artifact" && req.method === "GET") {
      try {
        const rawPath = feudal3dUrl.searchParams.get("path");
        const filePath = path.resolve(String(rawPath || "").trim());
        if (!rawPath?.trim() || !path.isAbsolute(filePath)) {
          json(res, 400, { ok: false, error: "缺少 path" });
          return true;
        }
        const allowed = /\.(f3d\.json|json|png|jpe?g|webp|svg|stl|dxf|step|stp|glb|gltf)$/i.test(filePath);
        if (!allowed) {
          json(res, 403, { ok: false, error: "这个文件类型不能从页面读取" });
          return true;
        }
        if (feudal3dUrl.searchParams.get("probe") === "1") {
          const stat = await fs.stat(filePath);
          if (!stat.isFile()) {
            json(res, 404, { ok: false, error: "不是文件" });
            return true;
          }
          json(res, 200, { ok: true, size: stat.size, mtimeMs: stat.mtimeMs });
          return true;
        }
        const stat = await fs.stat(filePath);
        if (!stat.isFile()) {
          json(res, 404, { error: "不是文件" });
          return true;
        }
        const buf = await fs.readFile(filePath);
        const ext = path.extname(filePath).toLowerCase();
        const type = ext === ".png" ? "image/png"
          : ext === ".jpg" || ext === ".jpeg" ? "image/jpeg"
            : ext === ".webp" ? "image/webp"
              : ext === ".svg" ? "image/svg+xml"
                : ext === ".json" ? "application/json; charset=utf-8"
                  : "application/octet-stream";
        let body = buf;
        let contentEncoding = "";
        if (ARTIFACT_COMPRESS_EXT.has(ext) && buf.length >= ARTIFACT_COMPRESS_MIN_BYTES) {
          const wanted = artifactEncodingFor(req);
          if (wanted) {
            const key = `${filePath}|${stat.mtimeMs}|${stat.size}|${wanted}`;
            let cached = artifactCompressedCache.get(key);
            if (!cached) {
              cached = compressArtifact(buf, wanted).catch((err) => {
                artifactCompressedCache.delete(key);
                throw err;
              });
              artifactCompressedCache.set(key, cached);
              while (artifactCompressedCache.size > ARTIFACT_COMPRESS_CACHE_MAX) {
                const oldest = artifactCompressedCache.keys().next().value;
                if (oldest === undefined) break;
                artifactCompressedCache.delete(oldest);
              }
            }
            try {
              body = await cached;
              contentEncoding = wanted;
            } catch {
              body = buf;
              contentEncoding = "";
            }
          }
        }
        const headers = {
          "Content-Type": type,
          "Access-Control-Allow-Origin": ALLOW_ORIGIN,
          "Cache-Control": "no-store",
          "Content-Length": String(body.length),
        };
        if (contentEncoding) {
          headers["Content-Encoding"] = contentEncoding;
          headers["Vary"] = "Accept-Encoding";
        }
        res.writeHead(200, headers);
        res.end(body);
      } catch (err) {
        if (err && typeof err === "object" && "code" in err && err.code === "ENOENT") {
          json(res, 404, { error: "文件不存在" });
          return true;
        }
        json(res, 500, { error: err instanceof Error ? err.message : String(err) });
      }
      return true;
    }
    if (feudal3dPath === "/api/feudal3d-server-info" && req.method === "GET") {
      json(res, 200, {
        success: true,
        name: os.hostname(),
        dataDir: FEUDAL3D_VIEW_DIR,
        projectDirs: feudal3dProjectDirs(),
      });
      return true;
    }
    if (feudal3dPath === "/api/feudal3d-projects" && req.method === "GET") {
      try {
        const extraDirs = [];
        const rawDirs = [...feudal3dUrl.searchParams.getAll("dir"), ...feudal3dUrl.searchParams.getAll("folder")].slice(0, 4);
        for (const raw of rawDirs) {
          if (!String(raw ?? "").trim()) continue;
          const dir = normalizeFeudal3dProjectDir(raw);
          if (dir === null) {
            json(res, 400, { success: false, message: "dir 须为电脑上的绝对文件夹路径", recordPath: FEUDAL3D_RECENT_JSON, projects: [] });
            return true;
          }
          if (dir) extraDirs.push(dir);
        }
        const projects = await listFeudal3dProjects(extraDirs);
        json(res, 200, { success: true, recordPath: FEUDAL3D_RECENT_JSON, projects });
      } catch (err) {
        json(res, 500, { success: false, message: err instanceof Error ? err.message : String(err), recordPath: FEUDAL3D_RECENT_JSON, projects: [] });
      }
      return true;
    }
    if (feudal3dPath === "/api/feudal3d-projects" && req.method === "POST") {
      try {
        const body = await readJsonBody(req);
        const rawPaths = [];
        if (typeof body?.path === "string") rawPaths.push(body.path);
        if (Array.isArray(body?.paths)) rawPaths.push(...body.paths.filter((item) => typeof item === "string"));
        if (!rawPaths.length) {
          json(res, 400, { success: false, message: "缺少 path" });
          return true;
        }
        await rememberFeudal3dRecentPaths(rawPaths, body?.openedAt);
        const projects = await listFeudal3dProjects();
        json(res, 200, { success: true, recordPath: FEUDAL3D_RECENT_JSON, projects });
      } catch (err) {
        json(res, 500, { success: false, message: err instanceof Error ? err.message : String(err) });
      }
      return true;
    }
    if (feudal3dPath === "/api/feudal3d-project-save" && req.method === "POST") {
      try {
        const body = await readJsonBody(req);
        const document = body?.document;
        if (!document || typeof document !== "object" || Array.isArray(document) || document.format !== "feudal3d-assembly-2") {
          json(res, 400, { success: false, message: "不是 Feudal3D 项目" });
          return true;
        }
        const stem = feudal3dSafeStem(body?.name || document.name);
        const requestedDir = normalizeFeudal3dProjectDir(body?.dir ?? body?.folder ?? "");
        if (requestedDir === null) {
          json(res, 400, { success: false, message: "dir 须为电脑上的绝对文件夹路径" });
          return true;
        }
        const dir = requestedDir || path.join(FEUDAL3D_VIEW_DIR, "feudal3d_projects");
        await fs.mkdir(dir, { recursive: true });
        let filePath = path.join(dir, `${stem}.f3d.json`);
        for (let n = 2; n < 50; n++) {
          try {
            await fs.access(filePath);
            filePath = path.join(dir, `${stem}-${n}.f3d.json`);
          } catch {
            break;
          }
        }
        const stored = { ...document };
        delete stored.thumbnail;
        delete stored.thumbnailFile;
        await fs.writeFile(filePath, JSON.stringify(stored), "utf8");
        const thumb = typeof body?.thumbnailDataUrl === "string" ? body.thumbnailDataUrl : "";
        const m = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(thumb);
        if (m) {
          const thumbPath = filePath.replace(/\.f3d\.json$/i, ".thumb.png");
          await fs.writeFile(thumbPath, Buffer.from(m[1], "base64"));
        }
        await rememberFeudal3dRecentPaths([filePath]);
        json(res, 200, { success: true, path: filePath });
      } catch (err) {
        json(res, 500, { success: false, message: err instanceof Error ? err.message : String(err) });
      }
      return true;
    }
    if (feudal3dPath === "/api/feudal3d-project-write" && req.method === "POST") {
      try {
        const body = await readJsonBody(req);
        const document = body?.document;
        if (!document || typeof document !== "object" || Array.isArray(document) || document.format !== "feudal3d-assembly-2") {
          json(res, 400, { success: false, message: "不是 Feudal3D 项目" });
          return true;
        }
        const filePath = path.resolve(String(body?.path ?? "").trim());
        if (!path.isAbsolute(filePath) || !/\.f3d\.json$/i.test(filePath)) {
          json(res, 400, { success: false, message: "path 须为已有的 .f3d.json" });
          return true;
        }
        try {
          await fs.access(filePath);
        } catch {
          json(res, 404, { success: false, message: "项目文件不存在，未新建" });
          return true;
        }
        try {
          const prev = JSON.parse(await fs.readFile(filePath, "utf8"));
          if (prev && prev.readOnly) {
            const note = String(prev.readOnlyNote || "打印件已按此版加工").trim();
            json(res, 403, { success: false, message: `项目已标为只读（${note}），不能写回磁盘` });
            return true;
          }
        } catch {
          /* 读失败不挡写 */
        }
        const stored = { ...document };
        delete stored.thumbnail;
        delete stored.thumbnailFile;
        await fs.writeFile(filePath, JSON.stringify(stored), "utf8");
        const st = await fs.stat(filePath);
        json(res, 200, { success: true, path: filePath, mtimeMs: st.mtimeMs, size: st.size });
      } catch (err) {
        json(res, 500, { success: false, message: err instanceof Error ? err.message : String(err) });
      }
      return true;
    }
    if (feudal3dPath === "/api/feudal3d-interference" && req.method === "POST") {
      try {
        const body = await readJsonBody(req);
        const report = body?.report;
        if (!report || typeof report !== "object" || !Array.isArray(report.pairs) || !Array.isArray(report.uncheckable)) {
          json(res, 400, { success: false, message: "缺少有效的干涉检查报告" });
          return true;
        }
        const key = String(body?.projectKey || body?.projectPath || report.projectPath || report.projectName || "current").trim().replace(/\\/g, "/").toLowerCase().slice(0, 500);
        feudal3dInterferenceReports.set(key, report);
        json(res, 200, { success: true });
      } catch (err) {
        json(res, 500, { success: false, message: err instanceof Error ? err.message : String(err) });
      }
      return true;
    }
    if (feudal3dPath === "/api/feudal3d-interference" && req.method === "GET") {
      const key = String(feudal3dUrl.searchParams.get("project") || "current").trim().replace(/\\/g, "/").toLowerCase().slice(0, 500);
      json(res, 200, { success: feudal3dInterferenceReports.has(key), report: feudal3dInterferenceReports.get(key) ?? null });
      return true;
    }
    if (feudal3dPath === "/api/feudal3d-document" && req.method === "GET") {
      try {
        const docFile = feudal3dDocFile(feudal3dUrl.searchParams.get("doc"));
        const document = attachRev(await readJsonFileOrNull(docFile));
        const rev = document && Number.isFinite(document.rev) ? document.rev : 0;
        json(res, 200, {
          success: Boolean(document),
          document,
          rev,
          path: docFile,
        });
      } catch {
        json(res, 200, { success: false, document: null, rev: 0 });
      }
      return true;
    }
    if (feudal3dPath === "/api/feudal3d-document" && req.method === "PUT") {
      try {
        const docFile = feudal3dDocFile(feudal3dUrl.searchParams.get("doc"));
        const body = await readJsonBody(req);
        const baseRev = body?.baseRev;
        const document = body?.document ?? body;
        if (!document || typeof document !== "object" || Array.isArray(document)) {
          json(res, 400, { success: false, message: "缺少 document" });
          return true;
        }
        const stored = { ...document };
        delete stored.baseRev;
        const result = await casWrite(docFile, baseRev, async (currentRev) => {
          const rev = currentRev + 1;
          await writeJsonAtomic(docFile, { ...stored, rev });
          return { rev };
        });
        if (!result.ok) {
          const current = await readJsonFileOrNull(docFile);
          json(res, 409, {
            success: false,
            reason: "stale",
            rev: result.currentRev,
            current,
            document: current,
          });
          return true;
        }
        json(res, 200, { success: true, rev: result.rev, path: docFile });
      } catch (err) {
        json(res, 500, { success: false, message: err instanceof Error ? err.message : String(err) });
      }
      return true;
    }
    if (feudal3dPath === "/api/feudal3d-export-dxf" && req.method === "POST") {
      try {
        const body = await readJsonBody(req);
        const projectPath = String(body?.projectPath ?? "").trim() || FEUDAL3D_LAST_JSON;
        if (!path.isAbsolute(projectPath)) {
          json(res, 400, { success: false, message: "projectPath 须为绝对路径" });
          return true;
        }
        let dir = projectPath;
        try {
          const st = await fs.stat(projectPath);
          dir = st.isDirectory() ? projectPath : path.dirname(projectPath);
        } catch {
          dir = /\.(json|dxf)$/i.test(projectPath) ? path.dirname(projectPath) : projectPath;
        }
        await fs.mkdir(dir, { recursive: true });
        const rawFiles = Array.isArray(body?.files) ? body.files : [];
        const files = [];
        for (const item of rawFiles) {
          const fileName = String(item?.fileName ?? item?.name ?? "").trim();
          const content = String(item?.content ?? "");
          if (!fileName || /[\\/]/.test(fileName) || !/\.dxf$/i.test(fileName) || fileName.includes("..")) {
            json(res, 400, { success: false, message: `非法 DXF 文件名：${fileName}` });
            return true;
          }
          if (!content) {
            json(res, 400, { success: false, message: `${fileName} 内容为空` });
            return true;
          }
          if (Buffer.byteLength(content, "utf8") > 20 * 1024 * 1024) {
            json(res, 413, { success: false, message: `${fileName} 过大` });
            return true;
          }
          files.push({ fileName, content });
        }
        if (!files.length) {
          json(res, 400, { success: false, message: "缺少 files" });
          return true;
        }
        const paths = [];
        for (const f of files) {
          const dest = path.join(dir, f.fileName);
          if (path.resolve(path.dirname(dest)) !== path.resolve(dir)) {
            json(res, 400, { success: false, message: "写出路径越界" });
            return true;
          }
          await writeGbkFile(dest, f.content);
          paths.push(path.resolve(dest));
        }
        const openName = String(body?.open ?? "").trim();
        const toOpen = path.resolve(openName ? path.join(dir, path.basename(openName)) : paths[0]);
        if (paths.includes(toOpen)) {
          if (process.platform === "win32") {
            const openScript = path.join(REPO_ROOT, ".vscode", "scripts", "open-cad-dxf.ps1");
            if (existsSync(openScript)) {
              await execFileAsync(
                "powershell.exe",
                ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", openScript, "-FilePath", toOpen],
                { timeout: 90000, windowsHide: true },
              );
            } else {
              await execFileAsync("powershell.exe", ["-NoProfile", "-Command", `Start-Process -FilePath ${JSON.stringify(toOpen)}`], {
                timeout: 30000,
                windowsHide: true,
              });
            }
          } else {
            await execFileAsync("xdg-open", [toOpen]);
          }
        }
        json(res, 200, { success: true, dir, paths, opened: toOpen });
      } catch (err) {
        json(res, 500, { success: false, message: err instanceof Error ? err.message : String(err) });
      }
      return true;
    }
    if (feudal3dPath === "/api/feudal3d-reveal" && req.method === "POST") {
      try {
        const body = await readJsonBody(req);
        const target = String(body?.path ?? "").trim();
        if (!target || !path.isAbsolute(target)) {
          json(res, 400, { success: false, message: "path 需为绝对路径" });
          return true;
        }
        const resolved = path.resolve(target);
        let st = null;
        try { st = await fs.stat(resolved); } catch { /* 目标可能刚被删掉 */ }
        const parentDir = path.dirname(resolved);
        if (!st) {
          try {
            await fs.stat(parentDir);
          } catch {
            json(res, 404, { success: false, message: `路径不存在：${resolved}` });
            return true;
          }
        }
        const isFile = !!st?.isFile();
        // 文件存在就选中它；是目录/已不存在则打开对应目录
        const reveal = isFile ? resolved : (st ? resolved : parentDir);
        let cmd = "xdg-open";
        let args = [isFile ? parentDir : reveal];
        if (process.platform === "win32") {
          cmd = "explorer.exe";
          // explorer 选中文件成功也返回非零码，不能拿退出码判断成败，spawn 完直接放行
          args = isFile ? [`/select,${resolved}`] : [resolved];
        } else if (process.platform === "darwin") {
          cmd = "open";
          args = isFile ? ["-R", resolved] : [resolved];
        }
        const child = spawn(cmd, args, { detached: true, stdio: "ignore", windowsHide: true });
        child.on("error", () => { /* 文件管理器不可用时静默 */ });
        child.unref();
        json(res, 200, { success: true, revealed: resolved });
      } catch (err) {
        json(res, 500, { success: false, message: err instanceof Error ? err.message : String(err) });
      }
      return true;
    }
    if (feudal3dPath === "/api/feudal3d-open" && req.method === "GET") {
      try {
        const instance = normalizeInstance(feudal3dUrl.searchParams.get("instance"));
        const index = await publishOpenIndex(instance);
        json(res, 200, { success: true, path: FEUDAL3D_OPEN_JSON, ...index });
      } catch (err) {
        json(res, 500, { success: false, message: err instanceof Error ? err.message : String(err), path: FEUDAL3D_OPEN_JSON });
      }
      return true;
    }
    if (feudal3dPath === "/api/feudal3d-open" && req.method === "PUT") {
      try {
        const body = await readJsonBody(req);
        const instance = normalizeInstance(body?.instance);
        if (!instance) {
          json(res, 400, { success: false, message: "缺少窗口 instance" });
          return true;
        }
        const now = Date.now();
        let claimed = false;
        let claimedPath = "";
        let claimedActivePartId = "";
        await withOpenDocLock(async () => {
          const doc = pruneOpenDoc(await readOpenDoc(), now);
          if (body?.leave) {
            delete doc.windows[instance];
            await writeOpenDoc(doc);
            return;
          }
          if (body?.claimPending) {
            const requestId = String(body.claimPending);
            if (doc.pending && doc.pending.requestId === requestId) {
              claimed = true;
              claimedPath = doc.pending.path;
              claimedActivePartId = doc.pending.activePartId;
              doc.pending = null;
              if (feudal3dOpenRequest && feudal3dOpenRequest.requestId === requestId) feudal3dOpenRequest = null;
            }
            const prev = doc.windows[instance];
            if (prev) doc.windows[instance] = { ...prev, seenAt: now, focused: true };
            await writeOpenDoc(doc);
            return;
          }
          if (body?.touch) {
            const prev = doc.windows[instance] || { ...emptyOpenSession(), seenAt: 0, focused: false };
            doc.windows[instance] = { ...prev, seenAt: now, focused: !!body.focused };
            await writeOpenDoc(doc);
            return;
          }
          const filePath = sessionFilePath(body?.path);
          const candidate = {
            kind: body?.kind === "part" ? "part" : "assembly",
            name: String(body?.name ?? "").slice(0, 200),
            path: filePath,
            activePartId: String(body?.activePartId ?? "").slice(0, 200),
            parts: normalizeOpenParts(body?.parts),
            focused: !!body?.focused,
          };
          const prev = doc.windows[instance];
          const next = slotFromCandidate(prev, candidate, now);
          doc.windows[instance] = next;
          await writeOpenDoc(doc);
          if (candidate.path && !candidate.path.startsWith("feudal3d:") && next.rev !== prev?.rev) await rememberFeudal3dRecentPaths([candidate.path], now);
        });
        const index = await publishOpenIndex(instance);
        json(res, 200, { success: true, path: FEUDAL3D_OPEN_JSON, ...index, claimed, claimedPath, claimedActivePartId });
      } catch (err) {
        const status = err && typeof err === "object" && err.statusCode === 400 ? 400 : 500;
        json(res, status, { success: false, message: err instanceof Error ? err.message : String(err) });
      }
      return true;
    }
    if (feudal3dPath === "/api/feudal3d-assembly-open" && (req.method === "POST" || req.method === "PUT")) {
      try {
        const body = await readJsonBody(req);
        const snapshot = body?.snapshot ?? body;
        if (!snapshot || typeof snapshot !== "object" || snapshot.format !== "feudal3d-assembly-2") {
          json(res, 400, { success: false, message: "缺少 format=feudal3d-assembly-2 的项目快照" });
          return true;
        }
        const requestId =
          typeof body.requestId === "string" && body.requestId.trim()
            ? body.requestId.trim()
            : randomUUID();
        const built = await persistAssemblyOpen(snapshot, body?.path, body?.activePartId);
        await withOpenDocLock(async () => {
          const doc = pruneOpenDoc(await readOpenDoc());
          doc.pending = { requestId, path: built.path, activePartId: built.activePartId, at: Date.now() };
          await writeOpenDoc(doc);
        });
        const session = await withSourceMtime({ rev: 0, openedAt: Date.now(), ...built });
        feudal3dOpenRequest = { snapshot, requestedAt: Date.now(), requestId, path: session.path };
        json(res, 200, { success: true, requestId, session });
      } catch (err) {
        json(res, 500, { success: false, message: err instanceof Error ? err.message : String(err) });
      }
      return true;
    }
    if (feudal3dPath === "/api/feudal3d-assembly-open" && req.method === "DELETE") {
      const requestId = feudal3dUrl.searchParams.get("requestId");
      if (feudal3dOpenRequest && (!requestId || feudal3dOpenRequest.requestId === requestId)) {
        feudal3dOpenRequest = null;
      }
      await withOpenDocLock(async () => {
        const doc = pruneOpenDoc(await readOpenDoc());
        if (doc.pending && (!requestId || doc.pending.requestId === requestId)) doc.pending = null;
        await writeOpenDoc(doc);
      });
      json(res, 200, { success: true });
      return true;
    }
    if (feudal3dPath === "/api/feudal3d-assembly-open" && req.method === "GET") {
      if (feudal3dOpenRequest && Date.now() - feudal3dOpenRequest.requestedAt > 60_000) {
        feudal3dOpenRequest = null;
      }
      const live = feudal3dOpenRequest;
      json(res, 200, live
        ? {
            success: true,
            command: "openAssemblyProject",
            snapshot: live.snapshot,
            requestedAt: live.requestedAt,
            requestId: live.requestId,
          }
        : { success: true, empty: true });
      return true;
    }
    if (feudal3dPath === "/api/feudal3d-reference" && (req.method === "PUT" || req.method === "POST")) {
      try {
        const body = await readJsonBody(req);
        json(res, 200, await saveFeudal3dReference(body));
      } catch (err) {
        json(res, 400, { success: false, message: err instanceof Error ? err.message : String(err) });
      }
      return true;
    }
    if (feudal3dPath === "/api/feudal3d-reference" && req.method === "DELETE") {
      await clearFeudal3dReference();
      json(res, 200, { success: true, empty: true });
      return true;
    }
    if (feudal3dPath === "/api/feudal3d-reference" && req.method === "GET") {
      const live = await loadFeudal3dReference();
      json(res, 200, feudal3dReferencePublic(live));
      return true;
    }
    if (feudal3dPath === "/api/feudal3d-reference/model/measures" && (req.method === "PUT" || req.method === "POST")) {
      try {
        const body = JSON.parse((await readRawBody(req)).toString("utf8") || "{}");
        json(res, 200, await saveFeudal3dReferenceModelMeasures(body.measures));
      } catch (err) {
        json(res, 400, { success: false, message: err instanceof Error ? err.message : String(err) });
      }
      return true;
    }
    if (feudal3dPath === "/api/feudal3d-reference/model/measures" && req.method === "GET") {
      json(res, 200, await loadFeudal3dReferenceModelMeasures());
      return true;
    }
    if (feudal3dPath === "/api/feudal3d-reference/model" && (req.method === "PUT" || req.method === "POST")) {
      try {
        const name = feudal3dUrl.searchParams.get("name") || "model.stl";
        const buf = await readRawBody(req);
        json(res, 200, await saveFeudal3dReferenceModel(name, buf));
      } catch (err) {
        json(res, 400, { success: false, message: err instanceof Error ? err.message : String(err) });
      }
      return true;
    }
    if (feudal3dPath === "/api/feudal3d-reference/model" && req.method === "DELETE") {
      await clearFeudal3dReferenceModel();
      json(res, 200, { success: true, empty: true });
      return true;
    }
    if (feudal3dPath === "/api/feudal3d-reference/model" && req.method === "GET") {
      json(res, 200, feudal3dReferenceModelPublic(await loadFeudal3dReferenceModel()));
      return true;
    }
    // 懒石模型库：列表 / 提取查看器网格转 GLB（异步任务；GLB 留在任务里给前端拉去开新项目）
    if (feudal3dPath === "/api/lazystones-list" && req.method === "GET") {
      try {
        const source = feudal3dUrl.searchParams.get("source") === "jlc" ? "jlc" : "lazystones";
        const catParam = feudal3dUrl.searchParams.get("cat");
        const args = {
          cat: catParam ?? (source === "jlc" ? "2" : ""),
          search: feudal3dUrl.searchParams.get("search") || "",
          page: feudal3dUrl.searchParams.get("page") || "1",
        };
        json(res, 200, source === "jlc" ? await fetchJlcList(args) : await fetchLazyList(args));
      } catch (err) {
        json(res, 500, { error: err instanceof Error ? err.message : String(err) });
      }
      return true;
    }
    if (feudal3dPath === "/api/lazy3d-reference" && req.method === "POST") {
      try {
        const body = JSON.parse((await readRawBody(req)).toString("utf8") || "{}");
        const pid = String(body?.id ?? "").trim();
        const source = body?.source === "jlc" ? "jlc" : "lazystones";
        if (!/^\d+$/.test(pid)) {
          json(res, 400, { ok: false, message: "要模型项目的数字 id" });
        } else {
          json(res, 200, { ok: true, job: startLazy3dReferenceJob(pid, source) });
        }
      } catch (err) {
        json(res, 500, { ok: false, message: err instanceof Error ? err.message : String(err) });
      }
      return true;
    }
    if (feudal3dPath === "/api/lazy3d-reference" && req.method === "GET") {
      const job = getLazy3dReferenceJob(feudal3dUrl.searchParams.get("job") || "");
      json(res, job ? 200 : 404, job ?? { state: "error", message: "没有这个任务" });
      return true;
    }
    if (feudal3dPath === "/api/lazy3d-reference/file" && req.method === "GET") {
      const glb = getLazy3dReferenceGlb(feudal3dUrl.searchParams.get("job") || "");
      if (!glb) {
        json(res, 404, { ok: false, message: "没有这个任务或 GLB 已过期" });
        return true;
      }
      sendFeudal3dViewImage(res, glb, "model/gltf-binary");
      return true;
    }
    if (feudal3dPath === "/api/feudal3d-reference/model/file" && req.method === "GET") {
      const live = await loadFeudal3dReferenceModel();
      if (!live?.buf) {
        json(res, 404, { success: false, message: "当前没有参考模型" });
        return true;
      }
      sendFeudal3dViewImage(res, live.buf, "application/octet-stream");
      return true;
    }
    if (feudal3dPath === "/api/feudal3d-reference/image" && req.method === "GET") {
      const live = await loadFeudal3dReference();
      if (!live?.buf) {
        json(res, 404, { success: false, message: "当前没有参考图" });
        return true;
      }
      sendFeudal3dViewImage(res, live.buf, live.mime);
      return true;
    }
    if (feudal3dPath === "/api/feudal3d-view/wait-capture" && req.method === "GET") {
      const myWin = normalizeInstance(feudal3dUrl.searchParams.get("win"));
      if (captureNeededFor(myWin) || commandPendingFor(myWin)) {
        json(res, 200, {
          success: true,
          needCapture: captureNeededFor(myWin),
          command: takeFeudal3dCommand(myWin),
        });
        return true;
      }
      const need = await new Promise((resolve) => {
        const timer = setTimeout(() => {
          const idx = feudal3dCaptureWaiters.indexOf(entry);
          if (idx >= 0) feudal3dCaptureWaiters.splice(idx, 1);
          resolve(false);
        }, 25_000);
        const entry = { resolve, timer, win: myWin };
        feudal3dCaptureWaiters.push(entry);
      });
      json(res, 200, {
        success: true,
        needCapture: Boolean(need) || captureNeededFor(myWin),
        command: takeFeudal3dCommand(myWin),
      });
      return true;
    }
    if (feudal3dPath === "/api/feudal3d-view" && req.method === "POST") {
      try {
        const body = await readJsonBody(req);
        if (body?.command) {
          // commandWin 点名目标窗口（空 = 广播，每个窗口各领一次）；win 在截图回传里是来源窗口
          feudal3dCmdQueue.push({ cmd: String(body.command), win: normalizeInstance(body?.commandWin ?? ""), at: Date.now(), taken: new Set() });
          flushFeudal3dCaptureWaiters();
        }
        if (body?.dataUrl) {
          const snapshot = await saveFeudal3dViewCapture(body.dataUrl, body.debug, body?.win);
          json(res, 200, { success: true, queued: Boolean(body?.command), ...snapshot });
          return true;
        }
        if (body?.command) {
          json(res, 200, { success: true, queued: true, command: String(body.command) });
          return true;
        }
        json(res, 400, { success: false, message: "需要 dataUrl 或 command" });
      } catch (err) {
        json(res, 400, { success: false, message: err instanceof Error ? err.message : String(err) });
      }
      return true;
    }
    // 零件打印时间估算：收 STL(base64)，跑 ElegooSlicer CLI 切片，读 gcode 尾部统计
    if (feudal3dPath === "/api/feudal3d-print-time" && req.method === "POST") {
      try {
        const body = await readJsonBody(req);
        const stl = typeof body?.stl === "string" ? body.stl : "";
        const partName = String(body?.name || "part").replace(/[\\/:*?"<>|\s]+/g, "-").slice(0, 40) || "part";
        if (!stl) {
          json(res, 400, { ok: false, error: "缺少 stl(base64)" });
          return true;
        }
        const buf = Buffer.from(stl, "base64");
        if (buf.length < 100) {
          json(res, 400, { ok: false, error: "STL 数据太短" });
          return true;
        }
        // 二进制 STL 包围盒预检：切片器对放不下的件直接拒绝（出码 4294967246，日志只有 "found error"）
        {
          const triCount = buf.readUInt32LE(80);
          const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
          for (let i = 0; i < triCount; i++) {
            let o = 84 + i * 50 + 12;
            for (let j = 0; j < 9; j++, o += 4) {
              const v = buf.readFloatLE(o), k = j % 3;
              if (v < mn[k]) mn[k] = v;
              if (v > mx[k]) mx[k] = v;
            }
          }
          const dim = [mx[0] - mn[0], mx[1] - mn[1], mx[2] - mn[2]];
          if (dim.some((d) => d > 256)) {
            json(res, 200, {
              ok: false,
              error: `超出热床：件 ${dim.map((d) => d.toFixed(0)).join("×")}mm，Centauri Carbon 热床 256×256×256，一盘放不下`,
              oversize: true,
              dims: dim.map((d) => Math.round(d * 10) / 10),
            });
            return true;
          }
        }
        const workDir = path.join(os.tmpdir(), "feudal3d-slice", `${Date.now()}-${process.pid}`);
        await fs.mkdir(workDir, { recursive: true });
        const stlPath = path.join(workDir, `${partName}.stl`);
        await fs.writeFile(stlPath, buf);
        const script = path.join(FEUDAL_ROOT, "scripts", "elegoo-slice.mts");
        const log = await new Promise((resolve) => {
          // npx 是 .cmd，Windows 下必须走 shell 才能解析（直接 execFile 会 EINVAL）
          const p = spawn(`npx tsx "${script}" "${stlPath}" "${workDir}"`, { cwd: FEUDAL_ROOT, shell: true, windowsHide: true });
          let out = "";
          p.stdout.on("data", (d) => { out += d; });
          p.stderr.on("data", (d) => { out += d; });
          const timer = setTimeout(() => { try { p.kill(); } catch { /* 忽略 */ } }, 300000);
          p.on("close", (code) => { clearTimeout(timer); resolve(`${out}\n[exit ${code}]`); });
          p.on("error", (e) => { clearTimeout(timer); resolve(`${out}\n[spawn ${String(e)}]`); });
        });
        const gcode = (await fs.readdir(workDir)).filter((f) => f.endsWith(".gcode"));
        if (!gcode.length) {
          json(res, 500, { ok: false, error: "切片没产出 gcode", log: log.slice(-2000) });
          return true;
        }
        const raw = await fs.readFile(path.join(workDir, gcode[0]), "utf8");
        const tail = raw.slice(-30000);
        const time = tail.match(/estimated printing time \(normal mode\)\s*=\s*([^\n;]+)/i)?.[1]?.trim() || "";
        const grams = Number(tail.match(/total filament used \[g\]\s*=\s*([0-9.]+)/i)?.[1]
          ?? tail.match(/filament used \[g\]\s*=\s*([0-9.]+)/i)?.[1]) || 0;
        const filamentMm = Number(tail.match(/total filament used \[mm\]\s*=\s*([0-9.]+)/i)?.[1]
          ?? tail.match(/filament used \[mm\]\s*=\s*([0-9.]+)/i)?.[1]) || 0;
        json(res, 200, { ok: true, time, grams, filamentMm, gcode: gcode[0] });
      } catch (err) {
        json(res, 500, { ok: false, error: err instanceof Error ? err.message : String(err) });
      }
      return true;
    }
    if (
      (feudal3dPath === "/api/feudal3d-view" || feudal3dPath === "/api/feudal3d-view.png") &&
      req.method === "GET"
    ) {
      const wantJson = feudal3dUrl.searchParams.get("format") === "json";
      const targetWin = normalizeInstance(feudal3dUrl.searchParams.get("win"));
      const capture = await new Promise((resolve) => {
        const timer = setTimeout(() => {
          const idx = feudal3dViewWaiters.indexOf(entry);
          if (idx >= 0) feudal3dViewWaiters.splice(idx, 1);
          resolve(null);
        }, 22_000);
        const entry = { resolve, timer, win: targetWin };
        feudal3dViewWaiters.push(entry);
        flushFeudal3dCaptureWaiters();
      });
      let result = capture;
      if (!result && feudal3dUrl.searchParams.get("allowCached") === "1" && existsSync(FEUDAL3D_VIEW_IMAGE)) {
        try {
          const buf = await fs.readFile(FEUDAL3D_VIEW_IMAGE);
          result = {
            ok: true,
            fresh: false,
            at: feudal3dViewLast.at,
            imagePath: FEUDAL3D_VIEW_IMAGE,
            mime: feudal3dViewLast.mime || "image/png",
            debug: feudal3dViewLast.debug,
            buf,
          };
        } catch {
          result = null;
        }
      }
      if (!result) {
        json(res, 504, {
          success: false,
          message: "截图接口已连接，但 22 秒内未收到窗口截图回传。请检查前端截图及 POST 回传错误；如需旧图，可显式使用 allowCached=1。",
        });
        return true;
      }
      if (wantJson) {
        json(res, 200, {
          success: true,
          fresh: Boolean(result.fresh),
          capturedAt: result.at,
          imagePath: result.imagePath,
          mime: result.mime,
          debug: result.debug,
        });
        return true;
      }
      sendFeudal3dViewImage(res, result.buf, result.mime, {
        "X-Feudal3d-Fresh": result.fresh ? "1" : "0",
        "X-Feudal3d-Captured-At": String(result.at || 0),
      });
      return true;
    }
  }

  return false;
}
