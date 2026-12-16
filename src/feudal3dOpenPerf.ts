/**
 * 打开项目 / 打开零件的耗时记录。
 *
 * 目标：平板等慢设备上「打开」到底慢在哪一段。
 * 一次打开用 beginOpenPerf 开一条 trace，主路径按顺序 markOpenPerf 打点，
 * 结束时 finishOpenPerf 汇总：
 *  - 写一条「打开耗时」到 Feudal3D 日志（页面「更多 → 日志」里能看、能复制）；
 *  - console.info 打一行；
 *  - 最近 20 次存 localStorage（feudal3d_open_perf_v1），页面里 window.__feudal3dOpenPerf() 可取。
 *
 * markOpenPerf 的 ms 是「距上一次打卡」；recordOpenPerf 记一个已知时段但不推进打卡点，
 * 用于并行/旁路耗时（例如干涉检查），汇总时单独列出，不混进主路径。
 */
import { appendFeudal3dLog } from "./feudal3dLog";

export type Feudal3dOpenPerfKind = "project" | "part";
export type Feudal3dOpenPerfSpan = { label: string; ms: number; detail?: string };

export type Feudal3dOpenPerfRecord = {
  kind: Feudal3dOpenPerfKind;
  name: string;
  /** performance.now() 时刻（主文档导航起算的 ms） */
  startedAt: number;
  finishedAt: number;
  /** 本次打开总耗时 */
  totalMs: number;
  spans: Feudal3dOpenPerfSpan[];
  /** 导航到本次打开开始的等待（首次打开能看出页面自身加载/启动花了多久） */
  navigationToStartMs: number;
  summary: string;
  device: {
    ua: string;
    hardwareConcurrency: number;
    deviceMemory?: number;
    dpr: number;
    screen: string;
    viewport: string;
  };
};

type Trace = {
  id: number;
  kind: Feudal3dOpenPerfKind;
  name: string;
  startedAt: number;
  lastAt: number;
  spans: Feudal3dOpenPerfSpan[];
};

const STORE_KEY = "feudal3d_open_perf_v1";
const MAX_RECORDS = 20;

let nextId = 0;
let active: Trace | null = null;
let records: Feudal3dOpenPerfRecord[] = loadRecords();

function loadRecords(): Feudal3dOpenPerfRecord[] {
  try {
    const raw = window.localStorage.getItem(STORE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as Feudal3dOpenPerfRecord[]).slice(0, MAX_RECORDS) : [];
  } catch {
    return [];
  }
}

function persist() {
  try {
    window.localStorage.setItem(STORE_KEY, JSON.stringify(records));
  } catch {
    /* 存不下就只留内存 */
  }
}

function deviceInfo(): Feudal3dOpenPerfRecord["device"] {
  const nav = navigator as Navigator & { deviceMemory?: number };
  const so = window.screen?.orientation;
  return {
    ua: nav.userAgent,
    hardwareConcurrency: nav.hardwareConcurrency || 0,
    deviceMemory: typeof nav.deviceMemory === "number" ? nav.deviceMemory : undefined,
    dpr: window.devicePixelRatio || 0,
    screen: `${window.screen?.width ?? 0}x${window.screen?.height ?? 0}${so ? ` ${so.type || ""}` : ""}`,
    viewport: `${window.innerWidth}x${window.innerHeight}`,
  };
}

function kindText(kind: Feudal3dOpenPerfKind): string {
  return kind === "part" ? "零件" : "项目";
}

function fmtMs(ms: number): string {
  if (ms >= 10000) return `${(ms / 1000).toFixed(1)} s`;
  if (ms >= 1000) return `${(ms / 1000).toFixed(2)} s`;
  return `${Math.round(ms)} ms`;
}

function traceOf(id: number): Trace | null {
  if (!active || id !== active.id) return null;
  return active;
}

/** 开始一条打开 trace；同一时刻只保留最新一条（旧的开另一份就是放弃旧的）。 */
export function beginOpenPerf(kind: Feudal3dOpenPerfKind, name: string): number {
  const id = ++nextId;
  active = {
    id,
    kind,
    name: name.trim() || "未命名",
    startedAt: performance.now(),
    lastAt: performance.now(),
    spans: [],
  };
  return id;
}

/** 当前 trace 的 id；没有活动 trace 返回 0。 */
export function activeOpenPerfId(): number {
  return active?.id ?? 0;
}

