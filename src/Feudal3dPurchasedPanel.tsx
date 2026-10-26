import { useEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { copyFeudal3dText } from "./feudal3dLog";
import { miniBtnStyle, miniDangerBtnStyle, miniPrimaryBtnStyle } from "./feudal3dPanelStyles";

/** 外购件：不进三维模型，只记在项目清单里 */
export type PurchasedItem = {
  id: string;
  name: string;
  spec: string;
  qty: string;
  unit: string;
  vendor: string;
  note: string;
};

const LIMITS: Record<Exclude<keyof PurchasedItem, "id">, number> = {
  name: 80,
  spec: 120,
  qty: 24,
  unit: 16,
  vendor: 80,
  note: 240,
};

export function newPurchasedItem(): PurchasedItem {
  return {
    id: `buy-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    name: "",
    spec: "",
    qty: "1",
    unit: "个",
    vendor: "",
    note: "",
  };
}

/** 旧项目没有这个字段，或行里夹了坏数据时，收成可编辑的清单 */
export function normalizePurchased(raw: unknown): PurchasedItem[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: PurchasedItem[] = [];
  for (const row of raw) {
    if (!row || typeof row !== "object") continue;
    const rec = row as Record<string, unknown>;
    let id = typeof rec.id === "string" ? rec.id.trim().slice(0, 48) : "";
    if (!id || seen.has(id)) id = `buy-${out.length + 1}-${Math.random().toString(36).slice(2, 7)}`;
    seen.add(id);
    const text = (key: Exclude<keyof PurchasedItem, "id">) => String(rec[key] ?? "").slice(0, LIMITS[key]);
    out.push({
      id,
      name: text("name"),
      spec: text("spec"),
      qty: text("qty"),
      unit: text("unit"),
      vendor: text("vendor"),
      note: text("note"),
    });
    if (out.length >= 500) break;
  }
  return out;
}

export function purchasedToText(items: PurchasedItem[]): string {
  const head = ["名称", "规格型号", "数量", "单位", "供应商", "备注"];
  const lines = items.map((item) => [item.name, item.spec, item.qty, item.unit, item.vendor, item.note].join("\t"));
  return [head.join("\t"), ...lines].join("\n");
}

const cellStyle: CSSProperties = {
  width: "100%",
  boxSizing: "border-box",
  padding: "5px 6px",
  border: "1px solid #cbd5e1",
  borderRadius: 6,
  font: "inherit",
  fontSize: 12,
  color: "#303133",
  background: "#fff",
};

const headStyle: CSSProperties = { fontSize: 11, color: "#64748b", fontWeight: 600, padding: "0 2px 4px" };

export default function Feudal3dPurchasedPanel({
  items,
  projectName,
  projectFilePath,
  busy,
  onClose,
  onCommit,
}: {
  items: PurchasedItem[];
  projectName: string;
  projectFilePath: string;
  busy: boolean;
  onClose: () => void;
  /** pushHistory 为真时，这一下单独进撤销栈（添加、删除、换字段）。没有打开项目时返回 false */
  onCommit: (items: PurchasedItem[], pushHistory: boolean) => boolean;
}) {
  const [note, setNote] = useState("");
  const [focusId, setFocusId] = useState("");
  const focusRef = useRef<HTMLInputElement | null>(null);
  const focusedOnce = useRef("");
  const undoKey = useRef("");

  useEffect(() => {
    if (!focusId || focusedOnce.current === focusId) return;
    if (!focusRef.current) return;
    focusedOnce.current = focusId;
    focusRef.current.focus();
    focusRef.current.select();
  }, [focusId, items]);

  function patch(id: string, field: Exclude<keyof PurchasedItem, "id">, value: string) {
    const key = `${id}:${field}`;
    const ok = onCommit(items.map((row) => (row.id === id ? { ...row, [field]: value.slice(0, LIMITS[field]) } : row)), undoKey.current !== key);
    if (!ok) {
      setNote("请先打开或新建项目，外购清单记在项目里");
      return;
    }
    undoKey.current = key;
  }

  function addRow() {
    if (busy) return;
    const row = newPurchasedItem();
    undoKey.current = "";
    const ok = onCommit([...items, row], true);
    if (!ok) {
      setNote("请先打开或新建项目，外购清单记在项目里");
      return;
    }
    setFocusId(row.id);
    setNote("");
  }

  function removeRow(id: string) {
    undoKey.current = "";
    const ok = onCommit(items.filter((row) => row.id !== id), true);
    if (!ok) {
      setNote("请先打开或新建项目，外购清单记在项目里");
      return;
    }
    setNote("");
  }

  async function copyList() {
    if (!items.length) {
      setNote("清单是空的");
      return;
    }
    const ok = await copyFeudal3dText(purchasedToText(items));
    setNote(ok ? "已复制清单，可粘到表格里" : "复制失败");
  }

  return (
    <div
      style={{ position: "absolute", inset: 0, zIndex: 100, background: "#0f172a66", display: "grid", placeItems: "center", padding: 16 }}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.stopPropagation();
          onClose();
        }
      }}
    >
      <div role="dialog" aria-label="外购清单" style={{ width: "min(980px, 100%)", maxHeight: "90%", overflow: "auto", background: "rgba(255,255,255,0.97)", border: "1px solid #d9dfe8", borderRadius: 10, boxShadow: "0 8px 28px rgba(31,41,55,0.16)", padding: 14, color: "#303133" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, fontWeight: 700, fontSize: 15 }}>
          外购清单
          <span style={{ fontWeight: 600, fontSize: 12, color: "#64748b" }}>{items.length} 行</span>
          <span style={{ flex: 1 }} />
          <button type="button" style={miniBtnStyle} onClick={onClose}>关闭</button>
        </div>
        <div style={{ color: "#64748b", fontSize: 12, margin: "6px 0 8px" }}>
          写下螺丝、轴承、电机这类不在模型里画的外购件。改动能撤销，并写进当前项目。
        </div>
        <div style={{ display: "flex", gap: 6, marginBottom: 8, flexWrap: "wrap" }}>
          <button type="button" style={miniPrimaryBtnStyle} disabled={busy || items.length >= 500} onClick={addRow}>添加外购件</button>
          <button type="button" style={miniBtnStyle} disabled={!items.length} onClick={() => { void copyList(); }}>复制清单</button>
          {note ? <span style={{ alignSelf: "center", fontSize: 12, color: "#b45309" }}>{note}</span> : null}
        </div>
        <div style={{ overflow: "auto", border: "1px solid #d6dde7", borderRadius: 8 }}>
          <div style={{ minWidth: 760, display: "grid", gridTemplateColumns: "minmax(120px, 1.3fr) minmax(120px, 1.4fr) 72px 64px minmax(100px, 1fr) minmax(120px, 1.2fr) 52px", gap: 6, padding: 8 }}>
            <div style={headStyle}>名称</div>
            <div style={headStyle}>规格型号</div>
            <div style={headStyle}>数量</div>
            <div style={headStyle}>单位</div>
            <div style={headStyle}>供应商</div>
            <div style={headStyle}>备注</div>
            <div style={headStyle} />
            {items.length ? items.map((item) => (
              <Row
                key={item.id}
                item={item}
                focusRef={item.id === focusId ? focusRef : undefined}
                onPatch={patch}
                onRemove={removeRow}
              />
            )) : (
              <div style={{ gridColumn: "1 / -1", fontSize: 12, color: "#909399", padding: "8px 2px" }}>还没有外购件。点「添加外购件」写上第一行。</div>
            )}
          </div>
        </div>
        <div style={{ marginTop: 8, fontSize: 11, color: "#64748b", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={projectFilePath || projectName}>
          {projectName || "未打开项目"}
          {projectFilePath ? ` · ${projectFilePath}` : " · 还没有项目文件，点「保存项目」后才会落盘"}
        </div>
      </div>
    </div>
  );
}

function Row({
  item,
  focusRef,
  onPatch,
  onRemove,
}: {
  item: PurchasedItem;
  focusRef?: { current: HTMLInputElement | null };
  onPatch: (id: string, field: Exclude<keyof PurchasedItem, "id">, value: string) => void;
  onRemove: (id: string) => void;
}) {
  return (
    <>
      <input ref={focusRef} aria-label="外购件名称" value={item.name} placeholder="名称" style={cellStyle} onChange={(event) => onPatch(item.id, "name", event.target.value)} />
      <input aria-label="规格型号" value={item.spec} placeholder="规格型号" style={cellStyle} onChange={(event) => onPatch(item.id, "spec", event.target.value)} />
      <input aria-label="数量" value={item.qty} inputMode="decimal" placeholder="1" style={cellStyle} onChange={(event) => onPatch(item.id, "qty", event.target.value)} />
      <input aria-label="单位" value={item.unit} placeholder="个" style={cellStyle} onChange={(event) => onPatch(item.id, "unit", event.target.value)} />
      <input aria-label="供应商" value={item.vendor} placeholder="供应商" style={cellStyle} onChange={(event) => onPatch(item.id, "vendor", event.target.value)} />
      <input aria-label="备注" value={item.note} placeholder="备注" style={cellStyle} onChange={(event) => onPatch(item.id, "note", event.target.value)} />
      <button type="button" style={{ ...miniDangerBtnStyle, padding: "5px 8px" }} title="删除这一行" onClick={() => onRemove(item.id)}>删除</button>
    </>
  );
}
