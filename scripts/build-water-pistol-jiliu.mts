// 机械水枪·疾流（全新壳型，机构与射程标定沿用柱塞泵方案）→ Feudal3D 装配 + 分件 STL
// 外形：平顶六角护壳 + 前倾运动握把 + 右侧可拆弹匣式水箱（与上一代下挂胖水箱区分）。
// 目标：稳定淋湿 ≥2 m（15°）。缸径 Ø20、行程 30 mm、喉部 Ø2.0。
// 用法：npx tsx scripts/build-water-pistol-jiliu.mts <输出.f3d.json>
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
const BARREL_R = 12.8;
const OUTLET_X = 74;
const INLET_X = 50;
const NOZZLE_Y = 11.5; // 顶脊喷口
const NOZZLE_THROAT = 2.0; // 2.0–2.2：更聚；收到 1.8 可再远一点但单发变细
const MUZZLE = 106;
const TARGET_WET_M = 2;
const WETTING_FACTOR = 0.32; // 散水柱相对真空弹道的经验比例
const PIVOT = { x: -30, y: -28 };
const PIN = { x: FACE - 68, y: 0 }; // 活塞销，待发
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
  cylOp("out-pocket", "出水胶垫腔", OUTLET_X, 5.2, 0, Y, 5.8, 10.5, "cutCylinder"),
  cylOp("out-neck", "出水颈", OUTLET_X, 11, 0, Y, 6.2, 9, "cutCylinder"),
  cylOp("gallery", "喷口流道", 72, NOZZLE_Y, 0, X, 28, 4.5, "cutCylinder"),
  cylOp("socket", "喷嘴座", 97.5, NOZZLE_Y, 0, X, 10, 8.35, "cutCylinder"),
  cylOp("in-seat", "进水阀座", INLET_X, -16, 0, [0, -1, 0], 8, 4.2, "cutCylinder"),
  cylOp("in-pocket", "进水胶垫腔", INLET_X, -16, 0, Y, 3.5, 10.5, "cutCylinder"),
  cylOp("in-neck", "进水颈", INLET_X, -12.5, 0, Y, 4.5, 9, "cutCylinder"),
  cylOp("in-thru", "进水嘴孔", INLET_X, -18, 0, [0, -1, 0], 22, 5, "cutCylinder"),
  cylOp("bridge", "胶垫挡销", INLET_X, -10, -10, Z, 20, 2.6),
  cylOp("tap-a", "握把螺纹A", 14, -20.6, 0, Y, 7, 2.8, "cutCylinder"),
  cylOp("tap-b", "握把螺纹B", 34, -20.6, 0, Y, 7, 2.8, "cutCylinder"),
  cylOp("cap-tap-a", "阀盖螺纹A", 64, 16.6, 10, [0, -1, 0], 10, 2.8, "cutCylinder"),
  cylOp("cap-tap-b", "阀盖螺纹B", 64, 16.6, -10, [0, -1, 0], 10, 2.8, "cutCylinder"),
  cylOp("lid-tap-a", "水箱螺纹A", 64, -24.6, 12, Y, 10, 2.8, "cutCylinder"),
  cylOp("lid-tap-b", "水箱螺纹B", 64, -24.6, -12, Y, 10, 2.8, "cutCylinder"),
];
const pump: NativeBody = {
  type: "extrusion", name: "枪管", color: "#1b4965",
  origin: [0, 0, 0], x: Y, y: Z, axis: X, depth: 64,
  loops: [circleLoop(0, 0, BARREL_R)],
  operations: pumpOps,
};

/** 疾流上壳：平顶折线轮廓，不承压 */
const shroud: NativeBody = {
  type: "extrusion", name: "上壳", color: "#ff7f51",
  origin: [2, -12, 0], x: Y, y: Z, axis: X, depth: 84,
  loops: [rectLoop(0, 0, 32, 28)],
  operations: [
    boxX("crest", "顶脊", 36, 22, 0, 48, 7, 9),
    boxY("nose-cut", "前切角", 78, 0, 0, 24, 20, 30, "cutBox"),
    cylOp("clear-bore", "缸让位", -1, 12, 0, X, BORE_END + 2, BORE + 4, "cutCylinder"),
  ],
};

