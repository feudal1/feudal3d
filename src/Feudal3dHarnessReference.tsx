import { useEffect, useRef, useState } from "react";
import type { CSSProperties, DragEvent } from "react";
import { createPortal } from "react-dom";
import Feudal3dReferenceModelView from "./Feudal3dReferenceModelView";
import { registerFeudal3dGamepadBack, registerFeudal3dReferenceSession, registerFeudal3dReferenceToggle } from "./feudal3dGamepad";
import {
  disposeReferenceObject,
  filesFromDataTransfer,
  objectFromModelFile,
  renderReferenceThumb,
} from "./feudal3dReferenceModel";
import {
  FEUDAL3D_REFERENCE_EVENT,
  FEUDAL3D_REFERENCE_MODEL_EVENT,
  FEUDAL3D_REFERENCE_OPEN_EVENT,
  MODEL_CACHE_KEY,
  clearFeudal3dReferenceModelCache,
  pullFeudal3dReference,
  pullFeudal3dReferenceModel,
  reportFeudal3dReferenceState,
  saveReferenceModelCache,
  type Feudal3dReference,
  type Feudal3dReferenceEventDetail,
  type Feudal3dReferenceModelDetail,
} from "./feudal3dReference";
import type * as THREE from "three";

type LocalModel = { name: string; root: THREE.Object3D; thumbUrl: string };

/** 查看窗显示方式：center = 居中大窗（带暗背景），right = 右侧 1/3 停靠（建模区自动让位） */
type ViewMode = "center" | "right";
const VIEW_MODE_KEY = "feudal3d.reference.viewMode";
/** 大窗/右侧停靠是否打开。关闭后刷新保持关闭，打开后刷新保持打开。 */
const VIEW_OPEN_KEY = "feudal3d.reference.viewOpen";
/** 缩略卡被 ✕ 收起时记下身份（model:文件名 / image:id）。同一份参考刷新不再弹出；换了新参考才再出现。 */
const DISMISS_KEY = "feudal3d.reference.dismissed";

function readStorage(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    /* 配额满：先清可再拉取的大件缓存再重试一次 */
    try {
      window.localStorage.removeItem(MODEL_CACHE_KEY);
      window.localStorage.setItem(key, value);
    } catch {
      /* ignore */
    }
  }
}

function removeStorage(key: string): void {
  try {
    window.localStorage.removeItem(key);
  } catch {
    /* ignore */
  }
}

function initialViewMode(): ViewMode {
  return readStorage(VIEW_MODE_KEY) === "right" ? "right" : "center";
}

function initialViewOpen(): boolean {
  return readStorage(VIEW_OPEN_KEY) === "true";
}

function initialThumbHidden(): boolean {
  const saved = readStorage(DISMISS_KEY);
  return saved != null && saved !== "";
}

function referenceIdentity(modelName: string | null | undefined, imageId: string | null | undefined): string {
  if (modelName) return `model:${modelName}`;
  if (imageId) return `image:${imageId}`;
  return "";
}

/**
 * 右上角参考。图由 harness 推送；练习件模型仍进这里。自行导入的 PMX 等进模型空间。
 * 三杠键打开。模型打开后左摇杆旋转、右摇杆平移、LB/RB 缩放；鼠标拖动旋转、Shift 上下拖缩放、Ctrl 拖平移。B 或再按三杠关闭。
 * 角落缩略卡带 ✕ 可收起，刷新后保持收起；推送新参考或重新导入模型时再出现。收起期间三杠仍能打开大窗。
 * 大窗开着刷新仍开着，关掉刷新仍关着。
 */
