// 螺丝盒离线验收：闭合实体、盖板接触、90°沉头和合盖干涉。
// 用法：tsx scripts/check-screw-box.mts <快照.f3d.json>
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import Module from "manifold-3d";
import type { Manifold, ManifoldToplevel } from "manifold-3d";
import { worldMatrix, type NativeBody } from "../src/feudal3dNative.ts";
import { checkInterferences, evaluateNativeBody, type InterferenceMesh } from "../src/feudal3dSolidKernel.ts";

const file = process.argv[2];
assert(file, "请提供螺丝盒快照路径");
const snapshot = JSON.parse(readFileSync(file, "utf8"));
const kernel = await (Module as unknown as () => Promise<ManifoldToplevel>)();
kernel.setup();
const meshes: InterferenceMesh[] = [];
const solids = new Map<string, Manifold>();
const failures: string[] = [];
function check(label: string, run: () => void) {
  try { run(); console.log(`通过：${label}`); }
  catch (error) { failures.push(label); console.error(`失败：${label}：${error instanceof Error ? error.message : String(error)}`); }
}
function probe(solid: Manifold, x: number, y: number, z: number) {
  const cube = kernel.Manifold.cube([0.04, 0.04, 0.04], true);
  const placed = cube.translate([x, y, z]);
  const overlap = solid.intersect(placed);
  try { return overlap.volume() / (0.04 ** 3); }
  finally { overlap.delete(); placed.delete(); cube.delete(); }
}
try {
  for (const component of snapshot.components) {
    const bodies: NativeBody[] = snapshot.parts[`${component.path}|${component.configuration}`].nativeBodies;
    assert.equal(bodies.length, 1);
    const body = bodies[0];
    const mesh = evaluateNativeBody(kernel, body);
    assert(body.evaluated, `${component.name} 缺少显示缓存`);
    assert.deepEqual(body.evaluated, mesh, `${component.name} 显示缓存与特征不一致`);
    const source = new kernel.Mesh({ numProp: 3, vertProperties: new Float32Array(mesh.positions), triVerts: new Uint32Array(mesh.indices), tolerance: 0.00001 });
    source.merge();
    const solid = new kernel.Manifold(source);
    solids.set(component.name, solid);
    check(`${component.name} 为单个有效闭合实体`, () => {
      assert.equal(solid.status(), "NoError");
      const pieces = solid.decompose();
      try { assert.equal(pieces.length, 1); }
      finally { pieces.forEach(piece => piece.delete()); }
      assert(mesh.volumeMm3 > 0);
    });
    meshes.push({ componentId: component.id, componentName: component.name, bodyIndex: 0, positions: mesh.positions, indices: mesh.indices, matrix: worldMatrix(component.transformSI).elements.slice(), source: "native" });
  }
  const lid = solids.get("盖子")!;
  check("盖板厚2mm、裙边深3mm，下表面与盒顶接触", () => {
    assert(probe(lid, 33, 0, 0.05) > 0.99, "盖板底面存在多余挖空");
    assert(probe(lid, 33, 0, 1.95) > 0.99);
    assert(probe(lid, 33, 0, 2.05) < 0.01);
    assert.deepEqual(lid.boundingBox(), { min: [-2.5, -24.5, -3], max: [68.5, 24.5, 2] });
    const boxComponent = snapshot.components.find((c: { name: string }) => c.name === "盒体");
    const lidComponent = snapshot.components.find((c: { name: string }) => c.name === "盖子");
    const boxTop = solids.get("盒体")!.boundingBox().max[2] + boxComponent.transformSI[11] * 1000;
    assert(Math.abs(boxTop - lidComponent.transformSI[11] * 1000) < 1e-6);
  });
  for (const [x, y] of [[5.5, 16.5], [5.5, -16.5], [60.5, 16.5], [60.5, -16.5]]) {
    check(`孔(${x}, ${y})为完整90°沉头，局部厚3mm且无残留棱片`, () => {
      assert(probe(lid, x, y, -0.5) < 0.01, "M4过孔未贯通");
      assert(probe(lid, x + 3, y, 0.5) > 0.99, "沉头下部被切成平底台阶孔");
      assert(probe(lid, x + 3, y, 1.5) < 0.01, "沉头上部锥面未切出");
      assert(probe(lid, x + 3, y, -0.95) > 0.99, "缺少背面加厚");
      assert(probe(lid, x + 3, y, -1.05) < 0.01);
      assert(probe(solids.get("盒体")!, x + 3, y, 61.05) < 0.01, "盒体未给加厚部让位");
      assert(probe(solids.get("盒体")!, x + 3, y, 60.75) > 0.99, "让位槽底缺少支承");
      // 内缩0.002mm，避开Float32网格恰好共面时的数值误差；仍可检出过孔处残留棱片。
      const cone = kernel.Manifold.cylinder(1.8, 2.198, 3.998, 96);
      const placed = cone.translate([x, y, 0.2]);
      const residual = lid.intersect(placed);
      try { assert(residual.volume() < 1e-6, `锥面内残留 ${residual.volume()} mm³`); }
      finally { residual.delete(); placed.delete(); cone.delete(); }
    });
  }
  check("合盖零实体干涉且所有组件可检查", () => {
    const result = checkInterferences(kernel, meshes);
    assert.deepEqual(result.uncheckable, []);
    assert.deepEqual(result.pairs, []);
  });
} finally { for (const solid of solids.values()) solid.delete(); }
assert.equal(failures.length, 0, `${failures.length} 项验收失败`);
console.log("螺丝盒验收全部通过");
