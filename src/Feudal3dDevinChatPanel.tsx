import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { createPortal } from "react-dom";
import { fetchChatApi } from "./chatProxyUrl";
import { capturePageScreenshot } from "./agentPageApi";
import { miniBtnStyle, miniPrimaryBtnStyle } from "./feudal3dPanelStyles";

type Point = { x: number; y: number };
type Rect = { x: number; y: number; width: number; height: number };

function sortedRect(a: Point, b: Point): Rect {
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(a.x - b.x), height: Math.abs(a.y - b.y) };
}

/**
 * 「AI 对话 Devin」右侧对话窗：连本机 Devin CLI（服务端 /api/feudal3d-devin-chat
 * 经 ACP 跑 devin.exe acp 常驻会话）。多轮上下文在 Devin 侧；可一键截模型图附上。
 * 服务端事件流水按 seq 增量轮询，关窗再开对话还在（Devin 会话也一直在）。
 */

type Entry =
  | { key: string; kind: "msg"; role: "user" | "assistant"; text: string; think?: string; img?: string }
  | { key: string; kind: "tool"; title: string; status: string }
  | { key: string; kind: "note"; text: string };

type ServerItem =
  | { seq: number; kind: "reset" }
  | { seq: number; kind: "msg"; msgId: string; role: "user" | "assistant"; text: string; think?: string; img?: string }
  | { seq: number; kind: "tool"; msgId: string; title: string; status?: string }
  | { seq: number; kind: "note"; text: string }
  | { seq: number; kind: "done"; stopReason?: string };

const WIDTH_KEY = "feudal3d.devinChat.width";
const MIN_W = 300;
/** 面板 UI 存模块级：关面板再开不清空（刷新页面才丢，服务端流水兜底回拉） */
let sessionEntries: Entry[] = [];
let sessionSince = 0;

function clampWidth(w: number): number {
  const max = Math.max(MIN_W, window.innerWidth - 160);
  return Math.round(Math.min(max, Math.max(MIN_W, w)));
}