// ========== 活塞（局部：前端面 x=0，杆向 -X）==========
const pistonOps: NativeOperation[] = [
  cylOp("nose", "密封柱头", -10.5, 0, 0, X, 10.5, 14),
  cylOp("land-f", "前台肩", -14, 0, 0, X, 4, 19.1),
  cylOp("seal-bed", "O圈槽底", -17.5, 0, 0, X, 4, 16.8),
  cylOp("land-r", "后台肩", -21, 0, 0, X, 4, 19.1),
  cylOp("seal-tap", "压片螺孔", -5, 0, 0, X, 5.5, 2.8, "cutCylinder"),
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
    cylOp("orifice", `喷口喉部 Ø${NOZZLE_THROAT}`, 97.4, NOZZLE_Y, 0, X, 12, NOZZLE_THROAT, "cutCylinder"),
    revCut("funnel", "收敛锥", 97.6, NOZZLE_Y, 0, X, Y, [[NOZZLE_THROAT * 0.49, 0.4], [NOZZLE_THROAT * 0.49, 5.8], [NOZZLE_THROAT * 1.05, 0.4]]),
  ],
};

// ========== 阀盖 ==========
const cap: NativeBody = {
  type: "extrusion", name: "阀盖板", color: "#3d4c5c",
  origin: [74, 16.35, 0], x: X, y: Z, axis: Y, depth: 6.4,
  loops: [rectLoop(0, 0, 28, 32)],
  operations: [
    cylOp("stop", "胶垫限位", OUTLET_X, 13, 0, Y, 4.5, 8.2),
    revCut("oring-g", "阀盖密封槽", OUTLET_X, 16.35, 0, Y, X, [[7, -0.35], [9, -0.35], [9, 1.15], [7, 1.15]]),
    cylOp("cb-a", "沉头A", 64, 23.2, 10, [0, -1, 0], 2.6, 6.2, "cutCylinder"),
    cylOp("cb-b", "沉头B", 64, 23.2, -10, [0, -1, 0], 2.6, 6.2, "cutCylinder"),
    cylOp("clr-a", "过孔A", 64, 23.2, 10, [0, -1, 0], 12, 3.4, "cutCylinder"),
    cylOp("clr-b", "过孔B", 64, 23.2, -10, [0, -1, 0], 12, 3.4, "cutCylinder"),
  ],
};

// ========== 扳机（局部：枢轴在原点，+Y 指向活塞销）==========
const trigger: NativeBody = {
  type: "extrusion", name: "扳机板", color: "#4f5d75",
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
  boxZ("grip", "握把", -52, -78, 0, 30, 92, 26),
  boxZ("palm", "掌托", -40, -66, 0, 22, 36, 30),
  boxZ("groove-1", "指槽1", -38, -64, 0, 8, 8, 28, "cutBox"),
  boxZ("groove-2", "指槽2", -38, -80, 0, 8, 8, 28, "cutBox"),
  boxZ("groove-3", "指槽3", -38, -96, 0, 8, 8, 28, "cutBox"),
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
  type: "extrusion", name: "底板", color: "#2d3142",
  origin: [21, -24.3, 0], x: X, y: Z, axis: Y, depth: 4,
  loops: [rectLoop(0, 0, 38, 32)],
  operations: frameOps,
};

