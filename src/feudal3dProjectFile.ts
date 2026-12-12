import { fetchChatApi, getChatProxyDefaultOrigin, isCapacitorNative } from "./chatProxyUrl";
import { notifyDocChanged } from "./docBus";
import { getElectronApi, getFilePathFromDrag } from "./electronApi";
import { activeComputerProjectFolder } from "./feudal3dComputerProfiles";
import { getLocalProject, isLocalOnlyProjectPath, listLocalProjects, putLocalProject } from "./feudal3dLocalStore";
import { readLegacyLocal, readOwnLocal, removeScopedLocal, writeScopedLocal } from "./instanceScope";

const LS_KEY = "feudal3d-project-file-path";

type FileStamp = { mtimeMs: number; size: number };
const fileStamps = new Map<string, FileStamp>();
/** 本窗口刚写过的 mtime。别的窗口用来认「这是我刚写的」，避免把同一份改动再读回来。 */
const selfWriteMtime = new Map<string, number>();
/** 已经写到磁盘的正文。内容没变就不再写，避免两个窗口互相覆盖。 */
const publishedText = new Map<string, string>();

/** 比较项目是不是同一份文件。大小写和斜杠不同也算同一个。 */
export function projectPathKey(filePath: string): string {
  return filePath.trim().replace(/\//g, "\\").replace(/\\+/g, "\\").toLowerCase();
}

export function notedProjectMtime(filePath: string): number {
  const direct = fileStamps.get(filePath)?.mtimeMs ?? 0;
  if (direct) return direct;
  const key = projectPathKey(filePath);
  for (const [saved, stamp] of fileStamps) {
    if (projectPathKey(saved) === key && stamp.mtimeMs) return stamp.mtimeMs;
  }
  return 0;
}

/** 已记录的项目文件字节数（打开/保存后都有）。没有则返回 0。 */
export function getNotedProjectSize(filePath: string): number {
  const direct = fileStamps.get(filePath)?.size ?? 0;
  if (direct) return direct;
  const key = projectPathKey(filePath);
  for (const [saved, stamp] of fileStamps) {
    if (projectPathKey(saved) === key && stamp.size) return stamp.size;
  }
  return 0;
}

/** 项目文件字节数：先取已记录的，没有就 stat 或经 chat-proxy 探测一次并记下。拿不到返回 0。 */
export async function fetchFeudal3dProjectSize(filePath: string): Promise<number> {
  if (!filePath) return 0;
  const noted = getNotedProjectSize(filePath);
  if (noted) return noted;
  const api = getElectronApi();
  if (api?.statFile) {
    try {
      const st = await api.statFile(filePath);
      if (st.exists) {
        const prev = fileStamps.get(filePath);
        fileStamps.set(filePath, { mtimeMs: st.mtimeMs || prev?.mtimeMs || 0, size: st.size });
        return st.size;
      }
      return 0;
    } catch {
      /* stat 失败落到代理探测 */
    }
  }
  const probed = await probeFeudal3dFileViaProxy(filePath);
  if (probed?.size) {
    fileStamps.set(filePath, { mtimeMs: probed.mtimeMs, size: probed.size });
    return probed.size;
  }
  return 0;
}

export function rememberSelfProjectWrite(filePath: string, mtimeMs: number): void {
  if (!filePath || !mtimeMs) return;
  selfWriteMtime.set(projectPathKey(filePath), mtimeMs);
}

export function isSelfProjectMtime(filePath: string, mtimeMs: number): boolean {
  const known = selfWriteMtime.get(projectPathKey(filePath));
  return !!known && Math.abs(known - mtimeMs) < 5;
}

export function notePublishedProject(filePath: string, project: unknown): void {
  if (!filePath) return;
  publishedText.set(projectPathKey(filePath), JSON.stringify(project));
}

export function projectDocReadOnly(project: unknown): boolean {
  return !!(project && typeof project === "object" && !Array.isArray(project) && (project as { readOnly?: boolean }).readOnly);
}

export function projectReadOnlyNote(project: unknown): string {
  if (!project || typeof project !== "object" || Array.isArray(project)) return "";
  const note = (project as { readOnlyNote?: string }).readOnlyNote;
  return typeof note === "string" ? note.trim() : "";
}

export function formatProjectReadOnlyMessage(note?: string): string {
  return `项目已标为只读（${note?.trim() || "打印件已按此版加工"}），不能写回磁盘。请「另存为」新文件，或让 build 脚本输出到别的路径。`;
}

/** 目标文件在磁盘上已标 readOnly 时抛出，避免覆盖已打印实物正本。 */
export async function assertFeudal3dProjectWritable(filePath: string): Promise<void> {
  if (!isF3dProjectPath(filePath)) return;
  try {
    const text = await readFeudal3dProjectText(filePath);
    if (!looksLikeProjectJson(text)) return;
    const doc = JSON.parse(text) as unknown;
    if (projectDocReadOnly(doc)) throw new Error(formatProjectReadOnlyMessage(projectReadOnlyNote(doc)));
  } catch (err) {
    if (err instanceof Error && err.message.includes("只读")) throw err;
    /* 尚无文件或读失败：允许首次写入 */
  }
}

function markProjectShared(filePath: string, mtimeMs?: number): void {
  const mtime = mtimeMs || notedProjectMtime(filePath);
  if (mtime) rememberSelfProjectWrite(filePath, mtime);
  notifyDocChanged(projectPathKey(filePath));
}

/** 当前窗口已打开/已保存的 .f3d.json 绝对路径（工程图 DXF 写到同一文件夹）。不读别的窗口留下的全局键。 */
export function getFeudal3dProjectFilePath(): string {
  try {
    return (readOwnLocal(LS_KEY) ?? "").trim();
  } catch {
    return "";
  }
}

/** 这台电脑上一次打开的项目。调用方要先确认没有别的窗口，再交给当前窗口。 */
export function adoptLegacyFeudal3dProjectPath(): string {
  const own = getFeudal3dProjectFilePath();
  if (own) return own;
  const legacy = (readLegacyLocal(LS_KEY) ?? "").trim();
  if (!isF3dProjectPath(legacy)) return "";
  setFeudal3dProjectFilePath(legacy);
  return legacy;
}

export function setFeudal3dProjectFilePath(filePath: string): void {
  const p = filePath.trim();
  try {
    if (p) writeScopedLocal(LS_KEY, p);
    else removeScopedLocal(LS_KEY);
  } catch {
    /* quota */
  }
  if (p) rememberFeudal3dRecentProject(p);
}

const RECENT_KEY = "feudal3d-recent-projects";
const RECENT_MAX = 40;
/** 项目文件常驻目录；窗口里和「最近打开」合并，按修改时间补上没记进列表的文件 */
const PROJECT_DIRS = [
  "C:\\my_data\\feudal3d_projects",
  "E:\\my_data\\feudal3d_projects",
  "E:\\code\\code\\ts-assistant\\models\\四旋翼",
  "E:\\code\\code\\ts-assistant\\models\\简易机器人",
  "E:\\code\\ts-assistant\\models\\四旋翼",
  "E:\\code\\ts-assistant\\models\\简易机器人",
];

export type Feudal3dRecentEntry = { path: string; openedAt: number };

export type Feudal3dProjectPick = {
  path: string;
  name: string;
  openedAt: number;
  mtimeMs: number;
  exists: boolean;
  /** 源码仓库 examples/ 下的模型快照，界面标「源码」 */
  repo?: boolean;
  /** 手机本地项目（browser-feudal3d/ 虚拟路径），界面标「手机」 */
  mobile?: boolean;
  /** 本机记下的缩略图 data URL；没有时界面再去找同名 .thumb.png */
  thumbDataUrl?: string;
};

/** Windows 路径统一成反斜杠；Linux/macOS 主机（如盒子上的 chat-proxy）的 /abs/path 保持正斜杠，否则服务端读不到 */
function normalizeProjectPath(filePath: string): string {
  const t = filePath.trim();
  if (t.startsWith("/") && !t.startsWith("//")) return t.replace(/\/+/g, "/");
  return t.replace(/\//g, "\\").replace(/\\+/g, "\\");
}

function isF3dProjectPath(filePath: string): boolean {
  return /\.f3d\.json$/i.test(filePath);
}

export function projectDisplayName(filePath: string): string {
  const base = filePath.split(/[\\/]/).pop() || filePath;
  return base.replace(/\.f3d\.json$/i, "");
}

export function readFeudal3dRecentProjects(): Feudal3dRecentEntry[] {
  try {
    const raw = localStorage.getItem(RECENT_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const out: Feudal3dRecentEntry[] = [];
    for (const row of parsed) {
      if (!row || typeof row !== "object") continue;
      const path = normalizeProjectPath(String((row as { path?: unknown }).path ?? ""));
      const openedAt = Number((row as { openedAt?: unknown }).openedAt);
      if (!isF3dProjectPath(path) || !Number.isFinite(openedAt)) continue;
      out.push({ path, openedAt });
    }
    return out;
  } catch {
    return [];
  }
}

/** 打开或保存 .f3d.json 时记入最近项目（全局，多窗口共用） */
export function rememberFeudal3dRecentProject(filePath: string, openedAt = Date.now()): void {
  const path = normalizeProjectPath(filePath);
  if (!isF3dProjectPath(path)) return;
  const key = path.toLowerCase();
  const next = [
    { path, openedAt },
    ...readFeudal3dRecentProjects().filter((row) => row.path.toLowerCase() !== key),
  ].slice(0, RECENT_MAX);
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(next));
  } catch {
    /* quota */
  }
  void fetchChatApi("/api/feudal3d-projects", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ path, openedAt }),
    ...(isCapacitorNative() ? { signal: AbortSignal.timeout(2500) } : {}),
  }).catch(() => {
    /* chat-proxy 未启动时仍保留本机记录 */
  });
}

