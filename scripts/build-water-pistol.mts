// 机械水枪（3D 打印）→ Feudal3D 装配 + 分件 STL
// 目标：徒手一握，连贯水柱大约 2 m。缸径 Ø20、行程 30 mm、喷口 Ø2.2（收敛锥进口，水柱更聚）。
// 用法：npx tsx scripts/build-water-pistol.mts <输出.f3d.json>
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import Module from "manifold-3d";
import type { NativeBody, NativeOperation } from "../src/feudal3dNative.ts";
import { evaluateNativeBody } from "../src/feudal3dSolidKernel.ts";

const X: number[] = [1, 0, 0];
const Y: number[] = [0, 1, 0];
const Z: number[] = [0, 0, 1];
const r3 = (v: number) => +v.toFixed(3);

// —— 性能与配合（mm）——
const BORE = 20;
const STROKE = 30;
const FACE = 16; // 待发时活塞前端的世界 x
const BORE_END = 56;
const BARREL_R = 13.5;
const OUTLET_X = 74;
const INLET_X = 50;
const NOZZLE_Y = 8.5;
const MUZZLE = 106;
const PIVOT = { x: -30, y: -28 };
const PIN = { x: FACE - 68, y: 0 }; // 活塞销，待发（后移 4 mm 换 30 mm 行程）
const BAND_A = { x: FACE - 76, y: -8, z: 0 };
const BAND_B = { x: -86, y: -28, z: 6 };

const pinDx = PIN.x - PIVOT.x;
const pinDy = PIN.y - PIVOT.y;
const pinLen = Math.hypot(pinDx, pinDy);
const phi = Math.atan2(-pinDx / pinLen, pinDy / pinLen);

function rectLoop(cx: number, cy: number, w: number, h: number): number[][] {
  const x0 = cx - w / 2, x1 = cx + w / 2, y0 = cy - h / 2, y1 = cy + h / 2;
  return [[r3(x0), r3(y0)], [r3(x1), r3(y0)], [r3(x1), r3(y1)], [r3(x0), r3(y1)]];
}
function circleLoop(cx: number, cy: number, r: number, n = 48): number[][] {
  const pts: number[][] = [];
  for (let i = 0; i < n; i++) {
    const t = (2 * Math.PI * i) / n;
    pts.push([r3(cx + r * Math.cos(t)), r3(cy + r * Math.sin(t))]);
  }
  return pts;
}

function boxOp(
  id: string, name: string,
  cx: number, cy: number, cz: number,
  axis: number[], depth: number, width: number, height: number,
  type: "addBox" | "cutBox" = "addBox",
): NativeOperation {
  const [ax, ay, az] = axis;
  return {
    id, name, type,
    origin: [cx - ax * depth / 2, cy - ay * depth / 2, cz - az * depth / 2],
    axis, depth, diameter: 0, width, height,
  };
}
/** 世界尺寸 sx,sy,sz，盒子中心。 */
function boxX(id: string, name: string, cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, type: "addBox" | "cutBox" = "addBox") {
  return boxOp(id, name, cx, cy, cz, X, sx, sz, sy, type);
}
function boxY(id: string, name: string, cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, type: "addBox" | "cutBox" = "addBox") {
  return boxOp(id, name, cx, cy, cz, Y, sy, sx, sz, type);
}
function boxZ(id: string, name: string, cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, type: "addBox" | "cutBox" = "addBox") {
  return boxOp(id, name, cx, cy, cz, Z, sz, sx, sy, type);
}
function cylOp(
  id: string, name: string,
  ox: number, oy: number, oz: number,
  axis: number[], depth: number, diameter: number,
  type: "addCylinder" | "cutCylinder" = "addCylinder",
): NativeOperation {
  return { id, name, type, origin: [ox, oy, oz], axis, depth, diameter, width: 0, height: 0 };
}
function revCut(id: string, name: string, ox: number, oy: number, oz: number, axis: number[], radial: number[], loop: number[][]): NativeOperation {
  const y = [
    axis[1] * radial[2] - axis[2] * radial[1],
    axis[2] * radial[0] - axis[0] * radial[2],
    axis[0] * radial[1] - axis[1] * radial[0],
  ];
  return {
    id, name, type: "cutRevolve",
    origin: [ox, oy, oz], axis, depth: 1, diameter: 0, width: 0, height: 0,
    profile: { x: radial, y, loops: [loop] },
  };
}

