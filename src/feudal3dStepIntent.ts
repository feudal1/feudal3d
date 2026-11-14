/**
 * Android「打开方式 → Feudal3D」接入：原生 StepOpen 插件把 VIEW intent 里的
 * content:// 拷到 app 缓存返回 file:// 路径，这里转成 File 交给 STEP 预览。
 * 冷启动靠启动 intent（install 时 consume 一次），热启动靠 stepFileOpen 事件。
 */
import { Capacitor, registerPlugin } from "@capacitor/core";
import { isCapacitorNative } from "./chatProxyUrl";

interface StepOpenPluginHandle {
  consume(): Promise<{ path?: string; name?: string }>;
  addListener(event: "stepFileOpen", cb: () => void): Promise<{ remove: () => void }>;
}

const StepOpen = registerPlugin<StepOpenPluginHandle>("StepOpen");

async function takePendingFile(): Promise<File | null> {
  const res = await StepOpen.consume();
  if (!res?.path) return null;
  const url = Capacitor.convertFileSrc(res.path);
  const resp = await fetch(url);
  if (!resp.ok) throw new Error(`读取 STEP 文件失败（HTTP ${resp.status}）`);
  const blob = await resp.blob();
  return new File([blob], res.name || "model.step");
}

/** 挂载一次即可；返回解绑函数。只在 Capacitor 原生里生效，浏览器直接 no-op。 */
export function installStepIntentHandler(openFile: (file: File) => void): () => void {
  if (!isCapacitorNative()) return () => {};
  let disposed = false;
  let busy = false;
  const drain = async () => {
    if (busy || disposed) return;
    busy = true;
    try {
      for (;;) {
        const file = await takePendingFile();
        if (!file || disposed) return;
        openFile(file);
      }
    } catch {
      /* 取不到或读失败就静默，不影响 App 正常启动 */
    } finally {
      busy = false;
    }
  };
  void drain();
  let handle: { remove: () => void } | null = null;
  void StepOpen.addListener("stepFileOpen", drain).then((h) => {
    if (disposed) void h.remove();
    else handle = h;
  });
  return () => {
    disposed = true;
    handle?.remove();
  };
}
