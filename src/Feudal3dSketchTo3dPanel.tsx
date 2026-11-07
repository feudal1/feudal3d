import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ChangeEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import type { Feudal3dEngine } from "./feudal3dEngine";
import {
  canvasMetric,
  requestSketchTo3dAi,
  SKETCH_DIM_COLOR,
  SKETCH_GEOM_COLOR,
  SKETCH_PART_KIND_LABEL,
  strokeRoleOf,
  type SketchPartKind,
  type SketchStroke,
  type SketchStrokeRole,
} from "./feudal3dSketchTo3d";
import { miniBtnStyle, miniPrimaryBtnStyle, miniDangerBtnStyle } from "./feudal3dPanelStyles";
import { isCapacitorNative } from "./chatProxyUrl";
import Feudal3dDirectApiSettings from "./Feudal3dDirectApiSettings";

const WIDTH_KEY = "feudal3d.sketchTo3d.width";
const PART_KIND_KEY = "feudal3d.sketchTo3d.partKind";
const MIN_W = 300;

function initialPartKind(): SketchPartKind {
  try {
    const v = window.localStorage.getItem(PART_KIND_KEY);
    if (v === "machined" || v === "sheet") return v;
  } catch {
    /* ignore */
  }
  return "sheet";
}

function clampWidth(w: number): number {
  const max = Math.max(MIN_W, window.innerWidth - 160);
  return Math.round(Math.min(max, Math.max(MIN_W, w)));
}

function initialWidth(): number {
  const saved = Number(window.localStorage.getItem(WIDTH_KEY));
  if (Number.isFinite(saved) && saved > 0) return clampWidth(saved);
  return clampWidth(Math.min(420, window.innerWidth * 0.38));
}

const panelStyle: CSSProperties = {
  position: "relative",
  flexShrink: 0,
  height: "100%",
  display: "flex",
  flexDirection: "column",
  background: "#f8fafc",
  borderLeft: "1px solid #d9dfe8",
  boxShadow: "-4px 0 16px rgba(15,23,42,0.06)",
  zIndex: 20,
  minWidth: 0,
};

const dragHandleStyle: CSSProperties = {
  position: "absolute",
  left: 0,
  top: 0,
  bottom: 0,
  width: 6,
  cursor: "col-resize",
  zIndex: 2,
};

const headerStyle: CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: 6,
  padding: "8px 10px 8px 14px",
  borderBottom: "1px solid #e5e7eb",
  background: "#fff",
  flexShrink: 0,
};

const toolRowStyle: CSSProperties = {
  display: "flex",
  flexWrap: "wrap",
  gap: 6,
  padding: "8px 10px",
  borderBottom: "1px solid #e5e7eb",
  background: "#fff",
  flexShrink: 0,
};

type Tool = "pen" | "erase";

