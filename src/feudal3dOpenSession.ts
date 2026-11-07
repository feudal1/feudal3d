import { fetchChatApi, getChatProxyDefaultOrigin, nativeProbeTimeout } from "./chatProxyUrl";

/** 一个窗口当前打开的装配和其中的零件。各窗口各记各的，列表用来切到别人的项目。 */
export type Feudal3dOpenPart = { id: string; name: string; partKey: string };

export type Feudal3dOpenSession = {
  rev: number;
  openedAt: number;
  kind: "assembly" | "part" | "empty";
  name: string;
  path: string;
  activePartId: string;
  parts: Feudal3dOpenPart[];
  /** 项目文件修改时间。只用于判断模型有没有变，不写入打开记录。 */
  sourceMtime?: number;
};

export type Feudal3dLiveWindow = Feudal3dOpenSession & {
  instance: string;
  seenAt: number;
  focused: boolean;
};

export type Feudal3dOpenPending = {
  requestId: string;
  path: string;
  activePartId: string;
  at: number;
};

export type Feudal3dOpenIndex = {
  session: Feudal3dOpenSession;
  windows: Feudal3dLiveWindow[];
  pending: Feudal3dOpenPending | null;
  claimed?: boolean;
  claimedPath?: string;
  claimedActivePartId?: string;
};

export function feudal3dWindowLabel(row: { name?: string; path?: string }): string {
  const named = String(row.name ?? "").trim();
  if (named) return named;
  const base = String(row.path ?? "").split(/[\\/]/).pop() || "";
  return base.replace(/\.f3d\.json$/i, "") || "未命名项目";
}

/** 「更多 → 窗口」里的一行：当前 / 同一文档、装配或模型、文档名 */
export function feudal3dWindowMenuLabel(
  row: { instance?: string; kind?: string; name?: string; path?: string },
  selfInstance: string,
  sameDoc = false,
): string {
  const bits: string[] = [];
  if (row.instance === selfInstance) bits.push("当前");
  else if (sameDoc) bits.push("同一文档");
  bits.push(row.kind === "part" ? "模型" : "装配");
  bits.push(feudal3dWindowLabel(row));
  return bits.join(" · ");
}

type AssemblyLike = {
  components?: Array<{ id?: string; name?: string; path?: string; assembly?: boolean }>;
};

export function partsFromAssembly(snapshot: AssemblyLike): Feudal3dOpenPart[] {
  const parts: Feudal3dOpenPart[] = [];
  for (const row of snapshot.components ?? []) {
    if (!row || row.assembly) continue;
    const id = String(row.id ?? "").trim();
    const name = String(row.name ?? "").trim();
    if (!id || !name) continue;
    const raw = String(row.path ?? "");
    const partKey = raw.startsWith("feudal3d:") ? raw.slice("feudal3d:".length) : raw;
    parts.push({ id, name, partKey });
  }
  return parts;
}

export function openSessionProjectSig(session: { path: string; parts: Feudal3dOpenPart[]; sourceMtime?: number }): string {
  return `${session.path}\n${session.sourceMtime ?? 0}\n${session.parts.map((part) => part.id).join(",")}`;
}

export function feudal3dOpenApiUrl(): string {
  return `${getChatProxyDefaultOrigin()}/api/feudal3d-open`;
}

const emptyOpenSession = (): Feudal3dOpenSession => ({
  rev: 0,
  openedAt: 0,
  kind: "empty",
  name: "",
  path: "",
  activePartId: "",
  parts: [],
});

function parseOpenIndex(data: {
  session?: Feudal3dOpenSession;
  windows?: Feudal3dLiveWindow[];
  pending?: Feudal3dOpenPending | null;
  claimed?: boolean;
  claimedPath?: string;
  claimedActivePartId?: string;
}): Feudal3dOpenIndex {
  return {
    session: data.session ?? emptyOpenSession(),
    windows: Array.isArray(data.windows) ? data.windows : [],
    pending: data.pending?.requestId && data.pending.path ? data.pending : null,
    claimed: data.claimed,
    claimedPath: data.claimedPath,
    claimedActivePartId: data.claimedActivePartId,
  };
}

async function putOpen(body: Record<string, unknown>): Promise<Feudal3dOpenIndex & { message?: string; ok: boolean }> {
  // App 里加短超时：电脑没开时心跳/开记录不能把打开项目流程卡住
  const res = await fetchChatApi("/api/feudal3d-open", {
    method: "PUT",
    headers: { "Content-Type": "application/json; charset=utf-8" },
    body: JSON.stringify(body),
    ...nativeProbeTimeout(4000),
  });
  const data = (await res.json().catch(() => ({}))) as {
    session?: Feudal3dOpenSession;
    windows?: Feudal3dLiveWindow[];
    pending?: Feudal3dOpenPending | null;
    claimed?: boolean;
    claimedPath?: string;
    claimedActivePartId?: string;
    message?: string;
  };
  return { ...parseOpenIndex(data), message: data.message, ok: res.ok };
}

export async function loadFeudal3dOpenSession(): Promise<Feudal3dOpenSession | null> {
  const res = await fetchChatApi("/api/feudal3d-open", { cache: "no-store", ...nativeProbeTimeout(8000) });
  if (!res.ok) return null;
  const data = (await res.json()) as { session?: Feudal3dOpenSession };
  return data.session?.path ? data.session : null;
}

/** 报活，并取回各窗口的项目。不会改掉本窗口已经记下的项目。 */
export async function touchFeudal3dOpenWindow(instance: string, focused: boolean): Promise<Feudal3dOpenIndex> {
  const data = await putOpen({ instance, touch: true, focused });
  if (!data.ok) throw new Error(data.message || "读取打开的窗口失败");
  return data;
}

/** 外部工具推来的项目只让当前看着的窗口领走。 */
export async function claimFeudal3dOpenPending(instance: string, requestId: string): Promise<Feudal3dOpenIndex> {
  const data = await putOpen({ instance, claimPending: requestId, focused: true });
  if (!data.ok) throw new Error(data.message || "领取打开请求失败");
  return data;
}

export function leaveFeudal3dOpenWindow(instance: string): void {
  try {
    void fetchChatApi("/api/feudal3d-open", {
      method: "PUT",
      headers: { "Content-Type": "application/json; charset=utf-8" },
      body: JSON.stringify({ instance, leave: true }),
      keepalive: true,
      ...nativeProbeTimeout(4000),
    });
  } catch {
    /* 页关了就不必再报 */
  }
}

export async function saveFeudal3dOpenSession(
  body: Pick<Feudal3dOpenSession, "kind" | "name" | "path" | "activePartId" | "parts"> & { instance: string },
): Promise<Feudal3dOpenSession> {
  const data = await putOpen({ ...body, focused: typeof document !== "undefined" && document.hasFocus() });
  if (!data.ok || !data.session) throw new Error(data.message || "记录打开的零件失败");
  return data.session;
}
