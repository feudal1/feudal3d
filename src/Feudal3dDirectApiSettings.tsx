import { useState } from "react";
import {
  listDirectConfigs,
  normalizeDirectConfig,
  saveDirectConfigs,
  testDirectLlm,
  type DirectLlmConfig,
} from "./feudal3dDirectLlm";
import { miniBtnStyle, miniPrimaryBtnStyle, miniDangerBtnStyle } from "./feudal3dPanelStyles";

const inputStyle = {
  width: "100%",
  boxSizing: "border-box" as const,
  border: "1px solid #c9d2de",
  borderRadius: 6,
  padding: "4px 6px",
  fontSize: 12,
};

const labelStyle = { fontSize: 11, color: "#64748b", display: "block", marginBottom: 2 } as const;

/**
 * 手绘转 3D 面板里的直连 API 设置：OpenAI 兼容三件套，可多个按顺序回退。
 * 只在 Capacitor App 内显示；配置存手机 localStorage，覆盖升级保留。
 */
export default function Feudal3dDirectApiSettings({ onChanged }: { onChanged?: () => void }) {
  const [open, setOpen] = useState(false);
  const [configs, setConfigs] = useState<DirectLlmConfig[]>(() => listDirectConfigs());
  const [draft, setDraft] = useState<DirectLlmConfig>({ baseUrl: "", apiKey: "", model: "" });
  const [msg, setMsg] = useState("");
  const [testing, setTesting] = useState(false);

  const persist = (next: DirectLlmConfig[]) => {
    setConfigs(next);
    saveDirectConfigs(next);
    onChanged?.();
  };

  const add = () => {
    const cfg = normalizeDirectConfig(draft);
    if (!cfg) {
      setMsg("三件套都要填，地址要 http(s) 开头");
      return;
    }
    persist([...configs, cfg]);
    setDraft({ baseUrl: "", apiKey: "", model: "" });
    setMsg(`已添加 ${cfg.model}（第 ${configs.length + 1} 顺位）`);
  };

  const move = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= configs.length) return;
    const next = configs.slice();
    [next[i], next[j]] = [next[j], next[i]];
    persist(next);
  };

  const test = async (cfg: DirectLlmConfig) => {
    setTesting(true);
    setMsg(`测试 ${cfg.model}…`);
    try {
      const reply = await testDirectLlm(cfg);
      setMsg(`✓ ${cfg.model} 回复：${reply}`);
    } catch (e) {
      setMsg(`✗ ${cfg.model}：${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setTesting(false);
    }
  };

  return (
    <div style={{ borderTop: "1px solid #e5e7eb", padding: "6px 10px", background: "#fff", flexShrink: 0 }}>
      <button
        type="button"
        style={{ ...miniBtnStyle, fontSize: 12 }}
        onClick={() => setOpen((v) => !v)}
        title="手绘转 3D 的 AI 识别走这里配置的 API；不配也能用黑笔封闭轮廓几何回退"
      >
        {open ? "▾" : "▸"} 视觉 API{configs.length ? `（${configs.length}）` : "（未配置）"}
      </button>
      {open && (
        <div style={{ marginTop: 6, display: "flex", flexDirection: "column", gap: 6 }}>
          {configs.map((c, i) => (
            <div key={i} style={{ border: "1px solid #e2e8f0", borderRadius: 6, padding: "6px 8px", background: "#f8fafc" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 4, marginBottom: 4 }}>
                <span style={{ fontSize: 11, color: "#64748b", flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  #{i + 1} {c.model}
                </span>
                <button type="button" style={miniBtnStyle} disabled={testing} onClick={() => void test(c)} title="发一条测试消息">测</button>
                <button type="button" style={miniBtnStyle} disabled={i === 0} onClick={() => move(i, -1)} title="提前">↑</button>
                <button type="button" style={miniBtnStyle} disabled={i === configs.length - 1} onClick={() => move(i, 1)} title="延后">↓</button>
                <button type="button" style={miniDangerBtnStyle} onClick={() => persist(configs.filter((_, j) => j !== i))}>删</button>
              </div>
              <div style={{ fontSize: 11, color: "#94a3b8", wordBreak: "break-all" }}>{c.baseUrl}</div>
            </div>
          ))}
          {!configs.length && (
            <div style={{ fontSize: 11, color: "#94a3b8", lineHeight: 1.5 }}>
              未配置：生成时会先试电脑接口（需开机），都不行就用黑笔封闭轮廓几何回退。要 AI 识别轴测/钣金折弯请添加下方配置（模型需支持看图）。
            </div>
          )}
          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            <input
              style={inputStyle}
              placeholder="API 地址，如 https://api.example.com"
              value={draft.baseUrl}
              onChange={(e) => setDraft({ ...draft, baseUrl: e.target.value })}
            />
            <input
              style={inputStyle}
              placeholder="API Key"
              value={draft.apiKey}
              onChange={(e) => setDraft({ ...draft, apiKey: e.target.value })}
            />
            <input
              style={inputStyle}
              placeholder="模型名（需支持图片输入）"
              value={draft.model}
              onChange={(e) => setDraft({ ...draft, model: e.target.value })}
            />
            <div style={{ display: "flex", gap: 6 }}>
              <button type="button" style={miniPrimaryBtnStyle} onClick={add}>添加配置</button>
              {configs.length > 0 && (
                <button type="button" style={miniDangerBtnStyle} onClick={() => { persist([]); setMsg("已清空全部配置"); }}>清空</button>
              )}
            </div>
          </div>
          {msg && <div style={{ fontSize: 11, color: "#475569", wordBreak: "break-all" }}>{msg}</div>}
        </div>
      )}
    </div>
  );
}