function extrudeCircle(name: string, ox: number, oy: number, oz: number, axis: number[], depth: number, diameter: number, color: string): NativeBody {
  const helper = Math.abs(axis[1]) < 0.9 ? Y : X;
  const sx = cross(helper, axis);
  norm(sx);
  const sy = cross(axis, sx);
  return {
    type: "extrusion", name, color,
    origin: [ox, oy, oz], x: sx, y: sy, axis, depth,
    loops: [circleLoop(0, 0, diameter / 2)],
  };
}
function cross(a: number[], b: number[]) {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}
function norm(a: number[]) {
  const l = Math.hypot(a[0], a[1], a[2]);
  a[0] /= l; a[1] /= l; a[2] /= l;
}

function sphere(name: string, cx: number, cy: number, cz: number, radius: number, color: string): NativeBody {
  const n = 18;
  const profile: number[][] = [];
  for (let i = 0; i <= n; i++) {
    const a = (Math.PI * i) / n;
    profile.push([r3(Math.max(0.08, Math.sin(a) * radius)), r3(Math.cos(a) * radius)]);
  }
  return { type: "revolve", name, color, origin: [cx, cy - 0, cz], x: X, axis: Y, profile, segments: 28 };
}
function ring(name: string, cx: number, cy: number, cz: number, axis: number[], radial: number[], R: number, cs: number, color: string): NativeBody {
  const n = 14;
  const profile: number[][] = [];
  for (let i = 0; i < n; i++) {
    const a = (2 * Math.PI * i) / n;
    profile.push([r3(R + (cs / 2) * Math.cos(a)), r3((cs / 2) * Math.sin(a))]);
  }
  const y = cross(radial, axis);
  return { type: "revolve", name, color, origin: [cx, cy, cz], x: radial, axis, profile, segments: 40 };
}

// ========== 泵体（承压件，固定）==========
const pumpOps: NativeOperation[] = [
  boxX("block", "阀块", 67, -4, 0, 46, 40, 30),
  cylOp("nozzle", "枪口凸台", 88, NOZZLE_Y, 0, X, 18, 14),
  cylOp("nipple", "进水嘴", INLET_X, -24, 0, [0, -1, 0], 8, 10),
  cylOp("boss-a", "握把螺柱A", 14, -11.5, 0, [0, -1, 0], 8.5, 12),
  cylOp("boss-b", "握把螺柱B", 34, -11.5, 0, [0, -1, 0], 8.5, 12),
  boxX("rib", "准星肋", 24, 15, 0, 32, 6, 5),
  cylOp("bore", `缸孔 Ø${BORE}`, -1, 0, 0, X, BORE_END + 1, BORE, "cutCylinder"),
  revCut("chamfer", "缸口倒角", 0, 0, 0, X, Y, [[10, -0.6], [12.4, -0.6], [10, 2.4]]),
  cylOp("transfer", "前移流道", 54, 0, 0, X, 22, 6.5, "cutCylinder"),
  cylOp("out-seat", "出水阀座", OUTLET_X, -1, 0, Y, 6.2, 4.2, "cutCylinder"),
  cylOp("out-pocket", "出水钢珠腔", OUTLET_X, 5.2, 0, Y, 12, 9, "cutCylinder"),
  cylOp("gallery", "喷口流道", 72, NOZZLE_Y, 0, X, 28, 4.5, "cutCylinder"),
  cylOp("socket", "喷嘴座", 97.5, NOZZLE_Y, 0, X, 10, 8.35, "cutCylinder"),
  cylOp("in-seat", "进水阀座", INLET_X, -16, 0, [0, -1, 0], 8, 4.2, "cutCylinder"),
  cylOp("in-pocket", "进水钢珠腔", INLET_X, -16, 0, Y, 8, 9, "cutCylinder"),
  cylOp("in-thru", "进水嘴孔", INLET_X, -18, 0, [0, -1, 0], 22, 5, "cutCylinder"),
  cylOp("bridge", "进水珠挡销", INLET_X, -8.2, -10, Z, 20, 2.6),
  cylOp("tap-a", "握把螺纹A", 14, -20.6, 0, Y, 7, 2.8, "cutCylinder"),
  cylOp("tap-b", "握把螺纹B", 34, -20.6, 0, Y, 7, 2.8, "cutCylinder"),
  cylOp("cap-tap-a", "阀盖螺纹A", 64, 16.6, 10, [0, -1, 0], 10, 2.8, "cutCylinder"),
  cylOp("cap-tap-b", "阀盖螺纹B", 64, 16.6, -10, [0, -1, 0], 10, 2.8, "cutCylinder"),
  cylOp("lid-tap-a", "水箱螺纹A", 64, -24.6, 12, Y, 10, 2.8, "cutCylinder"),
  cylOp("lid-tap-b", "水箱螺纹B", 64, -24.6, -12, Y, 10, 2.8, "cutCylinder"),
];
const pump: NativeBody = {
  type: "extrusion", name: "枪管", color: "#2f6f8f",
  origin: [0, 0, 0], x: Y, y: Z, axis: X, depth: 64,
  loops: [circleLoop(0, 0, BARREL_R)],
  operations: pumpOps,
};