// ========== 水箱 ==========
const tank: NativeBody = {
  type: "extrusion", name: "水箱外壳", color: "#48bfe3",
  origin: [63, -118.8, 0], x: X, y: Z, axis: Y, depth: 88,
  loops: [rectLoop(0, 0, 54, 40)],
  operations: [
    boxY("cavity", "内腔", 63, -71.7, 0, 48.8, 87.4, 34.8, "cutBox"),
    cylOp("boss-l", "盖螺柱左", 44, -46, 15.2, Y, 16, 8),
    cylOp("boss-r", "盖螺柱右", 80, -46, -15.2, Y, 16, 8),
    cylOp("tap-l", "盖螺纹左", 44, -29.2, 15.2, [0, -1, 0], 12, 2.8, "cutCylinder"),
    cylOp("tap-r", "盖螺纹右", 80, -29.2, -15.2, [0, -1, 0], 12, 2.8, "cutCylinder"),
    boxZ("mag-ridge", "侧棱", 63, -72, -17.5, 46, 34, 5),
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
    cylOp("fill", "加水口", 72, -23.8, 0, [0, -1, 0], 9, 16.6, "cutCylinder"),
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
    cylOp("flange", "塞沿", 72, -23.25, 0, Y, 3.4, 24),
    boxY("tab", "提耳", 72, -19.6, 9, 8, 3, 10),
    revCut("plug-g", "塞密封槽", 72, -29.6, 0, Y, X, [[7.15, 0], [8.3, 0], [8.3, 2.2], [7.15, 2.2]]),
    cylOp("vent", "塞通气", 72, -20.6, 0, [0, -1, 0], 14, 2, "cutCylinder"),
  ],
};

// ========== 销（打印）；胶垫/胶碗/平垫（内胎或气球剪的，不打印）==========
// ========== 细长头（可换喷口备件，摆在 z+38 展示；同 Ø8.15 插口压配互换）==========
const nozzleLong: NativeBody = {
  type: "revolve", name: "细长嘴", color: "#c8d8e8",
  origin: [98, NOZZLE_Y, 38], x: Y, axis: X,
  profile: [[1.0, 0], [4.075, 0], [4.075, 8.4], [6, 8.4], [6, 11.4], [2.5, 47], [1.0, 47]],
  segments: 40,
  operations: [
    cylOp("bore", `细孔 Ø${NOZZLE_THROAT}`, 97.4, NOZZLE_Y, 38, X, 51, NOZZLE_THROAT, "cutCylinder"),
    revCut("funnel", "收敛锥", 97.6, NOZZLE_Y, 38, X, Y, [[NOZZLE_THROAT * 0.49, 0.4], [NOZZLE_THROAT * 0.49, 5.8], [NOZZLE_THROAT * 1.05, 0.4]]),
  ],
};

const pivotPin = extrudeCircle("枢轴销", PIVOT.x, PIVOT.y, -13, Z, 26, 3.15, "#222");
const pistonPin = extrudeCircle("活塞销", PIN.x, PIN.y, -9, Z, 18, 3.15, "#222");

/** 密封压片：打印件，M3×10 把胶碗压到活塞柱头上 */
const retainer: NativeBody = {
  type: "extrusion", name: "压片", color: "#d9c8a9",
  origin: [1.3, 0, 0], x: Y, y: Z, axis: X, depth: 3,
  loops: [circleLoop(0, 0, 9.75)],
  operations: [
    cylOp("hole", "压片过孔", 1.3, 0, 0, X, 3.2, 3.4, "cutCylinder"),
    cylOp("sink", "沉头窝", 2.5, 0, 0, X, 2, 6.2, "cutCylinder"),
  ],
};

/** 薄圆片/圆环（橡胶自制件，仅显示用）：axis 沿盘面法向 */
function rubberDisc(name: string, cx: number, cy: number, cz: number, axis: number[], od: number, t: number, id = 0): NativeBody {
  const helper = Math.abs(axis[1]) < 0.9 ? Y : X;
  const sx = cross(helper, axis);
  norm(sx);
  const sy = cross(axis, sx);
  const ops: NativeOperation[] = id > 0
    ? [{ id: "center", name: "中心孔", type: "cutCylinder", origin: [cx, cy, cz], axis, depth: t * 1.2, diameter: id, width: 0, height: 0 }]
    : [];
  return { type: "extrusion", name, color: "#d64545", origin: [cx, cy, cz], x: sx, y: sy, axis, depth: t, loops: [circleLoop(0, 0, od / 2)], operations: ops };
}

