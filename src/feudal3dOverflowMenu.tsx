import { Fragment, useEffect, useRef, useState, type CSSProperties } from "react";
import { miniBtnStyle, miniPrimaryBtnStyle } from "./feudal3dPanelStyles";

/** 与建模页「更多」相同：fixed 下拉，避开上层 overflow 裁切 */
const menuStyle: CSSProperties = {
  position: "fixed",
  zIndex: 1200,
  display: "flex",
  flexDirection: "column",
  gap: 4,
  minWidth: 168,
  width: "max-content",
  maxWidth: "min(240px, calc(100vw - 24px))",
  padding: 8,
  background: "#fff",
  border: "1px solid #d9dfe8",
  borderRadius: 10,
  boxShadow: "0 8px 24px rgba(31,41,55,0.14)",
  boxSizing: "border-box",
};
const itemStyle: CSSProperties = { ...miniBtnStyle, display: "block", width: "100%", boxSizing: "border-box", textAlign: "left" };
const itemPrimaryStyle: CSSProperties = { ...miniPrimaryBtnStyle, display: "block", width: "100%", boxSizing: "border-box", textAlign: "left" };

const sectionStyle: CSSProperties = {
  fontSize: 11,
  fontWeight: 600,
  color: "#86909c",
  padding: "6px 4px 0",
};

/** 二级子菜单组（缩进 + 左竖线），同建模页「更多」的 moreSubGroupStyle */
const subGroupStyle: CSSProperties = {
  display: "flex",
  flexDirection: "column",
  gap: 2,
  padding: "2px 0 4px 8px",
  borderLeft: "2px solid #e5e7eb",
  margin: "0 0 2px 4px",
};

export type Feudal3dOverflowItem = {
  id: string;
  label: string;
  title?: string;
  disabled?: boolean;
  primary?: boolean;
  section?: string;
  /** 按下时给出地址，菜单项变成新标签链接，浏览器不会拦 */
  hrefOnClick?: () => string;
  /** 有 children 时点按展开/收起二级列表（缩进 + 左竖线），不触发 run、不关菜单 */
  children?: Feudal3dOverflowItem[];
  run: () => void;
};

export default function Feudal3dOverflowMenu({ label, title, hint, items }: {
  label: string;
  title?: string;
  /** 菜单里的说明，不占页面上的位置 */
  hint?: string;
  items: Feudal3dOverflowItem[];
}) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!open) { setPos(null); setExpanded(null); return; }
    const place = () => {
      const el = ref.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const menuWidth = 176;
      const pad = 8;
      let left = rect.left;
      if (left + menuWidth > window.innerWidth - pad) left = Math.max(pad, rect.right - menuWidth);
      if (left < pad) left = pad;
      setPos({ top: rect.bottom + 4, left });
    };
    place();
    let armed = false;
    const arm = window.setTimeout(() => { armed = true; }, 120);
    const onDoc = (event: PointerEvent) => {
      if (!armed) return;
      if (ref.current && event.target instanceof Node && ref.current.contains(event.target)) return;
      setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") setOpen(false); };
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    document.addEventListener("pointerdown", onDoc);
    window.addEventListener("keydown", onKey);
    return () => {
      window.clearTimeout(arm);
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
      document.removeEventListener("pointerdown", onDoc);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);
  const renderLeaf = (item: Feudal3dOverflowItem) => item.hrefOnClick ? (
    <a role="menuitem" href="#new-window" target="_blank" rel="noopener" title={item.title} style={{ ...itemStyle, textDecoration: "none" }} onMouseDown={(event) => { event.currentTarget.href = item.hrefOnClick?.() || event.currentTarget.href; }} onClick={() => setOpen(false)}>{item.label}</a>
  ) : (
    <button type="button" role="menuitem" disabled={item.disabled} title={item.title} style={item.primary && !item.disabled ? itemPrimaryStyle : itemStyle} onClick={() => { setOpen(false); item.run(); }}>{item.label}</button>
  );
  return <div ref={ref} style={{ position: "relative", display: "inline-flex", flexShrink: 0 }}>
    <button type="button" style={open ? miniPrimaryBtnStyle : miniBtnStyle} title={title} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(v => !v)}>{label}{open ? "▴" : "▾"}</button>
    {open && pos ? <div role="menu" style={{ ...menuStyle, top: pos.top, left: pos.left, maxHeight: `calc(100dvh - ${pos.top + 8}px)`, overflowY: "auto" }}>
      {hint ? <div style={{ fontSize: 12, color: "#b45309", fontWeight: 600, whiteSpace: "pre-wrap", padding: "0 2px 4px" }}>{hint}</div> : null}
      {items.map((item, index) => <Fragment key={item.id}>
        {item.section && item.section !== items[index - 1]?.section ? <div style={sectionStyle}>{item.section}</div> : null}
        {item.children?.length ? (
          <>
            <button type="button" role="menuitem" aria-expanded={expanded === item.id} title={item.title} style={expanded === item.id || (item.primary && !item.disabled) ? itemPrimaryStyle : itemStyle} onClick={() => setExpanded(v => v === item.id ? null : item.id)}>{item.label}{expanded === item.id ? "▴" : "▾"}</button>
            {expanded === item.id ? (
              <div role="group" aria-label={item.label} style={subGroupStyle}>
                {item.children.map((child) => <Fragment key={child.id}>{renderLeaf(child)}</Fragment>)}
              </div>
            ) : null}
          </>
        ) : renderLeaf(item)}
      </Fragment>)}
    </div> : null}
  </div>;
}
