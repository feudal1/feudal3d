import Module from "manifold-3d";
import { readFileSync } from "node:fs";
import * as THREE from "three";
import { evaluateNativeBody, travelRange } from "../src/feudal3dSolidKernel";
import { worldMatrix } from "../src/feudal3dNative";

const kernel = await Module();
kernel.setup();
const doc = JSON.parse(readFileSync("examples/quadruped/quadruped.f3d.json", "utf8"));

const compOf = (id: string) => doc.components.find((c: { id: string }) => c.id === id);
const partOf = (comp: { path: string; configuration: string }) => doc.parts[`${comp.path}|${comp.configuration}`];

// 世界坐标烘焙网格：直接把组件变换烘进顶点，baseMatrix 用单位阵
const worldMesh = (id: string) => {
  const c = compOf(id);
  if (!c) { console.log("找不到组件:", id); return null; }
  const part = partOf(c);
  const m = worldMatrix(c.transformSI);
  return part.nativeBodies.map((b: { name: string; evaluated?: { positions: number[]; indices: number[] } } & Parameters<typeof evaluateNativeBody>[1], i: number) => {
    const ev = b.evaluated ?? evaluateNativeBody(kernel, b);
    const pos = ev.positions.slice();
    const v = new THREE.Vector3();
    for (let k = 0; k < pos.length; k += 3) { v.set(pos[k], pos[k + 1], pos[k + 2]).applyMatrix4(m); pos[k] = v.x; pos[k + 1] = v.y; pos[k + 2] = v.z; }
    return { name: `${id}/${b.name || i}`, positions: pos, indices: ev.indices };
  });
};

const yaw = -Math.PI / 4, anchor = [118, -87];
const u = [Math.cos(yaw), Math.sin(yaw)], t = [-u[1], u[0]];
const hipZ = 182;
const hipWorld = [anchor[0] + u[0] * 60, anchor[1] + u[1] * 60, hipZ];
console.log("髋点世界:", hipWorld.map(v => v.toFixed(1)).join(","), "髋轴向:", t.map(v => v.toFixed(3)).join(","));

// 旋转总成：大腿及以下整段（髋/膝85H、小腿、脚掌、线束都随髋轴转；轴孔枢轴接触随总成不算干涉）
const moveIds = ["右前镂空大腿", "右前髋俯仰舵机（HTD-85H）", "右前膝俯仰舵机（HTD-85H）", "右前小腿", "右前脚掌", "右前关节总线线束"];
const moving = moveIds.flatMap(id => worldMesh(id) ?? []);
// 静止件：髋桥、偏航舵机、底盘、顶盖
const staticIds = ["右前髋桥", "右前偏航舵机（HTD-45H）", "底盘", "检修顶盖"];
const statics = staticIds.flatMap(id => (worldMesh(id) ?? []).map(m => ({ ...m, matrix: [1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1] })));

console.log(`运动 ${moving.length} 体，静止 ${statics.length} 体，扫掠 ±180°...`);
const res = travelRange(kernel, {
  moving: moving.map(({ positions, indices }) => ({ positions, indices })),
  baseMatrix: [1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1],
  axis: [t[0], t[1], 0] as [number, number, number],
  pivot: hipWorld as [number, number, number],
  statics: statics.map(({ name, positions, indices, matrix }) => ({ name, positions, indices, matrix })),
  maxDeg: 180, stepDeg: 2,
});
console.log("自由行程:", res.minDeg.toFixed(1), "~", res.maxDeg.toFixed(1), "°");
if (res.minContact) console.log("  负向触:", res.minContact);
if (res.maxContact) console.log("  正向触:", res.maxContact);
console.log("  静止已贴(不算撞):", res.attached.join(", ") || "无");
for (const s of res.skipped) console.log("  跳过:", s.name, s.reason);