const cupSeal = rubberDisc("活塞胶碗", 0.3, 0, 0, X, 22, 1, 3.5);         // 套柱头，唇边贴缸
const flapOut = rubberDisc("出水胶垫", OUTLET_X, 5.65, 0, Y, 10, 1);      // 吸开压关
const flapIn = rubberDisc("进水胶垫", INLET_X, -15.6, 0, Y, 10, 1);
const gasketCap = rubberDisc("阀盖密封垫", OUTLET_X, 16.4, 0, Y, 14, 1, 10.5);
const gasketInlet = rubberDisc("水箱密封垫", INLET_X, -24, 0, Y, 13, 1, 5.5);
const gasketPlug = rubberDisc("塞密封垫", 72, -23.8, 0, Y, 20, 1, 16.4);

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
  { id: "压片-1", name: "密封压片", fixed: false, print: true, printMap: (x, y, z) => [y, z, -x], pivot: [0, 0, 0], bodies: [retainer] },
  { id: "上壳-1", name: "上壳", fixed: false, print: true, printMap: (x, y, z) => [y, z, -x], pivot: [0, 0, 0], bodies: [shroud] },
  { id: "喷嘴-1", name: "喷嘴", fixed: false, print: true, printMap: (x, y, z) => [y, z, -x], pivot: [0, 0, 0], bodies: [nozzle] },
  { id: "阀盖-1", name: "阀盖", fixed: false, print: true, pivot: [0, 0, 0], bodies: [cap] },
  { id: "扳机-1", name: "扳机", fixed: false, print: true, pivot: [PIVOT.x, PIVOT.y, 0], rotateZ: phi, bodies: [trigger] },
  { id: "握把-1", name: "握把", fixed: false, print: true, pivot: [0, 0, 0], bodies: [frame] },
  { id: "水箱-1", name: "水箱", fixed: false, print: true, printMap: (x, y, z) => [x, z, -y], pivot: [0, 0, 0], bodies: [tank] },
  { id: "水箱盖-1", name: "水箱盖", fixed: false, print: true, printMap: (x, y, z) => [x, z, -y], pivot: [0, 0, 0], bodies: [lid] },
  { id: "加水塞-1", name: "加水塞", fixed: false, print: true, printMap: (x, y, z) => [x, z, -y], pivot: [0, 0, 0], bodies: [plug] },
  { id: "枢轴销-1", name: "枢轴销", fixed: false, print: true, printMap: (x, y, z) => [x, y, z], pivot: [0, 0, 0], bodies: [pivotPin] },
  { id: "活塞销-1", name: "活塞销", fixed: false, print: true, printMap: (x, y, z) => [x, y, z], pivot: [0, 0, 0], bodies: [pistonPin] },
  { id: "活塞胶碗-1", name: "活塞胶碗", fixed: false, print: false, pivot: [0, 0, 0], bodies: [cupSeal] },
  { id: "出水胶垫-1", name: "出水胶垫", fixed: false, print: false, pivot: [0, 0, 0], bodies: [flapOut] },
  { id: "进水胶垫-1", name: "进水胶垫", fixed: false, print: false, pivot: [0, 0, 0], bodies: [flapIn] },
  { id: "阀盖垫-1", name: "阀盖密封垫", fixed: false, print: false, pivot: [0, 0, 0], bodies: [gasketCap] },
  { id: "水箱垫-1", name: "水箱密封垫", fixed: false, print: false, pivot: [0, 0, 0], bodies: [gasketInlet] },
  { id: "塞垫-1", name: "塞密封垫", fixed: false, print: false, pivot: [0, 0, 0], bodies: [gasketPlug] },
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
const partDump: { name: string; pos: number[]; idx: number[] }[] = [];

