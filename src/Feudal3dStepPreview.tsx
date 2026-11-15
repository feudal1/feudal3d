import { OrbitControls } from "@react-three/drei";
import { Canvas, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { registerFeudal3dGamepadMenu } from "./feudal3dGamepad";
import * as THREE from "three";
import { fetchChatApi } from "./chatProxyUrl";
import { disposeStepGroup, parseStepFile, stepResultToGroup } from "./stepLoader";
import { disposeReferenceObject, objectFromModelFile } from "./feudal3dReferenceModel";

/**
 * Feudal3D「模型预览」浮层：选择/拖入 .step/.stp 文件（Worker 里用 OpenCascade
 * 网格化），或已网格化的 .glb/.gltf/.stl 直接渲染。纯预览不改当前模型。
 */

type OrbitLike = { target: THREE.Vector3; update: () => void; mouseButtons?: { LEFT: number } };

/** 左拖旋转；按住 Shift 上下拖缩放，按住 Ctrl 拖平移。要在控件收到按下之前改鼠标键。 */
function ViewDragModifiers() {
  const gl = useThree((s) => s.gl);
  const controls = useThree((s) => s.controls) as OrbitLike | null;
  useEffect(() => {
    const el = gl.domElement;
    const onDown = (event: PointerEvent) => {
      if (!controls?.mouseButtons || event.button !== 0) return;
      const pan = event.ctrlKey || event.metaKey;
      const zoom = event.shiftKey && !pan;
      controls.mouseButtons.LEFT = pan ? THREE.MOUSE.PAN : zoom ? THREE.MOUSE.DOLLY : THREE.MOUSE.ROTATE;
    };
    el.addEventListener("pointerdown", onDown, true);
    return () => el.removeEventListener("pointerdown", onDown, true);
  }, [gl, controls]);
  return null;
}

/** 载入后把相机对到整个模型包围盒（对齐 MateFaceGlbViewer 的 FaceFocus 口径）。 */
function FitAll({ box }: { box: THREE.Box3 | null }) {
  const camera = useThree((s) => s.camera);
  const controls = useThree((s) => s.controls) as OrbitLike | null;
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => {
    if (!box || !controls) return;
    const center = box.getCenter(new THREE.Vector3());
    const radius = Math.max(box.getBoundingSphere(new THREE.Sphere()).radius, 1e-4);
    const dir = new THREE.Vector3(0.6, 0.5, 1).normalize();
    const fov = THREE.MathUtils.degToRad((camera as THREE.PerspectiveCamera).fov || 38);
    const dist = (radius / Math.sin(fov / 2)) * 1.35;
    camera.position.copy(center).addScaledVector(dir, dist);
    camera.near = Math.max(dist / 1000, 0.01);
    camera.far = dist * 100;
    camera.updateProjectionMatrix();
    camera.lookAt(center);
    controls.target.copy(center);
    controls.update();
    invalidate();
  }, [box, camera, controls, invalidate]);
  return null;
}

const overlayStyle: CSSProperties = {
  position: "fixed",
  inset: 0,
  zIndex: 2600,
  background: "rgba(15, 23, 42, 0.45)",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
};

const cardStyle: CSSProperties = {
  width: "min(1080px, 94vw)",
  height: "min(720px, 88vh)",
  background: "#fff",
  borderRadius: 12,
  boxShadow: "0 18px 50px rgba(15, 23, 42, 0.35)",
  display: "flex",
  flexDirection: "column",
  overflow: "hidden",
};

const headerBtnStyle: CSSProperties = {
  border: "1px solid #cbd5e1",
  background: "#fff",
  borderRadius: 6,
  padding: "5px 10px",
  fontSize: 12,
  cursor: "pointer",
};

const primaryBtnStyle: CSSProperties = {
  ...headerBtnStyle,
  background: "#2563eb",
  borderColor: "#2563eb",
  color: "#fff",
};

