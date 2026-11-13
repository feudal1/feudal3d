import { fetchChatApi, getChatProxyDefaultOrigin, nativeProbeTimeout } from "./chatProxyUrl";
import { knownDocRev, rememberDocRev } from "./docCasClient";
import { notifyDocChanged } from "./docBus";
import type { SheetFlangeSpec } from "./feudal3dSheet";
import type { SheetHistoryFeature } from './feudal3dSheetFeatures';

/** 上次打开的 Feudal3D 模型（钣金轮廓 + 法兰树），落盘 C:\my_data\feudal3d_last.json */
export type Feudal3dDocument = {
  v: 1;
  savedAt: number;
  workspace: "solid" | "sheet";
  /** 当前零件名（装配页反向建模带过来，供「复制零件名」用，可缺省） */
  partName?: string;
  thickness: number;
  kFactor: number;
  bendAngle: number;
  flangeLength: number;
  innerRadius: number;
  sheetFlat: boolean;
  dir: 1 | -1;
  sheet: null | {
    history?: SheetHistoryFeature[];
    holes?: number[][][];
    contour: number[][];
    plane: { origin: number[]; x: number[]; y: number[]; n: number[] };
    dir: 1 | -1;
    thickness: number;
    kFactor: number;
    flanges: SheetFlangeSpec[];
  };
  /** solid 工作区特征树（box/extrude/fillet 按序重放）；钣金工作区不带 */
  solid?: Feudal3dSolidDoc | null;
};

// ===== solid 工作区序列化（自动缓存恢复用）：特征参数按序重放即可还原模型 =====

export type Feudal3dSolidPrismDoc = {
  origin: [number, number, number];
  xAxis: [number, number, number];
  yAxis: [number, number, number];
  zAxis: [number, number, number];
  depth: number;
};

export type Feudal3dSolidSketchPlaneDoc = {
  origin: [number, number, number];
  xAxis: [number, number, number];
  yAxis: [number, number, number];
  normal: [number, number, number];
};

export type Feudal3dSolidFilletDoc = { cornerIndex: number; radius: number };

/** 草图面（宿主名 + 平面基向量 + 所在面包围盒） */
export type Feudal3dSolidSketchOnDoc = {
  hostName: string;
  plane: Feudal3dSolidSketchPlaneDoc;
  faceBBox: { min: [number, number, number]; max: [number, number, number] };
};

/** 与引擎 SketchPrim 同构的纯 JSON 图元 */
export type Feudal3dSolidSketchPrimDoc =
  | { kind: "rect"; cx: number; cy: number; w: number; h: number }
  | { kind: "circle"; cx: number; cy: number; r: number }
  | { kind: "tube"; cx: number; cy: number; w: number; h: number; wall: number }
  | { kind: "hex"; cx: number; cy: number; r: number }
  | { kind: "sprocket"; cx: number; cy: number; r: number; teeth: number; chamfer: number };

export type Feudal3dSolidFeatureDoc =
  | {
      type: "box";
      id: number;
      name: string;
      size: [number, number, number];
      prism: Feudal3dSolidPrismDoc;
      contourBase: [number, number][];
      fillets: Feudal3dSolidFilletDoc[];
    }
  | {
      type: "extrude";
      id: number;
      name: string;
      depth: number;
      dir: 1 | -1;
      prism: Feudal3dSolidPrismDoc;
      contourBase: [number, number][];
      contourInner: [number, number][] | null;
      sketchLoops: [number, number][][] | null;
      wall?: number;
      sketchOn: {
        hostName: string;
        plane: Feudal3dSolidSketchPlaneDoc;
        faceBBox: { min: [number, number, number]; max: [number, number, number] };
      } | null;
      sketchPrim: Feudal3dSolidSketchPrimDoc | null;
      sketchPolygon: [number, number][] | null;
      fillets: Feudal3dSolidFilletDoc[];
    }
  | {
      type: "fillet";
      id: number;
      name: string;
      hostId: number;
      cornerIndex: number;
      radius: number;
    }
  | {
      /** 拖拽保留草图向下拉的布尔切除（宿主实体几何被差集替换，按序重放） */
      type: "cutExtrude";
      id: number;
      name: string;
      hostId: number;
      depth: number;
      prism: Feudal3dSolidPrismDoc;
      sketchLoops: [number, number][][];
      sketchOn: Feudal3dSolidSketchOnDoc | null;
    };

export type Feudal3dSolidDoc = {
  extrudeCount: number;
  features: Feudal3dSolidFeatureDoc[];
};

export const FEUDAL3D_LAST_LS_KEY = "feudal3d-last-document";

// ===== 模型文档分档：?doc=<key> 决定这个窗口读写哪份；空 = 共享的 feudal3d_last.json =====
// 多窗口画图各用各的 key 互不覆盖；窗口菜单里点别人的文档 = 打开同一份（改动互相同步）。

const DOC_KEY_RE = /^[A-Za-z0-9_-]{1,80}$/;

let docKeyCurrent = (() => {
  try {
    const raw = (new URL(window.location.href).searchParams.get("doc") ?? "").trim();
    return DOC_KEY_RE.test(raw) ? raw : "";
  } catch {
    return "";
  }
})();

/** 本窗口的模型文档 key；空 = 共享默认档（兼容旧单窗口/外部工具） */
export function feudal3dDocKey(): string {
  return docKeyCurrent;
}

/** 服务端文件名、修订号、文档广播共用的文档 id */
export function feudal3dDocId(): string {
  return docKeyCurrent ? `feudal3d_doc_${docKeyCurrent}` : "feudal3d_last";
}

