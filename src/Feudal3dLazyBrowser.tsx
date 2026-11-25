/**
 * 懒石模型库：在 Feudal3D 里直接浏览懒石网项目列表，
 * 点项目 → 服务端无头浏览器抓查看器网格转 GLB → 存成参考模型，
 * 参考窗口自动弹出（feudal3dViewSync 轮询 reference-model 命令）。
 * 懒石只给三角网格，产物是参考模型不是可编辑零件。
 * 「更多」菜单项派 FEUDAL3D_LAZY_BROWSER_EVENT 打开，挂在 Feudal3dPage。
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { getChatProxyOrigin } from "./chatProxyUrl";

export const FEUDAL3D_LAZY_BROWSER_EVENT = "feudal3d-lazy-browser";

type LazyItem = { id: string; title: string; thumb: string; gold: number; soft: string; date: string };
type Job = { state: string; message?: string; name?: string; bytes?: number; tooBig?: boolean; fileUrl?: string };

const CATS: [string, string][] = [
  ["", "全部分类"],
  ["mechanical_equipment", "机械设备"],
  ["equipment_components", "设备部件"],
  ["transportation", "交通运输"],
  ["construction_facilities", "建筑设施"],
  ["living_and_office", "生活办公"],
  ["power_meter", "电力仪表"],
  ["digital_appliances", "数码电器"],
  ["military_equipment", "军用器械"],
  ["sports_entertainment", "体育娱乐"],
  ["creative_design", "创意设计"],
];

/** 模型超过参考模型 64MB 上限时交给 Feudal3dPage：拉 GLB 下来存成新项目再打开装配。 */
export default function Feudal3dLazyBrowser({ onBigModel }: { onBigModel?: (name: string, url: string) => void | Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [cat, setCat] = useState("mechanical_equipment");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [items, setItems] = useState<LazyItem[]>([]);
  const [status, setStatus] = useState("");
  const [busyId, setBusyId] = useState("");
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    const on = () => setOpen(true);
    window.addEventListener(FEUDAL3D_LAZY_BROWSER_EVENT, on);
    return () => window.removeEventListener(FEUDAL3D_LAZY_BROWSER_EVENT, on);
  }, []);

  const load = useCallback(async (nextPage: number, append: boolean, catId: string, query: string) => {
    setStatus("加载列表…");
    try {
      const origin = getChatProxyOrigin();
      const res = await fetch(
        `${origin}/api/lazystones-list?cat=${encodeURIComponent(catId)}&search=${encodeURIComponent(query)}&page=${nextPage}`,
        { signal: AbortSignal.timeout(30_000) },
      );
      const data = (await res.json()) as { items?: LazyItem[]; error?: string };
      if (data.error) throw new Error(data.error);
      const list = data.items ?? [];
      setItems((prev) => (append ? [...prev, ...list] : list));
      setStatus(`第 ${nextPage} 页 · ${list.length} 条`);
    } catch (err) {
      setStatus(`加载失败：${err instanceof Error ? err.message : String(err)}`);
    }
  }, []);

  useEffect(() => {
    if (open && !items.length) void load(1, false, cat, q);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const stopPoll = () => {
    if (pollRef.current) clearInterval(pollRef.current);
    pollRef.current = null;
  };
  useEffect(() => stopPoll, []);

  const push = async (it: LazyItem) => {
    if (busyId) return;
    setBusyId(it.id);
    stopPoll();
    const origin = getChatProxyOrigin();
    try {
      const res = await fetch(`${origin}/api/lazy3d-reference`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: it.id }),
        signal: AbortSignal.timeout(15_000),
      });
      const d = (await res.json()) as { ok?: boolean; job?: string; message?: string };
      if (!d.ok || !d.job) throw new Error(d.message || `HTTP ${res.status}`);
      setStatus(`提取「${it.title}」网格中…（大模型要数分钟）`);
      pollRef.current = setInterval(() => {
        void fetch(`${origin}/api/lazy3d-reference?job=${d.job}`)
          .then((r) => r.json())
          .then((s: Job) => {
            if (s.state === "running") {
              if (s.message) setStatus(s.message);
              return;
            }
            stopPoll();
            setBusyId("");
            if (s.state === "done") {
              const mb = ((s.bytes ?? 0) / 1048576).toFixed(1);
              if (s.tooBig && s.fileUrl && onBigModel) {
                setStatus(`${s.name}（${mb}MB）超过参考模型上限，正在存为新项目打开…`);
                setOpen(false);
                void onBigModel(s.name ?? "model.glb", `${origin}${s.fileUrl}`);
              } else {
                setStatus(`已推送 ${s.name}（${mb}MB），参考窗口已打开`);
                setOpen(false); // 参考窗口经 reference-model 命令自动弹出
              }
            } else {
              setStatus(`提取失败：${s.message || ""}`);
            }
          })
          .catch(() => {});
      }, 3000);
    } catch (err) {
      setBusyId("");
      setStatus(`提交失败：${err instanceof Error ? err.message : String(err)}`);
    }
  };

  if (!open) return null;
  return (
    <div role="dialog" aria-label="懒石模型库" style={backdropStyle} onClick={() => setOpen(false)}>
      <div style={sheetStyle} onClick={(e) => e.stopPropagation()}>
        <div style={headStyle}>
          <strong style={{ whiteSpace: "nowrap" }}>懒石模型库</strong>
          <select value={cat} style={inputStyle} onChange={(e) => { setCat(e.target.value); setPage(1); void load(1, false, e.target.value, q); }}>
            {CATS.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
          </select>
          <input
            value={q}
            placeholder="关键词搜索，回车确认"
            style={{ ...inputStyle, flex: 1, minWidth: 120 }}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") { setPage(1); void load(1, false, cat, q); } }}
          />
          <button type="button" style={btnStyle} onClick={() => { setPage(1); void load(1, false, cat, q); }}>搜索</button>
          <span style={{ flex: 1 }} />
          <button type="button" style={btnStyle} onClick={() => setOpen(false)}>关闭</button>
        </div>
        <div style={listStyle}>
          {items.map((it) => (
            <button
              key={it.id}
              type="button"
              style={{ ...cardStyle, ...(busyId === it.id ? cardBusyStyle : null) }}
              title={`提取查看器网格 → 参考模型（${it.title}）`}
              onClick={() => void push(it)}
            >
              <img src={it.thumb} alt="" loading="lazy" style={thumbStyle} />
              <span style={{ flex: 1, minWidth: 0, textAlign: "left" }}>
                <span style={nameStyle}>{it.title}</span>
                <span style={metaStyle}>
                  {it.gold ? `${it.gold} 币` : "免费"} · {it.soft} · {it.date}
                  {busyId === it.id ? " · 提取中…" : ""}
                </span>
              </span>
            </button>
          ))}
          {items.length === 0 ? <p style={{ color: "#86909c", padding: 16 }}>没有项目</p> : null}
          <button
            type="button"
            style={{ ...btnStyle, width: "100%", marginTop: 8 }}
            onClick={() => { const n = page + 1; setPage(n); void load(n, true, cat, q); }}
          >
            加载更多
          </button>
        </div>
        <div style={footStyle}>{status || "点项目即提取为参考模型（三角网格，可旋转/测量，不是可编辑零件）"}</div>
      </div>
    </div>
  );
}