// ========== 活塞（局部：前端面 x=0，杆向 -X）==========
const pistonOps: NativeOperation[] = [
  cylOp("land-f", "前台肩", -3.6, 0, 0, X, 3.6, 19.1),
  cylOp("land-r", "后台肩", -14, 0, 0, X, 7.8, 19.1),
  cylOp("groove", "密封槽底", -6.5, 0, 0, X, 3.2, 16.8),
  boxX("tang", "扁榫", -73, 0, 0, 34, 12, 4.6),
  cylOp("knob", "拉环", -90, 0, 0, X, 14, 14),
  cylOp("pin-hole", "活塞销孔", PIN.x - FACE, 0, -6, Z, 12, 3.6, "cutCylinder"),
  cylOp("band-hole", "皮筋孔", BAND_A.x - FACE, -7, 0, Y, 14, 3.5, "cutCylinder"),
];
const piston: NativeBody = {
  type: "extrusion", name: "活塞杆", color: "#efe6d6",
  origin: [-72, 0, 0], x: Y, y: Z, axis: X, depth: 64,
  loops: [circleLoop(0, 0, 4)],
  operations: pistonOps,
};

// ========== 喷嘴嵌件（胶入或轻压入）==========
const nozzle: NativeBody = {
  type: "extrusion", name: "喷嘴体", color: "#d7e2ea",
  origin: [98, NOZZLE_Y, 0], x: Y, y: Z, axis: X, depth: 8.4,
  loops: [circleLoop(0, 0, 4.075)],
  operations: [
    cylOp("flange", "喷嘴凸缘", 106.15, NOZZLE_Y, 0, X, 3, 12),
    cylOp("orifice", "喷口喉部 Ø2.2", 97.4, NOZZLE_Y, 0, X, 12, 2.2, "cutCylinder"),
    revCut("funnel", "收敛锥", 97.6, NOZZLE_Y, 0, X, Y, [[1.08, 0.4], [1.08, 5.8], [2.32, 0.4]]),
  ],
};

// ========== 阀盖 ==========
const cap: NativeBody = {
  type: "extrusion", name: "阀盖板", color: "#3d4c5c",
  origin: [74, 16.35, 0], x: X, y: Z, axis: Y, depth: 6.4,
  loops: [rectLoop(0, 0, 28, 32)],
  operations: [
    cylOp("stop", "钢珠限位", OUTLET_X, 12.15, 0, Y, 6, 8.2),
    revCut("oring-g", "阀盖密封槽", OUTLET_X, 16.35, 0, Y, X, [[7, -0.35], [9, -0.35], [9, 1.15], [7, 1.15]]),
    cylOp("cb-a", "沉头A", 64, 23.2, 10, [0, -1, 0], 2.6, 6.2, "cutCylinder"),
    cylOp("cb-b", "沉头B", 64, 23.2, -10, [0, -1, 0], 2.6, 6.2, "cutCylinder"),
    cylOp("clr-a", "过孔A", 64, 23.2, 10, [0, -1, 0], 12, 3.4, "cutCylinder"),
    cylOp("clr-b", "过孔B", 64, 23.2, -10, [0, -1, 0], 12, 3.4, "cutCylinder"),
  ],
};

// ========== 扳机（局部：枢轴在原点，+Y 指向活塞销）==========
const trigger: NativeBody = {
  type: "extrusion", name: "扳机板", color: "#1c1c1c",
  origin: [0, 0, -7], x: X, y: Y, axis: Z, depth: 14,
  loops: [rectLoop(0, -42, 12, 64)],
  operations: [
    boxZ("pad", "指托", 2, -58, 0, 18, 18, 14),
    boxZ("arm-l", "左叉", 0, 14, 5.8, 8, 48, 3.2),
    boxZ("arm-r", "右叉", 0, 14, -5.8, 8, 48, 3.2),
    boxZ("slot", "销槽", 0, 31.5, 0, 3.8, 12.5, 16, "cutBox"),
    cylOp("pivot", "枢轴孔", 0, 0, -10, Z, 20, 3.5, "cutCylinder"),
  ],
};

