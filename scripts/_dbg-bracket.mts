import * as THREE from "three";
import fs from "node:fs/promises";
import { worldMatrix } from "../src/feudal3dNative.ts";
const j = JSON.parse(await fs.readFile("E:/code/feudal3d/examples/quadruped/quadruped.f3d.json", "utf8"));
const comp = (id: string) => j.components.find((c: any) => c.id === id);
const parentsOf = (c: any) => { const m = new THREE.Matrix4(); let cur = c; while (cur?.parentId) { cur = j.components.find((x: any) => x.id === cur.parentId); if (cur) m.premultiply(worldMatrix(cur.transformSI)); } return m; };
const full = (c: any) => parentsOf(c).clone().multiply(worldMatrix(c.transformSI));
const bracket = comp("右前舱底固定式偏航支架");
const chassis = comp("底盘");
const mb = full(bracket), mc = full(chassis);
// 翼板孔(局部(-40,±10)) -> world
const mbInv = mb.clone().invert();
for (const [x, y] of [[-40, -10], [-40, 10]]) {
  console.log("翼板孔 world:", new THREE.Vector3(x, y, 0).applyMatrix4(mb).toArray().map(v => +v.toFixed(2)));
}
// 底盘零件局部孔: 找 bracketHoles —— 底盘板loop里 circle(1.7) 的圆心
const plate = j.parts[chassis.path + "|" + chassis.configuration].nativeBodies[0];
const loops = plate.loops;
console.log("底盘板 loops:", loops.length);
for (const l of loops) {
  if (l.length >= 30) { // circle(32段)
    const cx = l.reduce((a, p) => a + p[0], 0) / l.length, cy = l.reduce((a, p) => a + p[1], 0) / l.length;
    const r = Math.hypot(l[0][0] - cx, l[0][1] - cy);
    if (r < 5) console.log("  底盘孔 center", +cx.toFixed(1), +cy.toFixed(1), "r", +r.toFixed(2));
  }
}
