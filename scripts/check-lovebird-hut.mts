// 牡丹鹦鹉挡风窝离线验收：闭合实体、合盖/关门零干涉、翻板扫膛、翻盖让位。
// 用法：npx tsx scripts/check-lovebird-hut.mts <快照.f3d.json>
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import Module from "manifold-3d";
import type { Manifold, ManifoldToplevel, Mat4 } from "manifold-3d";
import { worldMatrix, type NativeBody } from "../src/feudal3dNative.ts";
import { evaluateNativeBody, type EvaluatedBody } from "../src/feudal3dSolidKernel.ts";

const file = process.argv[2];
assert(file, "请提供快照路径");
const snapshot = JSON.parse(readFileSync(file, "utf8"));
const kernel = await (Module as unknown as () => Promise<ManifoldToplevel>)();
kernel.setup();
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
// 网格→世界坐标实体（附加绕给定 X 向轴的旋转，角度 deg）
function solidOf(mesh: EvaluatedBody, matrix: number[], hinge?: { y: number; z: number; deg: number }): Manifold {
  const src = new kernel.Mesh({ numProp: 3, vertProperties: new Float32Array(mesh.positions), triVerts: new Uint32Array(mesh.indices), tolerance: 0.00001 });
  src.merge();
  const base = new kernel.Manifold(src);
  if (hinge) {
    const a = (hinge.deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
    // 绕 (y=hinge.y, z=hinge.z) 的 X 轴旋转（16 元素列主序，与 worldMatrix/THREE 同约定）：
    // y' = y0 + dy·c - dz·s, z' = z0 + dy·s + dz·c
    const rot = [1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0,
      0, hinge.y * (1 - c) + hinge.z * s, -hinge.y * s + hinge.z * (1 - c), 1] as unknown as Mat4;
    const t = base.transform(rot);
    base.delete();
    const w = t.transform(matrix as Mat4);
    t.delete();
    return w;
  }
  return base.transform(matrix as Mat4);
}
function overlap(a: Manifold, b: Manifold): number {
  const o = a.intersect(b);
  try { return o.volume(); }
  finally { o.delete(); }
}

const meshes = new Map<string, EvaluatedBody>();
const solids = new Map<string, Manifold>();
try {
  for (const component of snapshot.components) {
    if (component.assembly) continue;
    const bodies: NativeBody[] = snapshot.parts[`${component.path}|${component.configuration}`].nativeBodies;
    for (const body of bodies) {
      const mesh = evaluateNativeBody(kernel, body);
      assert(body.evaluated, `${component.name} 缺少显示缓存`);
      assert.deepEqual(body.evaluated, mesh, `${component.name} 显示缓存与特征不一致`);
      if (body.name !== component.name && !body.name.startsWith("螺丝")) continue;
      const solid = solidOf(mesh, worldMatrix(component.transformSI).elements.slice());
      const key = component.id;
      check(`${component.name} 为单个有效闭合实体`, () => {
        assert.equal(solid.status(), "NoError");
        const pieces = solid.decompose();
        try { assert.equal(pieces.length, 1); }
        finally { pieces.forEach(p => p.delete()); }
        assert(mesh.volumeMm3 > 0);
      });
      meshes.set(key, mesh);
      solids.set(key, solid);
    }
  }

  const body = solids.get("窝体-1")!, ring = solids.get("门框圈-1")!, flap = solids.get("翻板-1")!,
    pinL = solids.get("耳轴销-左")!, pinR = solids.get("耳轴销-右")!, lid = solids.get("翻盖-1")!;

  check("窝体内腔开口、入口孔与底孔贯通", () => {
    assert(probe(body, 0, -78, 48) < 0.01, "入口未贯通");
    assert(probe(body, 0, 0, 82) < 0.01, "内腔未掏空");
    assert(probe(body, 0, 0, 1) < 0.01, "底孔未贯通");
    assert(probe(body, 75.5, 70.5, 1) > 0.9, "底框圈边缺失");
    assert(probe(body, -83, 0, 132) < 0.01 && probe(body, 83, 0, 132) < 0.01, "透气孔未贯通");
  });
  check("翻板盖住洞口中心，耳筒就位", () => {
    assert(probe(flap, 0, -78, 47) > 0.9, "翻板未盖住洞口");
    assert(probe(flap, 0, -78, 74) > 0.9, "铰链耳筒/轴槽缺失");
    assert(probe(ring, 0, -80, 48) < 0.01, "门框圈内孔被堵");
  });
  check("两根耳轴销实坐圈壁座孔并进耳筒（防空心悬轴）", () => {
    // 铰链高度处圈壁实体 |x|15.5..20.5：圈上要有孔（ring 空）、销要伸到（pin 实）。
    assert(probe(ring, 18, -78, 76) < 0.01, "右墙无销孔");
    assert(probe(ring, -18, -78, 76) < 0.01, "左墙无销孔");
    assert(probe(pinR, 17, -78, 76) > 0.9, "右销未入右墙座孔");
    assert(probe(pinL, -17, -78, 76) > 0.9, "左销未入左墙座孔");
    assert(probe(pinL, -4, -78, 76) > 0.9 && probe(pinR, 4, -78, 76) > 0.9, "销未进耳筒");
    assert(probe(ring, 20.3, -78, 76) > 0.9 && probe(ring, -20.3, -78, 76) > 0.9,
      "销孔穿透了圈外缘圆台（应为盲座，留 0.5 壳）");
  });
  check("关门状态零实体干涉", () => {
    const skip = (id: string) => id.startsWith("螺丝") || id.startsWith("基准面") || id.startsWith("轴心线");
    const ids = [...solids.keys()].filter(id => !id.startsWith("基准面") && !id.startsWith("轴心线"));
    for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) {
      if (skip(ids[i]) && skip(ids[j])) continue;
      const v = overlap(solids.get(ids[i])!, solids.get(ids[j])!);
      assert(v < 1e-3, `${ids[i]} × ${ids[j]} 干涉 ${v.toFixed(4)} mm³`);
    }
  });
  const swept = (id: string, deg: number) => {
    const mesh = meshes.get(id)!;
    const comp = snapshot.components.find((c: { id: string }) => c.id === id);
    const matrix = worldMatrix(comp.transformSI).elements.slice();
    return solidOf(mesh, matrix, { y: 0, z: 0, deg }); // 两件网格都已烤到铰链轴=局部原点
  };
  check("翻板行程 ±45° 内扫膛无阻，超限必卡门圈", () => {
    const blockers = [ring, body];
    for (const deg of [-45, -40, -30, -20, -10, 10, 20, 30, 40, 45]) {
      const moved = swept("翻板-1", deg);
      try {
        for (const b of blockers) {
          const v = overlap(moved, b);
          assert(v < 1e-3, `翻板 ${deg}° 扫到障碍 ${v.toFixed(4)} mm³`);
        }
      } finally { moved.delete(); }
    }
    for (const deg of [-120, 120]) { // sanity：行程外必须干涉，防止扫掠失效
      const moved = swept("翻板-1", deg);
      try {
        const v = Math.max(...blockers.map(b => overlap(moved, b)));
        assert(v > 1, `翻板 ${deg}° 未检测到预期干涉（扫掠可能失效）`);
      } finally { moved.delete(); }
    }
  });
  check("翻盖 -170°~0° 后掀扫掠不碰窝体，正向必穿顶", () => {
    for (const deg of [-170, -150, -120, -90, -60, -30]) {
      const moved = swept("翻盖-1", deg);
      try {
        const v = overlap(moved, body);
        assert(v < 1e-3, `翻盖 ${deg}° 与窝体干涉 ${v.toFixed(2)} mm³`);
      } finally { moved.delete(); }
    }
    const moved = swept("翻盖-1", 60); // sanity：正向开盖必须穿顶
    try {
      const v = overlap(moved, body);
      assert(v > 1, "翻盖 +60° 未检测到预期干涉（扫掠可能失效）");
    } finally { moved.delete(); }
  });
  check("耳轴销/螺丝全部位于孔内且不与宿主干涉", () => {
    assert(overlap(pinL, ring) < 1e-3 && overlap(pinR, ring) < 1e-3, "耳轴销与门框圈干涉");
    assert(overlap(pinL, flap) < 1e-3 && overlap(pinR, flap) < 1e-3, "耳轴销与翻板干涉");
    assert(overlap(pinL, pinR) < 1e-3, "两销互撞");
    assert(overlap(pinL, body) < 1e-3 && overlap(pinR, body) < 1e-3, "耳轴销与窝体干涉");
    for (const id of ["螺丝M3-右", "螺丝M3-左"]) assert(overlap(solids.get(id)!, lid) < 1e-3, `${id} 与翻盖干涉`);
    for (const id of ["螺丝M3-右", "螺丝M3-左"]) assert(overlap(solids.get(id)!, body) < 1e-3, `${id} 与窝体干涉`);
    for (const id of ["螺丝M4-上", "螺丝M4-下"]) assert(overlap(solids.get(id)!, body) < 1e-3, `${id} 与窝体干涉`);
  });
} finally { for (const s of solids.values()) s.delete(); }
assert.equal(failures.length, 0, `${failures.length} 项验收失败`);
console.log("挡风窝验收全部通过");