/** 主路径打卡：从上次打卡到现在的耗时记成一段。 */
export function markOpenPerf(id: number, label: string, detail?: string): void {
  const t = traceOf(id);
  if (!t) return;
  const now = performance.now();
  const ms = now - t.lastAt;
  t.lastAt = now;
  if (ms >= 0.5) t.spans.push({ label, ms, detail });
}

/** 旁路/并行时段：记一段已知耗时，不推进主路径打卡点。 */
export function recordOpenPerf(id: number, label: string, ms: number, detail?: string): void {
  const t = traceOf(id);
  if (!t || !Number.isFinite(ms) || ms < 0.5) return;
  t.spans.push({ label, ms, detail });
}

/** 打开失败：结束 trace，写一条失败日志。 */
export function abortOpenPerf(id: number, reason: string): void {
  const t = traceOf(id);
  if (!t) return;
  active = null;
  appendFeudal3dLog("error", `打开${kindText(t.kind)}失败：${t.name}`, `已等待 ${fmtMs(performance.now() - t.startedAt)}\n${reason}`);
}

/**
 * 结束 trace：把从最后一次打卡到现在的尾部也计入主路径，汇总写日志。
 * 返回记录；id 对不上（已被新的打开顶掉/已结束）返回 null。
 */
export function finishOpenPerf(id: number, extra?: string): Feudal3dOpenPerfRecord | null {
  const t = traceOf(id);
  if (!t) return null;
  const now = performance.now();
  const tail = now - t.lastAt;
  if (tail >= 0.5) t.spans.push({ label: "收尾", ms: tail });
  t.lastAt = now;
  active = null;

  const totalMs = now - t.startedAt;
  const mainSpans = t.spans;
  const mainMs = mainSpans.reduce((sum, span) => sum + span.ms, 0);
  const lines = mainSpans.map((span) => {
    const pct = totalMs > 0 ? ` (${Math.round((span.ms / totalMs) * 100)}%)` : "";
    return `  ${span.label}：${fmtMs(span.ms)}${pct}${span.detail ? ` · ${span.detail}` : ""}`;
  });
  if (extra) lines.push(`  ${extra}`);
  const device = deviceInfo();
  const summary = [
    `总耗时 ${fmtMs(totalMs)}（从页面加载算起 ${fmtMs(now)}；主路径分项合计 ${fmtMs(mainMs)}）`,
    ...lines,
    `设备：${device.ua} · 核数 ${device.hardwareConcurrency}${device.deviceMemory ? ` · 内存 ${device.deviceMemory} GB` : ""} · DPR ${device.dpr} · 屏幕 ${device.screen} · 视口 ${device.viewport}`,
    "分段按调用顺序记录；「首帧绘制」= 构建完场景到浏览器实际画出一帧。",
  ].join("\n");

  const record: Feudal3dOpenPerfRecord = {
    kind: t.kind,
    name: t.name,
    startedAt: t.startedAt,
    finishedAt: now,
    totalMs,
    spans: mainSpans,
    navigationToStartMs: t.startedAt,
    summary,
    device,
  };
  records = [record, ...records].slice(0, MAX_RECORDS);
  persist();
  console.info(`[Feudal3D 打开耗时] ${kindText(t.kind)} ${t.name}：${fmtMs(totalMs)}`, record);
  appendFeudal3dLog("info", `打开${kindText(t.kind)} ${fmtMs(totalMs)}：${t.name}`, summary);
  return record;
}

/** 最近一次的打开耗时（没有则 undefined）。 */
export function lastOpenPerf(): Feudal3dOpenPerfRecord | undefined {
  return records[0];
}

/** 打开耗时历史（最新在前）。 */
export function getOpenPerfRecords(): Feudal3dOpenPerfRecord[] {
  return records;
}

/** 静默丢弃 trace（比如启动时并没有记住的项目，不算一次失败打开）。 */
export function cancelOpenPerf(id: number): void {
  if (traceOf(id)) active = null;
}

/** 页面里取记录：window.__feudal3dOpenPerf() → { last, history } */
export function installOpenPerfHook(): void {
  const w = window as Window & {
    __feudal3dOpenPerf?: () => { last: Feudal3dOpenPerfRecord | undefined; history: Feudal3dOpenPerfRecord[] };
  };
  w.__feudal3dOpenPerf = () => ({ last: records[0], history: records });
}

if (typeof window !== "undefined") installOpenPerfHook();
