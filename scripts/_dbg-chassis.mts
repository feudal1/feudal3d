import * as THREE from "three";
import Module from "manifold-3d";
import fs from "node:fs/promises";
import { evaluateNativeBody } from "../src/feudal3dSolidKernel.ts";
const kernel = await Module(); kernel.setup();
const j = JSON.parse(await fs.readFile("E:/code/feudal3d/examples/quadruped/quadruped.f3d.json", "utf8"));
const mk = (b: any) => {
  const e = evaluateNativeBody(kernel, b);
  return new kernel.Manifold({ numProp: 3, numVert: e.positions.length / 3, numTri: e.indices.length / 3, vertProperties: new Float32Array(e.positions), triVerts: new Uint32Array(e.indices) });
};
const chassis = j.parts["feudal3d:quadruped-detail/底盘|默认"].nativeBodies.map(mk);
const wall = j.parts["feudal3d:quadruped-detail/舱壁|默认"].nativeBodies.map(mk);
// 底盘实例在 z=chassisBottomZ+3，围板在 +6 → 围板坐标系下底盘整体下移 3
for (const c of chassis) for (const w of wall) {
  const c2 = c.translate([0, 0, -3]);
  const inter = c2.intersect(w);
  const bb = inter.boundingBox();
  const vol = inter.volume();
  console.log("intersect vol", vol.toFixed(1), "bbox", bb.min.map(v => +v.toFixed(2)), "->", bb.max.map(v => +v.toFixed(2)));
  inter.delete(); c2.delete();
}