// ========== 握把 ==========
const frameOps: NativeOperation[] = [
  boxZ("grip", "握把", -54, -73, 0, 32, 86, 24),
  boxZ("groove-1", "指槽1", -36, -62, 0, 8, 8, 26, "cutBox"),
  boxZ("groove-2", "指槽2", -36, -78, 0, 8, 8, 26, "cutBox"),
  boxZ("groove-3", "指槽3", -36, -94, 0, 8, 8, 26, "cutBox"),
  boxZ("guard-f", "护圈前梁", 24, -72, 0, 8, 64, 10),
  boxZ("guard-b", "护圈下梁", -8, -100, 0, 72, 8, 10),
  boxZ("lug-l", "枢轴耳左", PIVOT.x, PIVOT.y, 10.5, 20, 20, 4),
  boxZ("lug-r", "枢轴耳右", PIVOT.x, PIVOT.y, -10.5, 20, 20, 4),
  boxZ("bridge-l", "耳梁左", -36, -26, 10.5, 48, 12, 4),
  boxZ("bridge-r", "耳梁右", -36, -26, -10.5, 48, 12, 4),
  boxZ("rail-l", "侧梁左", -4, -24, 11, 28, 8, 4),
  boxZ("rail-r", "侧梁右", -4, -24, -11, 28, 8, 4),
  boxZ("tail", "尾杆", -70, -30, 0, 36, 16, 8),
  boxZ("tail-web", "尾板", -62, -28, 0, 20, 18, 24),
  boxZ("hook", "皮筋钩", -86, -28, 0, 12, 18, 8),
  cylOp("hook-hole", "皮筋钩孔", BAND_B.x, BAND_B.y, -8, Z, 16, 5, "cutCylinder"),
  cylOp("pivot-hole", "枢轴孔", PIVOT.x, PIVOT.y, -16, Z, 32, 3.5, "cutCylinder"),
  cylOp("screw-a", "握把过孔A", 14, -25, 0, Y, 8, 3.4, "cutCylinder"),
  cylOp("screw-b", "握把过孔B", 34, -25, 0, Y, 8, 3.4, "cutCylinder"),
];
const frame: NativeBody = {
  type: "extrusion", name: "底板", color: "#243044",
  origin: [21, -24.3, 0], x: X, y: Z, axis: Y, depth: 4,
  loops: [rectLoop(0, 0, 38, 32)],
  operations: frameOps,
};

// ========== 水箱 ==========
const tank: NativeBody = {
  type: "extrusion", name: "水箱外壳", color: "#8ecae6",
  origin: [63, -118.8, 0], x: X, y: Z, axis: Y, depth: 88,
  loops: [rectLoop(0, 0, 54, 40)],
  operations: [
    boxY("cavity", "内腔", 63, -71.7, 0, 48.8, 87.4, 34.8, "cutBox"),
    cylOp("boss-l", "盖螺柱左", 44, -46, 15.2, Y, 16, 8),
    cylOp("boss-r", "盖螺柱右", 80, -46, -15.2, Y, 16, 8),
    cylOp("tap-l", "盖螺纹左", 44, -29.2, 15.2, [0, -1, 0], 12, 2.8, "cutCylinder"),
    cylOp("tap-r", "盖螺纹右", 80, -29.2, -15.2, [0, -1, 0], 12, 2.8, "cutCylinder"),
  ],
};

