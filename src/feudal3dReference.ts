import { getChatProxyDefaultOrigin } from "./chatProxyUrl";
import { readAppCache, removeAppCache, writeAppCache } from "./appLocalCache";

/** Harness 经 /api/feudal3d-reference 推来的临摹图。页面只显示，不负责找图。 */
export const FEUDAL3D_REFERENCE_EVENT = "feudal3d-reference";
export const FEUDAL3D_REFERENCE_MODEL_EVENT = "feudal3d-reference-model";
/** 装配页「更多」菜单的「参考窗口」走这个事件，和手柄三杠是同一个开关。 */
export const FEUDAL3D_REFERENCE_OPEN_EVENT = "feudal3d-reference-open";

/** 参考窗现状：HarnessReference 汇报，装配页「更多」菜单订阅，决定菜单项可不可用、显示开还是关。 */
export type Feudal3dReferenceState = { available: boolean; open: boolean };
let referenceState: Feudal3dReferenceState = { available: false, open: false };
const referenceStateListeners = new Set<() => void>();
export function feudal3dReferenceState(): Feudal3dReferenceState {
  return referenceState;
}
export function reportFeudal3dReferenceState(next: Feudal3dReferenceState): void {
  if (next.available === referenceState.available && next.open === referenceState.open) return;
  referenceState = next;
  for (const listener of referenceStateListeners) listener();
}
export function onFeudal3dReferenceState(listener: () => void): () => void {
  referenceStateListeners.add(listener);
  return () => { referenceStateListeners.delete(listener); };
}

/** 事件明细：url = 现场下载；bytes = 恢复缓存直接给字节；restore = 启动恢复，别自动弹大窗；reveal = 新推送，重新展开已收起的缩略卡；cleared = 存档被清，丢掉本地模型。 */
export type Feudal3dReferenceModelDetail = {
  name?: string;
  url?: string;
  bytes?: ArrayBuffer;
  restore?: boolean;
  reveal?: boolean;
  cleared?: boolean;
};

/** 拉已有参考：默认是启动恢复。reveal 表示顾问刚推了一份新的，要重新展开缩略卡。 */
export type ReferencePullOptions = {
  reveal?: boolean;
};

/** 本地兜底档单独占键：大件会挤爆 5MB 配额，UI 状态写失败要拿它开刀腾地。 */
export const MODEL_CACHE_KEY = "feudal3d-reference-model-cache-v1";
const MEASURES_CACHE_KEY = "feudal3d-reference-measures-cache-v1";
/** localStorage 总配额约 5MB，单条模型缓存最多占这么多（≈2.4MB 二进制），再大只走服务端。 */
const MODEL_CACHE_MAX_CHARS = 3_500_000;

/** 参考模型上保存的测量（可序列化形态）。dia 用 meshIndex+faceId 记面，pair 另存两端的面引用（引线吸附用）。 */
export type StoredReferenceMeasure =
  | { kind: "dia"; meshIndex: number; faceId: number; text: string; anchor: number[] }
  | {
      kind: "pair";
      text: string;
      anchor: number[];
      line: [number[], number[]] | null;
      faceRefs?: { meshIndex: number; faceId: number }[];
    };

/** 测量值存档：跟参考模型一样先推服务端（随模型存档，导入新模型自动作废），不行再退本地。 */
export async function saveReferenceModelMeasures(modelName: string, measures: StoredReferenceMeasure[]): Promise<void> {
  try {
    const origin = getChatProxyDefaultOrigin();
    const res = await fetch(`${origin}/api/feudal3d-reference/model/measures`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ measures }),
    });
    if (res.ok) {
      await removeAppCache(MEASURES_CACHE_KEY).catch(() => undefined);
      return;
    }
  } catch {
    /* 没有服务端时走本地 */
  }
  try {
    await writeAppCache(MEASURES_CACHE_KEY, JSON.stringify({ modelName, measures, updatedAt: Date.now() }));
  } catch {
    /* 本地配额不够就只能靠内存 */
  }
}

/** 恢复测量值：服务端有就拉（服务端只存当前模型的一份），没有再按模型名对本地缓存。 */
export async function loadReferenceModelMeasures(modelName: string): Promise<StoredReferenceMeasure[] | null> {
  try {
    const origin = getChatProxyDefaultOrigin();
    const res = await fetch(`${origin}/api/feudal3d-reference/model/measures`, { signal: AbortSignal.timeout(8000) });
    if (res.ok) {
      const data = (await res.json()) as { empty?: boolean; measures?: StoredReferenceMeasure[] };
      if (Array.isArray(data.measures)) return data.measures;
    }
  } catch {
    /* 服务端不可用时看本地 */
  }
  try {
    const raw = await readAppCache(MEASURES_CACHE_KEY);
    if (!raw) return null;
    const saved = JSON.parse(raw) as { modelName?: string; measures?: StoredReferenceMeasure[] };
    if (saved?.modelName !== modelName || !Array.isArray(saved.measures)) return null;
    return saved.measures;
  } catch {
    return null;
  }
}

