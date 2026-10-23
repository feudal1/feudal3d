import { useEffect, useState, type CSSProperties } from "react";
import type { StandardViewId } from "./feudal3dViews";

/** 菜单或手柄里点「视图定向」时打开，和空格是同一个面板 */
export const FEUDAL3D_OPEN_VIEWS = "feudal3d-open-views";

const CELLS: { id: StandardViewId; label: string; key: string; col: number; row: number }[] = [
  { id: "top", label: "上视", key: "5", col: 2, row: 1 },
  { id: "left", label: "左视", key: "3", col: 1, row: 2 },
  { id: "front", label: "前视", key: "1", col: 2, row: 2 },
  { id: "right", label: "右视", key: "4", col: 3, row: 2 },
  { id: "bottom", label: "下视", key: "6", col: 2, row: 3 },
  { id: "back", label: "后视", key: "2", col: 1, row: 4 },
  { id: "iso", label: "等轴测", key: "7", col: 2, row: 4 },
  { id: "normal", label: "正视于", key: "8", col: 3, row: 4 },
];

const KEY_TO_VIEW = new Map(CELLS.map(cell => [cell.key, cell.id]));

function typingTarget(target: EventTarget | null) {
  const el = target as HTMLElement | null;
  if (!el) return false;
  const tag = el.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || el.isContentEditable;
}

/**
 * 空格弹出视图定向，点一格或按 1–8 切过去。
 * onPick 返回 false 时面板留着（例如还没选中平面就点了正视于）。
 */
export default function Feudal3dViewOrientation({
  suspended,
  onPick,
}: {
  suspended?: boolean;
  onPick: (id: StandardViewId) => boolean | void;
}) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (suspended) setOpen(false);
  }, [suspended]);

  useEffect(() => {
    const onOpen = () => {
      if (!suspended) setOpen(true);
    };
    window.addEventListener(FEUDAL3D_OPEN_VIEWS, onOpen);
    return () => window.removeEventListener(FEUDAL3D_OPEN_VIEWS, onOpen);
  }, [suspended]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
      if (typingTarget(event.target)) return;
      if (suspended) return;
      const el = event.target as HTMLElement | null;
      const onButton = !!el && (el.tagName === "BUTTON" || el.tagName === "A");
      if (event.key === " " || event.code === "Space") {
        if (onButton) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        setOpen(value => !value);
        return;
      }
      if (!open) return;
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopImmediatePropagation();
        setOpen(false);
        return;
      }
      const id = KEY_TO_VIEW.get(event.key);
      if (!id) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (onPick(id) !== false) setOpen(false);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open, onPick, suspended]);

  if (!open) return null;

  const choose = (id: StandardViewId) => {
    if (onPick(id) !== false) setOpen(false);
  };

  return (
    <div
      style={backdropStyle}
      onPointerDown={() => setOpen(false)}
    >
      <div
        role="dialog"
        aria-label="视图定向"
        style={panelStyle}
        onPointerDown={event => event.stopPropagation()}
      >
        <div style={{ display: "flex", alignItems: "baseline", gap: 8, marginBottom: 8 }}>
          <strong style={{ fontSize: 14 }}>视图定向</strong>
          <span style={{ fontSize: 11, color: "#64748b" }}>空格或 Esc 关闭</span>
        </div>
        <div style={gridStyle}>
          {CELLS.map(cell => (
            <button
              key={cell.id}
              type="button"
              style={{
                ...cellStyle,
                gridColumn: cell.col,
                gridRow: cell.row,
                borderColor: cell.id === "front" ? "#2563eb" : "#d6dde7",
                fontWeight: cell.id === "front" || cell.id === "iso" ? 700 : 600,
              }}
              onClick={() => choose(cell.id)}
            >
              <span style={keyStyle}>{cell.key}</span>
              {cell.label}
            </button>
          ))}
        </div>
        <div style={{ marginTop: 8, fontSize: 11, color: "#64748b" }}>正视于需要先选中一个平面</div>
      </div>
    </div>
  );
}

const backdropStyle: CSSProperties = {
  position: "absolute",
  inset: 0,
  zIndex: 60,
  display: "grid",
  placeItems: "center",
  background: "rgba(15, 23, 42, 0.12)",
};

const panelStyle: CSSProperties = {
  width: 280,
  padding: "12px 12px 10px",
  borderRadius: 12,
  background: "rgba(255,255,255,0.98)",
  border: "1px solid #d9dfe8",
  boxShadow: "0 16px 40px rgba(15, 23, 42, 0.18)",
};

const gridStyle: CSSProperties = {
  display: "grid",
  gridTemplateColumns: "repeat(3, 1fr)",
  gap: 6,
};

const cellStyle: CSSProperties = {
  position: "relative",
  height: 48,
  borderRadius: 8,
  border: "1px solid #d6dde7",
  background: "#fff",
  color: "#1e293b",
  fontSize: 13,
  cursor: "pointer",
};

const keyStyle: CSSProperties = {
  position: "absolute",
  left: 6,
  top: 3,
  fontSize: 10,
  color: "#94a3b8",
  fontWeight: 600,
};