/** 最近打开记录 + 项目目录里的 .f3d.json，按打开时间（没有则用修改时间）新的在前 */
export async function loadFeudal3dProjectPicks(): Promise<Feudal3dProjectPick[]> {
  const byKey = new Map<string, Feudal3dProjectPick>();
  const put = (path: string, patch: Partial<Feudal3dProjectPick>) => {
    const norm = normalizeProjectPath(path);
    if (!isF3dProjectPath(norm)) return;
    const key = norm.toLowerCase();
    const prev = byKey.get(key);
    byKey.set(key, {
      path: prev?.path || norm,
      name: projectDisplayName(norm),
      openedAt: Math.max(prev?.openedAt ?? 0, patch.openedAt ?? 0),
      mtimeMs: Math.max(prev?.mtimeMs ?? 0, patch.mtimeMs ?? 0),
      exists: patch.exists ?? prev?.exists ?? true,
      repo: patch.repo ?? prev?.repo ?? false,
      mobile: patch.mobile ?? prev?.mobile ?? /^browser-feudal3d[\\/]/i.test(norm),
      thumbDataUrl: patch.thumbDataUrl || prev?.thumbDataUrl || readFeudal3dProjectThumb(norm),
    });
  };

  for (const row of readFeudal3dRecentProjects()) put(row.path, { openedAt: row.openedAt });

  const api = getElectronApi();
  let listedFromRecord = false;
  try {
    const folder = activeComputerProjectFolder();
    const res = await fetchChatApi(
      `/api/feudal3d-projects${folder ? `?dir=${encodeURIComponent(folder)}` : ""}`,
      isCapacitorNative() ? { signal: AbortSignal.timeout(2500) } : undefined,
    );
    const data = (await res.json()) as {
      success?: boolean;
      projects?: Array<{ path?: string; openedAt?: number; mtimeMs?: number; exists?: boolean; repo?: boolean }>;
    };
    if (res.ok && data.success && Array.isArray(data.projects)) {
      listedFromRecord = true;
      for (const row of data.projects) {
        const p = String(row.path ?? "");
        const mtimeMs = Number(row.mtimeMs);
        const openedAt = Number(row.openedAt);
        if (!p) continue;
        put(p, {
          openedAt: Number.isFinite(openedAt) ? openedAt : 0,
          mtimeMs: Number.isFinite(mtimeMs) ? mtimeMs : 0,
          exists: row.exists !== false,
          repo: row.repo === true,
        });
      }
    }
  } catch {
    /* chat-proxy 未启动时退回直接扫项目目录 */
  }

  if (!listedFromRecord && api?.readdir) {
    const found: string[] = [];
    for (const dir of PROJECT_DIRS) {
      try {
        const listed = await api.readdir(dir, { extension: ".f3d.json" });
        if (!listed.success) continue;
        for (const name of listed.names) {
          if (!isF3dProjectPath(name)) continue;
          found.push(joinDir(dir, name));
        }
      } catch {
        /* 目录不存在 */
      }
    }
    const capped = found.slice(0, 300);
    if (api.statFile) {
      const chunk = 24;
      for (let i = 0; i < capped.length; i += chunk) {
        const slice = capped.slice(i, i + chunk);
        await Promise.all(slice.map(async (p) => {
          try {
            const st = await api.statFile(p);
            put(p, { mtimeMs: st.exists ? st.mtimeMs : 0, exists: st.exists });
          } catch {
            put(p, { exists: false });
          }
        }));
      }
    } else {
      for (const p of capped) put(p, { exists: true });
    }
  }

  if (api?.statFile) {
    const missing = [...byKey.values()].filter((row) => row.mtimeMs === 0);
    await Promise.all(missing.map(async (row) => {
      try {
        const st = await api.statFile(row.path);
        put(row.path, { mtimeMs: st.exists ? st.mtimeMs : 0, exists: st.exists });
      } catch {
        put(row.path, { exists: false });
      }
    }));
  } else {
    const missing = [...byKey.values()].filter((row) => row.mtimeMs === 0);
    await Promise.all(missing.map(async (row) => {
      const st = await probeFeudal3dFileViaProxy(row.path);
      put(row.path, { mtimeMs: st?.mtimeMs ?? 0, exists: Boolean(st) });
    }));
  }

  for (const row of readBrowserProjectRows()) {
    put(row.path, { openedAt: row.openedAt, mtimeMs: row.openedAt, exists: true });
  }

  // 手机本地库：断网/不在局域网时这份就是完整项目列表；联网时按路径与电脑列表合并
  // （browser-feudal3d/ 虚拟路径标「手机」，电脑项目的缓存副本不标）
  for (const row of await listLocalProjects()) {
    put(row.path, { openedAt: row.openedAt, mtimeMs: Math.max(row.updatedAt, row.openedAt), exists: true });
  }

  return [...byKey.values()].sort((a, b) => {
    const ta = a.openedAt || a.mtimeMs;
    const tb = b.openedAt || b.mtimeMs;
    return tb - ta;
  });
}

