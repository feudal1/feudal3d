import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from "react";
import type { Feudal3dEngine } from "./feudal3dEngine";
import { isFeudal3dDocument, type Feudal3dDocument } from "./feudal3dDocument";
import { fetchChatApi } from "./chatProxyUrl";
import { miniBtnStyle, miniPrimaryBtnStyle } from "./feudal3dPanelStyles";

/**
 * 「AI 改模型」右侧对话窗：多轮聊天让 AI 改当前模型文档。
 * 服务端 /api/feudal3d-ai-chat 跑代理循环（gpt-6.1-sol + get_document /
 * set_document / web_search / web_fetch），这里只负责收发与落地文档。
 */

type ChatMsg = { role: "user" | "assistant"; content: string };
type ToolLogItem = { name: string; args?: string };
type UiMsg =
  | { kind: "user"; text: string }
  | { kind: "assistant"; text: string; model?: string; applied?: boolean; tools?: ToolLogItem[] }
  | { kind: "note"; text: string };

const WIDTH_KEY = "feudal3d.aiChat.width";
const MIN_W = 300;
/** 会话存模块级：关面板再开不清空（刷新页面才丢） */
let sessionMessages: UiMsg[] = [];
let sessionHistory: ChatMsg[] = [];

const TOOL_LABEL: Record<string, string> = {
  get_document: "读模型",
  set_document: "改模型",
  web_search: "上网搜",
  web_fetch: "抓网页",
};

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

