// 参数扫描：注入候选铰点，找「击发方向恰在满行程附近脱开」的连杆耦合点 W2。
// 用法：npx tsx scripts/test-pistol-hinge-param.mts W2x [WFARy]
import { readFileSync } from "node:fs";
import * as THREE from "three";
import { solvePlanarHinges } from "../src/feudal3dHinge.ts";

const snap = JSON.parse(readFileSync("examples/water-pistol-print/water-pistol-print.f3d.json", "utf8"));
const comp = (id: string) => snap.components.find((c: { id: string }) => c.id === id);
const P = { x: -30, y: -28 };
const W1 = { x: -70, y: 0 };
const W2 = { x: Number(process.argv[2] ?? -40), y: 0 };
const WF = { x: -10, y: Number(process.argv[3] ?? -4000) };

const lp = (c: { transformSI?: number[] }, w: { x: number; y: number }) => {
  const t = c.transformSI!;
  const dx = w.x / 1000 - t[9], dy = w.y / 1000 - t[10];
  return [t[0] * dx + t[1] * dy, t[3] * dx + t[4] * dy];
};
const mt = (a: string, wa: { x: number; y: number }, b: string, wb: { x: number; y: number }) => ({
  id: `${a}-${b}`, scope: "", name: "h", type: "feudal3dHINGE", alignment: "", suppressed: false,
  entities: [
    { componentId: a, type: "reference", parametersSI: lp(comp(a), wa), parametersFrame: "local" },
    { componentId: b, type: "reference", parametersSI: lp(comp(b), wb), parametersFrame: "local" },
  ],
});
snap.mates = [mt("泵体-1", P, "扳机-1", P), mt("扳机-1", W1, "活塞销-1", W1), mt("活塞销-1", W2, "活塞-1", W2), mt("活塞-1", WF, "泵体-1", WF)];

const rot = (d: number) => {
  const r = new THREE.Matrix4().makeRotationZ((d * Math.PI) / 180);
  const p = new THREE.Vector3(P.x / 1000, P.y / 1000, 0);
  return new THREE.Matrix4().makeTranslation(p.x, p.y, 0).multiply(r).multiply(new THREE.Matrix4().makeTranslation(-p.x, -p.y, 0));
};
const tx = (s: typeof snap, id: string) => s.components.find((c: { id: string }) => c.id === id).transformSI[9] * 1000;

for (const dir of [-2, 2] as const) {
  let cur = snap, last = 0, prev = 16, stall = "";
  for (let deg = 0; Math.abs(deg) <= 180; deg += dir) {
    const step = solvePlanarHinges(cur, "扳机-1", rot(dir));
    if (!step) { stall = `脱开于 ${deg - dir}°`; break; }
    const px = tx(step.snapshot, "活塞-1");
    if (Math.abs(px - prev) < 1e-6) { stall = `冻结于 ${deg - dir}°`; break; }
    prev = px; cur = step.snapshot; last = deg;
    if (Math.abs(deg) >= 180) break;
  }
  console.log(`W2=${W2.x} WFARy=${WF.y}  ${dir < 0 ? "击发" : "反向"} 到 ${last}°  ${stall}  活塞Δ ${(prev - 16).toFixed(1)}`);
}