async function probeFeudal3dFileViaProxy(filePath: string): Promise<{ mtimeMs: number; size: number } | null> {
  try {
    const res = await fetchChatApi(
      `/api/chat-artifact?probe=1&path=${encodeURIComponent(filePath)}`,
      isCapacitorNative() ? { signal: AbortSignal.timeout(2500) } : undefined,
    );
    if (!res.ok) return null;
    const data = (await res.json()) as { ok?: boolean; mtimeMs?: number; size?: number };
    if (!data.ok) return null;
    return { mtimeMs: Number(data.mtimeMs) || 0, size: Number(data.size) || 0 };
  } catch {
    return null;
  }
}

/** Electron 直接读；浏览器经 chat-proxy 的文件接口读同一份 .f3d.json */
const BROWSER_PROJECTS_KEY = "feudal3d-browser-projects";
const THUMB_KEY = "feudal3d-project-thumbs";
const BROWSER_PROJECT_MAX = 12;
const THUMB_MAX = 24;

type BrowserProjectRow = { path: string; text: string; openedAt: number };

function readBrowserProjectRows(): BrowserProjectRow[] {
  try {
    const raw = localStorage.getItem(BROWSER_PROJECTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const out: BrowserProjectRow[] = [];
    for (const row of parsed) {
      if (!row || typeof row !== "object") continue;
      const path = normalizeProjectPath(String((row as { path?: unknown }).path ?? ""));
      const text = String((row as { text?: unknown }).text ?? "");
      const openedAt = Number((row as { openedAt?: unknown }).openedAt);
      if (!isF3dProjectPath(path) || !text) continue;
      out.push({ path, text, openedAt: Number.isFinite(openedAt) ? openedAt : 0 });
    }
    return out;
  } catch {
    return [];
  }
}

function writeBrowserProjectRows(rows: BrowserProjectRow[]): void {
  localStorage.setItem(BROWSER_PROJECTS_KEY, JSON.stringify(rows.slice(0, BROWSER_PROJECT_MAX)));
}

/** 剪贴板粘贴时磁盘写不了，就把项目文本留在本机，最近项目和打开仍走同一条路径 */
export function rememberBrowserFeudal3dProject(filePath: string, text: string, openedAt = Date.now()): void {
  const path = normalizeProjectPath(filePath);
  if (!isF3dProjectPath(path) || !text) return;
  const key = path.toLowerCase();
  const next = [{ path, text, openedAt }, ...readBrowserProjectRows().filter((row) => row.path.toLowerCase() !== key)];
  try {
    writeBrowserProjectRows(next);
  } catch {
    /* 太大时丢掉最旧的再试一次 */
    try {
      writeBrowserProjectRows(next.slice(0, 3));
    } catch {
      /* quota */
    }
  }
}

export function readBrowserFeudal3dProjectText(filePath: string): string | null {
  const key = normalizeProjectPath(filePath).toLowerCase();
  return readBrowserProjectRows().find((row) => row.path.toLowerCase() === key)?.text ?? null;
}

export function rememberFeudal3dProjectThumb(filePath: string, dataUrl: string): void {
  const path = normalizeProjectPath(filePath);
  if (!isF3dProjectPath(path) || !dataUrl.startsWith("data:image/")) return;
  try {
    const raw = localStorage.getItem(THUMB_KEY);
    const prev = raw ? JSON.parse(raw) as Record<string, string> : {};
    const next: Record<string, string> = { [path]: dataUrl };
    for (const [k, v] of Object.entries(prev)) {
      if (k.toLowerCase() === path.toLowerCase()) continue;
      if (Object.keys(next).length >= THUMB_MAX) break;
      if (typeof v === "string" && v.startsWith("data:image/")) next[k] = v;
    }
    localStorage.setItem(THUMB_KEY, JSON.stringify(next));
  } catch {
    /* quota */
  }
}

export function readFeudal3dProjectThumb(filePath: string): string {
  const path = normalizeProjectPath(filePath);
  try {
    const raw = localStorage.getItem(THUMB_KEY);
    if (!raw) return "";
    const map = JSON.parse(raw) as Record<string, string>;
    if (typeof map[path] === "string") return map[path];
    const key = path.toLowerCase();
    for (const [k, v] of Object.entries(map)) {
      if (k.toLowerCase() === key && typeof v === "string") return v;
    }
  } catch {
    /* ignore */
  }
  return "";
}

export type Feudal3dPastedSave = { path: string; via: "disk" | "browser" | "download"; message: string };

function downloadProjectJson(filename: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** 粘贴进来的项目写到本机项目目录（Electron 或本机 chat-proxy），并记入最近项目。 */
export async function savePastedFeudal3dProject(project: unknown, name: string, thumbDataUrl = ""): Promise<Feudal3dPastedSave> {
  const stem = name.replace(/[\/:*?"<>|]/g, "_").replace(/\.f3d\.json$/i, "").trim().slice(0, 80) || "未命名零件";
  const text = JSON.stringify(project);
  const api = getElectronApi();
  if (api?.writeTextFile) {
    let dir = "";
    for (const candidate of PROJECT_DIRS) {
      try {
        if (api.pathExists && await api.pathExists(candidate)) { dir = candidate; break; }
      } catch { /* 试下一个 */ }
    }
    if (!dir) dir = PROJECT_DIRS[0];
    let filePath = joinDir(dir, `${stem}.f3d.json`);
    for (let n = 2; n < 50; n++) {
      try {
        if (api.pathExists && await api.pathExists(filePath)) {
          filePath = joinDir(dir, `${stem}-${n}.f3d.json`);
          continue;
        }
      } catch { /* 当作不存在 */ }
      break;
    }
    await api.writeTextFile(filePath, text);
    await noteFeudal3dFileStat(filePath);
    setFeudal3dProjectFilePath(filePath);
    if (thumbDataUrl) rememberFeudal3dProjectThumb(filePath, thumbDataUrl);
    return { path: filePath, via: "disk", message: `已粘贴并保存 ${filePath}` };
  }
  try {
    const res = await fetchChatApi("/api/feudal3d-project-save", {
      method: "POST",
      headers: { "Content-Type": "application/json; charset=utf-8" },
      body: JSON.stringify({ name: stem, document: project, thumbnailDataUrl: thumbDataUrl, dir: activeComputerProjectFolder() || undefined }),
      ...(isCapacitorNative() ? { signal: AbortSignal.timeout(4000) } : {}),
    });
    const data = (await res.json()) as { success?: boolean; path?: string; message?: string };
    if (res.ok && data.success && data.path) {
      const filePath = data.path;
      setFeudal3dProjectFilePath(filePath);
      if (thumbDataUrl) rememberFeudal3dProjectThumb(filePath, thumbDataUrl);
      // App 里顺手缓存一份到手机本地库，之后断网也能打开
      void putLocalProject(filePath, text, { dirty: false });
      return { path: filePath, via: "disk", message: `已粘贴并保存 ${filePath}` };
    }
  } catch {
    /* 没有本机代理时退回浏览器存储 */
  }
  const filePath = normalizeProjectPath(`browser-feudal3d/${stem}-${Date.now()}.f3d.json`);
  rememberBrowserFeudal3dProject(filePath, text);
  void putLocalProject(filePath, text, { dirty: false });
  setFeudal3dProjectFilePath(filePath);
  if (thumbDataUrl) rememberFeudal3dProjectThumb(filePath, thumbDataUrl);
  if (text.length > 1_500_000) {
    downloadProjectJson(`${stem}.f3d.json`, text);
    return { path: filePath, via: "download", message: `项目较大，已下载 ${stem}.f3d.json，并在本机打开` };
  }
  return { path: filePath, via: "browser", message: `已粘贴到本机（未连上项目目录），已打开 ${stem}` };
}

/** 项目正文必须是 JSON。可达但不是接口的源（隧道网页、SPA 兜底、「接口电脑」指错）会 200 回 HTML，不能当项目更不能写进本地库。 */
function looksLikeProjectJson(text: string): boolean {
  const t = text.trimStart();
  return t.startsWith("{") || t.startsWith("[");
}

export async function readFeudal3dProjectText(filePath: string): Promise<string> {
  const browser = readBrowserFeudal3dProjectText(filePath);
  if (browser) return browser;
  const api = getElectronApi();
  if (api?.readTextFile) return api.readTextFile(filePath);
  if (isCapacitorNative()) {
    // browser-feudal3d/ 是手机本地项目（电脑上不存在），直接读本地库，不浪费一次远程探测
    if (isLocalOnlyProjectPath(filePath)) {
      const row = await getLocalProject(filePath);
      if (row && looksLikeProjectJson(row.text)) return row.text;
      throw new Error("手机上没有这份项目的本地副本");
    }
    // App：手机上有没同步到电脑的改动就以手机为准；否则联网读电脑最新（短超时）并顺手缓存，
    // 断网/超时回退本地缓存副本，做到不依赖电脑也能打开。
    // 本地副本同样要验 JSON：旧版本可能把网页源回的 HTML 缓存进来，污染过的正文不能再当副本用
    const cachedRow = await getLocalProject(filePath);
    const cachedText = cachedRow && looksLikeProjectJson(cachedRow.text) ? cachedRow.text : null;
    if (!cachedRow?.dirtyLocal) {
      let hitWrongSource = false;
      try {
        const res = await fetchChatApi(
          `/api/chat-artifact?path=${encodeURIComponent(filePath)}`,
          { signal: AbortSignal.timeout(2500) },
        );
        if (res.ok) {
          const text = await res.text();
          if (looksLikeProjectJson(text)) {
            void putLocalProject(filePath, text, { dirty: false });
            return text;
          }
          hitWrongSource = true;
        }
      } catch {
        /* 断网/不在局域网，走本地副本 */
      }
      if (cachedText) return cachedText;
      if (hitWrongSource) {
        throw new Error("连上的接口回的是网页不是项目文件：确认电脑 feudal3d 接口已开（8794）、「接口电脑」没指到网页源");
      }
    }
    if (cachedText) return cachedText;
    throw new Error("连不上电脑，手机上也没有这份项目的本地副本");
  }
  const res = await fetch(`${getChatProxyDefaultOrigin()}/api/chat-artifact?path=${encodeURIComponent(filePath)}`);
  if (!res.ok) throw new Error(`读取项目失败 HTTP ${res.status}`);
  const text = await res.text();
  if (!looksLikeProjectJson(text)) throw new Error("接口回的是网页不是项目文件：确认 chat-proxy/feudal3d 接口已开（8794）");
  return text;
}

/** 打开或成功写入后记下 mtime/size，供下次保存做磁盘 CAS。返回 mtime，没有则是 0。 */
export async function noteFeudal3dFileStat(filePath: string): Promise<number> {
  const api = getElectronApi();
  if (!filePath || !api?.statFile) return notedProjectMtime(filePath);
  try {
    const st = await api.statFile(filePath);
    if (st.exists) {
      fileStamps.set(filePath, { mtimeMs: st.mtimeMs, size: st.size });
      return st.mtimeMs;
    }
    fileStamps.delete(filePath);
  } catch {
    /* 无 stat 时退化为直接写 */
  }
  return 0;
}

/** 写项目结果：synced=false 表示只存到了手机本地，还没同步到电脑 */
export type Feudal3dProjectWriteResult = { synced: boolean };

/**
 * 把已打开的项目写回原文件。
 * Electron 直接落盘；浏览器经本机接口覆盖已有的 .f3d.json；纯浏览器副本写回 localStorage；
 * App（Capacitor）永远先落手机本地库（断网也保存成功），再尽力同步电脑。
 */
export async function writeOpenFeudal3dProject(filePath: string, project: unknown): Promise<Feudal3dProjectWriteResult> {
  const path = normalizeProjectPath(filePath);
  if (!isF3dProjectPath(path)) throw new Error("不是 Feudal3D 项目文件");
  await assertFeudal3dProjectWritable(path);
  const text = JSON.stringify(project);
  if (/^browser-feudal3d[\\/]/i.test(path)) {
    // 手机/纯浏览器本地项目：本地就是真相源
    rememberBrowserFeudal3dProject(path, text);
    void putLocalProject(path, text, { dirty: false });
    markProjectShared(path);
    return { synced: true };
  }
  const api = getElectronApi();
  if (api?.writeTextFile) {
    await writeFeudal3dProjectJson(path, text);
    markProjectShared(path);
    return { synced: true };
  }
  if (isCapacitorNative()) {
    try {
      const res = await fetchChatApi("/api/feudal3d-project-write", {
        method: "POST",
        headers: { "Content-Type": "application/json; charset=utf-8" },
        body: JSON.stringify({ path, document: project }),
        signal: AbortSignal.timeout(4000),
      });
      const data = (await res.json().catch(() => ({}))) as { success?: boolean; message?: string; mtimeMs?: number; size?: number };
      if (!res.ok || !data.success) throw new Error(data.message || `写入项目失败 HTTP ${res.status}`);
      const mtime = Number(data.mtimeMs) || 0;
      if (mtime) fileStamps.set(path, { mtimeMs: mtime, size: Number(data.size) || text.length });
      void putLocalProject(path, text, { dirty: false });
      markProjectShared(path, mtime);
      return { synced: true };
    } catch {
      // 未连上电脑：本地已保存（dirtyLocal 置位），不算失败；下次联网保存时会自动推上去
      void putLocalProject(path, text, { dirty: true });
      markProjectShared(path);
      return { synced: false };
    }
  }
  const res = await fetchChatApi("/api/feudal3d-project-write", {
    method: "POST",
    headers: { "Content-Type": "application/json; charset=utf-8" },
    body: JSON.stringify({ path, document: project }),
  });
  const data = (await res.json().catch(() => ({}))) as { success?: boolean; message?: string; mtimeMs?: number; size?: number };
  if (!res.ok || !data.success) throw new Error(data.message || `写入项目失败 HTTP ${res.status}`);
  const mtime = Number(data.mtimeMs) || 0;
  if (mtime) fileStamps.set(path, { mtimeMs: mtime, size: Number(data.size) || text.length });
  markProjectShared(path, mtime);
  return { synced: true };
}

/** 把当前项目写到已打开的文件，并通知打开同一份文档的窗口。内容与上次写出的相同则跳过。 */
export async function publishOpenFeudal3dProject(project: unknown): Promise<void> {
  const filePath = getFeudal3dProjectFilePath();
  if (!isF3dProjectPath(filePath)) return;
  if (projectDocReadOnly(project)) return;
  const key = projectPathKey(filePath);
  const text = JSON.stringify(project);
  if (publishedText.get(key) === text) return;
  publishedText.set(key, text);
  try {
    await writeOpenFeudal3dProject(filePath, project);
  } catch (err) {
    if (publishedText.get(key) === text) publishedText.delete(key);
    throw err;
  }
}

/** 写 .f3d.json。磁盘 mtime/size 与打开时不一致则拒绝覆盖。 */
export async function writeFeudal3dProjectJson(filePath: string, content: string): Promise<void> {
  const api = getElectronApi();
  if (!api?.writeTextFile) throw new Error("当前环境不能写项目文件");
  await assertFeudal3dProjectWritable(filePath);
  const known = fileStamps.get(filePath);
  if (known && api.statFile) {
    const st = await api.statFile(filePath);
    if (st.exists && (st.mtimeMs !== known.mtimeMs || st.size !== known.size)) {
      throw new Error("磁盘文件已被其他窗口修改，未覆盖");
    }
  }
  await api.writeTextFile(filePath, content);
  await noteFeudal3dFileStat(filePath);
}

export function rememberFeudal3dProjectFileFromInput(file: File): string {
  const disk = getFilePathFromDrag(file).trim();
  if (disk) setFeudal3dProjectFilePath(disk);
  return disk;
}

/**
 * 浏览器文件选择常常拿不到绝对路径。
 * 若仍沿用窗口里上次记住的 my_data 路径，会出现「打开的是源码文件，状态栏却显示 my_data」。
 * 无 OS 路径时按文件名在已知工程目录里匹配，并优先 models；匹配不到则清空旧路径。
 */
export async function resolveOpenedFeudal3dProjectPath(file: File): Promise<string> {
  const fromOs = getFilePathFromDrag(file).trim();
  if (fromOs && isF3dProjectPath(fromOs)) {
    setFeudal3dProjectFilePath(fromOs);
    return fromOs;
  }
  const rawName = (file.name || "").trim();
  const stem = rawName.replace(/\.f3d\.json$/i, "").replace(/\.json$/i, "").trim();
  if (!stem) {
    setFeudal3dProjectFilePath("");
    return "";
  }
  try {
    const picks = await loadFeudal3dProjectPicks();
    const matches = picks.filter(
      (row) => row.exists && projectDisplayName(row.path).toLowerCase() === stem.toLowerCase(),
    );
    const preferred =
      matches.find((row) => /[\\/]models[\\/]/i.test(row.path)) ||
      matches.find((row) => !/[\\/]my_data[\\/]feudal3d_projects[\\/]/i.test(row.path)) ||
      matches[0];
    if (preferred?.path) {
      setFeudal3dProjectFilePath(preferred.path);
      return preferred.path;
    }
  } catch {
    /* 列表失败时仍清空旧路径，避免误显示 */
  }
  setFeudal3dProjectFilePath("");
  return "";
}

export function feudal3dProjectDir(filePath: string): string {
  const t = filePath.startsWith("/") && !filePath.startsWith("//") ? filePath.replace(/\/+$/, "") : filePath.replace(/\//g, "\\").replace(/\\+$/, "");
  const i = Math.max(t.lastIndexOf("\\"), t.lastIndexOf("/"));
  return i >= 0 ? t.slice(0, i) : t;
}

function joinDir(dir: string, name: string): string {
  const d = dir.replace(/[\\/]+$/, "");
  return `${d}\\${name}`;
}

function safeFileStem(name: string): string {
  return name.replace(/[\\/:*?"<>|]/g, "_").replace(/\.f3d\.json$/i, "").trim();
}

async function pathExists(p: string): Promise<boolean> {
  const api = getElectronApi();
  if (!p || !api?.pathExists) return false;
  try {
    return await api.pathExists(p);
  } catch {
    return false;
  }
}

/** 解析 DXF 落盘目录：已打开的项目 → 同名 .f3d.json → feudal3d_last.json 所在目录 */
export async function resolveFeudal3dDxfAnchor(hintName?: string): Promise<string> {
  const remembered = getFeudal3dProjectFilePath();
  if (remembered && (await pathExists(remembered))) return remembered;
  if (remembered) return remembered;

  const stem = safeFileStem(hintName ?? "");
  const probes: string[] = [];
  if (stem && stem !== "钣金件" && stem !== "Feudal3D 零件" && stem !== "项目零件") {
    probes.push(`C:\\my_data\\feudal3d_projects\\${stem}.f3d.json`);
    probes.push(`E:\\my_data\\feudal3d_projects\\${stem}.f3d.json`);
  }
  probes.push("C:\\my_data\\feudal3d_last.json", "E:\\my_data\\feudal3d_last.json");
  for (const p of probes) {
    if (await pathExists(p)) {
      setFeudal3dProjectFilePath(p);
      return p;
    }
  }

  try {
    const res = await fetch(`${getChatProxyDefaultOrigin()}/api/feudal3d-document`);
    const data = (await res.json()) as { path?: string };
    const p = typeof data.path === "string" ? data.path.trim() : "";
    if (p) {
      setFeudal3dProjectFilePath(p);
      return p;
    }
  } catch {
    /* chat-proxy 未启动时落到下面默认目录 */
  }

  const fallback = "E:\\my_data\\feudal3d_last.json";
  setFeudal3dProjectFilePath(fallback);
  return fallback;
}

export type Feudal3dDxfFile = { fileName: string; content: string };

/** 把 DXF 写到当前 f3d 文档同目录，并用 acad.exe/COM 打开一次（冷启动不走文件关联 DDE） */
export async function writeAndOpenFeudal3dDxfs(
  files: Feudal3dDxfFile[],
  openFileName?: string,
  hintName?: string,
): Promise<{ dir: string; paths: string[] }> {
  if (!files.length) throw new Error("没有可写出的 DXF");
  for (const f of files) {
    if (!f.fileName || /[\\/]/.test(f.fileName) || !/\.dxf$/i.test(f.fileName)) {
      throw new Error(`非法 DXF 文件名：${f.fileName}`);
    }
  }
  const project = await resolveFeudal3dDxfAnchor(hintName);
  const dir = feudal3dProjectDir(project);
  const paths = files.map((f) => joinDir(dir, f.fileName));
  const api = getElectronApi();
  if (api?.writeTextFile) {
    for (let i = 0; i < files.length; i++) {
      await api.writeTextFile(paths[i], files[i].content, "gbk");
    }
    const toOpen = openFileName ? joinDir(dir, openFileName) : paths[0];
    if (api.openCadDxfCentered) {
      const err = await api.openCadDxfCentered(toOpen);
      if (err) throw new Error(`已保存到 ${toOpen}，但无法打开：${err}`);
    } else if (api.openPath) {
      const err = await api.openPath(toOpen);
      if (err) throw new Error(`已保存到 ${toOpen}，但无法打开：${err}`);
    }
    return { dir, paths };
  }
  const res = await fetch(`${getChatProxyDefaultOrigin()}/api/feudal3d-export-dxf`, {
    method: "POST",
    headers: { "Content-Type": "application/json; charset=utf-8" },
    body: JSON.stringify({
      projectPath: project,
      files,
      open: openFileName ?? files[0].fileName,
    }),
  });
  const data = (await res.json()) as { success?: boolean; message?: string; dir?: string; paths?: string[] };
  if (!res.ok || !data.success) {
    throw new Error(data.message || `写出 DXF 失败 HTTP ${res.status}`);
  }
  return { dir: data.dir || dir, paths: Array.isArray(data.paths) ? data.paths : paths };
}

/** 在系统文件管理器里打开项目文件所在文件夹（存在时顺带选中文件）。手机/浏览器本地项目没有磁盘文件夹。 */
export async function revealFeudal3dProjectFolder(filePath = getFeudal3dProjectFilePath()): Promise<void> {
  const p = filePath.trim();
  if (!p) throw new Error("还没有项目文件路径，先保存或打开项目");
  if (isLocalOnlyProjectPath(p)) throw new Error("本地项目存在应用内部，没有磁盘文件夹");
  const api = getElectronApi();
  if (api?.openPath) {
    const err = await api.openPath(feudal3dProjectDir(p));
    if (err) throw new Error(`打不开文件夹：${err}`);
    return;
  }
  const res = await fetchChatApi("/api/feudal3d-reveal", {
    method: "POST",
    headers: { "Content-Type": "application/json; charset=utf-8" },
    body: JSON.stringify({ path: p }),
  });
  const data = (await res.json()) as { success?: boolean; message?: string };
  if (!res.ok || !data.success) {
    throw new Error(data.message || `打不开文件夹 HTTP ${res.status}`);
  }
}