function initialWidth(): number {
  const saved = Number(window.localStorage.getItem(WIDTH_KEY));
  if (Number.isFinite(saved) && saved > 0) return clampWidth(saved);
  return clampWidth(Math.min(400, window.innerWidth * 0.34));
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

const listStyle: CSSProperties = {
  flex: 1,
  minHeight: 0,
  overflowY: "auto",
  padding: "10px 12px",
  display: "flex",
  flexDirection: "column",
  gap: 8,
};

const bubbleStyle = (me: boolean): CSSProperties => ({
  alignSelf: me ? "flex-end" : "flex-start",
  maxWidth: "92%",
  padding: "7px 10px",
  borderRadius: 10,
  border: "1px solid " + (me ? "#2563eb" : "#e2e8f0"),
  background: me ? "#2563eb" : "#fff",
  color: me ? "#fff" : "#303133",
  fontSize: 13,
  lineHeight: 1.55,
  whiteSpace: "pre-wrap",
  wordBreak: "break-word",
});

const inputAreaStyle: CSSProperties = {
  borderTop: "1px solid #e5e7eb",
  background: "#fff",
  padding: "8px 10px",
  display: "flex",
  gap: 6,
  alignItems: "flex-end",
  flexShrink: 0,
};

function toolStatusIcon(status: string): string {
  if (status === "completed") return "✓";
  if (status === "failed" || status === "cancelled") return "✕";
  return "…";
}

export default function Feudal3dDevinChatPanel({ onClose }: { onClose: () => void }) {
  const [width, setWidth] = useState(initialWidth);
  const [entries, setEntries] = useState<Entry[]>(() => sessionEntries);
  const [draft, setDraft] = useState("");
  const [shot, setShot] = useState("");
  const [running, setRunning] = useState(false);
  const [shooting, setShooting] = useState(false);
  const [selecting, setSelecting] = useState(false);
  const [selStart, setSelStart] = useState<Point | null>(null);
  const [selEnd, setSelEnd] = useState<Point | null>(null);
  const sourceCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{ startX: number; startW: number } | null>(null);
  const sinceRef = useRef(sessionSince);

  useEffect(() => {
    sessionEntries = entries;
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [entries]);

  const applyItems = (items: ServerItem[], truncated: boolean) => {
    if (!items.length && !truncated) return;
    setEntries((cur) => {
      let next = truncated ? [] : cur;
      const keyOf = (it: ServerItem) =>
        it.kind === "msg" || it.kind === "tool" ? it.msgId : `n-${it.seq}`;
      for (const it of items) {
        if (it.kind === "reset") {
          next = [];
          continue;
        }
        if (it.kind === "done") continue;
        const key = keyOf(it);
        const idx = next.findIndex((e) => e.key === key);
        const entry: Entry =
          it.kind === "msg"
            ? { key, kind: "msg", role: it.role, text: it.text, think: it.think, img: it.img }
            : it.kind === "tool"
              ? { key, kind: "tool", title: it.title, status: it.status || "" }
              : { key, kind: "note", text: it.text };
        if (it.kind === "tool" && idx >= 0 && next[idx].kind === "tool") {
          // 工具更新合到原条目：title/status 只覆盖非空字段
          const prev = next[idx] as Extract<Entry, { kind: "tool" }>;
          next = [...next];
          next[idx] = {
            ...prev,
            title: entry.kind === "tool" && entry.title ? entry.title : prev.title,
            status: entry.kind === "tool" && entry.status ? entry.status : prev.status,
          };
          continue;
        }
        if (idx >= 0) {
          next = [...next];
          next[idx] = entry;
        } else {
          next = [...next, entry];
        }
      }
      return next;
    });
  };

  const poll = async () => {
    try {
      const res = await fetchChatApi(`/api/feudal3d-devin-chat/state?since=${sinceRef.current}`, {
        cache: "no-store",
      });
      const data = (await res.json()) as {
        ok?: boolean;
        seq?: number;
        running?: boolean;
        truncated?: boolean;
        items?: ServerItem[];
      };
      if (!res.ok || !data.ok) return;
      applyItems(data.items || [], !!data.truncated);
      sinceRef.current = data.seq ?? sinceRef.current;
      sessionSince = sinceRef.current;
      setRunning(!!data.running);
    } catch {
      /* 接口电脑没开：下轮再试，别刷错误 */
    }
  };

  useEffect(() => {
    void poll();
    const timer = window.setInterval(() => void poll(), 1100);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const onDragStart = (e: ReactPointerEvent<HTMLDivElement>) => {
    dragRef.current = { startX: e.clientX, startW: width };
    const move = (ev: PointerEvent) => {
      const d = dragRef.current;
      if (!d) return;
      const w = clampWidth(d.startW + (d.startX - ev.clientX));
      setWidth(w);
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      try {
        window.localStorage.setItem(WIDTH_KEY, String(width));
      } catch {
        /* ignore */
      }
      dragRef.current = null;
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  const pushNote = (text: string) =>
    setEntries((cur) => [...cur, { key: `local-${Date.now()}-${cur.length}`, kind: "note", text }]);

  const send = async () => {
    const text = draft.trim();
    if ((!text && !shot) || running) return;
    setDraft("");
    setRunning(true);
    const img = shot;
    setShot("");
    try {
      const m = img.match(/^data:([^;]+);base64,(.*)$/s);
      const res = await fetchChatApi("/api/feudal3d-devin-chat", {
        method: "POST",
        headers: { "Content-Type": "application/json; charset=utf-8" },
        body: JSON.stringify({
          op: "send",
          text,
          ...(m ? { image: { mimeType: m[1], data: m[2] } } : {}),
        }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) throw new Error(data.error || `HTTP ${res.status}`);
    } catch (e) {
      setRunning(false);
      pushNote(`发送失败：${e instanceof Error ? e.message : String(e)}`);
    }
    void poll();
  };

  const takeShot = () => {
    if (shooting || selecting) return;
    setSelecting(true);
    setSelStart(null);
    setSelEnd(null);
  };

  /** 抓整页画布 → 可选按框选区域裁剪成 jpeg */
  const grabShot = async (rect: Rect | null) => {
    setShooting(true);
    try {
      const url = await capturePageScreenshot({
        type: "image/jpeg",
        quality: 0.85,
        maxWidth: 1600,
        canvas: sourceCanvasRef.current ?? undefined,
      });
      if (!url) throw new Error("没有可截的模型画布");
      if (!rect) {
        setShot(url);
        return;
      }
      const img = new Image();
      img.src = url;
      await img.decode();
      const scaleX = img.naturalWidth / Math.max(1, window.innerWidth);
      const scaleY = img.naturalHeight / Math.max(1, window.innerHeight);
      const sx = Math.round(rect.x * scaleX);
      const sy = Math.round(rect.y * scaleY);
      const sw = Math.max(1, Math.round(rect.width * scaleX));
      const sh = Math.max(1, Math.round(rect.height * scaleY));
      const crop = document.createElement("canvas");
      crop.width = sw;
      crop.height = sh;
      const ctx = crop.getContext("2d");
      if (!ctx) throw new Error("无法创建截图画布");
      ctx.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh);
      setShot(crop.toDataURL("image/jpeg", 0.85));
    } catch (e) {
      pushNote(`截图失败：${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setShooting(false);
      setSelecting(false);
      setSelStart(null);
      setSelEnd(null);
    }
  };

  const selPoint = (e: ReactPointerEvent<HTMLDivElement>): Point => ({
    x: Math.max(0, Math.min(window.innerWidth, e.clientX)),
    y: Math.max(0, Math.min(window.innerHeight, e.clientY)),
  });

  const onSelDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    const canvasAt = (x: number, y: number) =>
      document.elementsFromPoint(x, y)
        .find((el): el is HTMLCanvasElement => el instanceof HTMLCanvasElement) ?? null;
    sourceCanvasRef.current = canvasAt(e.clientX, e.clientY) ?? canvasAt(window.innerWidth / 2, window.innerHeight / 2);
    setSelStart(selPoint(e));
    setSelEnd(selPoint(e));
  };

  const onSelMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!selStart) return;
    e.preventDefault();
    setSelEnd(selPoint(e));
  };

  const onSelUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!selStart) return;
    const rect = sortedRect(selStart, selPoint(e));
    if (rect.width < 12 || rect.height < 12) {
      setSelStart(null);
      setSelEnd(null);
      return; // 太小当误触，还在框选态
    }
    void grabShot(rect);
  };

  useEffect(() => {
    if (!selecting) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setSelecting(false);
        setSelStart(null);
        setSelEnd(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selecting]);

  const newChat = async () => {
    try {
      const res = await fetchChatApi("/api/feudal3d-devin-chat", {
        method: "POST",
        headers: { "Content-Type": "application/json; charset=utf-8" },
        body: JSON.stringify({ op: "new" }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) throw new Error(data.error || `HTTP ${res.status}`);
    } catch (e) {
      pushNote(`新对话失败：${e instanceof Error ? e.message : String(e)}`);
    }
    void poll();
  };

  const stop = async () => {
    try {
      await fetchChatApi("/api/feudal3d-devin-chat", {
        method: "POST",
        headers: { "Content-Type": "application/json; charset=utf-8" },
        body: JSON.stringify({ op: "cancel" }),
      });
    } catch {
      /* ignore */
    }
    void poll();
  };

  return (
    <>
    {selecting ? createPortal(
      <div
        role="presentation"
        onPointerDown={onSelDown}
        onPointerMove={onSelMove}
        onPointerUp={onSelUp}
        onPointerCancel={() => { setSelStart(null); setSelEnd(null); }}
        style={{ position: "fixed", inset: 0, zIndex: 200, cursor: "crosshair", touchAction: "none", background: "#0f172a0a" }}
      >
        <div style={{ position: "absolute", left: 14, top: 14, padding: "9px 12px", borderRadius: 9, background: "#0f172ae8", color: "white", fontSize: 13, boxShadow: "0 2px 10px #0003", pointerEvents: "none" }}>
          拖动框选要发给 Devin 的画面
          <button type="button" style={{ ...miniBtnStyle, marginLeft: 10, minHeight: 32 }} onPointerDown={(e) => e.stopPropagation()} onClick={(e) => { e.stopPropagation(); void grabShot(null); }}>整个窗口</button>
          <button type="button" style={{ ...miniBtnStyle, marginLeft: 6, minHeight: 32 }} onPointerDown={(e) => e.stopPropagation()} onClick={(e) => { e.stopPropagation(); setSelecting(false); setSelStart(null); setSelEnd(null); }}>取消</button>
        </div>
        {selStart && selEnd ? (() => {
          const rect = sortedRect(selStart, selEnd);
          return <div style={{ position: "absolute", left: rect.x, top: rect.y, width: rect.width, height: rect.height, border: "2px solid #2563eb", background: "#60a5fa22", boxSizing: "border-box", pointerEvents: "none" }} />;
        })() : null}
      </div>,
      document.body,
    ) : null}
    <div style={{ ...panelStyle, width }}>
      <div style={dragHandleStyle} onPointerDown={onDragStart} title="拖动调整宽度" />
      <div style={headerStyle}>
        <span style={{ fontWeight: 700, fontSize: 14 }}>AI 对话 · Devin</span>
        <span style={{ fontSize: 11, color: "#86909c" }}>本机 Devin CLI</span>
        <span style={{ flex: 1 }} />
        <button type="button" style={miniBtnStyle} onClick={() => void newChat()} title="清空对话，开一个新的 Devin 会话">
          新对话
        </button>
        <button type="button" style={miniBtnStyle} onClick={onClose} title="关闭对话窗">
          ✕
        </button>
      </div>
      <div ref={listRef} style={listStyle}>
        {!entries.length ? (
          <div style={{ fontSize: 12, color: "#94a3b8", lineHeight: 1.7 }}>
            和本机 Devin 聊这个仓库 / 当前模型。它能看到代码、读写文件、跑命令；
            点「截图」把当前模型画面随消息一起发给它看。权限请求会自动批准并留痕。
          </div>
        ) : null}
        {entries.map((e) => {
          if (e.kind === "note") {
            return (
              <div key={e.key} style={{ alignSelf: "center", fontSize: 12, color: "#b45309", background: "#fffbeb", border: "1px solid #fde68a", borderRadius: 8, padding: "4px 10px", maxWidth: "92%" }}>
                {e.text}
              </div>
            );
          }
          if (e.kind === "tool") {
            return (
              <div key={e.key} style={{ alignSelf: "flex-start", display: "flex", gap: 4, flexWrap: "wrap" }}>
                <span style={{ fontSize: 10.5, color: "#64748b", background: "#f1f5f9", border: "1px solid #e2e8f0", borderRadius: 999, padding: "1px 7px" }}>
                  {toolStatusIcon(e.status)} {e.title}
                </span>
              </div>
            );
          }
          const me = e.role === "user";
          return (
            <div key={e.key} style={{ display: "flex", flexDirection: "column", gap: 3, alignItems: me ? "flex-end" : "flex-start" }}>
              {e.img ? (
                <img src={e.img} alt="截图" style={{ maxWidth: "70%", borderRadius: 8, border: "1px solid #cbd5e1" }} />
              ) : null}
              {e.text ? <div style={bubbleStyle(me)}>{e.text}</div> : null}
              {!me && e.think ? (
                <div style={{ fontSize: 11, color: "#94a3b8", fontStyle: "italic", whiteSpace: "pre-wrap", maxWidth: "92%", alignSelf: "flex-start" }}>
                  {e.think.length > 600 ? `…${e.think.slice(-600)}` : e.think}
                </div>
              ) : null}
            </div>
          );
        })}
        {running ? (
          <div style={{ fontSize: 12, color: "#64748b" }}>Devin 干活中（改代码/跑命令可能要好一会）…</div>
        ) : null}
      </div>
      {shot ? (
        <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "6px 10px 0", background: "#fff", flexShrink: 0 }}>
          <img src={shot} alt="待发截图" style={{ height: 44, borderRadius: 6, border: "1px solid #cbd5e1" }} />
          <span style={{ fontSize: 11, color: "#64748b" }}>截图随下一条发送</span>
          <button type="button" style={miniBtnStyle} onClick={() => setShot("")} title="移除截图">
            ✕
          </button>
        </div>
      ) : null}
      <div style={inputAreaStyle}>
        <button type="button" style={miniBtnStyle} disabled={shooting || selecting} onClick={takeShot} title="框选一块画面截图，随消息发给 Devin">
          {shooting ? "…" : "截图"}
        </button>
        <textarea
          style={{ flex: 1, resize: "none", height: 54, border: "1px solid #c9d2de", borderRadius: 8, padding: "6px 8px", fontSize: 13, fontFamily: "inherit", boxSizing: "border-box" }}
          placeholder="跟 Devin 说点什么，Enter 发送（Shift+Enter 换行）"
          value={draft}
          disabled={running}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              void send();
            }
          }}
        />
        {running ? (
          <button type="button" style={miniBtnStyle} onClick={() => void stop()} title="中断这一轮">
            停止
          </button>
        ) : (
          <button type="button" style={miniPrimaryBtnStyle} disabled={!draft.trim() && !shot} onClick={() => void send()}>
            发送
          </button>
        )}
      </div>
    </div>
    </>
  );
}
