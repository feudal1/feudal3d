/**
 * 手绘转 3D：笔画/位图 → 封闭轮廓 → 拉伸参数。
 * 黑/深色 = 外形；红 = 尺寸/文字（不进几何回退）。
 */
import { getChatProxyOrigin, isCapacitorNative, nativeProbeTimeout, nativeServerReachable } from "./chatProxyUrl";
import { chatOnceVision, extractJsonLoose, resolveDirectConfigs } from "./feudal3dDirectLlm";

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

/* ---------- 直连视觉提示词（与 server/feudal3dSketchTo3d.mjs 同步，改动两边要一起改） ---------- */

function normalizePartKindLocal(raw: unknown): SketchPartKind {
  const s = String(raw || "").trim().toLowerCase();
  if (s === "machined" || s === "机加" || s === "机加件" || s === "machine" || s === "milling") return "machined";
  return "sheet";
}

function buildDirectSystemPrompt(partKind: SketchPartKind): string {
  const kind = normalizePartKindLocal(partKind);
  const kindLabel = kind === "machined" ? "机加件" : "钣金件";
  const kindRules =
    kind === "machined"
      ? `## 用户已指定：机加件
- 按**机加工零件**理解：方料/圆棒等块状毛坯，拉伸凸台、挖槽、通孔/沉孔、凸台。
- 尺寸描述的是外形与特征大小；**不要**默认成等厚钣金折弯。
- 除非图上明确写了板厚/T=，否则「深度」备选表示该实体的拉伸高度或主体厚度。
- 俯视封闭外形 → 一块轮廓按深度拉伸；有多个封闭区可输出多个 extrude。
- 不要为了「像钣金」而拆成互相垂直的薄板。`
      : `## 用户已指定：钣金件
- 按**钣金**理解：等厚板料、折弯/翻边；L/U/槽形等用**多块互相垂直的板**（不同 plane）表达。
- 手写 T=/厚度 为板厚（各板 depth）；没有写厚度时才用面板「深度」备选。
- 例：高 60、底 50、宽 40、T=4 的 L 钣金 → 底板 plane:"top" + 立板 plane:"front"，depth 都为 4。
- **不要**当成厚实机加块，也不要把轴测线框+尺寸箭头整页挤成一块带怪孔的平板。`;

  return `你是机械 CAD 助手。用户给你一张**工程手绘草图**，并明确这是「${kindLabel}」。不是 logo，也不是要整页涂鸦原样挤出。

## 绝对不要当外形的东西
- 手写标题（如「1 钣金件」「机加件」）、零件名
- 尺寸数字（60、50、40…）、尺寸界线、箭头、延伸线
- 厚度/板厚备注：T=4mm、t=2、厚度 3 等
- 红色笔迹（约定：红=尺寸/注释；黑/深色=零件外形）。即使全是同色，也要用视觉把文字/箭头与零件轮廓分开。

${kindRules}

## 坐标系（世界 mm，右手，Y 向上）
- plane "top"（上视）：草图 UV→世界 (u, 0, -v)，法向 +Y，depth 沿 +Y
- plane "front"（前视）：草图 UV→世界 (u, v, 0)，法向 +Z，depth 沿 +Z
- plane "right"（右视）：草图 UV→世界 (0, v, -u)，法向 +X，depth 沿 +X
- origin 为该板/特征草图原点的世界坐标 [x,y,z]；缺省 [0,0,0]
- loops 坐标是**真实尺寸 mm**（用图上标注），不是像素。loops[0] 外轮廓，其后为孔。

## 只输出 JSON（不要 markdown）
{
  "profiles": [
    {
      "name": "特征名",
      "plane": "top",
      "origin": [0, 0, 0],
      "loops": [[[0,0],[50,0],[50,40],[0,40]]],
      "depth": 4,
      "op": "extrude"
    }
  ],
  "notes": "简述读到的尺寸与零件类型（${kindLabel}）"
}`;
}