const backdropStyle: CSSProperties = {
  position: "absolute", inset: 0, zIndex: 95, background: "#0f172a66",
  display: "grid", placeItems: "center", padding: 16,
};
const sheetStyle: CSSProperties = {
  width: "min(760px, 100%)", maxHeight: "100%", background: "#fff",
  borderRadius: 12, overflow: "hidden", display: "flex", flexDirection: "column",
  boxShadow: "0 16px 48px #0f172a55",
};
const headStyle: CSSProperties = {
  display: "flex", alignItems: "center", gap: 8, padding: "10px 12px",
  borderBottom: "1px solid #e5eaf1", flexWrap: "wrap",
};
const inputStyle: CSSProperties = {
  border: "1px solid #d9dfe8", borderRadius: 6, padding: "4px 8px",
  font: "13px system-ui,sans-serif", background: "#fff",
};
const btnStyle: CSSProperties = {
  border: "1px solid #d9dfe8", background: "#fff", borderRadius: 6,
  padding: "4px 12px", cursor: "pointer", font: "13px system-ui,sans-serif",
};
const listStyle: CSSProperties = { flex: 1, overflowY: "auto", padding: 12 };
const cardStyle: CSSProperties = {
  display: "flex", gap: 10, width: "100%", padding: 8, marginBottom: 6,
  border: "1px solid #e5eaf1", borderRadius: 8, background: "#f8fafc",
  cursor: "pointer", alignItems: "center", font: "inherit",
};
const cardBusyStyle: CSSProperties = { borderColor: "#4080ff", background: "#e8f3ff" };
const thumbStyle: CSSProperties = {
  width: 84, height: 63, objectFit: "cover", borderRadius: 4,
  background: "#fff", flex: "0 0 auto",
};
const nameStyle: CSSProperties = {
  display: "block", fontSize: 13, color: "#1d2129",
  overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap",
};
const metaStyle: CSSProperties = { display: "block", marginTop: 4, fontSize: 11, color: "#86909c" };
const footStyle: CSSProperties = {
  padding: "6px 12px", borderTop: "1px solid #e5eaf1",
  font: "12px system-ui,sans-serif", color: "#4e5969",
};
