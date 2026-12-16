/**
 * 装配并集棱线的后台计算 Worker。
 * 之前在主线程把每个零件的所有分体依次 manifold 布尔并起来再抽棱线，四足机器人 519 个实体
 * 光并集就要十几秒（平板更久），首帧必须等它。现在主线程先用分体棱线画出来，
 * 这里在后台并集、抽棱线，只把线段坐标传回去。
 */
import * as THREE from "three";
import Module from "manifold-3d";
import wasmUrl from "manifold-3d/manifold.wasm?url";
import { bodyGeometry, type NativeBody } from "./feudal3dNative";
import { unionGeometries } from "./feudal3dCsg";

const ready = Module({ locateFile: () => wasmUrl }).then((kernel) => {
  kernel.setup();
  return kernel;
});

type OutlineRequest = { id: number; bodies: NativeBody[] };

function outlineOf(kernel: Awaited<typeof ready>, bodies: NativeBody[]): { segments: Float32Array | null; merged: number[] } {
  const opaqueIdx: number[] = [];
  const geos: THREE.BufferGeometry[] = [];
  let totalTris = 0;
  try {
    bodies.forEach((body, bodyIndex) => {
      if (typeof body.opacity === "number" && body.opacity < 1) return;
      try {
        const geo = bodyGeometry(body);
        opaqueIdx.push(bodyIndex);
        geos.push(geo);
        totalTris += (geo.index ? geo.index.count : geo.getAttribute("position").count) / 3;
      } catch {
        /* 画不出来的实体不参与并集，和主线程旧逻辑一致 */
      }
    });
    if (geos.length < 2 || totalTris > 200000) return { segments: null, merged: [] };
    // 输入几何都在本 worker 里新建，交给 unionGeometries 后由它释放并集产物
    const u = unionGeometries(kernel, geos);
    if (!u) return { segments: null, merged: [] };
    const edges = new THREE.EdgesGeometry(u.geometry, 24);
    const attr = edges.getAttribute("position");
    const segments = new Float32Array(attr.count * 3);
    segments.set(attr.array as ArrayLike<number>);
    edges.dispose();
    u.geometry.dispose();
    return { segments, merged: u.merged.map((i) => opaqueIdx[i]) };
  } finally {
    for (const geo of geos) geo.dispose();
  }
}

self.onmessage = async (event: MessageEvent<OutlineRequest>) => {
  const { id, bodies } = event.data;
  try {
    const kernel = await ready;
    const result = outlineOf(kernel, bodies);
    const transfer: Transferable[] = result.segments ? [result.segments.buffer] : [];
    // DOM lib 把 worker 的 self 也标成 Window，postMessage 的第二个参数类型对不上，这里按 worker 签名调
    const scope = self as unknown as { postMessage: (message: unknown, transfer?: Transferable[]) => void };
    scope.postMessage({ id, ...result }, transfer);
  } catch (error) {
    self.postMessage({ id, segments: null, merged: [], error: error instanceof Error ? error.message : String(error) });
  }
};
