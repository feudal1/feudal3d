/**
 * 手绘转 3D：笔画/位图 → 封闭轮廓 → 拉伸参数。
 * 黑/深色 = 外形；红 = 尺寸/文字（不进几何回退）。
 */
import { getChatProxyOrigin } from "./chatProxyUrl";

/** 外形笔（默认黑） */
export const SKETCH_GEOM_COLOR = "#1e293b";
/** 尺寸/注释笔（红） */
export const SKETCH_DIM_COLOR = "#dc2626";

export type SketchStrokeRole = "geom" | "dim";

/** 用户给 AI 的零件类别提示 */
export type SketchPartKind = "sheet" | "machined";

export const SKETCH_PART_KIND_LABEL: Record<SketchPartKind, string> = {
  sheet: "钣金件",
  machined: "机加件",
};

export type SketchStroke = {
  tool: "pen" | "erase";
  /** 画布像素坐标 [x,y][] */
  pts: number[][];
  /** 笔色；缺省当外形 */
  color?: string;
  /** geom=零件外形，dim=尺寸/文字/箭头 */
  role?: SketchStrokeRole;
};

export type SketchPlaneId = "top" | "front" | "right";

export type SketchProfile = {
  name?: string;
  /** 封闭环：第 1 个外轮廓，其后为孔；点为该草图平面 mm */
  loops: Array<Array<{ x: number; y: number }>>;
  depth: number;
  op?: "extrude" | "revolve";
  /** 草图所在基准面；缺省上视 */
  plane?: SketchPlaneId;
  /** 草图原点在世界坐标 mm */
  origin?: [number, number, number];
};

export type SketchTo3dResult = {
  ok: boolean;
  source: "ai" | "fallback";
  profiles: SketchProfile[];
  message: string;
  model?: string;
};

export type CanvasMetric = {
  widthPx: number;
  heightPx: number;
  pxToMm: number;
  spanMm: number;
};

export function canvasMetric(widthPx: number, heightPx: number, spanMm = 100): CanvasMetric {
  const w = Math.max(1, widthPx);
  const h = Math.max(1, heightPx);
  const pxToMm = spanMm / Math.max(w, h);
  return { widthPx: w, heightPx: h, pxToMm, spanMm };
}

export function pxToSketchMm(x: number, y: number, m: CanvasMetric): { x: number; y: number } {
  return {
    x: (x - m.widthPx / 2) * m.pxToMm,
    y: (m.heightPx / 2 - y) * m.pxToMm,
  };
}

export function strokeRoleOf(s: SketchStroke): SketchStrokeRole {
  if (s.role === "dim" || s.role === "geom") return s.role;
  const c = (s.color || SKETCH_GEOM_COLOR).toLowerCase();
  if (c === SKETCH_DIM_COLOR || c === "#f00" || c === "#ff0000" || c === "red" || c.includes("dc2626")) {
    return "dim";
  }
  return "geom";
}

function dist(a: number[], b: number[]): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1]);
}

function rdp(pts: number[][], eps: number): number[][] {
  if (pts.length <= 2) return pts.slice();
  let maxD = 0;
  let idx = 0;
  const a = pts[0];
  const b = pts[pts.length - 1];
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy || 1;
  for (let i = 1; i < pts.length - 1; i++) {
    const p = pts[i];
    const t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2;
    const projX = a[0] + t * dx;
    const projY = a[1] + t * dy;
    const d = Math.hypot(p[0] - projX, p[1] - projY);
    if (d > maxD) {
      maxD = d;
      idx = i;
    }
  }
  if (maxD <= eps) return [a, b];
  const left = rdp(pts.slice(0, idx + 1), eps);
  const right = rdp(pts.slice(idx), eps);
  return left.slice(0, -1).concat(right);
}

function loopAreaPx(pts: number[][]): number {
  let a = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    a += pts[i][0] * pts[i + 1][1] - pts[i + 1][0] * pts[i][1];
  }
  return a / 2;
}

