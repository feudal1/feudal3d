import { capturePageScreenshot, requestFeudal3dView } from "./agentPageApi";
import { getChatProxyDefaultOrigin } from "./chatProxyUrl";
import { feudal3dDocumentApiPath } from "./feudal3dDocument";
import { pullFeudal3dReference, pullFeudal3dReferenceModel } from "./feudal3dReference";
import { getInstanceId } from "./instanceScope";

/** 仅在 Agent GET /api/feudal3d-view 或下发 command 时动作，不轮询实况 */
/** 截图回传时附带 UI/存储实况，远程诊断「关了又弹」这类持久化问题 */
function collectUiDebug(): Record<string, unknown> {
  const keys = [
    "feudal3d.reference.viewOpen",
    "feudal3d.reference.viewMode",
    "feudal3d.reference.dismissed",
    "feudal3d.reference.model",
    "feudal3d.modelRef.panelOpen",
  ];
  const storage: Record<string, string | null> = {};
  for (const k of keys) {
    try {
      storage[k] = localStorage.getItem(k);
    } catch {
      storage[k] = "<read-fail>";
    }
  }
  let writeOk = true;
  try {
    localStorage.setItem("__feudal3d_probe", "1");
    localStorage.removeItem("__feudal3d_probe");
  } catch {
    writeOk = false;
  }
  let storageBytes = 0;
  const topKeys: Array<{ key: string; bytes: number }> = [];
  try {
    storageBytes = JSON.stringify(localStorage).length;
    for (let i = 0; i < localStorage.length; i += 1) {
      const k = localStorage.key(i);
      if (!k) continue;
      topKeys.push({ key: k, bytes: (localStorage.getItem(k) || "").length });
    }
    topKeys.sort((a, b) => b.bytes - a.bytes);
    topKeys.length = Math.min(topKeys.length, 10);
  } catch {
    /* ignore */
  }
  return {
    topKeys,
    win: new URLSearchParams(window.location.search).get("win"),
    href: window.location.href,
    storage,
    storageBytes,
    storageWriteOk: writeOk,
  };
}

export function startFeudal3dViewSync(): () => void {
  let cancelled = false;
  const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

  const loop = async () => {
    // 截图请求/命令按 win 路由：报上自己的窗口 id，只接点给自己的活
    const win = encodeURIComponent(getInstanceId());
    try {
      await pullFeudal3dReference();
      await pullFeudal3dReferenceModel();
    } catch (error) {
      console.warn("[Feudal3D 参考图]", error);
    }
    while (!cancelled) {
      try {
        const origin = getChatProxyDefaultOrigin();
        const wait = await fetch(`${origin}/api/feudal3d-view/wait-capture?win=${win}`, { signal: AbortSignal.timeout(35000) });
        if (!wait.ok) throw new Error(`截图请求失败 HTTP ${wait.status}`);
        const waitJson = (await wait.json()) as { needCapture?: boolean; command?: string | null };
        if (cancelled) return;
        const command = typeof waitJson.command === "string" ? waitJson.command : "";
        if (command === "demoSheet") {
          requestFeudal3dView("sheet");
          await sleep(80);
          window.__feudal3d?.loadSheetDemo?.();
          await sleep(480);
        } else if (command === "reloadPage") {
          window.location.reload();
          await sleep(1500);
        } else if (command === "reloadLast") {
          // ZCode 等外部工具改完文档后推送重载（PUT /api/feudal3d-document?doc= → POST command）；各窗口只拉自己那份
          try {
            const res = await fetch(`${origin}${feudal3dDocumentApiPath()}`);
            const data = (await res.json()) as { document?: unknown };
            const ws = data.document ? (data.document as { workspace?: string }).workspace : undefined;
            if (ws === "sheet" || ws === "solid") {
              requestFeudal3dView(ws === "sheet" ? "sheet" : "model");
              await sleep(80);
              window.__feudal3d?.applyDocument?.(data.document as never, ws === "sheet" ? "已载入外部修正的钣金模型" : "已载入外部修正的实体模型");
              await sleep(480);
            }
          } catch {
            /* 文档拉取失败时仅截图 */
          }
        } else if (/^selectFeature:\d+$/.test(command)) {
          window.__feudal3d?.selectFeature?.(Number(command.split(':')[1]));
          await sleep(100);
        } else if (/^fitFeature:\d+$/.test(command)) {
          const id = Number(command.split(':')[1]);
          window.__feudal3d?.selectFeature?.(id);
          window.__feudal3d?.fitFeature?.(id);
          await sleep(400);
        } else if (command === "clearFeatureSelection") {
          window.__feudal3d?.clearFeatureSelection?.();
        } else if (command === "reference") {
          await pullFeudal3dReference({ reveal: true });
          if (!waitJson.needCapture) continue;
        } else if (command === "reference-model") {
          await pullFeudal3dReferenceModel({ reveal: true });
          if (!waitJson.needCapture) continue;
        } else if (!waitJson.needCapture) {
          continue;
        }
        const dataUrl = await capturePageScreenshot({ type: "image/jpeg", quality: 0.82, maxWidth: 1400 });
        if (!dataUrl || cancelled) continue;
        const sheetDebug = window.__feudal3d?.getSheetDebug?.() ?? null;
        const debug = { ...(sheetDebug && typeof sheetDebug === "object" ? sheetDebug : {}), ui: collectUiDebug() };
        const response = await fetch(`${origin}/api/feudal3d-view`, {
          method: "POST",
          headers: { "Content-Type": "application/json; charset=utf-8" },
          body: JSON.stringify({ dataUrl, debug, win: getInstanceId() }),
          signal: AbortSignal.timeout(10000),
        });
        if (!response.ok) throw new Error(`截图回传失败 HTTP ${response.status}: ${await response.text()}`);
      } catch (error) {
        if (cancelled) return;
        console.warn("[Feudal3D 截图]", error);
        await sleep(800);
      }
    }
  };
  void loop();
  return () => {
    cancelled = true;
  };
}