for (const part of parts) {
  const t = transformOf(part);
  const nativeBodies = part.bodies.map((body) => {
    const mesh = evaluateNativeBody(k, body);
    console.log(`${part.name} / ${body.name}  体积 ${mesh.volumeMm3.toFixed(1)} mm³  三角 ${mesh.indices.length / 3}`);
    const baked = bake(mesh.positions, t);
    let row = partDump.find((r) => r.name === part.name);
    if (!row) { row = { name: part.name, pos: [], idx: [] }; partDump.push(row); }
    const db = row.pos.length / 3;
    row.pos.push(...baked);
    for (const n of mesh.indices) row.idx.push(db + n);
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
const pistonNDesign = 40; // 约 20 N 握力 × 2 倍杠杆
const pressurePa = (pistonNDesign / (area * 1e-6));
const vIdeal = Math.sqrt((2 * pressurePa) / 1000);
const vReal = vIdeal * 0.62;
const wet15 = vacuumRange(vReal, 15) * WETTING_FACTOR;
const firedPinX = PIN.x + STROKE;
const swingDeg = (Math.atan2(pinDy, pinDx) - Math.atan2(pinDy, firedPinX - PIVOT.x)) * 180 / Math.PI;
console.log(`\n行程 ${STROKE} mm  单发 ${volumeMl.toFixed(1)} ml  喉部 Ø${NOZZLE_THROAT}`);
console.log(`指力约 20 N → 活塞约 ${pistonNDesign.toFixed(0)} N → ${ (pressurePa / 1e5).toFixed(2) } bar`);
console.log(`理想射速 ${vIdeal.toFixed(1)} m/s，计入阀和喷口损失后约 ${vReal.toFixed(1)} m/s`);
console.log(`真空弹道（枪口高 1 m）：15° ${vacuumRange(vReal, 15).toFixed(1)} m，25° ${vacuumRange(vReal, 25).toFixed(1)} m`);
console.log(`估计淋湿距离（15°）：${wet15.toFixed(1)} m（目标 ≥${TARGET_WET_M} m）`);
console.log(`活塞销距枢轴 ${pinLen.toFixed(1)} mm，待发转角 ${(phi * 180 / Math.PI).toFixed(1)}°，满扣行程转角约 ${swingDeg.toFixed(0)}°`);

const snapshot = {
  format: "feudal3d-assembly-2",
  name: "机械水枪·疾流",
  sourcePath: "feudal3d://local",
  configuration,
  capturedAt: new Date().toISOString(),
  components,
  mates: [],
  warnings: [],
  parts: partRows,
};

const out = process.argv[2] || "E:\\my_data\\feudal3d_projects\\机械水枪-疾流.f3d.json";
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify(snapshot));
console.log(`已写入 ${out}`);

// 三维渲染层用：每零件世界坐标 OBJ（讲解视频 render3d 读这个）
const meshDir = join(dirname(out), "机械水枪-疾流-打印", "mesh");
mkdirSync(meshDir, { recursive: true });
for (const row of partDump) {
  const lines: string[] = [`# ${row.name}`];
  for (let i = 0; i < row.pos.length; i += 3)
    lines.push(`v ${row.pos[i].toFixed(4)} ${row.pos[i + 1].toFixed(4)} ${row.pos[i + 2].toFixed(4)}`);
  for (let i = 0; i < row.idx.length; i += 3)
    lines.push(`f ${row.idx[i] + 1} ${row.idx[i + 1] + 1} ${row.idx[i + 2] + 1}`);
  writeFileSync(join(meshDir, `${row.name}.obj`), lines.join("\n"));
}
console.log(`OBJ ${meshDir}`);

const printDir = join(dirname(out), "机械水枪-疾流-打印");
mkdirSync(printDir, { recursive: true });
for (const row of printable) {
  const file = join(printDir, `${row.name}.stl`);
  writeBinarySTL(file, row.pos, row.idx);
  console.log(`STL ${file}`);
}
writeBinarySTL(join(dirname(out), "机械水枪-疾流-装配.stl"), positions, indices);

const note = `机械水枪·疾流（买/剪两用版）  打印与装配
目标：连贯水柱大约 2 米。缸径 Ø20、行程 30 mm、单发约 9 ml。材料优先 PETG，PLA 也可以当玩具。层高 0.2，泵体/活塞/喷嘴/阀盖/密封压片 4 层壁、填充 40% 以上；活塞、喷嘴和密封压片建议 100%。

打印摆放（STL 已转到推荐方向，底面在 Z=0）：
- 泵体：缸孔竖直。支撑打在进水嘴和阀块悬空处，缸孔里不要留支撑。
- 活塞：头部贴床，杆朝上。
- 喷嘴：喷孔竖直。内腔是收敛锥 + Ø${NOZZLE_THROAT} 喉部（按 2 m 淋湿射程收窄）。若糊住用 ${NOZZLE_THROAT}–2.2 mm 钻头从出口侧轻轻通，别磨到锥面，不要大于 2.8。
- 水箱：开口朝上。水箱盖：吸管朝上。加水塞：孔竖直。
- 握把、扳机、阀盖、两根销：已放平。

密封方案（买的剪的两套都能用，混用也行）：
A. 买得到（最佳）：O 型圈 16×2 ×1（活塞槽）、O 型圈 14×1.5 ×3（阀盖槽/进水端面槽/塞杆槽）、钢珠 Ø6 ×2（两个单向阀腔）。
B. 剪的：自行车内胎或厚气球——Ø10 圆片 ×2（阀胶垫，替代钢珠）、Ø22 中孔 Ø3.5 圆片 ×1（活塞胶碗，替代活塞 O 圈）、平垫圈 ×3（Ø14 孔 Ø10.5 / Ø13 孔 Ø5.5 / Ø20 孔 Ø16.4，替代静密封 O 圈）。
混用规则：单向阀丢钢珠或胶片二选一；活塞装 O 圈或胶碗二选一（都上也行）；三处静密封装 O 圈或垫平垫二选一。

固定件：
- 螺丝 M3×10 ×9：阀盖 2、水箱盖到泵体 2、水箱扣到盖 2、握把到泵体 2、密封压片 1（只装胶碗才用）。螺纹孔 Ø2.8 自攻，拧到紧就停。
- 橡皮筋 2 根（或小拉簧），套在活塞尾孔和握把钩之间。
- 枢轴销、活塞销是打印件；要换 M4 螺丝就把孔铰到 Ø4.2。

装配顺序：
1. 活塞二选一：槽里套 16×2 O 圈，或 Ø22 胶碗套柱头 + 密封压片用 M3×10 压住（唇边朝枪口）。整根从缸尾推进去，应能自己滑，不要硬砸。
2. 单向阀二选一：两腔各丢一颗 Ø6 钢珠，或各丢一片 Ø10 胶片（被 Ø9 台阶卡住）。盖上阀盖（静密封二选一：槽里 O 圈或面上平垫），上紧两颗 M3。
3. 喷嘴压进枪口座。喷口推力不到半牛，压配就够；真要松了，拔出来缠两圈生料带再压回去。两个头（短喷嘴/细长喷嘴）同一个 Ø8 插口，拔出来就能换。
4. 扳机放进枢轴耳，穿枢轴销；活塞扁榫放进扳机叉，穿活塞销。
5. 皮筋从活塞尾孔拉到握把钩上，待发时已经轻轻绷着，松手后活塞要能自己慢慢退回。
6. 水箱盖进水端面静密封二选一（槽里 O 圈或 Ø13 平垫），盖子用两颗 M3 拧到泵体底面。水箱套上止口，再从盖子上面向下拧两颗 M3。加水塞：塞杆槽套 O 圈或塞沿下垫 Ø20 平垫，塞回加水口。
7. 加水不要灌满，盖子上的小孔是通气孔，淹没了会漏，而且吸水会越来越费劲。

试射：先在水桶上方抽几下直到喷出连续水柱。平举略向上 15°，一握到底约 9 ml，应在约 2 米外打湿目标。
想再远：喷口收到 1.8 mm、握得更干脆。想更湿、近一点：钻到 2.5。超过 2.8 水柱会散、够不到 2 米。
若活塞发紧，只打磨台肩，别磨胶碗。若打不远或吸水慢，先查胶垫有没有垫正/被台阶卡死、喷口有没有毛刺、皮筋有没有把活塞拉不回去。
`;
writeFileSync(join(printDir, "打印说明.txt"), note, "utf8");
console.log(`说明 ${join(printDir, "打印说明.txt")}`);