export default function Feudal3dSketchTo3dPanel({
  engine,
  onClose,
  onGenerated,
}: {
  engine: Feudal3dEngine | null;
  onClose: () => void;
  /** 成功往场景写入实体后回调（装配页可借此回到建模视图） */
  onGenerated?: () => void;
}) {
  const [width, setWidth] = useState(initialWidth);
  const [tool, setTool] = useState<Tool>("pen");
  const [penRole, setPenRole] = useState<SketchStrokeRole>("geom");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("黑笔「外形」画零件线；红笔「尺寸」标数字/箭头，再点生成 3D");
  const [depthMm, setDepthMm] = useState(10);
  /** 深度输入框原文：允许清空，失焦/合法输入才落成 depthMm */
  const [depthText, setDepthText] = useState("10");
  const [partKind, setPartKind] = useState<SketchPartKind>(initialPartKind);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const strokesRef = useRef<SketchStroke[]>([]);
  const undoStackRef = useRef<SketchStroke[][]>([]);
  const drawingRef = useRef<SketchStroke | null>(null);
  const [tick, setTick] = useState(0);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const bgImageRef = useRef<HTMLImageElement | null>(null);
  const bgBoxRef = useRef<{ ox: number; oy: number; dw: number; dh: number } | null>(null);

  const redraw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const dpr = window.devicePixelRatio || 1;
    const cssW = canvas.clientWidth;
    const cssH = canvas.clientHeight;
    if (cssW < 2 || cssH < 2) return;
    if (canvas.width !== Math.round(cssW * dpr) || canvas.height !== Math.round(cssH * dpr)) {
      canvas.width = Math.round(cssW * dpr);
      canvas.height = Math.round(cssH * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, cssW, cssH);
    if (bgImageRef.current && bgBoxRef.current) {
      const b = bgBoxRef.current;
      ctx.globalAlpha = 0.4;
      ctx.drawImage(bgImageRef.current, b.ox, b.oy, b.dw, b.dh);
      ctx.globalAlpha = 1;
    }
    // 淡网格，方便估尺寸
    ctx.strokeStyle = "#eef2f7";
    ctx.lineWidth = 1;
    const step = 24;
    for (let x = 0; x < cssW; x += step) {
      ctx.beginPath();
      ctx.moveTo(x + 0.5, 0);
      ctx.lineTo(x + 0.5, cssH);
      ctx.stroke();
    }
    for (let y = 0; y < cssH; y += step) {
      ctx.beginPath();
      ctx.moveTo(0, y + 0.5);
      ctx.lineTo(cssW, y + 0.5);
      ctx.stroke();
    }
    ctx.strokeStyle = "#cbd5e1";
    ctx.beginPath();
    ctx.moveTo(cssW / 2, 0);
    ctx.lineTo(cssW / 2, cssH);
    ctx.moveTo(0, cssH / 2);
    ctx.lineTo(cssW, cssH / 2);
    ctx.stroke();

    const drawStroke = (s: SketchStroke) => {
      if (s.pts.length < 2) return;
      ctx.beginPath();
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      if (s.tool === "erase") {
        ctx.globalCompositeOperation = "destination-out";
        ctx.strokeStyle = "rgba(0,0,0,1)";
        ctx.lineWidth = 18;
      } else {
        ctx.globalCompositeOperation = "source-over";
        const role = strokeRoleOf(s);
        ctx.strokeStyle = s.color || (role === "dim" ? SKETCH_DIM_COLOR : SKETCH_GEOM_COLOR);
        ctx.lineWidth = role === "dim" ? 1.8 : 2.4;
      }
      ctx.moveTo(s.pts[0][0], s.pts[0][1]);
      for (let i = 1; i < s.pts.length; i++) ctx.lineTo(s.pts[i][0], s.pts[i][1]);
      ctx.stroke();
      ctx.globalCompositeOperation = "source-over";
    };
    for (const s of strokesRef.current) drawStroke(s);
    if (drawingRef.current) drawStroke(drawingRef.current);
  }, []);

  useEffect(() => {
    redraw();
  }, [tick, width, redraw]);

  useEffect(() => {
    const onResize = () => {
      setWidth((w) => clampWidth(w));
      setTick((t) => t + 1);
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const pushUndo = () => {
    undoStackRef.current.push(strokesRef.current.map((s) => ({ ...s, pts: s.pts.map((p) => [...p] as number[]) })));
    if (undoStackRef.current.length > 40) undoStackRef.current.shift();
  };

  const localPoint = (e: ReactPointerEvent<HTMLCanvasElement>): [number, number] => {
    const rect = e.currentTarget.getBoundingClientRect();
    return [e.clientX - rect.left, e.clientY - rect.top];
  };

  const onPointerDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (busy) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const [x, y] = localPoint(e);
    const color = penRole === "dim" ? SKETCH_DIM_COLOR : SKETCH_GEOM_COLOR;
    drawingRef.current = { tool, pts: [[x, y]], color, role: tool === "pen" ? penRole : "geom" };
    setTick((t) => t + 1);
  };

  const onPointerMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current) return;
    const [x, y] = localPoint(e);
    const pts = drawingRef.current.pts;
    const last = pts[pts.length - 1];
    if (Math.hypot(x - last[0], y - last[1]) < 1.2) return;
    pts.push([x, y]);
    setTick((t) => t + 1);
  };

  const onPointerUp = () => {
    if (!drawingRef.current) return;
    pushUndo();
    strokesRef.current = [...strokesRef.current, drawingRef.current];
    drawingRef.current = null;
    setTick((t) => t + 1);
  };

  const clearAll = () => {
    if (!strokesRef.current.length && !bgImageRef.current) return;
    pushUndo();
    strokesRef.current = [];
    drawingRef.current = null;
    bgImageRef.current = null;
    bgBoxRef.current = null;
    setStatus("画板已清空");
    setTick((t) => t + 1);
  };

  const undo = () => {
    const prev = undoStackRef.current.pop();
    if (!prev) return;
    strokesRef.current = prev;
    drawingRef.current = null;
    setTick((t) => t + 1);
  };

  const exportPngDataUrl = (): string | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const cssW = canvas.clientWidth;
    const cssH = canvas.clientHeight;
    const off = document.createElement("canvas");
    off.width = Math.max(1, Math.round(cssW));
    off.height = Math.max(1, Math.round(cssH));
    const ctx = off.getContext("2d");
    if (!ctx) return null;
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, off.width, off.height);
    if (bgImageRef.current && bgBoxRef.current) {
      const b = bgBoxRef.current;
      ctx.drawImage(bgImageRef.current, b.ox, b.oy, b.dw, b.dh);
    }
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    for (const s of strokesRef.current) {
      if (s.tool !== "pen" || s.pts.length < 2) continue;
      const role = strokeRoleOf(s);
      ctx.strokeStyle = s.color || (role === "dim" ? SKETCH_DIM_COLOR : SKETCH_GEOM_COLOR);
      ctx.lineWidth = role === "dim" ? 1.8 : 2.4;
      ctx.beginPath();
      ctx.moveTo(s.pts[0][0], s.pts[0][1]);
      for (let i = 1; i < s.pts.length; i++) ctx.lineTo(s.pts[i][0], s.pts[i][1]);
      ctx.stroke();
    }
    return off.toDataURL("image/png");
  };

  const onUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const url = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ""));
        reader.onerror = () => reject(reader.error || new Error("读图失败"));
        reader.readAsDataURL(file);
      });
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const im = new Image();
        im.onload = () => resolve(im);
        im.onerror = () => reject(new Error("图片无法打开"));
        im.src = url;
      });
      const canvas = canvasRef.current;
      if (!canvas) return;
      const cssW = canvas.clientWidth;
      const cssH = canvas.clientHeight;
      const scale = Math.min(cssW / img.width, cssH / img.height) * 0.92;
      const dw = img.width * scale;
      const dh = img.height * scale;
      const ox = (cssW - dw) / 2;
      const oy = (cssH - dh) / 2;
      bgImageRef.current = img;
      bgBoxRef.current = { ox, oy, dw, dh };
      // 从暗像素采一圈轮廓点，方便无视觉模型时几何回退
      const tmp = document.createElement("canvas");
      tmp.width = Math.max(1, Math.round(dw));
      tmp.height = Math.max(1, Math.round(dh));
      const tctx = tmp.getContext("2d");
      if (tctx) {
        tctx.drawImage(img, 0, 0, tmp.width, tmp.height);
        const data = tctx.getImageData(0, 0, tmp.width, tmp.height).data;
        const edge: number[][] = [];
        const step = 4;
        for (let y = 1; y < tmp.height - 1; y += step) {
          for (let x = 1; x < tmp.width - 1; x += step) {
            const i = (y * tmp.width + x) * 4;
            const lum = (data[i] + data[i + 1] + data[i + 2]) / 3;
            if (lum >= 210 || data[i + 3] < 40) continue;
            let border = false;
            for (const [dx, dy] of [[step, 0], [-step, 0], [0, step], [0, -step]]) {
              const nx = x + dx;
              const ny = y + dy;
              if (nx < 0 || ny < 0 || nx >= tmp.width || ny >= tmp.height) { border = true; break; }
              const j = (ny * tmp.width + nx) * 4;
              const nl = (data[j] + data[j + 1] + data[j + 2]) / 3;
              if (nl >= 210) { border = true; break; }
            }
            if (border) edge.push([ox + x, oy + y]);
          }
        }
        if (edge.length >= 12) {
          // 按极角排序围成近似轮廓
          const cx = edge.reduce((s, p) => s + p[0], 0) / edge.length;
          const cy = edge.reduce((s, p) => s + p[1], 0) / edge.length;
          edge.sort((a, b) => Math.atan2(a[1] - cy, a[0] - cx) - Math.atan2(b[1] - cy, b[0] - cx));
          pushUndo();
          strokesRef.current = [...strokesRef.current, { tool: "pen", pts: edge, color: SKETCH_GEOM_COLOR, role: "geom" }];
        }
      }
      setStatus(`已导入「${file.name}」。可再描一笔修正，然后点「生成 3D」`);
      setTick((t) => t + 1);
    } catch (err) {
      setStatus(`导入失败：${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const generate = async () => {
    if (busy) return;
    if (!engine) {
      setStatus("建模引擎未就绪");
      return;
    }
    const canvas = canvasRef.current;
    if (!canvas) return;
    const cssW = canvas.clientWidth;
    const cssH = canvas.clientHeight;
    const metric = canvasMetric(cssW, cssH, 100);
    const penStrokes = strokesRef.current.filter((s) => s.tool === "pen");
    if (!penStrokes.length) {
      setStatus("请先手绘封闭外形，或导入草图图片");
      return;
    }
    setBusy(true);
    setStatus("正在识别并生成 3D…");
    try {
      const imageDataUrl = exportPngDataUrl();
      if (!imageDataUrl) throw new Error("无法导出画板图片");

      const result = await requestSketchTo3dAi({
        imageDataUrl,
        strokes: penStrokes,
        metric,
        depthHintMm: depthMm,
        partKind,
      });
      if (!result.ok || !result.profiles.length) {
        setStatus(result.message || "没有识别到可用外形。请用黑色「外形」笔封闭画零件，尺寸用红色「尺寸」笔。");
        return;
      }
      const profiles = result.profiles.map((p) => ({
        ...p,
        depth: p.depth > 0 ? p.depth : depthMm,
      }));
      const n = engine.addExtrudeFromProfiles(profiles);
      const tag = result.source === "ai" ? `AI${result.model ? ` · ${result.model}` : ""}` : "几何回退";
      setStatus(`${tag}：已生成 ${n} 个实体。${result.message}`);
      if (n > 0) onGenerated?.();
    } catch (err) {
      setStatus(`生成失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy(false);
    }
  };

  const onDragWidth = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = width;
    const move = (ev: PointerEvent) => {
      const next = clampWidth(startW + (startX - ev.clientX));
      setWidth(next);
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      try {
        window.localStorage.setItem(WIDTH_KEY, String(width));
      } catch {
        /* ignore */
      }
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  useEffect(() => {
    try {
      window.localStorage.setItem(WIDTH_KEY, String(width));
    } catch {
      /* ignore */
    }
  }, [width]);

  useEffect(() => {
    try {
      window.localStorage.setItem(PART_KIND_KEY, partKind);
    } catch {
      /* ignore */
    }
  }, [partKind]);

  return (
    <aside style={{ ...panelStyle, width }} aria-label="手绘转 3D">
      <div style={dragHandleStyle} onPointerDown={onDragWidth} title="拖动调整宽度" />
      <div style={headerStyle}>
        <strong style={{ fontSize: 13, flex: 1 }}>手绘转 3D</strong>
        <button type="button" style={miniBtnStyle} onClick={onClose} title="关闭面板">
          关闭
        </button>
      </div>
      <div style={toolRowStyle}>
        <button
          type="button"
          style={tool === "pen" && penRole === "geom" ? miniPrimaryBtnStyle : miniBtnStyle}
          title="黑色：零件外形/轮廓（会被拉伸）"
          onClick={() => { setTool("pen"); setPenRole("geom"); }}
        >
          <span style={{ display: "inline-block", width: 8, height: 8, borderRadius: 99, background: SKETCH_GEOM_COLOR, marginRight: 4 }} />
          外形
        </button>
        <button
          type="button"
          style={tool === "pen" && penRole === "dim" ? { ...miniPrimaryBtnStyle, background: "#dc2626", borderColor: "#dc2626" } : miniBtnStyle}
          title="红色：尺寸数字、箭头、T=厚度、标题（不当外形）"
          onClick={() => { setTool("pen"); setPenRole("dim"); }}
        >
          <span style={{ display: "inline-block", width: 8, height: 8, borderRadius: 99, background: SKETCH_DIM_COLOR, marginRight: 4 }} />
          尺寸
        </button>
        <button
          type="button"
          style={tool === "erase" ? miniPrimaryBtnStyle : miniBtnStyle}
          onClick={() => setTool("erase")}
        >
          橡皮
        </button>
        <button type="button" style={miniBtnStyle} onClick={undo} title="撤销上一笔">
          撤销
        </button>
        <button type="button" style={miniDangerBtnStyle} onClick={clearAll}>
          清空
        </button>
        <button type="button" style={miniBtnStyle} onClick={() => fileRef.current?.click()}>
          导入图
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          hidden
          onChange={(e) => void onUpload(e)}
        />
        {partKind === "sheet" ? (
          <label style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 12, color: "#475569" }} title="钣金板厚：图上没写 T=/厚度时才用这个备选深度；机加件不显示（高度看图上标注）">
            深度
            <input
              type="text"
              inputMode="decimal"
              value={depthText}
              onChange={(e) => {
                const v = e.target.value;
                setDepthText(v);
                if (v.trim() !== "") {
                  const n = Number(v);
                  if (Number.isFinite(n)) setDepthMm(Math.min(500, Math.max(0.5, n)));
                }
              }}
              onBlur={() => {
                const n = Number(depthText);
                if (depthText.trim() === "" || !Number.isFinite(n)) {
                  setDepthText(String(depthMm));
                } else {
                  const c = Math.min(500, Math.max(0.5, n));
                  setDepthMm(c);
                  setDepthText(String(c));
                }
              }}
              style={{ width: 56, border: "1px solid #c9d2de", borderRadius: 6, padding: "2px 4px" }}
            />
            mm
          </label>
        ) : null}
        <span
          role="group"
          aria-label="零件类型"
          title="告诉 AI 这是钣金还是机加，影响折弯/板厚 vs 块料/挖槽的理解"
          style={{ display: "inline-flex", border: "1px solid #c9d2de", borderRadius: 6, overflow: "hidden" }}
        >
          {([
            ["sheet", "钣金件"],
            ["machined", "机加件"],
          ] as const).map(([id, label]) => (
            <button
              key={id}
              type="button"
              style={{
                ...miniBtnStyle,
                border: 0,
                borderRadius: 0,
                background: partKind === id ? "#2563eb" : "#fff",
                color: partKind === id ? "#fff" : "#303133",
                fontWeight: partKind === id ? 600 : 400,
              }}
              aria-pressed={partKind === id}
              onClick={() => setPartKind(id)}
            >
              {label}
            </button>
          ))}
        </span>
        <button
          type="button"
          style={miniPrimaryBtnStyle}
          disabled={busy || !engine}
          onClick={() => void generate()}
          title={`按「${SKETCH_PART_KIND_LABEL[partKind]}」提示生成实体`}
        >
          {busy ? "生成中…" : "生成 3D"}
        </button>
      </div>
      {isCapacitorNative() && <Feudal3dDirectApiSettings />}
      <div style={{ flex: 1, minHeight: 0, padding: 10, display: "flex", flexDirection: "column", gap: 8 }}>
        <canvas
          ref={canvasRef}
          style={{
            flex: 1,
            width: "100%",
            minHeight: 220,
            border: "1px solid #d9dfe8",
            borderRadius: 8,
            background: "#fff",
            touchAction: "none",
            cursor: tool === "erase" ? "cell" : "crosshair",
          }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
        />
        <div style={{ fontSize: 12, color: "#64748b", lineHeight: 1.45 }}>{status}</div>
        <div style={{ fontSize: 11, color: "#94a3b8", lineHeight: 1.4 }}>
          <b style={{ color: SKETCH_GEOM_COLOR }}>外形</b>（黑）画零件线；
          <b style={{ color: SKETCH_DIM_COLOR }}>尺寸</b>（红）标 60/50/40、箭头、T=4mm、标题。
          生成前选「钣金件」或「机加件」给 AI 提示。轴测钣金靠视觉模型拆成多块板；无视觉模型时只拉伸黑色封闭外形，不会把红笔尺寸挤成实体。
        </div>
      </div>
    </aside>
  );
}