function bytesToBase64(bytes: Uint8Array): string {
  let bin = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

function base64ToBytes(text: string): Uint8Array {
  const bin = atob(text);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/**
 * 导入的参考模型存档：优先推给 chat-proxy 落盘（/api/feudal3d-reference/model，多端共享），
 * 没有服务端（纯网页预览）时退本地 appCache。两条路都失败就只留在内存。
 */
export async function saveReferenceModelCache(name: string, bytes: ArrayBuffer): Promise<void> {
  try {
    const origin = getChatProxyDefaultOrigin();
    const res = await fetch(`${origin}/api/feudal3d-reference/model?name=${encodeURIComponent(name)}`, {
      method: "PUT",
      headers: { "Content-Type": "application/octet-stream" },
      body: bytes,
    });
    if (res.ok) {
      await removeAppCache(MODEL_CACHE_KEY).catch(() => undefined);
      return;
    }
  } catch {
    /* 走本地兜底 */
  }
  const data = bytesToBase64(new Uint8Array(bytes));
  if (data.length > MODEL_CACHE_MAX_CHARS) return;
  try {
    await writeAppCache(MODEL_CACHE_KEY, JSON.stringify({ name, data, updatedAt: Date.now() }));
  } catch {
    /* 超出本地存储配额就只能靠内存 */
  }
}

export type Feudal3dReference = {
  id: string;
  title: string;
  note: string;
  sourceUrl: string;
  imageUrl: string;
  updatedAt: number;
};

export type Feudal3dReferenceEventDetail = {
  reference: Feudal3dReference | null;
  /** 启动恢复：不要展开用户已收起的缩略卡，也不要关掉用户留着的大窗 */
  restore?: boolean;
  /** 顾问新推送：重新展开已收起的缩略卡 */
  reveal?: boolean;
};

export function publishFeudal3dReference(
  reference: Feudal3dReference | null,
  opts?: { restore?: boolean; reveal?: boolean },
): void {
  const detail: Feudal3dReferenceEventDetail = {
    reference,
    restore: opts?.restore,
    reveal: opts?.reveal,
  };
  window.dispatchEvent(new CustomEvent(FEUDAL3D_REFERENCE_EVENT, { detail }));
}

function modelDetail(name: string, payload: { url?: string; bytes?: ArrayBuffer }, opts?: ReferencePullOptions): Feudal3dReferenceModelDetail {
  return {
    name,
    url: payload.url,
    bytes: payload.bytes,
    restore: true,
    reveal: opts?.reveal === true,
  };
}

/** 「清除」参考模型：删服务端存档 + 本地 appCache，删完刷新不会再被恢复回来。 */
export async function clearFeudal3dReferenceModelCache(): Promise<void> {
  try {
    const origin = getChatProxyDefaultOrigin();
    await fetch(`${origin}/api/feudal3d-reference/model`, {
      method: "DELETE",
      signal: AbortSignal.timeout(8000),
    });
  } catch {
    /* 服务端不可用时本地照清，身份靠 DISMISS 记忆 */
  }
  await removeAppCache(MODEL_CACHE_KEY).catch(() => undefined);
  await removeAppCache(MEASURES_CACHE_KEY).catch(() => undefined);
}

/** 启动恢复：服务端有存档就拉，没有（或连不上）再看本地 appCache；restore 标记避免自动弹大窗。 */
export async function pullFeudal3dReferenceModel(opts?: ReferencePullOptions): Promise<void> {
  const origin = getChatProxyDefaultOrigin();
  try {
    const res = await fetch(`${origin}/api/feudal3d-reference/model`, { signal: AbortSignal.timeout(8000) });
    if (res.ok) {
      const data = (await res.json()) as { empty?: boolean; name?: string; url?: string };
      if (!data.empty && data.name && data.url) {
        // 服务端有档时本地兜底档是冗余大件（能吃掉整个 5MB 配额），顺手清掉
        await removeAppCache(MODEL_CACHE_KEY).catch(() => undefined);
        const url = data.url.startsWith("http") ? data.url : `${origin}${data.url}`;
        window.dispatchEvent(new CustomEvent(FEUDAL3D_REFERENCE_MODEL_EVENT, {
          detail: modelDetail(data.name, { url }, opts),
        }));
        return;
      }
      if (data.empty) {
        // 服务端明确空了：本地缓存是旧档，一并清掉；reveal 拉取时同步清掉各窗口已展示的模型
        await removeAppCache(MODEL_CACHE_KEY).catch(() => undefined);
        if (opts?.reveal) {
          window.dispatchEvent(new CustomEvent(FEUDAL3D_REFERENCE_MODEL_EVENT, {
            detail: { cleared: true } satisfies Feudal3dReferenceModelDetail,
          }));
        }
        return;
      }
    }
  } catch {
    /* 服务端不可用时看本地缓存 */
  }
  try {
    const raw = await readAppCache(MODEL_CACHE_KEY);
    if (!raw) return;
    const saved = JSON.parse(raw) as { name?: string; data?: string };
    if (!saved?.name || !saved?.data) return;
    const bytes = base64ToBytes(saved.data);
    window.dispatchEvent(new CustomEvent(FEUDAL3D_REFERENCE_MODEL_EVENT, {
      detail: modelDetail(saved.name, { bytes: bytes.buffer as ArrayBuffer }, opts),
    }));
  } catch {
    /* 本地缓存损坏就当没有 */
  }
}

export async function pullFeudal3dReference(opts?: ReferencePullOptions): Promise<void> {
  const origin = getChatProxyDefaultOrigin();
  const res = await fetch(`${origin}/api/feudal3d-reference`, { signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`参考图接口 HTTP ${res.status}`);
  const data = (await res.json()) as {
    empty?: boolean;
    id?: string;
    title?: string;
    note?: string;
    sourceUrl?: string;
    imageUrl?: string;
    updatedAt?: number;
  };
  const reveal = opts?.reveal === true;
  if (data.empty || !data.id || !data.imageUrl) {
    publishFeudal3dReference(null, { restore: !reveal });
    return;
  }
  const imageUrl = data.imageUrl.startsWith("http") ? data.imageUrl : `${origin}${data.imageUrl}`;
  publishFeudal3dReference({
    id: data.id,
    title: data.title || "",
    note: data.note || "",
    sourceUrl: data.sourceUrl || "",
    imageUrl,
    updatedAt: data.updatedAt || 0,
  }, { restore: !reveal, reveal });
}