function buildDirectUserPrompt(args: {
  widthPx: number;
  heightPx: number;
  spanMm: number;
  depthHintMm: number;
  geomStrokeCount?: number;
  dimStrokeCount?: number;
  geomColor?: string;
  dimColor?: string;
  partKind?: SketchPartKind;
}): string {
  const kind = normalizePartKindLocal(args.partKind);
  const kindLabel = kind === "machined" ? "机加件" : "钣金件";
  const kindHint =
    kind === "machined"
      ? "按机加件：块料/拉伸/挖槽/孔，不要拆成钣金折弯薄板。"
      : "按钣金件：等厚板+折弯；L/U 形拆成多块垂直板，厚度用 T= 或深度备选。";
  return `画布约 ${args.widthPx}×${args.heightPx} px。
用户选择的零件类型：**${kindLabel}**（partKind=${kind}）。
外形笔颜色 ${args.geomColor || "#1e293b"}（约 ${args.geomStrokeCount ?? "?"} 笔），尺寸/注释笔 ${args.dimColor || "#dc2626"}（约 ${args.dimStrokeCount ?? "?"} 笔）。
面板深度备选 ${args.depthHintMm} mm（钣金：仅当图上没有 T=/厚度时用作板厚；机加：用作主体拉伸高度）。
${kindHint}
尺寸数字与红笔不是外形。`;
}

/** App 直连视觉模型识别（手机「API 设置」的 key，不依赖电脑）；返回 null 表示没配置/全失败由调用方继续走电脑链 */
async function directSketchTo3d(args: {
  imageDataUrl: string;
  strokes: SketchStroke[];
  metric: CanvasMetric;
  depthHintMm: number;
  partKind?: SketchPartKind;
  geomStrokeCount: number;
  dimStrokeCount: number;
}): Promise<SketchTo3dResult | null> {
  if (!isCapacitorNative() || !resolveDirectConfigs().length) return null;
  const partKind = normalizePartKindLocal(args.partKind);
  const { content, config } = await chatOnceVision(
    buildDirectSystemPrompt(partKind),
    buildDirectUserPrompt({
      widthPx: args.metric.widthPx,
      heightPx: args.metric.heightPx,
      spanMm: args.metric.spanMm,
      depthHintMm: args.depthHintMm,
      geomStrokeCount: args.geomStrokeCount,
      dimStrokeCount: args.dimStrokeCount,
      geomColor: SKETCH_GEOM_COLOR,
      dimColor: SKETCH_DIM_COLOR,
      partKind,
    }),
    [args.imageDataUrl],
  );
  const profiles = parseAiProfiles(extractJsonLoose(content));
  if (!profiles.length) throw new Error("直连模型返回无法解析为轮廓");
  return {
    ok: true,
    source: "ai",
    profiles,
    message: `已用直连视觉模型识别 ${profiles.length} 个板/实体`,
    model: config.model,
  };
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
  const errors: string[] = [];
  try {
    // 1) App 直连视觉 API（手机配的 key，不依赖电脑）
    const direct = await directSketchTo3d({
      imageDataUrl: args.imageDataUrl,
      strokes: args.strokes,
      metric: args.metric,
      depthHintMm: depthHint,
      partKind,
      geomStrokeCount: geomStrokes.length,
      dimStrokeCount: dimStrokes.length,
    });
    if (direct) return direct;
  } catch (e) {
    errors.push(`直连: ${e instanceof Error ? e.message : String(e)}`);
  }
  try {
    // 2) 电脑接口（App 内先探活，电脑没开就别干等）
    if (isCapacitorNative() && !(await nativeServerReachable(4000))) {
      throw new Error("电脑接口不可达");
    }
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
    errors.push(`电脑接口: ${err instanceof Error ? err.message : String(err)}`);
  }
  // 3) 几何回退：只用「外形」色笔画封闭轮廓，不把尺寸箭头当实体
  const lastErr = errors[errors.length - 1] || "视觉不可用";
  const fallback = profilesFromStrokes(args.strokes, args.metric, depthHint);
  if (fallback.length) {
    return {
      ok: true,
      source: "fallback",
      profiles: fallback,
      message: `视觉不可用（${errors.join("；") || lastErr}），已仅用「外形」笔封闭轮廓拉伸（尺寸笔已忽略）`,
    };
  }
  const tip = dimStrokes.length
    ? "尺寸请用红色「尺寸」笔；外形用黑色「外形」笔画封闭线。立体/轴测钣金需视觉模型才能折成 L 形。"
    : "请用黑色「外形」笔画封闭轮廓；尺寸数字/箭头请换红色「尺寸」笔，避免被当成外形。";
  return {
    ok: false,
    source: "fallback",
    profiles: [],
    message: `生成失败：${errors.join("；") || lastErr}。${tip}`,
  };
}