// ========== 水箱盖 ==========
const lid: NativeBody = {
  type: "extrusion", name: "盖板", color: "#d6e4ee",
  origin: [63, -30.4, 0], x: X, y: Z, axis: Y, depth: 6,
  loops: [rectLoop(0, 0, 62, 48)],
  operations: [
    boxY("skirt", "止口", 63, -35.2, 0, 48, 12, 34),
    boxY("skirt-in", "止口内腔", 63, -36.4, 0, 42, 11.4, 28, "cutBox"),
    cylOp("tube-boss", "吸管根", INLET_X, -36.5, 0, Y, 7.5, 14),
    cylOp("tube", "吸水管", INLET_X, -35, 0, [0, -1, 0], 77, 8),
    cylOp("nipple-hole", "进水嘴孔", INLET_X, -24, 0, [0, -1, 0], 10, 10.6, "cutCylinder"),
    cylOp("tube-id", "吸管孔", INLET_X, -33.2, 0, [0, -1, 0], 80, 5, "cutCylinder"),
    revCut("face-g", "端面密封槽", INLET_X, -24.4, 0, [0, -1, 0], X, [[7, -0.3], [9, -0.3], [9, 1.15], [7, 1.15]]),
    cylOp("fill", "加水口", 72, -24, 0, [0, -1, 0], 8, 16.6, "cutCylinder"),
    cylOp("vent", "通气孔", 90, -24, 8, [0, -1, 0], 8, 2, "cutCylinder"),
    cylOp("clr-a", "泵体过孔A", 64, -24, 12, [0, -1, 0], 8, 3.4, "cutCylinder"),
    cylOp("clr-b", "泵体过孔B", 64, -24, -12, [0, -1, 0], 8, 3.4, "cutCylinder"),
    cylOp("cup-a", "箱体过孔A", 44, -24, 15.2, [0, -1, 0], 8, 3.4, "cutCylinder"),
    cylOp("cup-b", "箱体过孔B", 80, -24, -15.2, [0, -1, 0], 8, 3.4, "cutCylinder"),
    cylOp("notch-a", "止口让位A", 44, -28, 15.2, [0, -1, 0], 16, 12, "cutCylinder"),
    cylOp("notch-b", "止口让位B", 80, -28, -15.2, [0, -1, 0], 16, 12, "cutCylinder"),
  ],
};

// ========== 加水塞 ==========
const plug: NativeBody = {
  type: "extrusion", name: "塞杆", color: "#f2f4f6",
  origin: [72, -32.8, 0], x: X, y: Z, axis: Y, depth: 8.7,
  loops: [circleLoop(0, 0, 7.5)],
  operations: [
    cylOp("flange", "塞沿", 72, -24.25, 0, Y, 3.4, 24),
    boxY("tab", "提耳", 72, -19.6, 9, 8, 3, 10),
    revCut("plug-g", "塞密封槽", 72, -29.6, 0, Y, X, [[7.15, 0], [8.3, 0], [8.3, 2.2], [7.15, 2.2]]),
    cylOp("vent", "塞通气", 72, -20.6, 0, [0, -1, 0], 14, 2, "cutCylinder"),
  ],
};

// ========== 销、钢珠、密封圈、皮筋（后三者不打印）==========
const pivotPin = extrudeCircle("枢轴销", PIVOT.x, PIVOT.y, -13, Z, 26, 3.15, "#222");
const pistonPin = extrudeCircle("活塞销", PIN.x, PIN.y, -9, Z, 18, 3.15, "#222");
const ballOut = sphere("出水钢珠", OUTLET_X, 7.7, 0, 3, "#9aa3ad");
const ballIn = sphere("进水钢珠", INLET_X, -13.5, 0, 3, "#9aa3ad");
const oringPiston = ring("活塞密封圈", FACE - 4.9, 0, 0, X, Y, 9.4, 2, "#d64545");
const oringCap = ring("阀盖密封圈", OUTLET_X, 16.7, 0, Y, X, 8, 1.5, "#d64545");
const oringLid = ring("水箱密封圈", INLET_X, -24.15, 0, Y, X, 8, 1.5, "#d64545");
const oringPlug = ring("水塞密封圈", 72, -28.5, 0, Y, X, 7.9, 1.5, "#d64545");

const bandVec = [BAND_B.x - BAND_A.x, BAND_B.y - BAND_A.y, BAND_B.z - BAND_A.z];
const bandLen = Math.hypot(bandVec[0], bandVec[1], bandVec[2]);
const band = extrudeCircle("橡皮筋", BAND_A.x, BAND_A.y, BAND_A.z, bandVec.map((v) => v / bandLen), bandLen, 2.2, "#c9862a");

type PartSpec = {
  id: string;
  name: string;
  fixed: boolean;
  print: boolean;
  /** 打印时把模型轴转到 Z 朝上。 */
  printMap?: (x: number, y: number, z: number) => [number, number, number];
  pivot: [number, number, number];
  rotateZ?: number;
  bodies: NativeBody[];
};

