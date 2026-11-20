// 零件内部实体两两干涉检查：对比原版与镜像版的相交体积是否一致。
// npx tsx scripts/_dbg-mirror.mts
import Module from "manifold-3d";
import { readFileSync } from "node:fs";
import { evaluateNativeBody } from "../src/feudal3dSolidKernel.ts";
import type { NativeBody } from "../src/feudal3dNative.ts";

const kernel = await (Module as unknown as () => Promise<{ setup(): void; Manifold: new (m: unknown) => { getMesh(): unknown; volume(): number; boundingBox(): number[]; subtract(o: unknown): unknown; add(o: unknown): unknown; } }>)();
kernel.setup();
const Manifold = kernel.Manifold as never as {
  new (m: { numProp: number; vertProperties: Float32Array; triVerts: Uint32Array }): {
    volume(): number; boundingBox(): number[]; asOriginal(): unknown;
    subtract(o: unknown): unknown; add(o: unknown): unknown;
  };
};

const snap = JSON.parse(readFileSync("examples/quadruped/quadruped.f3d.json", "utf8"));
function manifolds(key: string) {
  const bodies: NativeBody[] = snap.parts[`feudal3d:quadruped-detail/${key}|默认`].nativeBodies;
  return bodies.map((b, i) => {
    const ev = evaluateNativeBody(kernel as never, b);
    const m = new Manifold({ numProp: 3, vertProperties: Float32Array.from(ev.positions), triVerts: Uint32Array.from(ev.indices) });
    return { i, name: b.name, m, vol: m.volume() };
  });
}
function pairs(key: string) {
  const ms = manifolds(key);
  console.log(`=== ${key} (${ms.length} bodies)`);
  for (let a = 0; a < ms.length; a++)
    for (let b = a + 1; b < ms.length; b++) {
      const inter = ms[a].m.asOriginal().subtract(ms[a].m.asOriginal().subtract(ms[b].m.asOriginal())) as { volume(): number };
      const v = inter.volume();
      if (v > 0.01) console.log(`  [${a}]${ms[a].name} × [${b}]${ms[b].name} = ${v.toFixed(1)} mm³`);
    }
}
pairs("髋桥");
pairs("左髋桥");
pairs("大腿双侧连杆");
pairs("左大腿双侧连杆");
pairs("胫节连杆");
pairs("左胫节连杆");
