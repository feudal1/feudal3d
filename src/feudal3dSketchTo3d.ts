/**
 * 手绘转 3D：笔画/位图 → 封闭轮廓 → 拉伸参数。
 * 优先走视觉模型（/api/feudal3d-sketch-to-3d），失败则用笔画几何回退。
 */
import { getChatProxyOrigin } from "./chatProxyUrl";

export type SketchStroke = {
  /** pen | erase（erase 仅前端擦除，不进几何） */
  tool: "pen" | "erase";
  /** 画布像素坐标 [x,y][] */
  pts: number[][];
};

export type SketchProfile = {
  name?: string;
  /** 封闭环：第 1 个外轮廓，其后为孔；点为草图平面 mm（原点=画布中心，X 右，Y 上） */
  loops: Array<Array<{ x: number; y: number }>>;
  depth: number;
  op?: "extrude" | "revolve";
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
  /** 1 像素对应多少 mm（按较长边映射到 spanMm） */
  pxToMm: number;
  spanMm: number;
};

export function canvasMetric(widthPx: number, heightPx: number, spanMm = 100): CanvasMetric {
  const w = Math.max(1, widthPx);
  const h = Math.max(1, heightPx);
  const pxToMm = spanMm / Math.max(w, h);
  return { widthPx: w, heightPx: h, pxToMm, spanMm };
}

/** 画布像素 → 草图 mm（原点在画布中心，Y 向上） */
export function pxToSketchMm(x: number, y: number, m: CanvasMetric): { x: number; y: number } {
  return {
    x: (x - m.widthPx / 2) * m.pxToMm,
    y: (m.heightPx / 2 - y) * m.pxToMm,
  };
}

function dist(a: number[], b: number[]): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1]);
}

/** Ramer–Douglas–Peucker 简化 */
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

function closeLoop(pts: number[][], closePx: number): number[][] | null {
  if (pts.length < 3) return null;
  const out = pts.slice();
  if (dist(out[0], out[out.length - 1]) > closePx) {
    // 端点够近才强行闭合；否则仍尝试闭合（手绘常常差一点）
    if (dist(out[0], out[out.length - 1]) > closePx * 4) {
      // 太开：仍闭合成多边形（用户意图是画封闭外形）
    }
    out.push([out[0][0], out[0][1]]);
  }
  return out;
}

function loopAreaPx(pts: number[][]): number {
  let a = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    a += pts[i][0] * pts[i + 1][1] - pts[i + 1][0] * pts[i][1];
  }
  return a / 2;
}

/** 从笔画重建封闭轮廓（几何回退，不依赖视觉模型） */
export function profilesFromStrokes(
  strokes: SketchStroke[],
  m: CanvasMetric,
  depthMm = 10,
): SketchProfile[] {
  const pen = strokes.filter((s) => s.tool === "pen" && s.pts.length >= 3);
  if (!pen.length) return [];
  const closePx = Math.max(12, Math.min(m.widthPx, m.heightPx) * 0.04);
  const eps = Math.max(1.2, Math.min(m.widthPx, m.heightPx) * 0.008);
  const loopsMm: Array<Array<{ x: number; y: number }>> = [];
  for (const s of pen) {
    const simplified = rdp(s.pts, eps);
    const closed = closeLoop(simplified, closePx);
    if (!closed || closed.length < 4) continue;
    if (Math.abs(loopAreaPx(closed)) < 40) continue;
    const mm = closed.map(([x, y]) => pxToSketchMm(x, y, m));
    // 去掉重复末点后至少 3 点
    const uniq =
      mm.length >= 2 && Math.hypot(mm[0].x - mm[mm.length - 1].x, mm[0].y - mm[mm.length - 1].y) < 1e-6
        ? mm.slice(0, -1)
        : mm;
    if (uniq.length < 3) continue;
    loopsMm.push(uniq);
  }
  if (!loopsMm.length) return [];
  // 面积最大的当外轮廓，其余若被包含则当孔（简化：全部各自拉伸；多笔画 = 多个实体）
  return loopsMm.map((loop, i) => ({
    name: `手绘${i + 1}`,
    loops: [loop],
    depth: depthMm,
    op: "extrude" as const,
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
    const depth = Math.max(0.5, Math.min(500, Number(o.depth) || 10));
    const op = o.op === "revolve" ? "revolve" : "extrude";
    out.push({
      name: typeof o.name === "string" ? o.name : undefined,
      loops,
      depth,
      op,
    });
  }
  return out;
}

export async function requestSketchTo3dAi(args: {
  imageDataUrl: string;
  strokes: SketchStroke[];
  metric: CanvasMetric;
  depthHintMm?: number;
}): Promise<SketchTo3dResult> {
  const depthHint = args.depthHintMm ?? 10;
  try {
    const res = await fetch(`${getChatProxyOrigin()}/api/feudal3d-sketch-to-3d`, {
      method: "POST",
      headers: { "Content-Type": "application/json; charset=utf-8" },
      body: JSON.stringify({
        imageDataUrl: args.imageDataUrl,
        strokes: args.strokes.filter((s) => s.tool === "pen"),
        widthPx: args.metric.widthPx,
        heightPx: args.metric.heightPx,
        spanMm: args.metric.spanMm,
        pxToMm: args.metric.pxToMm,
        depthHintMm: depthHint,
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
      message: data.message || `AI 已识别 ${profiles.length} 个轮廓`,
      model: data.model,
    };
  } catch (err) {
    const fallback = profilesFromStrokes(args.strokes, args.metric, depthHint);
    if (fallback.length) {
      return {
        ok: true,
        source: "fallback",
        profiles: fallback,
        message: `视觉模型不可用（${err instanceof Error ? err.message : String(err)}），已按笔画几何拉伸`,
      };
    }
    return {
      ok: false,
      source: "fallback",
      profiles: [],
      message: `生成失败：${err instanceof Error ? err.message : String(err)}。请先画封闭轮廓，或在「模型设置」配置可看图的视觉模型`,
    };
  }
}