const parts: PartSpec[] = [
  { id: "泵体-1", name: "泵体", fixed: true, print: true, printMap: (x, y, z) => [y, z, x], pivot: [0, 0, 0], bodies: [pump] },
  { id: "活塞-1", name: "活塞", fixed: false, print: true, printMap: (x, y, z) => [y, z, -x], pivot: [FACE, 0, 0], bodies: [piston] },
  { id: "喷嘴-1", name: "喷嘴", fixed: false, print: true, printMap: (x, y, z) => [y, z, -x], pivot: [0, 0, 0], bodies: [nozzle] },
  { id: "阀盖-1", name: "阀盖", fixed: false, print: true, pivot: [0, 0, 0], bodies: [cap] },
  { id: "扳机-1", name: "扳机", fixed: false, print: true, pivot: [PIVOT.x, PIVOT.y, 0], rotateZ: phi, bodies: [trigger] },
  { id: "握把-1", name: "握把", fixed: false, print: true, pivot: [0, 0, 0], bodies: [frame] },
  { id: "水箱-1", name: "水箱", fixed: false, print: true, printMap: (x, y, z) => [x, z, -y], pivot: [0, 0, 0], bodies: [tank] },
  { id: "水箱盖-1", name: "水箱盖", fixed: false, print: true, printMap: (x, y, z) => [x, z, -y], pivot: [0, 0, 0], bodies: [lid] },
  { id: "加水塞-1", name: "加水塞", fixed: false, print: true, printMap: (x, y, z) => [x, z, -y], pivot: [0, 0, 0], bodies: [plug] },
  { id: "枢轴销-1", name: "枢轴销", fixed: false, print: true, printMap: (x, y, z) => [x, y, z], pivot: [0, 0, 0], bodies: [pivotPin] },
  { id: "活塞销-1", name: "活塞销", fixed: false, print: true, printMap: (x, y, z) => [x, y, z], pivot: [0, 0, 0], bodies: [pistonPin] },
  { id: "出水钢珠-1", name: "出水钢珠", fixed: false, print: false, pivot: [0, 0, 0], bodies: [ballOut] },
  { id: "进水钢珠-1", name: "进水钢珠", fixed: false, print: false, pivot: [0, 0, 0], bodies: [ballIn] },
  { id: "活塞密封圈-1", name: "活塞密封圈", fixed: false, print: false, pivot: [0, 0, 0], bodies: [oringPiston] },
  { id: "阀盖密封圈-1", name: "阀盖密封圈", fixed: false, print: false, pivot: [0, 0, 0], bodies: [oringCap] },
  { id: "水箱密封圈-1", name: "水箱密封圈", fixed: false, print: false, pivot: [0, 0, 0], bodies: [oringLid] },
  { id: "水塞密封圈-1", name: "水塞密封圈", fixed: false, print: false, pivot: [0, 0, 0], bodies: [oringPlug] },
  { id: "橡皮筋-1", name: "橡皮筋", fixed: false, print: false, pivot: [0, 0, 0], bodies: [band] },
];

function transformOf(part: PartSpec) {
  const t = phiOf(part.rotateZ ?? 0);
  t[9] = part.pivot[0] / 1000;
  t[10] = part.pivot[1] / 1000;
  t[11] = part.pivot[2] / 1000;
  return t;
}
function phiOf(angle: number) {
  const c = Math.cos(angle), s = Math.sin(angle);
  return [c, s, 0, -s, c, 0, 0, 0, 1, 0, 0, 0, 1];
}
function bake(pos: number[], t: number[]) {
  const out: number[] = [];
  for (let i = 0; i < pos.length; i += 3) {
    const x = pos[i], y = pos[i + 1], z = pos[i + 2];
    out.push(
      t[0] * x + t[3] * y + t[6] * z + t[9] * 1000,
      t[1] * x + t[4] * y + t[7] * z + t[10] * 1000,
      t[2] * x + t[5] * y + t[8] * z + t[11] * 1000,
    );
  }
  return out;
}
function dropToBed(pos: number[], map?: (x: number, y: number, z: number) => [number, number, number]) {
  const out: number[] = [];
  for (let i = 0; i < pos.length; i += 3) {
    const p = map ? map(pos[i], pos[i + 1], pos[i + 2]) : [pos[i], pos[i + 1], pos[i + 2]] as [number, number, number];
    out.push(p[0], p[1], p[2]);
  }
  let minZ = Infinity;
  for (let i = 2; i < out.length; i += 3) minZ = Math.min(minZ, out[i]);
  for (let i = 2; i < out.length; i += 3) out[i] -= minZ;
  return out;
}

