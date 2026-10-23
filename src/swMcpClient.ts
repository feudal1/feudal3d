import { getElectronApi } from "./electronApi";

export type SwBridgeRequestOptions = { userInitiated?: boolean };

/** 浏览器里把 SolidWorks 命令发到本机插件（8789，经 Vite 的 /api/sw-command-bridge）。 */
export async function swBridgeRequest(
  body: Record<string, unknown>,
  _options?: SwBridgeRequestOptions,
): Promise<{ success?: boolean; message?: string; data?: unknown }> {
  void _options;
  const ipc = getElectronApi()?.swCommandBridge;
  if (ipc) return ipc(body);
  const res = await fetch("/api/sw-command-bridge", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      ...body,
      suppressUserDialogs: body.allowSolidWorksDialogs === true ? false : true,
    }),
  });
  const data = (await res.json()) as { success?: boolean; message?: string; data?: unknown; error?: string };
  if (!res.ok) {
    throw new Error(data.message || data.error || `HTTP ${res.status}`);
  }
  return data;
}
