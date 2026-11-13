// 走真实电机路径：applyMotorAngle(扳机, angle) → 看活塞行程与停住行为。
import { readFileSync } from "node:fs";
import { applyMotorAngle } from "../src/feudal3dMotor.ts";

const snap = JSON.parse(readFileSync("examples/water-pistol-print/water-pistol-print.f3d.json", "utf8"));
const motor = snap.motors[0];
const tx = (s: typeof snap, id: string) => s.components.find((c: { id: string }) => c.id === id).transformSI[9] * 1000;

let cur = snap, m = motor;
for (const deg of [-15, -30, -45, -62, -90, -120, 10, 30, 45, 60]) {
  const r = applyMotorAngle(cur, m, deg);
  if (!r) { console.log(`${deg}° → null（转不动，保持原角度）`); continue; }
  cur = r.snapshot; m = r.motor;
  console.log(`${deg}° → 活塞x ${tx(cur, "活塞-1").toFixed(1)}  Δ${(tx(cur, "活塞-1") - 16).toFixed(1)}`);
}