/**
 * 几何回退：只用「外形」色笔画。
 * 端点必须足够近才闭合；绝不把尺寸箭头/标题硬拼成轮廓。
 * 找不到合格封闭环时返回空数组（调用方应报错，不要乱拉伸）。
 */
export function profilesFromStrokes(
  strokes: SketchStroke[],
  m: CanvasMetric,
  depthMm = 10,
): SketchProfile[] {
  const pen = strokes.filter((s) => s.tool === "pen" && s.pts.length >= 3 && strokeRoleOf(s) === "geom");
  if (!pen.length) return [];
  const closePx = Math.max(14, Math.min(m.widthPx, m.heightPx) * 0.05);
  const eps = Math.max(1.2, Math.min(m.widthPx, m.heightPx) * 0.008);
  const loopsMm: Array<Array<{ x: number; y: number }>> = [];
  for (const s of pen) {
    const simplified = rdp(s.pts, eps);
    if (simplified.length < 3) continue;
    const gap = dist(simplified[0], simplified[simplified.length - 1]);
    // 必须近似闭合；太开的折线（尺寸线、箭头）直接丢弃
    if (gap > closePx) continue;
    const closed = simplified.slice();
    if (gap > 1e-3) closed.push([closed[0][0], closed[0][1]]);
    if (Math.abs(loopAreaPx(closed)) < 80) continue;
    const mm = closed.map(([x, y]) => pxToSketchMm(x, y, m));
    const uniq =
      mm.length >= 2 && Math.hypot(mm[0].x - mm[mm.length - 1].x, mm[0].y - mm[mm.length - 1].y) < 1e-6
        ? mm.slice(0, -1)
        : mm;
    if (uniq.length < 3) continue;
    loopsMm.push(uniq);
  }
  if (!loopsMm.length) return [];
  return loopsMm.map((loop, i) => ({
    name: `手绘${i + 1}`,
    loops: [loop],
    depth: depthMm,
    op: "extrude" as const,
    plane: "top" as const,
  }));
}

function normalizeLoop(raw: unknown): Array<{ x: number; y: number }> | null {
  if (!Array.isArray(raw) || raw.length < 3) return null;
  const pts: Array<{ x: number; y: number }> = [];
  for (const p of raw) {
    if (Array.isArray(p) && p.length >= 2) {
      const x = Number(p[0]);
      const y = Number(p[1]);
      if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
      pts.push({ x, y });
    } else if (p && typeof p === "object") {
      const x = Number((p as { x?: unknown }).x);
      const y = Number((p as { y?: unknown }).y);
      if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
      pts.push({ x, y });
    } else return null;
  }
  return pts.length >= 3 ? pts : null;
}

function parsePlane(raw: unknown): SketchPlaneId | undefined {
  const s = String(raw || "").toLowerCase();
  if (s === "top" || s === "上视" || s === "xy" || s === "xz") return "top";
  if (s === "front" || s === "前视" || s === "frontplane") return "front";
  if (s === "right" || s === "右视" || s === "rightplane") return "right";
  return undefined;
}

function parseOrigin(raw: unknown): [number, number, number] | undefined {
  if (!Array.isArray(raw) || raw.length < 3) return undefined;
  const x = Number(raw[0]);
  const y = Number(raw[1]);
  const z = Number(raw[2]);
  if (![x, y, z].every(Number.isFinite)) return undefined;
  return [x, y, z];
}

