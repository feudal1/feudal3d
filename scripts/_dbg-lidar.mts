import Module from "manifold-3d";
import { readFileSync } from "node:fs";
import { evaluateNativeBody } from "../src/feudal3dSolidKernel.ts";
const kernel = await (Module as any)();
kernel.setup();
const Manifold = kernel.Manifold as any;
const snap = JSON.parse(readFileSync("examples/quadruped/quadruped.f3d.json", "utf8"));
const keys = Object.keys(snap.parts).filter(k => snap.parts[k].nativeBodies.length >= 4);
for (const key of keys) {
  const out = [];
  for (const b of snap.parts[key].nativeBodies) {
    const ev = evaluateNativeBody(kernel, b);
    const m = new Manifold({ numProp: 3, vertProperties: Float32Array.from(ev.positions), triVerts: Uint32Array.from(ev.indices) });
    out.push({ name: b.name, m, bb: m.boundingBox() });
  }
  console.log("=== " + key + " (" + out.length + ")");
  for (const o of out) console.log("  " + o.name + " bb=" + JSON.stringify(o.bb));
}
