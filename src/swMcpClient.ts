import { getElectronApi } from "./electronApi";
import { getChatProxyOrigin } from "./chatProxyUrl";

export type SwBridgeRequestOptions = { userInitiated?: boolean };

/** 浏览器/App 里把 SolidWorks 命令发到「接口电脑」的本机插件（8789，经 8794 的 /api/sw-command-bridge 透传）。 */
export async function swBridgeRequest(
  body: Record<string, unknown>,
  _options?: SwBridgeRequestOptions,
): Promise<{ success?: boolean; message?: string; data?: unknown }> {
  void _options;
  const ipc = getElectronApi()?.swCommandBridge;
  if (ipc) return ipc(body);
  const res = await fetch(`${getChatProxyOrigin()}/api/sw-command-bridge`, {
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