export function parseAiProfiles(raw: unknown): SketchProfile[] {
  const root = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : null;
  const list = Array.isArray(root?.profiles)
    ? root!.profiles
    : Array.isArray(raw)
      ? raw
      : null;
  if (!list) return [];
  const out: SketchProfile[] = [];
  for (const item of list) {
    if (!item || typeof item !== "object") continue;
    const o = item as Record<string, unknown>;
    const loopsRaw = Array.isArray(o.loops) ? o.loops : Array.isArray(o.loop) ? [o.loop] : null;
    if (!loopsRaw) continue;
    const loops: Array<Array<{ x: number; y: number }>> = [];
    for (const lr of loopsRaw) {
      const loop = normalizeLoop(lr);
      if (loop) loops.push(loop);
    }
    if (!loops.length) continue;
    const depth = Math.max(0.5, Math.min(500, Number(o.depth) || Number(o.thickness) || 10));
    const op = o.op === "revolve" ? "revolve" : "extrude";
    out.push({
      name: typeof o.name === "string" ? o.name : undefined,
      loops,
      depth,
      op,
      plane: parsePlane(o.plane) || "top",
      origin: parseOrigin(o.origin),
    });
  }
  return out;
}

export async function requestSketchTo3dAi(args: {
  imageDataUrl: string;
  strokes: SketchStroke[];
  metric: CanvasMetric;
  depthHintMm?: number;
  /** sheet=钣金件，machined=机加件 */
  partKind?: SketchPartKind;
}): Promise<SketchTo3dResult> {
  const depthHint = args.depthHintMm ?? 10;
  const partKind: SketchPartKind = args.partKind === "machined" ? "machined" : "sheet";
  const geomStrokes = args.strokes.filter((s) => s.tool === "pen" && strokeRoleOf(s) === "geom");
  const dimStrokes = args.strokes.filter((s) => s.tool === "pen" && strokeRoleOf(s) === "dim");
  try {
    const res = await fetch(`${getChatProxyOrigin()}/api/feudal3d-sketch-to-3d`, {
      method: "POST",
      headers: { "Content-Type": "application/json; charset=utf-8" },
      body: JSON.stringify({
        imageDataUrl: args.imageDataUrl,
        strokes: args.strokes.filter((s) => s.tool === "pen"),
        geomStrokeCount: geomStrokes.length,
        dimStrokeCount: dimStrokes.length,
        widthPx: args.metric.widthPx,
        heightPx: args.metric.heightPx,
        spanMm: args.metric.spanMm,
        pxToMm: args.metric.pxToMm,
        depthHintMm: depthHint,
        geomColor: SKETCH_GEOM_COLOR,
        dimColor: SKETCH_DIM_COLOR,
        partKind,
        partKindLabel: SKETCH_PART_KIND_LABEL[partKind],
      }),
    });
    const data = (await res.json()) as {
      ok?: boolean;
      profiles?: unknown;
      message?: string;
      model?: string;
      error?: string;
    };
    if (!res.ok || !data.ok) {
      throw new Error(data.error || data.message || `HTTP ${res.status}`);
    }
    const profiles = parseAiProfiles(data);
    if (!profiles.length) {
      throw new Error(data.message || "模型没有返回可用轮廓");
    }
    return {
      ok: true,
      source: "ai",
      profiles,
      message: data.message || `AI 已识别 ${profiles.length} 个实体/板`,
      model: data.model,
    };
  } catch (err) {
    const fallback = profilesFromStrokes(args.strokes, args.metric, depthHint);
    if (fallback.length) {
      return {
        ok: true,
        source: "fallback",
        profiles: fallback,
        message: `视觉不可用（${err instanceof Error ? err.message : String(err)}），已仅用「外形」笔封闭轮廓拉伸（尺寸笔已忽略）`,
      };
    }
    const tip = dimStrokes.length
      ? "尺寸请用红色「尺寸」笔；外形用黑色「外形」笔画封闭线。立体/轴测钣金需视觉模型才能折成 L 形。"
      : "请用黑色「外形」笔画封闭轮廓；尺寸数字/箭头请换红色「尺寸」笔，避免被当成外形。";
    return {
      ok: false,
      source: "fallback",
      profiles: [],
      message: `生成失败：${err instanceof Error ? err.message : String(err)}。${tip}`,
    };
  }
}