/** 打开记录里模型文档的「路径」：窗口菜单凭它认同一文档/跳过去 */
export function feudal3dDocSessionPath(): string {
  return docKeyCurrent ? `feudal3d:doc/${docKeyCurrent}` : "feudal3d:last";
}

/** 打开记录路径 → 文档 key；feudal3d:last 返回 ""（共享档），非模型文档路径返回 null */
export function feudal3dDocKeyFromSessionPath(path: string): string | null {
  const p = String(path ?? "").trim();
  if (p === "feudal3d:last") return "";
  const m = /^feudal3d:doc\/([A-Za-z0-9_-]{1,80})$/.exec(p);
  return m ? m[1] : null;
}

/** 切到另一份模型文档（窗口菜单「开别人的文档」用），地址栏 ?doc= 同步更新 */
export function setFeudal3dDocKey(key: string): void {
  docKeyCurrent = DOC_KEY_RE.test(key) ? key : "";
  try {
    const url = new URL(window.location.href);
    if (docKeyCurrent) url.searchParams.set("doc", docKeyCurrent);
    else url.searchParams.delete("doc");
    history.replaceState(history.state, "", url);
  } catch {
    /* 无地址栏环境 */
  }
}

/** /api/feudal3d-document 带上本窗口的 doc 参数 */
export function feudal3dDocumentApiPath(): string {
  return `/api/feudal3d-document${docKeyCurrent ? `?doc=${encodeURIComponent(docKeyCurrent)}` : ""}`;
}

function docLsKey(): string {
  return docKeyCurrent ? `${FEUDAL3D_LAST_LS_KEY}::${docKeyCurrent}` : FEUDAL3D_LAST_LS_KEY;
}

export const FEUDAL3D_DEMO_DOCUMENT: Feudal3dDocument = {
  v: 1,
  savedAt: 0,
  workspace: "sheet",
  thickness: 2,
  kFactor: 0.5,
  bendAngle: 90,
  flangeLength: 30,
  innerRadius: 2,
  sheetFlat: false,
  dir: 1,
  sheet: {
    contour: [
      [-40, -25],
      [40, -25],
      [40, 25],
      [-40, 25],
    ],
    plane: { origin: [0, 0, 0], x: [1, 0, 0], y: [0, 0, -1], n: [0, 1, 0] },
    dir: 1,
    thickness: 2,
    kFactor: 0.5,
    flanges: [
      { id: 2, name: "边线法兰1", parentId: 0, edgeIndex: 1, length: 30, angleDeg: 90, radius: 2 },
    ],
  },
};

export function isFeudal3dDocument(raw: unknown): raw is Feudal3dDocument {
  if (!raw || typeof raw !== "object") return false;
  const d = raw as Feudal3dDocument;
  return d.v === 1 && (d.workspace === "sheet" || d.workspace === "solid");
}

/** ZCode 等外部工具「打开装配项目」接口：POST 快照进来，GET 由 Feudal3D 页轮询弹出 */
export function feudal3dAssemblyOpenApiUrl(): string {
  return `${getChatProxyDefaultOrigin()}/api/feudal3d-assembly-open`;
}

export async function loadLastFeudal3dDocument(): Promise<{ doc: Feudal3dDocument; fromServer: boolean } | null> {
  try {
    const res = await fetchChatApi(feudal3dDocumentApiPath(), nativeProbeTimeout(4000));
    const data = (await res.json()) as { document?: unknown; rev?: number };
    if (isFeudal3dDocument(data.document)) {
      rememberDocRev(feudal3dDocId(), data.rev ?? (data.document as { rev?: number }).rev);
      return { doc: data.document, fromServer: true };
    }
  } catch {
    /* 离线时退回 localStorage */
  }
  try {
    const raw = window.localStorage.getItem(docLsKey());
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    // localStorage 可能是旧快照：只用于显示，调用方不得回存服务器（否则会覆盖服务端新文档）
    return isFeudal3dDocument(parsed) ? { doc: parsed, fromServer: false } : null;
  } catch {
    return null;
  }
}

export async function saveLastFeudal3dDocument(
  doc: Feudal3dDocument,
): Promise<{ stale: boolean; doc?: Feudal3dDocument }> {
  const payload: Feudal3dDocument = { ...doc, v: 1, savedAt: Date.now() };
  try {
    window.localStorage.setItem(docLsKey(), JSON.stringify(payload));
  } catch {
    /* quota */
  }
  try {
    const baseRev = knownDocRev(feudal3dDocId());
    const res = await fetchChatApi(feudal3dDocumentApiPath(), {
      method: "PUT",
      headers: { "Content-Type": "application/json; charset=utf-8" },
      body: JSON.stringify(baseRev === undefined ? { document: payload } : { document: payload, baseRev }),
      ...nativeProbeTimeout(4000),
    });
    const data = (await res.json().catch(() => ({}))) as {
      rev?: number;
      reason?: string;
      document?: unknown;
      current?: unknown;
    };
    if (res.status === 409 && data.reason === "stale") {
      rememberDocRev(feudal3dDocId(), data.rev);
      const server = isFeudal3dDocument(data.document)
        ? data.document
        : isFeudal3dDocument(data.current)
          ? data.current
          : undefined;
      if (server) {
        try {
          window.localStorage.setItem(docLsKey(), JSON.stringify(server));
        } catch {
          /* quota */
        }
      }
      return { stale: true, doc: server };
    }
    if (res.ok) {
      rememberDocRev(feudal3dDocId(), data.rev);
      notifyDocChanged(feudal3dDocId());
    }
  } catch {
    /* 本机文件写失败时仍有 localStorage */
  }
  return { stale: false };
}
