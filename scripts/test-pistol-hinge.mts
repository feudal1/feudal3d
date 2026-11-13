// 验证生成 JSON 里的 feudal3dHINGE 四杆：扫扳机转角，看活塞行程与是否脱开。
// 用法：npx tsx scripts/test-pistol-hinge.mts
import { readFileSync } from "node:fs";
import * as THREE from "three";
import { solvePlanarHinges } from "../src/feudal3dHinge.ts";

const snap = JSON.parse(readFileSync("examples/water-pistol-print/water-pistol-print.f3d.json", "utf8"));
console.log(`mates: ${snap.mates?.length ?? 0}  motors: ${snap.motors?.length ?? 0}`);
const PIVOT = { x: -30, y: -28 };

function rotAboutPivot(deg: number): THREE.Matrix4 {
  const r = new THREE.Matrix4().makeRotationZ((deg * Math.PI) / 180);
  const p = new THREE.Vector3(PIVOT.x / 1000, PIVOT.y / 1000, 0);
  return new THREE.Matrix4().makeTranslation(p.x, p.y, 0)
    .multiply(r).multiply(new THREE.Matrix4().makeTranslation(-p.x, -p.y, 0));
}
const tx = (s: typeof snap, id: string) =>
  s.components.find((c: { id: string }) => c.id === id).transformSI[9] * 1000;

for (const dir of [-2, 2] as const) {
  let cur = snap;
  console.log(dir < 0 ? "— 扣扳机（击发）—" : "— 推扳机（脱扣方向）—");
  for (let deg = 0; Math.abs(deg) <= 180; deg += dir) {
    const step = solvePlanarHinges(cur, "扳机-1", rotAboutPivot(dir));
    if (!step) { console.log(`${deg - dir}° 之后无解(脱开→电机停住)`); break; }
    cur = step.snapshot;
    const px = tx(cur, "活塞-1"), pinx = tx(cur, "活塞销-1");
    if (Math.abs(deg) % 10 === 0) console.log(`${deg}°  活塞x ${px.toFixed(1)}  Δ${(px - 16).toFixed(1)}  销Δ ${pinx.toFixed(1)}`);
    if (Math.abs(deg) >= 180) break;
  }
}