function writeBinarySTL(path: string, positions: number[], indices: number[]) {
  const triCount = indices.length / 3;
  const buffer = new ArrayBuffer(84 + triCount * 50);
  const view = new DataView(buffer);
  const header = "feudal3d water pistol";
  for (let i = 0; i < header.length && i < 80; i++) view.setUint8(i, header.charCodeAt(i));
  view.setUint32(80, triCount, true);
  const px = (tri: number, v: number) => positions[indices[tri * 3 + v] * 3];
  const py = (tri: number, v: number) => positions[indices[tri * 3 + v] * 3 + 1];
  const pz = (tri: number, v: number) => positions[indices[tri * 3 + v] * 3 + 2];
  let off = 84;
  for (let t = 0; t < triCount; t++) {
    const ux = px(t, 1) - px(t, 0), uy = py(t, 1) - py(t, 0), uz = pz(t, 1) - pz(t, 0);
    const vx = px(t, 2) - px(t, 0), vy = py(t, 2) - py(t, 0), vz = pz(t, 2) - pz(t, 0);
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz);
    if (len > 1e-12) { nx /= len; ny /= len; nz /= len; } else nx = ny = nz = 0;
    view.setFloat32(off, nx, true); view.setFloat32(off + 4, ny, true); view.setFloat32(off + 8, nz, true);
    off += 12;
    for (let v = 0; v < 3; v++) {
      view.setFloat32(off, px(t, v), true);
      view.setFloat32(off + 4, py(t, v), true);
      view.setFloat32(off + 8, pz(t, v), true);
      off += 12;
    }
    view.setUint16(off, 0, true);
    off += 2;
  }
  writeFileSync(path, Buffer.from(buffer));
}

function vacuumRange(speed: number, thetaDeg: number, muzzleY = 1) {
  const th = (thetaDeg * Math.PI) / 180;
  const vx = speed * Math.cos(th);
  const vy = speed * Math.sin(th);
  const t = (vy + Math.sqrt(vy * vy + 19.6 * muzzleY)) / 9.8;
  return vx * t;
}

const kernel = await (Module as unknown as () => Promise<{ setup: () => void }>)();
kernel.setup();
const k = kernel as never;

const configuration = "默认";
const components = [];
const partRows: Record<string, { nativeBodies: NativeBody[] }> = {};
const positions: number[] = [];
const indices: number[] = [];
const printable: { name: string; pos: number[]; idx: number[] }[] = [];

for (const part of parts) {
  const t = transformOf(part);
  const nativeBodies = part.bodies.map((body) => {
    const mesh = evaluateNativeBody(k, body);
    console.log(`${part.name} / ${body.name}  体积 ${mesh.volumeMm3.toFixed(1)} mm³  三角 ${mesh.indices.length / 3}`);
    const baked = bake(mesh.positions, t);
    const base = positions.length / 3;
    positions.push(...baked);
    for (const n of mesh.indices) indices.push(base + n);
    if (part.print) {
      const local = dropToBed(mesh.positions, part.printMap);
      const prev = printable.find((row) => row.name === part.name);
      if (!prev) printable.push({ name: part.name, pos: local, idx: mesh.indices.slice() });
      else {
        const b = prev.pos.length / 3;
        prev.pos.push(...local);
        for (const n of mesh.indices) prev.idx.push(b + n);
      }
    }
    return { ...body, evaluated: mesh };
  });
  const path = `feudal3d:${part.name}`;
  components.push({
    id: part.id, parentId: "", name: part.name, path, configuration,
    assembly: false, suppressed: false, hidden: false, fixed: part.fixed, transformSI: t,
  });
  partRows[`${path}|${configuration}`] = { nativeBodies };
}

const area = Math.PI * (BORE / 2) ** 2;
const volumeMl = (area * STROKE) / 1000;
const pistonN = 40;
const pressurePa = (pistonN / (area * 1e-6));
const vIdeal = Math.sqrt((2 * pressurePa) / 1000);
const vReal = vIdeal * 0.62;
const firedPinX = PIN.x + STROKE;
const swingDeg = (Math.atan2(pinDy, pinDx) - Math.atan2(pinDy, firedPinX - PIVOT.x)) * 180 / Math.PI;
console.log(`\n行程 ${STROKE} mm  单发 ${volumeMl.toFixed(1)} ml`);
console.log(`指力约 20 N → 活塞约 ${pistonN.toFixed(0)} N → ${ (pressurePa / 1e5).toFixed(2) } bar`);
console.log(`理想射速 ${vIdeal.toFixed(1)} m/s，计入阀和喷口损失后约 ${vReal.toFixed(1)} m/s`);
console.log(`真空弹道（枪口高 1 m）：15° ${vacuumRange(vReal, 15).toFixed(1)} m，25° ${vacuumRange(vReal, 25).toFixed(1)} m`);
console.log(`水柱会散，稳定淋湿距离按 2–3.5 m 估计。活塞销距枢轴 ${pinLen.toFixed(1)} mm，待发转角 ${(phi * 180 / Math.PI).toFixed(1)}°，满扣行程转角约 ${swingDeg.toFixed(0)}°`);

