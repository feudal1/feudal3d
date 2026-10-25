import { getChatProxyDefaultOrigin } from "./chatProxyUrl";

/** 服务端当前打开的装配和其中的零件。工作助手与独立 Feudal3D 读同一份。 */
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

export async function loadFeudal3dOpenSession(): Promise<Feudal3dOpenSession | null> {
  const res = await fetch(feudal3dOpenApiUrl(), { cache: "no-store", signal: AbortSignal.timeout(8000) });
  if (!res.ok) return null;
  const data = (await res.json()) as { session?: Feudal3dOpenSession };
  return data.session ?? null;
}

export async function saveFeudal3dOpenSession(
  body: Pick<Feudal3dOpenSession, "kind" | "name" | "path" | "activePartId" | "parts">,
): Promise<Feudal3dOpenSession> {
  const res = await fetch(feudal3dOpenApiUrl(), {
    method: "PUT",
    headers: { "Content-Type": "application/json; charset=utf-8" },
    body: JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as { session?: Feudal3dOpenSession; message?: string };
  if (!res.ok || !data.session) throw new Error(data.message || `记录打开的零件失败 HTTP ${res.status}`);
  return data.session;
}