export default function Feudal3dAiChatPanel({
  engine,
  busyHint,
  onClose,
  onApplied,
}: {
  engine: Feudal3dEngine | null;
  /** 原生零件编辑等 AI 改不了的情形提示；空串 = 正常可用 */
  busyHint?: string;
  onClose: () => void;
  /** AI 文档已落到引擎（用于关装配盖层露出模型） */
  onApplied?: () => void;
}) {
  const [width, setWidth] = useState(initialWidth);
  const [msgs, setMsgs] = useState<UiMsg[]>(() => sessionMessages);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const listRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{ startX: number; startW: number } | null>(null);

  useEffect(() => {
    sessionMessages = msgs;
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [msgs]);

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

  const push = (m: UiMsg) => setMsgs((cur) => [...cur, m]);

  const send = async () => {
    const text = draft.trim();
    if (!text || sending) return;
    if (!engine) {
      push({ kind: "note", text: "建模引擎还没准备好" });
      return;
    }
    setDraft("");
    setSending(true);
    push({ kind: "user", text });
    const history: ChatMsg[] = [...sessionHistory, { role: "user", content: text }];
    try {
      const doc = engine.exportDocument();
      const res = await fetchChatApi("/api/feudal3d-ai-chat", {
        method: "POST",
        headers: { "Content-Type": "application/json; charset=utf-8" },
        body: JSON.stringify({ messages: history.slice(-40), document: doc }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        reply?: string;
        document?: unknown;
        model?: string;
        toolLog?: ToolLogItem[];
        error?: string;
      };
      if (!res.ok || !data.ok) {
        throw new Error(data.error || `HTTP ${res.status}`);
      }
      let applied = false;
      if (isFeudal3dDocument(data.document)) {
        const newDoc = data.document as Feudal3dDocument;
        // AI 改的就是新模型：不 suppress 自动保存，让正常存档链落盘
        engine.applyDocument(newDoc, "AI 已修改模型");
        applied = true;
        onApplied?.();
      }
      history.push({ role: "assistant", content: data.reply || "（无回复内容）" });
      sessionHistory = history.slice(-40);
      push({
        kind: "assistant",
        text: data.reply || "（无回复内容）",
        model: data.model,
        applied,
        tools: data.toolLog?.length ? data.toolLog : undefined,
      });
    } catch (e) {
      sessionHistory = history.slice(0, -1); // 失败的 user 不进历史，免得污染下一轮
      push({ kind: "note", text: `失败：${e instanceof Error ? e.message : String(e)}` });
    } finally {
      setSending(false);
    }
  };

  const clearAll = () => {
    sessionMessages = [];
    sessionHistory = [];
    setMsgs([]);
  };

  return (
    <div style={{ ...panelStyle, width }}>
      <div style={dragHandleStyle} onPointerDown={onDragStart} title="拖动调整宽度" />
      <div style={headerStyle}>
        <span style={{ fontWeight: 700, fontSize: 14 }}>AI 改模型</span>
        <span style={{ fontSize: 11, color: "#86909c" }}>OpenRouter 免费模型</span>
        <span style={{ flex: 1 }} />
        <button type="button" style={miniBtnStyle} onClick={clearAll} title="清空这轮对话">
          清空
        </button>
        <button type="button" style={miniBtnStyle} onClick={onClose} title="关闭对话窗">
          ✕
        </button>
      </div>
      {busyHint ? (
        <div style={{ padding: "6px 12px", fontSize: 12, color: "#b45309", background: "#fffbeb", borderBottom: "1px solid #fde68a", flexShrink: 0 }}>
          {busyHint}
        </div>
      ) : null}
      <div ref={listRef} style={listStyle}>
        {!msgs.length ? (
          <div style={{ fontSize: 12, color: "#94a3b8", lineHeight: 1.7 }}>
            和 AI 说怎么改模型，例如「板厚改成 3mm」「在底板上加一条 20mm 高的边线法兰」。
            它可以上网查资料（标准件尺寸、规格表），改完直接重建模型。文档是全量替换的，
            改坏了用「更多 → 编辑 → 撤销 / 重置」找回。
          </div>
        ) : null}
        {msgs.map((m, i) => {
          if (m.kind === "note") {
            return (
              <div key={i} style={{ alignSelf: "center", fontSize: 12, color: "#b45309", background: "#fffbeb", border: "1px solid #fde68a", borderRadius: 8, padding: "4px 10px", maxWidth: "92%" }}>
                {m.text}
              </div>
            );
          }
          return (
            <div key={i} style={{ display: "flex", flexDirection: "column", gap: 3, alignItems: m.kind === "user" ? "flex-end" : "flex-start" }}>
              <div style={bubbleStyle(m.kind === "user")}>{m.text}</div>
              {m.kind === "assistant" && m.tools ? (
                <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
                  {m.tools.map((t, j) => (
                    <span key={j} style={{ fontSize: 10.5, color: "#64748b", background: "#f1f5f9", border: "1px solid #e2e8f0", borderRadius: 999, padding: "1px 7px" }} title={t.args}>
                      {TOOL_LABEL[t.name] || t.name}
                    </span>
                  ))}
                </div>
              ) : null}
              {m.kind === "assistant" && (m.model || m.applied) ? (
                <div style={{ fontSize: 10.5, color: "#94a3b8" }}>
                  {m.applied ? "已应用模型修改 · " : ""}{m.model || ""}
                </div>
              ) : null}
            </div>
          );
        })}
        {sending ? (
          <div style={{ fontSize: 12, color: "#64748b" }}>AI 思考中（要改模型/上网可能多等一会）…</div>
        ) : null}
      </div>
      <div style={inputAreaStyle}>
        <textarea
          style={{ flex: 1, resize: "none", height: 54, border: "1px solid #c9d2de", borderRadius: 8, padding: "6px 8px", fontSize: 13, fontFamily: "inherit", boxSizing: "border-box" }}
          placeholder="说怎么改模型，Enter 发送（Shift+Enter 换行）"
          value={draft}
          disabled={sending}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              void send();
            }
          }}
        />
        <button type="button" style={miniPrimaryBtnStyle} disabled={sending || !draft.trim()} onClick={() => void send()}>
          {sending ? "…" : "发送"}
        </button>
      </div>
    </div>
  );
}
