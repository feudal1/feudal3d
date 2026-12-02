// 生成两级复合平面铰链示例：第一级四杆的共用摇杆兼任第二级输入曲柄，输出为末级摇杆。
// 用法：npx tsx scripts/build-compound-linkage.mts
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

type V = { x: number; y: number };
const add = (a: V, b: V): V => ({ x: a.x + b.x, y: a.y + b.y });
const polar = (origin: V, r: number, deg: number): V => ({
  x: origin.x + r * Math.cos((deg * Math.PI) / 180),
  y: origin.y + r * Math.sin((deg * Math.PI) / 180),
});
const angleOf = (a: V, b: V) => Math.atan2(b.y - a.y, b.x - a.x);

function circleHits(p: V, r1: number, q: V, r2: number): V[] {
  const dx = q.x - p.x, dy = q.y - p.y;
  const d = Math.hypot(dx, dy);
  const a = (r1 * r1 - r2 * r2 + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, r1 * r1 - a * a));
  const xm = p.x + (a * dx) / d, ym = p.y + (a * dy) / d;
  const rx = (-dy * h) / d, ry = (dx * h) / d;
  return [{ x: xm + rx, y: ym + ry }, { x: xm - rx, y: ym - ry }];
}

function transformAt(p: V, angleRad: number, zMm: number): number[] {
  const c = Math.cos(angleRad), s = Math.sin(angleRad);
  return [c, s, 0, -s, c, 0, 0, 0, 1, p.x / 1000, p.y / 1000, zMm / 1000, 1];
}

const O1: V = { x: 0, y: 0 };
const O2: V = { x: 100, y: 0 };
const O3: V = { x: 160, y: 0 };
const crankR = 30, coupler1L = 80, rocker1R = 70;
const stage2CrankR = 40, coupler2L = 60, rocker2R = 45;
const crankDeg = 60;
const B = polar(O1, crankR, crankDeg);
const Q = circleHits(B, coupler1L, O2, rocker1R)[0];
const rocker1Ang = angleOf(O2, Q);
const R = add(O2, { x: stage2CrankR * Math.cos(rocker1Ang), y: stage2CrankR * Math.sin(rocker1Ang) });
const S = circleHits(R, coupler2L, O3, rocker2R)[0];

const comp = (id: string, fixed: boolean, transformSI: number[]) => ({
  id, parentId: "", name: id, path: `feudal3d:${id}`, configuration: "默认",
  assembly: false, suppressed: false, hidden: false, fixed, transformSI,
});
const ent = (componentId: string, p: V) => ({
  componentId, type: "reference", parametersSI: [p.x / 1000, p.y / 1000], parametersFrame: "local",
});
const mate = (id: string, a: string, ap: V, b: string, bp: V) => ({
  id, scope: "", name: id, type: "feudal3dHINGE", alignment: "swMateAlignALIGNED", suppressed: false,
  entities: [ent(a, ap), ent(b, bp)],
});

const rectLoop = (x0: number, y0: number, x1: number, y1: number) => [
  [x0, y0], [x1, y0], [x1, y1], [x0, y1],
];
const discLoop = (cx: number, cy: number, r: number, n = 16) => Array.from({ length: n }, (_, i) => {
  const a = (i / n) * Math.PI * 2;
  return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
});
const extrusion = (name: string, loop: number[][], z0: number, depth: number, color: string) => ({
  type: "extrusion", name, color,
  origin: [0, 0, z0], x: [1, 0, 0], y: [0, 1, 0], axis: [0, 0, 1], depth,
  loops: [loop],
});
const barBodies = (label: string, length: number, holes: number[], color: string) => [
  extrusion(`${label}杆身`, rectLoop(-7, -5.5, length + 7, 5.5), 0, 4.5, color),
  ...holes.map(x => extrusion(`${label}铰点${x}`, discLoop(x, 0, 3.2), 4.5, 1.4, "#26313a")),
];
const groundBodies = () => [
  extrusion("机架底板", rectLoop(-22, -11, 182, 11), -7, 7, "#5f6f7a"),
  ...[O1, O2, O3].map((p, i) => extrusion(`机架铰座${i + 1}`, discLoop(p.x, p.y, 6.5), 0, 3, "#42505a")),
];