/** 预览视图：step 走 occt 网格化，mesh 类（glb/gltf/stl）直接渲染。 */
type PreviewView = {
  root: THREE.Object3D;
  kind: "step" | "mesh";
  fileName: string;
  meshCount: number;
  triCount: number;
  parseMs?: number;
};

export default function Feudal3dStepPreview(props: { onClose: () => void; initialPath?: string; initialFile?: File | null }) {
  const [status, setStatus] = useState<"idle" | "parsing" | "done" | "error">("idle");
  const [view, setView] = useState<PreviewView | null>(null);
  const [error, setError] = useState("");
  const [dragOver, setDragOver] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  // 连续解析时用序号丢弃上一文件的迟到结果
  const parseSeqRef = useRef(0);

  const openFile = async (file: File) => {
    const isStep = /\.(step|stp)$/i.test(file.name);
    const isMesh = /\.(glb|gltf|stl)$/i.test(file.name);
    if (!isStep && !isMesh) {
      setStatus("error");
      setError(`不支持的文件：${file.name}（请选择 .step / .stp / .glb / .gltf / .stl）`);
      return;
    }
    const seq = ++parseSeqRef.current;
    setStatus("parsing");
    setError("");
    try {
      if (isStep) {
        const parsed = await parseStepFile(file);
        if (parseSeqRef.current === seq) {
          setView({
            root: stepResultToGroup(parsed),
            kind: "step",
            fileName: parsed.fileName,
            meshCount: parsed.meshes.length,
            triCount: parsed.meshes.reduce((sum, mesh) => sum + mesh.indices.length / 3, 0),
            parseMs: parsed.parseMs,
          });
          setStatus("done");
        }
      } else {
        const root = await objectFromModelFile(file);
        if (parseSeqRef.current === seq) {
          let meshCount = 0, triCount = 0;
          root.traverse((node) => {
            if (!(node instanceof THREE.Mesh)) return;
            meshCount++;
            const geo = node.geometry;
            triCount += (geo.index ? geo.index.count : geo.getAttribute("position")?.count ?? 0) / 3;
          });
          setView({ root, kind: "mesh", fileName: file.name, meshCount, triCount });
          setStatus("done");
        } else {
          disposeReferenceObject(root);
        }
      }
    } catch (err) {
      if (parseSeqRef.current === seq) {
        setStatus("error");
        setError(err instanceof Error ? err.message : String(err));
      }
    }
  };

  // 首次打开自动加载：APK「打开方式」带进来的 File 优先，其次 ?step=<本机路径> 深链
  const initialFileRef = useRef(props.initialFile ?? null);
  const initialPathRef = useRef(props.initialPath?.trim() ?? "");
  useEffect(() => {
    const initialFile = initialFileRef.current;
    initialFileRef.current = null;
    if (initialFile) {
      void openFile(initialFile);
      return;
    }
    const filePath = initialPathRef.current;
    if (!filePath) return;
    initialPathRef.current = "";
    const fileName = filePath.split(/[\\/]/).pop() || "model.glb";
    void (async () => {
      const seq = ++parseSeqRef.current;
      setStatus("parsing");
      setError("");
      try {
        const res = await fetchChatApi(`/api/chat-artifact?path=${encodeURIComponent(filePath)}`, { cache: "no-store" });
        if (!res.ok) {
          const text = await res.text().catch(() => "");
          throw new Error(`读取文件失败（HTTP ${res.status}）${text ? `：${text.slice(0, 120)}` : ""}`);
        }
        if ((res.headers.get("content-type") ?? "").includes("text/html")) {
          throw new Error("连上的接口回的是网页不是模型文件：确认电脑 feudal3d 接口已开（8794）");
        }
        const blob = await res.blob();
        if (parseSeqRef.current !== seq) return;
        await openFile(new File([blob], fileName));
      } catch (err) {
        if (parseSeqRef.current === seq) {
          setStatus("error");
          setError(err instanceof Error ? err.message : String(err));
        }
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const group = view?.root ?? null;
  useEffect(() => () => {
    if (!view) return;
    if (view.kind === "step") disposeStepGroup(view.root as THREE.Group);
    else disposeReferenceObject(view.root);
  }, [view]);

  const box = useMemo(() => {
    if (!group) return null;
    group.updateMatrixWorld(true);
    return new THREE.Box3().setFromObject(group);
  }, [group]);

  useEffect(() => registerFeudal3dGamepadMenu("step", [
    { id: "pick", label: "选择模型文件", group: "面板", run: () => fileInputRef.current?.click() },
    { id: "close", label: "关闭", group: "面板", run: props.onClose },
  ], { overlay: true }), [props.onClose]);

  return (
    <div
      style={overlayStyle}
      onClick={props.onClose}
      onDragOver={(e) => {
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragOver(false);
        const file = e.dataTransfer.files?.[0];
        if (file) void openFile(file);
      }}
    >
      <div style={{ ...cardStyle, outline: dragOver ? "2px dashed #2563eb" : undefined }} onClick={(e) => e.stopPropagation()}>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 8,
            padding: "10px 14px",
            borderBottom: "1px solid #e2e8f0",
            flexWrap: "wrap",
          }}
        >
          <strong style={{ fontSize: 14 }}>模型预览</strong>
          <input
            ref={fileInputRef}
            type="file"
            accept=".step,.stp,.glb,.gltf,.stl"
            style={{ display: "none" }}
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void openFile(file);
              e.target.value = "";
            }}
          />
          <button type="button" style={primaryBtnStyle} onClick={() => fileInputRef.current?.click()}>
            选择模型文件
          </button>
          <span style={{ fontSize: 12, color: "#64748b" }}>
            {status === "parsing"
              ? "正在解析（首次需加载几何内核，大装配体可能要等一会儿）…"
              : status === "done" && view
                ? `${view.fileName} · ${view.meshCount} 个实体 · ${Math.round(view.triCount).toLocaleString()} 三角形${view.parseMs != null ? ` · 网格化 ${view.parseMs} ms` : ""}`
                : "支持 .step / .stp / .glb / .gltf / .stl，可直接拖到本窗口"}
          </span>
          <span style={{ flex: 1 }} />
          <button type="button" style={headerBtnStyle} onClick={props.onClose}>
            关闭
          </button>
        </div>
        {error ? (
          <div style={{ padding: "8px 14px", color: "#b91c1c", fontSize: 12, borderBottom: "1px solid #fee2e2" }}>{error}</div>
        ) : null}
        <div style={{ flex: 1, minHeight: 0, background: "#f8fafc" }}>
          {group ? (
            <Canvas dpr={[1, 2]} gl={{ antialias: true }} camera={{ position: [300, 220, 420], fov: 38, near: 1, far: 100000 }}>
              <color attach="background" args={["#f8fafc"]} />
              <hemisphereLight intensity={1.4} groundColor="#cbd5e1" />
              <directionalLight position={[300, 420, 500]} intensity={2.2} />
              <primitive object={group} />
              <FitAll box={box} />
              <OrbitControls
                makeDefault
                enableDamping
                mouseButtons={{ LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.PAN, RIGHT: THREE.MOUSE.PAN }}
              />
              <ViewDragModifiers />
            </Canvas>
          ) : (
            <div
              style={{
                height: "100%",
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                justifyContent: "center",
                gap: 8,
                color: "#94a3b8",
                fontSize: 13,
              }}
            >
              <div style={{ fontSize: 40 }}>📐</div>
              <div>{status === "parsing" ? "解析中…" : "选择或拖入 .step / .stp / .glb / .stl 文件开始预览"}</div>
            </div>
          )}
        </div>
        <div style={{ padding: "6px 14px", borderTop: "1px solid #e2e8f0", fontSize: 11, color: "#94a3b8" }}>
          左拖旋转 · Shift 上下拖缩放 · Ctrl 拖平移 · 滚轮缩放；毫米单位，仅网格预览，不影响当前 Feudal3D 模型
        </div>
      </div>
    </div>
  );
}