export default function Feudal3dHarnessReference({ suppressThumb = false }: { suppressThumb?: boolean }) {
  const [ref, setRef] = useState<Feudal3dReference | null>(null);
  const [model, setModel] = useState<LocalModel | null>(null);
  const [open, setOpen] = useState(initialViewOpen);
  const [error, setError] = useState("");
  const [viewMode, setViewMode] = useState<ViewMode>(initialViewMode);
  // 角落缩略卡被 ✕ 收起后不再显示，直到新参考推送 / 重新导入另一份模型
  const [thumbHidden, setThumbHidden] = useState(initialThumbHidden);
  useEffect(() => {
    writeStorage(VIEW_OPEN_KEY, String(open));
  }, [open]);
  // 右侧半屏（1/3）要挂到页面外层 flex 行里，建模区才会自动收缩重排
  const [rowEl, setRowEl] = useState<HTMLElement | null>(null);
  useEffect(() => {
    setRowEl(document.getElementById("feudal3d-page-row"));
  }, []);
  const modelRef = useRef<LocalModel | null>(null);
  modelRef.current = model;

  useEffect(() => {
    void pullFeudal3dReference().catch((err) => console.warn("[Feudal3D 参考图]", err));
  }, []);

  useEffect(() => {
    const onRef = (event: Event) => {
      const raw = ((event as CustomEvent).detail ?? null) as Feudal3dReferenceEventDetail | null;
      const next = raw?.reference ?? null;
      setRef(next);
      if (raw?.reveal || (next && !raw?.restore)) {
        removeStorage(DISMISS_KEY);
        setThumbHidden(false);
      } else if (raw?.restore && next) {
        const saved = readStorage(DISMISS_KEY);
        const sameImage = saved === referenceIdentity(null, next.id);
        const waitingOnModel = saved?.startsWith("model:") ?? false;
        if (saved && !sameImage && !waitingOnModel) {
          removeStorage(DISMISS_KEY);
          setThumbHidden(false);
        }
      }
      // 启动恢复拉到空参考图时，模型可能还没回来，不能把用户留着的大窗关掉
      if (!next && !modelRef.current && !raw?.restore) setOpen(false);
    };
    window.addEventListener(FEUDAL3D_REFERENCE_EVENT, onRef);
    return () => window.removeEventListener(FEUDAL3D_REFERENCE_EVENT, onRef);
  }, []);

  useEffect(() => () => {
    if (modelRef.current) disposeReferenceObject(modelRef.current.root);
  }, []);

  const has = Boolean(ref) || Boolean(model);

  // 汇报「有没有参考、大窗开没开」给装配页「更多」菜单；卸载时复位
  useEffect(() => {
    reportFeudal3dReferenceState({ available: has, open });
  }, [has, open]);
  useEffect(() => () => reportFeudal3dReferenceState({ available: false, open: false }), []);

  // 装配页「更多」菜单的「参考窗口」和手柄三杠是同一个开关
  useEffect(() => {
    const onOpen = () => { if (has) setOpen((value) => !value); };
    window.addEventListener(FEUDAL3D_REFERENCE_OPEN_EVENT, onOpen);
    return () => window.removeEventListener(FEUDAL3D_REFERENCE_OPEN_EVENT, onOpen);
  }, [has]);

  useEffect(() => {
    return registerFeudal3dReferenceToggle(() => {
      if (!has) return false;
      setOpen((value) => !value);
      return true;
    });
  }, [has]);

  useEffect(() => {
    if (!open) return;
    return registerFeudal3dGamepadBack(() => {
      setOpen(false);
      return true;
    });
  }, [open]);

  useEffect(() => {
    if (!open || model) return;
    return registerFeudal3dReferenceSession(() => {});
  }, [open, model]);

  /** autoOpen=false：启动恢复缓存时不弹大窗；reveal=false：同一份参考保持收起；save=false：恢复的模型不再回写存档。 */
  const takeFile = async (file: File | undefined, opts?: { autoOpen?: boolean; save?: boolean; reveal?: boolean; siblings?: File[] }) => {
    if (!file) return;
    setError("");
    try {
      const root = await objectFromModelFile(file, opts?.siblings);
      const thumbUrl = renderReferenceThumb(root);
      const next = { name: file.name, root, thumbUrl };
      setModel((prev) => {
        if (prev) disposeReferenceObject(prev.root);
        return next;
      });
      // reveal:false = 启动恢复。同一份参考保持收起；换了文件名则视为新参考，重新露出缩略卡。
      if (opts?.reveal === false) {
        if (readStorage(DISMISS_KEY) !== referenceIdentity(file.name, null)) {
          removeStorage(DISMISS_KEY);
          setThumbHidden(false);
        }
      } else {
        removeStorage(DISMISS_KEY);
        setThumbHidden(false);
      }
      if (opts?.autoOpen !== false) setOpen(true);
      if (opts?.save !== false) {
        void saveReferenceModelCache(file.name, await file.arrayBuffer()).catch(() => undefined);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const takeFileRef = useRef(takeFile);
  takeFileRef.current = takeFile;

  useEffect(() => {
    const onModel = (event: Event) => {
      const detail = ((event as CustomEvent).detail ?? null) as Feudal3dReferenceModelDetail | null;
      if (detail?.cleared) {
        // 另一窗口/端清了存档：本地模型同步丢掉
        setModel((prev) => {
          if (prev) disposeReferenceObject(prev.root);
          return null;
        });
        return;
      }
      const name = detail?.name;
      if (!name) return;
      void (async () => {
        let file: File | null = null;
        if (detail.bytes) {
          file = new File([detail.bytes], name);
        } else if (detail.url) {
          const res = await fetch(detail.url, { signal: AbortSignal.timeout(60000) });
          if (!res.ok) throw new Error(`模型下载失败 HTTP ${res.status}`);
          file = new File([await res.blob()], name);
        }
        if (!file) return;
        const restore = detail.restore === true;
        await takeFileRef.current(file, {
          autoOpen: !restore,
          save: !restore,
          reveal: detail.reveal === true || !restore,
        });
      })().catch((err) => {
        setError(err instanceof Error ? err.message : String(err));
      });
    };
    window.addEventListener(FEUDAL3D_REFERENCE_MODEL_EVENT, onModel);
    void pullFeudal3dReferenceModel().catch((err) => console.warn("[Feudal3D 参考模型]", err));
    return () => window.removeEventListener(FEUDAL3D_REFERENCE_MODEL_EVENT, onModel);
  }, []);

  const onDrop = (event: DragEvent) => {
    event.preventDefault();
    event.stopPropagation();
    void filesFromDataTransfer(event.dataTransfer).then((files) => {
      window.dispatchEvent(new CustomEvent("feudal3d-scene-model-files", { detail: { files } }));
    }).catch((err) => {
      setError(err instanceof Error ? err.message : String(err));
    });
  };

  const clearModel = () => {
    const prev = modelRef.current;
    if (prev) disposeReferenceObject(prev.root);
    setModel(null);
    if (!ref) setOpen(false);
    // 清的是存档不是收起：服务端/本地缓存一起删，身份也记下——删失败时恢复回来也保持收起
    writeStorage(DISMISS_KEY, referenceIdentity(prev?.name, ref?.id) || "hidden");
    setThumbHidden(true);
    void clearFeudal3dReferenceModelCache();
  };

  const dismissThumb = () => {
    writeStorage(DISMISS_KEY, referenceIdentity(model?.name, ref?.id) || "hidden");
    setThumbHidden(true);
    // 收起参考窗口 = 查看窗（居中大窗/右侧停靠）一起关，别只藏卡片留着大窗
    setOpen(false);
  };

  const switchViewMode = () => {
    setViewMode((prev) => {
      const next: ViewMode = prev === "center" ? "right" : "center";
      try {
        window.localStorage.setItem(VIEW_MODE_KEY, next);
      } catch {
        /* ignore */
      }
      return next;
    });
  };

  const showingModel = open && model;
  const showingImage = open && !model && ref;

  return (
    <>
      <div style={cornerStyle} onDragOver={(event) => event.preventDefault()} onDrop={onDrop}>
        {!open && !suppressThumb && !thumbHidden && model ? (
          <div style={thumbWrapStyle}>
            <button type="button" style={thumbButtonStyle} title="查看参考模型（手柄三杠 / Start，打开后左摇杆旋转）" onClick={() => setOpen(true)}>
              <img src={model.thumbUrl} alt={model.name} style={thumbImageStyle} />
              <span style={thumbLabelStyle}>{model.name}</span>
            </button>
            <button
              type="button"
              style={thumbCloseStyle}
              title="收起参考窗口（刷新后保持收起；推送新参考或重新导入模型时会再出现，手柄三杠仍可打开）"
              onClick={dismissThumb}
            >
              ✕
            </button>
          </div>
        ) : !open && !suppressThumb && !thumbHidden && ref ? (
          <div style={thumbWrapStyle}>
            <button type="button" style={thumbButtonStyle} title="查看参考图（手柄三杠 / Start）" onClick={() => setOpen(true)}>
              <img src={ref.imageUrl} alt={ref.title || "参考图"} style={thumbImageStyle} />
              <span style={thumbLabelStyle}>{ref.title || "参考"}</span>
            </button>
            <button
              type="button"
              style={thumbCloseStyle}
              title="收起参考窗口（刷新后保持收起；推送新参考或重新导入模型时会再出现，手柄三杠仍可打开）"
              onClick={dismissThumb}
            >
              ✕
            </button>
          </div>
        ) : null}
        {error ? <div style={errorStyle}>{error}</div> : null}
      </div>
      {showingModel && viewMode === "right" && rowEl
        ? createPortal(
            <div role="dialog" aria-label="参考模型" style={dockStyle}>
              <div style={dockSheetStyle}>
                <Feudal3dReferenceModelView key={model.name} object={model.root} modelName={model.name} />
                <div style={captionStyle}>
                  <strong>{model.name}</strong>
                  {model.root.userData.pmxNote ? <span style={{ color: "#b45309" }}>{String(model.root.userData.pmxNote)}</span> : null}
                  <span style={{ color: "#86909c" }} title="滚轮也可缩放。手柄：左摇杆旋转，右摇杆平移，LB/RB 缩放">拖动旋转 · Shift 上下拖缩放 · Ctrl 拖平移</span>
                  <span style={{ marginLeft: "auto", color: "#86909c" }}>三杠或 B 关闭</span>
                  <button
                    type="button"
                    style={closeBtnStyle}
                    title="切回顾问居中大窗"
                    onClick={switchViewMode}
                  >
                    居中大窗
                  </button>
                  <button type="button" style={closeBtnStyle} onClick={clearModel}>清除</button>
                  <button type="button" style={closeBtnStyle} onClick={() => setOpen(false)}>关闭</button>
                </div>
              </div>
            </div>,
            rowEl,
          )
        : null}
      {showingModel && viewMode === "center" ? (
        <div role="dialog" aria-label="参考模型" style={backdropStyle}>
          <div style={sheetStyle}>
            <Feudal3dReferenceModelView key={model.name} object={model.root} modelName={model.name} />
            <div style={captionStyle}>
              <strong>{model.name}</strong>
              {model.root.userData.pmxNote ? <span style={{ color: "#b45309" }}>{String(model.root.userData.pmxNote)}</span> : null}
              <span style={{ color: "#86909c" }} title="滚轮也可缩放。手柄：左摇杆旋转，右摇杆平移，LB/RB 缩放">拖动旋转 · Shift 上下拖缩放 · Ctrl 拖平移</span>
              <span style={{ marginLeft: "auto", color: "#86909c" }}>三杠或 B 关闭</span>
              <button
                type="button"
                style={closeBtnStyle}
                title="切到右侧 1/3 停靠，建模区自动让位"
                onClick={switchViewMode}
              >
                右侧停靠
              </button>
              <button type="button" style={closeBtnStyle} onClick={clearModel}>清除</button>
              <button type="button" style={closeBtnStyle} onClick={() => setOpen(false)}>关闭</button>
            </div>
          </div>
        </div>
      ) : null}
      {showingImage && ref ? (
        <div role="dialog" aria-label="参考图" style={backdropStyle} onClick={() => setOpen(false)}>
          <div style={sheetStyle} onClick={(event) => event.stopPropagation()}>
            <img src={ref.imageUrl} alt={ref.title || "参考图"} style={fullImageStyle} />
            <div style={captionStyle}>
              <strong>{ref.title || "参考图"}</strong>
              {ref.note ? <span style={{ color: "#4e5969" }}>{ref.note}</span> : null}
              {ref.sourceUrl ? (
                <a href={ref.sourceUrl} target="_blank" rel="noreferrer" style={{ color: "#2563eb" }}>来源</a>
              ) : null}
              <span style={{ marginLeft: "auto", color: "#86909c" }}>三杠或 B 关闭</span>
              <button type="button" style={closeBtnStyle} onClick={() => setOpen(false)}>关闭</button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}

const cornerStyle: CSSProperties = {
  position: "absolute",
  top: 12,
  right: 12,
  zIndex: 80,
  display: "flex",
  flexDirection: "column",
  alignItems: "flex-end",
  gap: 6,
  maxWidth: 168,
};

const thumbWrapStyle: CSSProperties = {
  position: "relative",
};

const thumbCloseStyle: CSSProperties = {
  position: "absolute",
  top: 4,
  right: 4,
  width: 20,
  height: 20,
  padding: 0,
  border: "1px solid #ffffffaa",
  borderRadius: "50%",
  background: "#0f172ab3",
  color: "#fff",
  font: "12px/18px system-ui,sans-serif",
  textAlign: "center",
  cursor: "pointer",
};

const thumbButtonStyle: CSSProperties = {
  width: 148,
  padding: 0,
  border: "1px solid #d9dfe8",
  borderRadius: 10,
  overflow: "hidden",
  background: "#fff",
  boxShadow: "0 8px 24px #0f172a33",
  cursor: "pointer",
  display: "flex",
  flexDirection: "column",
};

const thumbImageStyle: CSSProperties = {
  width: "100%",
  height: 108,
  objectFit: "contain",
  background: "#f8fafc",
  display: "block",
};

const thumbLabelStyle: CSSProperties = {
  padding: "4px 8px 6px",
  font: "12px system-ui,sans-serif",
  color: "#1d2129",
  textAlign: "left",
  whiteSpace: "nowrap",
  overflow: "hidden",
  textOverflow: "ellipsis",
};

const errorStyle: CSSProperties = {
  maxWidth: 168,
  padding: "4px 8px",
  borderRadius: 8,
  background: "#fff",
  color: "#b91c1c",
  font: "12px system-ui,sans-serif",
  boxShadow: "0 4px 14px #0f172a22",
};

const backdropStyle: CSSProperties = {
  position: "absolute",
  inset: 0,
  zIndex: 90,
  background: "#0f172a88",
  display: "grid",
  placeItems: "center",
  padding: 16,
};

const sheetStyle: CSSProperties = {
  width: "min(920px, 100%)",
  height: "min(760px, 100%)",
  maxHeight: "100%",
  background: "#fff",
  borderRadius: 12,
  overflow: "hidden",
  display: "flex",
  flexDirection: "column",
  boxShadow: "0 16px 48px #0f172a55",
};

/** 右侧 1/3 停靠：portal 到页面外层 flex 行（feudal3d-page-row），参与布局，建模区自动收缩重排 */
const dockStyle: CSSProperties = {
  flex: "0 0 33.333%",
  minWidth: 280,
  maxWidth: "100%",
  alignSelf: "stretch",
  position: "relative",
  zIndex: 30,
  background: "#fff",
  borderLeft: "1px solid #d9dfe8",
  boxShadow: "-12px 0 32px #0f172a2e",
  display: "flex",
};

const dockSheetStyle: CSSProperties = {
  flex: 1,
  minWidth: 0,
  display: "flex",
  flexDirection: "column",
  overflow: "hidden",
  background: "#fff",
};

const fullImageStyle: CSSProperties = {
  width: "100%",
  maxHeight: "min(78vh, 820px)",
  objectFit: "contain",
  background: "#f8fafc",
  display: "block",
};

const captionStyle: CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: 10,
  padding: "8px 12px",
  font: "13px system-ui,sans-serif",
  color: "#1d2129",
  flexShrink: 0,
};

const closeBtnStyle: CSSProperties = {
  border: "1px solid #d9dfe8",
  background: "#fff",
  borderRadius: 6,
  padding: "4px 10px",
  cursor: "pointer",
};
