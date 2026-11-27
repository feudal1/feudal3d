import { useEffect, useMemo, useState } from "react";
import { registerFeudal3dGamepadMenu } from "./feudal3dGamepad";
import { miniBtnStyle, miniDangerBtnStyle, miniPrimaryBtnStyle } from "./feudal3dPanelStyles";
import { getChatProxyOrigin } from "./chatProxyUrl";
import {
  computerOriginFromInput,
  getActiveComputerProfile,
  listComputerProfiles,
  makeComputerProfile,
  saveComputerProfiles,
  setActiveComputerProfile,
  type Feudal3dComputerProfile,
} from "./feudal3dComputerProfiles";
import { loadFeudal3dProjectPicks, type Feudal3dProjectPick } from "./feudal3dProjectFile";

const inputStyle = {
  width: "100%",
  boxSizing: "border-box" as const,
  border: "1px solid #c9d2de",
  borderRadius: 6,
  padding: "5px 7px",
  fontSize: 12,
};

function formatWhen(ms: number): string {
  if (!ms) return "";
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export default function Feudal3dRecentProjectsDialog({
  busy,
  onClose,
  onOpen,
}: {
  busy: boolean;
  onClose: () => void;
  onOpen: (path: string) => void;
}) {
  const [rows, setRows] = useState<Feudal3dProjectPick[] | null>(null);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [profiles, setProfiles] = useState<Feudal3dComputerProfile[]>(() => listComputerProfiles());
  const [active, setActive] = useState<Feudal3dComputerProfile | null>(() => getActiveComputerProfile());
  const [draft, setDraft] = useState({ name: "", folder: "" });
  const [editingId, setEditingId] = useState("");
  const [notice, setNotice] = useState("");
  const [testingId, setTestingId] = useState("");

  useEffect(() => {
    let alive = true;
    void loadFeudal3dProjectPicks()
      .then((list) => { if (alive) setRows(list); })
      .catch((e) => { if (alive) { setRows([]); setError(String(e)); } });
    return () => { alive = false; };
  }, [refreshKey]);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = rows ?? [];
    if (!q) return list;
    return list.filter((row) => row.name.toLowerCase().includes(q) || row.path.toLowerCase().includes(q));
  }, [rows, query]);

  useEffect(() => registerFeudal3dGamepadMenu("recent", [
    { id: "close", label: "关闭最近项目", group: "面板", run: onClose },
    ...shown.map((row) => ({
      id: row.path,
      label: row.name,
      group: "面板" as const,
      disabled: busy || !row.exists,
      run: () => onOpen(row.path),
    })),
  ], { overlay: true }), [shown, busy, onClose, onOpen]);

  const reloadProjects = () => {
    setRows(null);
    setError("");
    setRefreshKey((v) => v + 1);
  };

  const choose = (profile: Feudal3dComputerProfile | null) => {
    setActiveComputerProfile(profile);
    setActive(getActiveComputerProfile());
    setNotice(profile ? `已切到 ${profile.name}` : "已切回自动接口");
    reloadProjects();
  };

  const submitProfile = () => {
    const made = makeComputerProfile(draft.name, draft.folder);
    if (!made) {
      setNotice("电脑名称/IP 和项目文件夹都要填；电脑名会自动按 8794 接口连接");
      return;
    }
    const profile = editingId ? { ...made, id: editingId } : made;
    const next = editingId
      ? profiles.map((p) => (p.id === editingId ? profile : p))
      : [...profiles.filter((p) => p.origin !== profile.origin), profile];
    saveComputerProfiles(next);
    setProfiles(next);
    if (active?.id === profile.id) {
      setActiveComputerProfile(profile);
      setActive(getActiveComputerProfile());
      reloadProjects();
    }
    setDraft({ name: "", folder: "" });
    setEditingId("");
    setNotice(`已保存 ${profile.name}：${profile.origin}`);
  };

  const removeProfile = (profile: Feudal3dComputerProfile) => {
    const next = profiles.filter((p) => p.id !== profile.id);
    saveComputerProfiles(next);
    setProfiles(next);
    if (active?.id === profile.id) {
      setActiveComputerProfile(null);
      setActive(null);
      reloadProjects();
    }
    if (editingId === profile.id) {
      setEditingId("");
      setDraft({ name: "", folder: "" });
    }
    setNotice(`已删除 ${profile.name}`);
  };

  const testProfile = async (profile: Feudal3dComputerProfile) => {
    setTestingId(profile.id);
    setNotice(`测试 ${profile.name}…`);
    try {
      const res = await fetch(`${profile.origin}/api/feudal3d-server-info`, {
        cache: "no-store",
        signal: AbortSignal.timeout(4000),
      });
      if (res.ok) {
        const data = (await res.json()) as { success?: boolean; name?: string };
        if (data.success) {
          setNotice(`✓ 已连到电脑 ${data.name || profile.name}（${profile.origin}）`);
          return;
        }
      }
      const legacy = await fetch(`${profile.origin}/api/feudal3d-projects`, {
        cache: "no-store",
        signal: AbortSignal.timeout(4000),
      });
      if (!legacy.ok) throw new Error(`HTTP ${legacy.status}`);
      setNotice(`✓ 接口可连（这台电脑接口版本较旧，未返回电脑名）`);
    } catch (e) {
      setNotice(`✗ 连不上 ${profile.name}：${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setTestingId("");
    }
  };

  const originPreview = computerOriginFromInput(draft.name);

  return (
    <div
      role="dialog"
      aria-label="最近项目"
      style={{ position: "absolute", inset: 0, zIndex: 40, background: "rgba(15,23,42,.35)", display: "flex", alignItems: "flex-start", justifyContent: "center", padding: 24 }}
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div style={{ width: "min(720px, 100%)", maxHeight: "min(78vh, 720px)", display: "flex", flexDirection: "column", background: "#fff", borderRadius: 12, boxShadow: "0 16px 48px rgba(15,23,42,.22)", overflow: "hidden" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "12px 14px", borderBottom: "1px solid #e5e7eb" }}>
          <strong style={{ fontSize: 14 }}>最近项目</strong>
          <button
            type="button"
            style={settingsOpen ? miniPrimaryBtnStyle : miniBtnStyle}
            title="设置要连接的电脑和这台电脑上的项目文件夹"
            onClick={() => setSettingsOpen((v) => !v)}
          >
            电脑
          </button>
          <input
            autoFocus
            placeholder="按名称或路径筛选"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            style={{ flex: 1, font: "inherit", fontSize: 12, padding: "5px 8px", borderRadius: 6, border: "1px solid #c9d2de", minWidth: 0 }}
          />
          <button type="button" style={miniBtnStyle} onClick={onClose}>关闭</button>
        </div>

        <div style={{ padding: "7px 14px", borderBottom: "1px solid #e5e7eb", background: "#f8fafc", flexShrink: 0 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 11, color: "#64748b", minWidth: 0 }}>
            <span style={{ flexShrink: 0 }}>接口电脑：</span>
            <span style={{ fontWeight: 700, color: active ? "#1d4ed8" : "#475569", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {active ? active.name : "自动（打包地址 / 组网）"}
            </span>
            {active?.folder ? (
              <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>目录 {active.folder}</span>
            ) : null}
          </div>
          {settingsOpen ? (
            <div style={{ marginTop: 8, display: "flex", flexDirection: "column", gap: 6 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                <button type="button" style={!active ? miniPrimaryBtnStyle : miniBtnStyle} onClick={() => choose(null)}>
                  自动接口
                </button>
                <span style={{ fontSize: 11, color: "#94a3b8" }}>手动选电脑后只连这台，避免串到别的电脑项目</span>
              </div>
              {profiles.map((profile) => {
                const current = active?.id === profile.id;
                return (
                  <div key={profile.id} style={{ border: `1px solid ${current ? "#93c5fd" : "#e2e8f0"}`, borderRadius: 7, padding: "6px 8px", background: current ? "#eff6ff" : "#fff" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 5 }}>
                      <span style={{ flex: 1, minWidth: 0, fontSize: 12, fontWeight: 700, color: "#334155", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {profile.name}{current ? "（当前）" : ""}
                      </span>
                      {!current ? <button type="button" style={miniPrimaryBtnStyle} onClick={() => choose(profile)}>连接</button> : null}
                      <button type="button" style={miniBtnStyle} disabled={testingId === profile.id} onClick={() => void testProfile(profile)}>测</button>
                      <button type="button" style={miniBtnStyle} onClick={() => { setEditingId(profile.id); setDraft({ name: profile.name, folder: profile.folder }); }}>改</button>
                      <button type="button" style={miniDangerBtnStyle} onClick={() => removeProfile(profile)}>删</button>
                    </div>
                    <div style={{ marginTop: 3, fontSize: 11, color: "#64748b", wordBreak: "break-all" }}>{profile.origin}</div>
                    <div style={{ fontSize: 11, color: "#94a3b8", wordBreak: "break-all" }}>{profile.folder}</div>
                  </div>
                );
              })}
              <div style={{ display: "flex", flexDirection: "column", gap: 4, borderTop: "1px dashed #e2e8f0", paddingTop: 6 }}>
                <input
                  style={inputStyle}
                  placeholder="电脑名称或 IP，如 DESKTOP-ABC / 192.168.1.13"
                  value={draft.name}
                  onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                />
                <input
                  style={inputStyle}
                  placeholder="这台电脑上的项目文件夹，如 E:\my_data\feudal3d_projects"
                  value={draft.folder}
                  onChange={(e) => setDraft({ ...draft, folder: e.target.value })}
                />
                <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                  <button type="button" style={miniPrimaryBtnStyle} onClick={submitProfile}>{editingId ? "保存修改" : "添加电脑"}</button>
                  {editingId ? (
                    <button type="button" style={miniBtnStyle} onClick={() => { setEditingId(""); setDraft({ name: "", folder: "" }); }}>取消</button>
                  ) : null}
                  <span style={{ fontSize: 11, color: "#94a3b8", wordBreak: "break-all" }}>
                    {originPreview ? `接口 ${originPreview}` : "电脑名/IP 会自动补成 http://<电脑>:8794；也可直接填完整接口地址"}
                  </span>
                </div>
              </div>
              {notice ? <div style={{ fontSize: 11, color: notice.startsWith("✗") ? "#b91c1c" : "#475569", wordBreak: "break-all" }}>{notice}</div> : null}
            </div>
          ) : null}
        </div>

        <div style={{ overflow: "auto", padding: 8 }}>
          {rows === null ? <div style={{ padding: 12, fontSize: 13, color: "#64748b" }}>正在读取最近打开的项目…</div> : null}
          {error ? <div style={{ padding: 12, fontSize: 13, color: "#b91c1c" }}>{error}</div> : null}
          {rows && !shown.length ? <div style={{ padding: 12, fontSize: 13, color: "#64748b" }}>{query ? "没有匹配的项目" : "还没有记录。打开或保存一次项目后，不论文件在哪个文件夹，都会出现在这里。"}</div> : null}
          {shown.map((row) => {
            const when = row.openedAt ? `打开于 ${formatWhen(row.openedAt)}` : row.mtimeMs ? `修改于 ${formatWhen(row.mtimeMs)}` : "";
            const side = row.path.replace(/\.f3d\.json$/i, ".thumb.png");
            const thumb = row.thumbDataUrl || `${getChatProxyOrigin()}/api/chat-artifact?path=${encodeURIComponent(side)}`;
            return (
              <button
                key={row.path}
                type="button"
                disabled={busy || !row.exists}
                title={row.exists ? row.path : `${row.path}（文件已不在磁盘上）`}
                onClick={() => onOpen(row.path)}
                style={{ display: "flex", flexDirection: "row", alignItems: "center", gap: 10, width: "100%", textAlign: "left", padding: "8px 10px", marginBottom: 4, borderRadius: 8, border: "1px solid #e5e7eb", background: row.exists ? "#fff" : "#f8fafc", cursor: row.exists && !busy ? "pointer" : "default", font: "inherit" }}
              >
                <img src={thumb} alt="" width={48} height={36} style={{ width: 48, height: 36, objectFit: "contain", flexShrink: 0, borderRadius: 4, background: "#f1f5f9" }} onError={(e) => { e.currentTarget.style.visibility = "hidden"; }} />
                <span style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 2, minWidth: 0, flex: 1 }}>
                  <span style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>
                    <span style={{ fontSize: 13, fontWeight: 600, color: row.exists ? "#111827" : "#94a3b8" }}>{row.name}</span>
                    {row.repo ? <span style={{ flexShrink: 0, fontSize: 10, lineHeight: "14px", padding: "0 6px", borderRadius: 999, background: "#dbeafe", color: "#1d4ed8" }}>源码</span> : null}
                    {row.mobile ? <span style={{ flexShrink: 0, fontSize: 10, lineHeight: "14px", padding: "0 6px", borderRadius: 999, background: "#dcfce7", color: "#15803d" }}>手机</span> : null}
                  </span>
                  <span style={{ fontSize: 11, color: "#64748b", maxWidth: "100%", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{row.path}</span>
                  <span style={{ fontSize: 11, color: "#94a3b8" }}>{row.exists ? when : "文件不存在"}</span>
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
