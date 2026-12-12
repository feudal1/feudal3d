export const FEUDAL3D_VIEW_EVENT = "feudal3d-view";
export type Feudal3dView = "model" | "assembly" | "capture" | "part" | "sheet";

export function requestFeudal3dView(view: Feudal3dView): void {
  window.dispatchEvent(new CustomEvent(FEUDAL3D_VIEW_EVENT, { detail: view }));
}

export function setAgentPageState(tab: string, view = ""): void {
  const host = window as Window & { __pageState?: { tab: string; view: string } };
  host.__pageState = { tab, view } as NonNullable<typeof host.__pageState>;
}

export async function capturePageScreenshot(options?: {
  type?: "image/png" | "image/jpeg";
  quality?: number;
  maxWidth?: number;
  canvas?: HTMLCanvasElement;
}): Promise<string> {
  await new Promise<void>((resolve) => {
    let frame = 0;
    const finish = () => {
      clearTimeout(timer);
      cancelAnimationFrame(frame);
      resolve();
    };
    const timer = setTimeout(finish, 150);
    frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(finish);
    });
  });
  const host = window as Window & {
    __feudal3d?: { renderOnce?: () => void };
    __feudal3dR3f?: { renderOnce?: () => void };
  };
  host.__feudal3d?.renderOnce?.();
  host.__feudal3dR3f?.renderOnce?.();
  const width = Math.max(1, Math.round(window.innerWidth));
  const height = Math.max(1, Math.round(window.innerHeight));
  const maxWidth = Math.max(320, Math.round(options?.maxWidth ?? width));
  const scale = Math.min(1, maxWidth / width);
  const out = document.createElement("canvas");
  out.width = Math.max(1, Math.round(width * scale));
  out.height = Math.max(1, Math.round(height * scale));
  const ctx = out.getContext("2d");
  if (!ctx) return "";
  ctx.fillStyle = getComputedStyle(document.body).backgroundColor || "#f2f4f8";
  ctx.fillRect(0, 0, out.width, out.height);
  let drawn = 0;
  const canvases = options?.canvas ? [options.canvas] : document.querySelectorAll("canvas");
  for (const canvas of canvases) {
    const box = canvas.getBoundingClientRect();
    if (box.width < 2 || box.height < 2 || box.bottom < 0 || box.right < 0 || box.top > height || box.left > width) continue;
    try {
      ctx.drawImage(canvas, box.left * scale, box.top * scale, box.width * scale, box.height * scale);
      drawn += 1;
    } catch {
      /* tainted / lost context */
    }
  }
  if (!drawn) throw new Error("当前窗口没有可截图的模型画布");
  const type = options?.type ?? "image/png";
  return type === "image/jpeg" ? out.toDataURL("image/jpeg", options?.quality ?? 0.82) : out.toDataURL("image/png");
}