const snapshot = {
  format: "feudal3d-assembly-2",
  name: "机械水枪",
  sourcePath: "feudal3d://local",
  configuration,
  capturedAt: new Date().toISOString(),
  components,
  mates: [],
  warnings: [],
  parts: partRows,
};

const out = process.argv[2] || "C:\\my_data\\feudal3d_projects\\机械水枪.f3d.json";
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify(snapshot));
console.log(`已写入 ${out}`);

const printDir = join(dirname(out), "机械水枪-打印");
mkdirSync(printDir, { recursive: true });
for (const row of printable) {
  const file = join(printDir, `${row.name}.stl`);
  writeBinarySTL(file, row.pos, row.idx);
  console.log(`STL ${file}`);
}
writeBinarySTL(join(dirname(out), "机械水枪-装配.stl"), positions, indices);

const note = `机械水枪  打印与装配
目标：连贯水柱大约 2 米。缸径 Ø20、行程 30 mm、单发约 9 ml。材料优先 PETG，PLA 也可以当玩具。层高 0.2，泵体/活塞/喷嘴/阀盖 4 层壁、填充 40% 以上；活塞和喷嘴建议 100%。

打印摆放（STL 已转到推荐方向，底面在 Z=0）：
- 泵体：缸孔竖直。支撑打在进水嘴和阀块悬空处，缸孔里不要留支撑。
- 活塞：头部贴床，杆朝上。
- 喷嘴：喷孔竖直。内腔是收敛锥 + Ø2.2 喉部，水柱比直孔更聚。若糊住用 2.0–2.2 mm 钻头从出口侧轻轻通，别磨到锥面，不要大于 2.8。
- 水箱：开口朝上。水箱盖：吸管朝上。加水塞：孔竖直。
- 握把、扳机、阀盖、两根销：已放平。

外购：
- 密封圈 16×2（线径 2）×1，活塞用
- 密封圈 14×1.5 ×3，阀盖、水箱盖、加水塞各 1
- 钢珠 Ø6 ×2
- 橡皮筋 2 根（或小拉簧），套在活塞尾孔和握把钩之间
- M3×12 ×4（阀盖 2、水箱盖到泵体 2）
- M3×16 ×2（握把到泵体）
- M3×10 ×2（水箱扣到盖上）
销可以用 M3 螺丝代替。螺纹孔是 Ø2.8，自攻，拧到紧就停。

装配顺序：
1. 活塞密封圈装进槽，抹一点硅脂，从缸尾推进去。应能自己滑，不要硬砸。
2. 两颗钢珠分别放进出水腔（上面）和进水腔（下面）。盖上阀盖，上紧两颗 M3。
3. 喷嘴压进枪口座，接缝抹一圈 502，既密封也防止被水顶出来。
4. 扳机放进枢轴耳，穿枢轴销；活塞扁榫放进扳机叉，穿活塞销。
5. 皮筋从活塞尾孔拉到握把钩上，待发时已经轻轻绷着，松手后活塞要能自己慢慢退回。
6. 水箱盖密封圈放进端面槽，盖子用两颗 M3 拧到泵体底面。水箱套上止口，再从盖子上面向下拧两颗 M3。
7. 加水不要灌满，盖子上的小孔是通气孔，淹没了会漏，而且吸水会越来越费劲。

试射：先在水桶上方抽几下直到喷出连续水柱。平举略向上 15°，一握到底约 9 ml，应在 2 米外打湿目标。
想再远：喷口维持 2.2 或收到 1.8，握得更干脆。想更湿、近一点：钻到 2.5。超过 2.8 水柱会散、够不到 2 米。
若活塞发紧，只打磨台肩，不要动密封槽。若打不远，先查钢珠有没有垫正、喷口有没有毛刺、皮筋有没有把活塞拉不回去。
`;
writeFileSync(join(printDir, "打印说明.txt"), note, "utf8");
console.log(`说明 ${join(printDir, "打印说明.txt")}`);
