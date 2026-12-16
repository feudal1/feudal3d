import type { NativeBody } from "./feudal3dNative";

export type AssemblyOutlineResult = { segments: Float32Array | null; merged: number[] };

/**
 * 装配并集棱线的后台请求端。每个零件一次请求，worker 按顺序算、逐个返回，
 * 先算完的零件先换上并集轮廓。
 */
export class Feudal3dOutlineClient {
  private worker: Worker | null = null;
  private sequence = 0;
  private pending = new Map<number, { resolve: (result: AssemblyOutlineResult) => void; reject: (error: Error) => void; timer: ReturnType<typeof setTimeout> }>();

  private failAll(message: string) {
    for (const entry of this.pending.values()) {
      clearTimeout(entry.timer);
      entry.reject(new Error(message));
    }
    this.pending.clear();
  }

  private ensureWorker(): Worker {
    if (this.worker) return this.worker;
    const worker = new Worker(new URL("./feudal3dOutline.worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = (event: MessageEvent<{ id: number; segments?: Float32Array | null; merged?: number[]; error?: string }>) => {
      const entry = this.pending.get(event.data.id);
      if (!entry) return;
      clearTimeout(entry.timer);
      this.pending.delete(event.data.id);
      if (event.data.error) entry.reject(new Error(event.data.error));
      else entry.resolve({ segments: event.data.segments ?? null, merged: event.data.merged ?? [] });
    };
    worker.onerror = () => {
      this.worker = null;
      worker.terminate();
      this.failAll("并集棱线计算启动失败");
    };
    this.worker = worker;
    return worker;
  }

  outline(bodies: NativeBody[]): Promise<AssemblyOutlineResult> {
    const worker = this.ensureWorker();
    const id = ++this.sequence;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error("并集棱线计算超时"));
      }, 180000);
      this.pending.set(id, { resolve, reject, timer });
      try {
        worker.postMessage({ id, bodies });
      } catch (error) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(error instanceof Error ? error : new Error(String(error)));
      }
    });
  }

  dispose(message = "并集棱线计算已取消") {
    this.worker?.terminate();
    this.worker = null;
    this.failAll(message);
  }
}