const inputTransform = transformAt(O1, (crankDeg * Math.PI) / 180, 0);
const components = [
  comp("机架", true, transformAt({ x: 0, y: 0 }, 0, 0)),
  comp("输入曲柄", false, inputTransform),
  comp("一级连杆", false, transformAt(B, angleOf(B, Q), 6)),
  comp("共用摇杆", false, transformAt(O2, rocker1Ang, 0)),
  comp("二级连杆", false, transformAt(R, angleOf(R, S), 11)),
  comp("输出摇杆", false, transformAt(O3, angleOf(O3, S), 0)),
];
const mates = [
  mate("铰链 O1 机架-输入曲柄", "机架", O1, "输入曲柄", { x: 0, y: 0 }),
  mate("铰链 B 输入曲柄-一级连杆", "输入曲柄", { x: crankR, y: 0 }, "一级连杆", { x: 0, y: 0 }),
  mate("铰链 Q 一级连杆-共用摇杆", "一级连杆", { x: coupler1L, y: 0 }, "共用摇杆", { x: rocker1R, y: 0 }),
  mate("铰链 O2 共用摇杆-机架", "共用摇杆", { x: 0, y: 0 }, "机架", O2),
  mate("铰链 R 共用摇杆-二级连杆", "共用摇杆", { x: stage2CrankR, y: 0 }, "二级连杆", { x: 0, y: 0 }),
  mate("铰链 S 二级连杆-输出摇杆", "二级连杆", { x: coupler2L, y: 0 }, "输出摇杆", { x: rocker2R, y: 0 }),
  mate("铰链 O3 输出摇杆-机架", "输出摇杆", { x: 0, y: 0 }, "机架", O3),
];
const parts = {
  "feudal3d:机架|默认": { nativeBodies: groundBodies() },
  "feudal3d:输入曲柄|默认": { nativeBodies: barBodies("输入曲柄", crankR, [0, crankR], "#e07b39") },
  "feudal3d:一级连杆|默认": { nativeBodies: barBodies("一级连杆", coupler1L, [0, coupler1L], "#4f9dd2") },
  "feudal3d:共用摇杆|默认": { nativeBodies: barBodies("共用摇杆", rocker1R, [0, stage2CrankR, rocker1R], "#72a95c") },
  "feudal3d:二级连杆|默认": { nativeBodies: barBodies("二级连杆", coupler2L, [0, coupler2L], "#b57bc8") },
  "feudal3d:输出摇杆|默认": { nativeBodies: barBodies("输出摇杆", rocker2R, [0, rocker2R], "#d95f59") },
};

const out = join(dirname(fileURLToPath(import.meta.url)), "..", "examples", "compound-linkage", "compound-sixbar.f3d.json");
const snapshot = {
  format: "feudal3d-assembly-2",
  name: "两级复合连杆机构 · 四杆串四杆",
  sourcePath: "examples/compound-linkage/compound-sixbar.f3d.json",
  configuration: "默认",
  capturedAt: new Date().toISOString(),
  components,
  mates,
  motors: [{
    id: "motor-input-crank",
    name: "输入曲柄",
    componentId: "输入曲柄",
    axis: "z",
    angleDeg: 0,
    speedDegPerSec: 36,
    baseTransformSI: inputTransform,
  }],
  warnings: [
    "两级复合平面铰链示例：输入曲柄 → 一级四杆 → 共用摇杆 → 二级四杆 → 输出摇杆。",
    "共用摇杆上的 R 点是第二级输入半径 40mm，Q 点是第一级摇杆半径 70mm；电机绑定输入曲柄，可整圈连续驱动。",
  ],
  purchased: [],
  interferenceRules: [],
  parts,
};
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify(snapshot));
console.log(`写出 ${out}`);
console.log(`一级 Q=(${Q.x.toFixed(2)},${Q.y.toFixed(2)})  二级 R=(${R.x.toFixed(2)},${R.y.toFixed(2)})  S=(${S.x.toFixed(2)},${S.y.toFixed(2)})`);
