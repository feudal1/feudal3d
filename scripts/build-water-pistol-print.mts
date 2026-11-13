// 纯打印机械水枪（零外购件）→ Feudal3D 装配 + 分件 STL
// 目标：徒手一握，连贯水柱大约 2 m。缸径 Ø20、行程 30 mm、喷口 Ø2.2（收敛锥进口）。
// 与 build-water-pistol.mts（买/剪两用版）同机构，差别仅在固定与弹性件全部改打印：
//   橡皮筋 → 两条扁平蛇形回位簧（PETG，夹在导套与活塞横档之间，拆缸尾导套即取出）
//   内胎胶垫/胶碗/平垫 → TPU 95A 打印件（阀胶垫、活塞胶碗、三处静密封垫，形状不变）
//   M3 自攻螺丝 → 枞树倒扣卡销（一次压入）+ 阀盖两侧 U 型卡簧（可拆，方便伺候阀腔）
//   活塞胶碗 M3 压片 → 打印垫片 + 活塞头倒扣卡柱压配
//   缸尾新增打印导套（内凸脊卡进枪管环槽）：导杆、限程、防活塞脱出三合一
// 活塞销后移到 x=-70（让开回位簧空间），扳机叉臂相应加长。
// 用法：npx tsx scripts/build-water-pistol-print.mts <输出.f3d.json>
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
const PIVOT = { x: -30, y: -28 };
const PIN = { x: -70, y: 0 }; // 活塞销，待发（比两用版后移 18 mm 给回位簧腾位）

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
/** 蛇形条封闭轮廓：x0..x1 之间正弦往复，带宽 thick（mm） */
function serpLoop(x0: number, x1: number, yc: number, amp: number, half: number, thick: number): number[][] {
  const n = 80;
  const c: number[][] = [];
  for (let i = 0; i <= n; i++) {
    const x = x0 + ((x1 - x0) * i) / n;
    c.push([x, yc + amp * Math.sin((Math.PI * (x - x0)) / half)]);
  }
  const a: number[][] = [], b: number[][] = [];
  for (let i = 0; i <= n; i++) {
    const p = c[i];
    const q = c[Math.min(n, i + 1)], s = c[Math.max(0, i - 1)];
    let dx = q[0] - s[0], dy = q[1] - s[1];
    const l = Math.hypot(dx, dy); dx /= l; dy /= l;
    a.push([r3(p[0] - dy * thick / 2), r3(p[1] + dx * thick / 2)]);
    b.push([r3(p[0] + dy * thick / 2), r3(p[1] - dx * thick / 2)]);
  }
  return [...a, ...b.reverse()];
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
function cross(a: number[], b: number[]) {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}
function norm(a: number[]) {
  const l = Math.hypot(a[0], a[1], a[2]);
  a[0] /= l; a[1] /= l; a[2] /= l;
}

// ========== 泵体（承压件，固定）==========
const pumpOps: NativeOperation[] = [
  boxX("block", "阀块", 67, -4, 0, 46, 40, 30),
  cylOp("nozzle", "枪口凸台", 88, NOZZLE_Y, 0, X, 18, 14),
  cylOp("nipple", "进水嘴", INLET_X, -24, 0, [0, -1, 0], 8, 10),
  cylOp("boss-a", "握把卡柱A", 14, -11.5, 0, [0, -1, 0], 8.5, 12),
  cylOp("boss-b", "握把卡柱B", 34, -11.5, 0, [0, -1, 0], 8.5, 12),
  boxX("rib", "准星肋", 24, 15, 0, 32, 6, 5),
  boxX("ledge-l", "卡簧台阶左", 64, 13.7, 16.4, 14, 3.6, 3.4),
  boxX("ledge-r", "卡簧台阶右", 64, 13.7, -16.4, 14, 3.6, 3.4),
  cylOp("bore", `缸孔 Ø${BORE}`, -1, 0, 0, X, BORE_END + 1, BORE, "cutCylinder"),
  revCut("chamfer", "缸口倒角", 0, 0, 0, X, Y, [[10, -0.6], [12.4, -0.6], [10, 2.4]]),
  revCut("rear-groove", "导套卡槽", 0, 0, 0, X, Y, [[12.7, 3.2], [14.5, 3.2], [14.5, 5.4], [12.7, 5.4]]),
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
  cylOp("tap-a", "握把卡孔A", 14, -20.6, 0, Y, 7, 3.2, "cutCylinder"),
  cylOp("tap-b", "握把卡孔B", 34, -20.6, 0, Y, 7, 3.2, "cutCylinder"),
  cylOp("lid-tap-a", "水箱盖卡孔A", 64, -24.6, 12, Y, 10, 3.2, "cutCylinder"),
  cylOp("lid-tap-b", "水箱盖卡孔B", 64, -24.6, -12, Y, 10, 3.2, "cutCylinder"),
];
const pump: NativeBody = {
  type: "extrusion", name: "枪管", color: "#2f6f8f",
  origin: [0, 0, 0], x: Y, y: Z, axis: X, depth: 64,
  loops: [circleLoop(0, 0, BARREL_R)],
  operations: pumpOps,
};

// ========== 活塞（局部：前端面 x=0，杆向 -X）==========
const pistonOps: NativeOperation[] = [
  cylOp("nose", "密封柱头", -10.5, 0, 0, X, 10.5, 14),
  cylOp("post", "卡柱芯", -0.5, 0, 0, X, 5.7, 3.2),
  cylOp("barb-1", "卡柱倒扣1", 1.8, 0, 0, X, 0.9, 4.4),
  cylOp("barb-2", "卡柱倒扣2", 3.4, 0, 0, X, 0.9, 4.4),
  cylOp("land-f", "前台肩", -14, 0, 0, X, 4, 19.1),
  cylOp("seal-bed", "O圈槽底", -17.5, 0, 0, X, 4, 16.8),
  cylOp("land-r", "后台肩", -21, 0, 0, X, 4, 19.1),
  boxX("tang", "扁榫", -79, 0, 0, 44, 12, 4.6),
  cylOp("pin-boss", "销孔座", PIN.x - FACE, 0, -3.5, Z, 7, 9),
  cylOp("knob", "拉环", -110, 0, 0, X, 14, 14),
  boxX("ears", "弹簧横档", -109, 0, 0, 3, 30, 7),
  cylOp("stud-l", "定位柱左", -107.5, 13.6, 0, X, 3, 5),
  cylOp("stud-r", "定位柱右", -107.5, -13.6, 0, X, 3, 5),
  cylOp("pin-hole", "活塞销孔", PIN.x - FACE, 0, -6, Z, 12, 3.6, "cutCylinder"),
];
const piston: NativeBody = {
  type: "extrusion", name: "活塞杆", color: "#efe6d6",
  origin: [-72, 0, 0], x: Y, y: Z, axis: X, depth: 64,
  loops: [circleLoop(0, 0, 4)],
  operations: pistonOps,
};

// ========== 喷嘴嵌件（压配）==========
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

// ========== 阀盖（U 型卡簧夹到阀块侧台阶，免螺丝可拆）==========
const cap: NativeBody = {
  type: "extrusion", name: "阀盖板", color: "#3d4c5c",
  origin: [74, 16.35, 0], x: X, y: Z, axis: Y, depth: 6.4,
  loops: [rectLoop(0, 0, 28, 32)],
  operations: [
    cylOp("stop", "胶垫限位", OUTLET_X, 13, 0, Y, 4.5, 8.2),
    revCut("oring-g", "阀盖密封槽", OUTLET_X, 16.35, 0, Y, X, [[7, -0.35], [9, -0.35], [9, 1.15], [7, 1.15]]),
  ],
};

// ========== 扳机（局部：枢轴在原点，+Y 指向活塞销；销后移故叉臂加长）==========
const trigger: NativeBody = {
  type: "extrusion", name: "扳机板", color: "#1c1c1c",
  origin: [0, 0, -7], x: X, y: Y, axis: Z, depth: 14,
  loops: [rectLoop(0, -31, 12, 42)],
  operations: [
    boxZ("pad", "指托", -11, -56, 0, 10, 16, 14),
    boxZ("arm-l", "左叉", 0, 23, 6.6, 8, 66, 2.4),
    boxZ("arm-r", "右叉", 0, 23, -6.6, 8, 66, 2.4),
    boxZ("slot", "销槽", 0, 39, 0, 3.8, 24, 16, "cutBox"),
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
  cylOp("pivot-hole", "枢轴孔", PIVOT.x, PIVOT.y, -16, Z, 32, 3.5, "cutCylinder"),
  cylOp("screw-a", "握把卡孔A", 14, -25, 0, Y, 8, 4.6, "cutCylinder"),
  cylOp("screw-b", "握把卡孔B", 34, -25, 0, Y, 8, 4.6, "cutCylinder"),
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
    cylOp("boss-l", "盖卡柱左", 44, -46, 15.2, Y, 16, 8),
    cylOp("boss-r", "盖卡柱右", 80, -46, -15.2, Y, 16, 8),
    cylOp("tap-l", "盖卡孔左", 44, -29.2, 15.2, [0, -1, 0], 12, 3.2, "cutCylinder"),
    cylOp("tap-r", "盖卡孔右", 80, -29.2, -15.2, [0, -1, 0], 12, 3.2, "cutCylinder"),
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
    cylOp("clr-a", "泵体卡孔A", 64, -24, 12, [0, -1, 0], 8, 4.6, "cutCylinder"),
    cylOp("clr-b", "泵体卡孔B", 64, -24, -12, [0, -1, 0], 8, 4.6, "cutCylinder"),
    cylOp("cup-a", "箱体卡孔A", 44, -24, 15.2, [0, -1, 0], 8, 4.6, "cutCylinder"),
    cylOp("cup-b", "箱体卡孔B", 80, -24, -15.2, [0, -1, 0], 8, 4.6, "cutCylinder"),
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

// ========== 缸尾导套（打印，内凸脊卡进枪管环槽；导杆 + 限程 + 挡活塞）==========
const guideCap: NativeBody = {
  type: "extrusion", name: "导套法兰", color: "#5b8c5a",
  origin: [-10, 0, 0], x: Y, y: Z, axis: X, depth: 2.5,
  loops: [circleLoop(0, 0, 20)],
  operations: [
    cylOp("sleeve", "套筒", -7.5, 0, 0, X, 14.5, 33),
    cylOp("bore", "枪管腔", -7, 0, 0, X, 14.2, 27.5, "cutCylinder"),
    cylOp("ridge", "卡脊", 3.4, 0, 0, X, 1.8, 28),
    cylOp("ridge-id", "卡脊内径", 3, 0, 0, X, 2.6, 26.3, "cutCylinder"),
    cylOp("guide", "导杆孔", -10.5, 0, 0, X, 18.5, 8.6, "cutCylinder"),
  ],
};

// ========== 回位簧（扁平蛇形压缩簧，XY 平面往复，z 厚 10；一对夹导套与活塞横档）==========
function springBody(name: string, yc: number): NativeBody {
  return {
    type: "extrusion", name, color: "#e8a13a",
    origin: [0, 0, -5], x: X, y: Y, axis: Z, depth: 10,
    loops: [serpLoop(-13.2, -87.3, yc, 4.6, 5.8, 1.4)],
    operations: [
      boxZ("pad-f", "前压板", -11.7, yc, 0, 3, 11.5, 10),
      boxZ("pad-r", "后压板", -89.3, yc, 0, 4, 11.5, 10),
      cylOp("hole", "定位孔", -91.5, yc, 0, X, 4.6, 5.6, "cutCylinder"),
    ],
  };
}
const springA = springBody("回位簧", 13.6);
const springB = springBody("回位簧", -13.6);

// ========== 阀盖 U 型卡簧（可拆；下钳口钩阀块侧台阶，上钳口压阀盖面）==========
function clipBody(name: string, zs: 1 | -1): NativeBody {
  return {
    type: "extrusion", name, color: "#c9b458",
    origin: [57, 10.4, zs === 1 ? 18.2 : -20], x: X, y: Y, axis: Z, depth: 1.8,
    loops: [rectLoop(7, 7.15, 14, 14.3)],
    operations: [
      boxZ("jaw-t", "上钳口", 64, 23.75, zs * 15.5, 14, 1.8, 9),
      boxZ("jaw-b", "下钳口", 64, 11.1, zs * 17.35, 14, 1.4, 4.3),
    ],
  };
}
const clipA = clipBody("卡簧", 1);
const clipB = clipBody("卡簧", -1);

// ========== 枞树卡销（头在轮廓 z=0 端，轴 +Y）==========
const firPinShort: NativeBody = {
  type: "revolve", name: "短卡销", color: "#999",
  origin: [0, 0, 0], x: X, axis: Y,
  profile: [
    [0.4, 0], [3.4, 0], [3.4, 1.6], [1.6, 1.6], [1.6, 4.2], [2.3, 5.2], [1.6, 5.2],
    [1.6, 6.4], [2.3, 7.4], [1.6, 7.4], [1.6, 8.6], [2.3, 9.6], [1.6, 9.6], [0.4, 11.5],
  ],
  segments: 32,
};
const firPinLong: NativeBody = {
  type: "revolve", name: "长卡销", color: "#999",
  origin: [0, 0, 0], x: X, axis: Y,
  profile: [
    [0.4, 0], [3.4, 0], [3.4, 1.6], [1.6, 1.6], [1.6, 5.5], [2.3, 6.5], [1.6, 6.5],
    [1.6, 8], [2.3, 9], [1.6, 9], [1.6, 10.5], [2.3, 11.5], [1.6, 11.5], [1.6, 14.5], [0.4, 16],
  ],
  segments: 32,
};

// ========== 细长头（可换喷口备件，摆在 z+38 展示）==========
const nozzleLong: NativeBody = {
  type: "revolve", name: "细长嘴", color: "#c8d8e8",
  origin: [98, NOZZLE_Y, 38], x: Y, axis: X,
  profile: [[1.0, 0], [4.075, 0], [4.075, 8.4], [6, 8.4], [6, 11.4], [2.5, 47], [1.0, 47]],
  segments: 40,
  operations: [
    cylOp("bore", "细孔 Ø2.2", 97.4, NOZZLE_Y, 38, X, 51, 2.2, "cutCylinder"),
    revCut("funnel", "收敛锥", 97.6, NOZZLE_Y, 38, X, Y, [[1.08, 0.4], [1.08, 5.8], [2.32, 0.4]]),
  ],
};

// ========== 销（带头）==========
const pivotPin: NativeBody = {
  type: "revolve", name: "枢轴销", color: "#222",
  origin: [PIVOT.x, PIVOT.y, -14], x: X, axis: Z,
  profile: [[0.4, 0], [3, 0], [3, 1.5], [1.6, 1.5], [1.6, 25.5], [0.4, 27]],
  segments: 24,
};
const pistonPin: NativeBody = {
  type: "revolve", name: "活塞销", color: "#222",
  origin: [PIN.x, PIN.y, -9.5], x: X, axis: Z,
  profile: [[0.4, 0], [3, 0], [3, 1.5], [1.6, 1.5], [1.6, 17.5], [0.4, 19]],
  segments: 24,
};

/** 密封压片：打印垫片，卡到活塞头倒扣卡柱上，把 TPU 胶碗压在柱头面 */
const retainer: NativeBody = {
  type: "extrusion", name: "压片", color: "#d9c8a9",
  origin: [17.5, 0, 0], x: Y, y: Z, axis: X, depth: 2.8,
  loops: [circleLoop(0, 0, 9.75)],
  operations: [
    cylOp("hole", "压片卡孔", 17.3, 0, 0, X, 3.4, 4.0, "cutCylinder"),
  ],
};

/** TPU 打印薄圆片/圆环：axis 沿盘面法向 */
function tpuDisc(name: string, cx: number, cy: number, cz: number, axis: number[], od: number, t: number, id = 0): NativeBody {
  const helper = Math.abs(axis[1]) < 0.9 ? Y : X;
  const sx = cross(helper, axis);
  norm(sx);
  const sy = cross(axis, sx);
  const ops: NativeOperation[] = id > 0
    ? [{ id: "center", name: "中心孔", type: "cutCylinder", origin: [cx, cy, cz], axis, depth: t * 1.2, diameter: id, width: 0, height: 0 }]
    : [];
  return { type: "extrusion", name, color: "#d64545", origin: [cx, cy, cz], x: sx, y: sy, axis, depth: t, loops: [circleLoop(0, 0, od / 2)], operations: ops };
}

const cupSeal = tpuDisc("活塞胶碗", 16.3, 0, 0, X, 22, 1, 3.6);
const flapOut = tpuDisc("出水胶垫", OUTLET_X, 5.65, 0, Y, 10, 1);
const flapIn = tpuDisc("进水胶垫", INLET_X, -15.6, 0, Y, 10, 1);
const gasketCap = tpuDisc("阀盖密封垫", OUTLET_X, 16.4, 0, Y, 14, 1, 10.5);
const gasketInlet = tpuDisc("水箱密封垫", INLET_X, -24, 0, Y, 13, 1, 5.5);
const gasketPlug = tpuDisc("塞密封垫", 72, -23.8, 0, Y, 20, 1, 16.4);

type PartSpec = {
  id: string;
  name: string;
  fixed: boolean;
  print: boolean;
  /** 打印时把模型轴转到 Z 朝上。 */
  printMap?: (x: number, y: number, z: number) => [number, number, number];
  pivot: [number, number, number];
  rotateZ?: number;
  /** 完整 transformSI 覆盖（共享零件多实例用） */
  tx?: number[];
  bodies: NativeBody[];
};
/** 共享零件：一个 part path，多个组件实例 */
type InstSpec = { base: PartSpec; instances: { id: string; name: string; tx?: number[] }[] };

/** transformSI 行序 [m00..m22, tx,ty,tz, 1]（平移按米） */
function txSI(rot: number[], px: number, py: number, pz: number): number[] {
  return [...rot, px / 1000, py / 1000, pz / 1000, 1];
}
const ROT_ID = [1, 0, 0, 0, 1, 0, 0, 0, 1];
const ROT_X180 = [1, 0, 0, 0, -1, 0, 0, 0, -1];

const parts: PartSpec[] = [
  { id: "泵体-1", name: "泵体", fixed: true, print: true, printMap: (x, y, z) => [y, z, x], pivot: [0, 0, 0], bodies: [pump] },
  { id: "活塞-1", name: "活塞", fixed: false, print: true, printMap: (x, y, z) => [y, z, -x], pivot: [FACE, 0, 0], bodies: [piston] },
  { id: "压片-1", name: "密封压片", fixed: false, print: true, printMap: (x, y, z) => [y, z, x], pivot: [0, 0, 0], bodies: [retainer] },
  { id: "喷嘴-1", name: "喷嘴", fixed: false, print: true, printMap: (x, y, z) => [y, z, -x], pivot: [0, 0, 0], bodies: [nozzle] },
  { id: "细长喷嘴-1", name: "细长喷嘴", fixed: false, print: true, printMap: (x, y, z) => [y, z, -x], pivot: [0, 0, 0], bodies: [nozzleLong] },
  { id: "阀盖-1", name: "阀盖", fixed: false, print: true, printMap: (x, y, z) => [x, z, y], pivot: [0, 0, 0], bodies: [cap] },
  { id: "扳机-1", name: "扳机", fixed: false, print: true, pivot: [PIVOT.x, PIVOT.y, 0], rotateZ: phi, bodies: [trigger] },
  { id: "握把-1", name: "握把", fixed: false, print: true, pivot: [0, 0, 0], bodies: [frame] },
  { id: "水箱-1", name: "水箱", fixed: false, print: true, printMap: (x, y, z) => [x, z, -y], pivot: [0, 0, 0], bodies: [tank] },
  { id: "水箱盖-1", name: "水箱盖", fixed: false, print: true, printMap: (x, y, z) => [x, z, -y], pivot: [0, 0, 0], bodies: [lid] },
  { id: "加水塞-1", name: "加水塞", fixed: false, print: true, printMap: (x, y, z) => [x, z, -y], pivot: [0, 0, 0], bodies: [plug] },
  { id: "缸尾导套-1", name: "缸尾导套", fixed: false, print: true, printMap: (x, y, z) => [y, z, x], pivot: [0, 0, 0], bodies: [guideCap] },
  { id: "回位簧A-1", name: "回位弹簧A", fixed: false, print: true, pivot: [0, 0, 0], bodies: [springA] },
  { id: "回位簧B-1", name: "回位弹簧B", fixed: false, print: true, pivot: [0, 0, 0], bodies: [springB] },
  { id: "卡簧A-1", name: "阀盖卡簧A", fixed: false, print: true, printMap: (x, y, z) => [x, z, y], pivot: [0, 0, 0], bodies: [clipA] },
  { id: "卡簧B-1", name: "阀盖卡簧B", fixed: false, print: true, printMap: (x, y, z) => [x, z, y], pivot: [0, 0, 0], bodies: [clipB] },
  { id: "枢轴销-1", name: "枢轴销", fixed: false, print: true, pivot: [0, 0, 0], bodies: [pivotPin] },
  { id: "活塞销-1", name: "活塞销", fixed: false, print: true, pivot: [0, 0, 0], bodies: [pistonPin] },
  { id: "活塞胶碗-1", name: "活塞胶碗", fixed: false, print: true, printMap: (x, y, z) => [y, z, x], pivot: [0, 0, 0], bodies: [cupSeal] },
  { id: "出水胶垫-1", name: "出水胶垫", fixed: false, print: true, pivot: [0, 0, 0], bodies: [flapOut] },
  { id: "进水胶垫-1", name: "进水胶垫", fixed: false, print: true, pivot: [0, 0, 0], bodies: [flapIn] },
  { id: "阀盖垫-1", name: "阀盖密封垫", fixed: false, print: true, pivot: [0, 0, 0], bodies: [gasketCap] },
  { id: "水箱垫-1", name: "水箱密封垫", fixed: false, print: true, pivot: [0, 0, 0], bodies: [gasketInlet] },
  { id: "塞垫-1", name: "塞密封垫", fixed: false, print: true, pivot: [0, 0, 0], bodies: [gasketPlug] },
];

const instanced: InstSpec[] = [
  {
    base: { id: "短卡销", name: "短卡销", fixed: false, print: true, printMap: (x, y, z) => [x, z, y], pivot: [0, 0, 0], bodies: [firPinShort] },
    instances: [
      { id: "短卡销-1", name: "短卡销1", tx: txSI(ROT_ID, 14, -26.3, 0) },
      { id: "短卡销-2", name: "短卡销2", tx: txSI(ROT_ID, 34, -26.3, 0) },
    ],
  },
  {
    base: { id: "长卡销", name: "长卡销", fixed: false, print: true, printMap: (x, y, z) => [x, z, y], pivot: [0, 0, 0], bodies: [firPinLong] },
    instances: [
      { id: "长卡销-1", name: "长卡销1", tx: txSI(ROT_ID, 64, -32.5, 12) },
      { id: "长卡销-2", name: "长卡销2", tx: txSI(ROT_ID, 64, -32.5, -12) },
      { id: "长卡销-3", name: "长卡销3", tx: txSI(ROT_X180, 44, -23.4, 15.2) },
      { id: "长卡销-4", name: "长卡销4", tx: txSI(ROT_X180, 80, -23.4, -15.2) },
    ],
  },
];

function transformOf(part: PartSpec) {
  if (part.tx) return part.tx;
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
  const header = "feudal3d water pistol (all printed)";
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

function emitPart(part: PartSpec, id: string, name: string, t: number[]) {
  const nativeBodies = part.bodies.map((body) => {
    const mesh = evaluateNativeBody(k, body);
    console.log(`${name} / ${body.name}  体积 ${mesh.volumeMm3.toFixed(1)} mm³  三角 ${mesh.indices.length / 3}`);
    const baked = bake(mesh.positions, t);
    let row = partDump.find((r) => r.name === name);
    if (!row) { row = { name, pos: [], idx: [] }; partDump.push(row); }
    const db = row.pos.length / 3;
    row.pos.push(...baked);
    for (const n of mesh.indices) row.idx.push(db + n);
    const base = positions.length / 3;
    positions.push(...baked);
    for (const n of mesh.indices) indices.push(base + n);
    if (part.print) {
      const local = dropToBed(mesh.positions, part.printMap);
      const prev = printable.find((r) => r.name === part.name);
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
    id, parentId: "", name, path, configuration,
    assembly: false, suppressed: false, hidden: false, fixed: part.fixed, transformSI: t,
  });
  if (!partRows[`${path}|${configuration}`]) partRows[`${path}|${configuration}`] = { nativeBodies };
}

for (const part of parts) emitPart(part, part.id, part.name, transformOf(part));
for (const inst of instanced) {
  for (const row of inst.instances) {
    emitPart(inst.base, row.id, row.name, row.tx ?? transformOf(inst.base));
  }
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
console.log(`指力约 20 N → 活塞约 ${pistonN.toFixed(0)} N → ${(pressurePa / 1e5).toFixed(2)} bar`);
console.log(`理想射速 ${vIdeal.toFixed(1)} m/s，计入阀和喷口损失后约 ${vReal.toFixed(1)} m/s`);
console.log(`真空弹道（枪口高 1 m）：15° ${vacuumRange(vReal, 15).toFixed(1)} m，25° ${vacuumRange(vReal, 25).toFixed(1)} m`);
console.log(`水柱会散，稳定淋湿距离按 2–3.5 m 估计。活塞销距枢轴 ${pinLen.toFixed(1)} mm，待发转角 ${(phi * 180 / Math.PI).toFixed(1)}°，满扣行程转角约 ${swingDeg.toFixed(0)}°`);

const snapshot = {
  format: "feudal3d-assembly-2",
  name: "纯打印水枪",
  sourcePath: "feudal3d://local",
  configuration,
  capturedAt: new Date().toISOString(),
  components,
  mates: [],
  warnings: [],
  parts: partRows,
};

const out = process.argv[2] || "examples/water-pistol-print/water-pistol-print.f3d.json";
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify(snapshot));
console.log(`已写入 ${out}`);

// 三维渲染层用：每零件世界坐标 OBJ
const meshDir = join(dirname(out), "纯打印水枪-打印", "mesh");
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

const printDir = join(dirname(out), "纯打印水枪-打印");
mkdirSync(printDir, { recursive: true });
for (const row of printable) {
  const file = join(printDir, `${row.name}.stl`);
  writeBinarySTL(file, row.pos, row.idx);
  console.log(`STL ${file}`);
}
writeBinarySTL(join(dirname(out), "纯打印水枪-装配.stl"), positions, indices);

const note = `纯打印水枪（零外购件版）  打印与装配
目标：连贯水柱大约 2 米。缸径 Ø20、行程 30 mm、单发约 9 ml。全部零件都是打印件，不用买螺丝、橡皮筋、钢珠，也不用剪内胎。

材料与工艺：
- 结构件（泵体/活塞/握把/扳机/水箱/水箱盖/阀盖/导套/卡簧/卡销/销/压片/喷嘴）：PETG 优先。层高 0.2，泵体/活塞/喷嘴/阀盖/压片 4 层壁、填充 40% 以上；活塞、喷嘴、压片建议 100%。
- 弹性件：回位弹簧 ×2、阀盖卡簧 ×2 必须 PETG（PLA 会脆断）。卡销 PETG/PLA 都行。
- 密封件（文件名带胶碗/胶垫/密封垫的 6 件）：TPU 95A 平打，2 层就够，打印慢速 20–30 mm/s。

打印摆放（STL 已转到推荐方向，底面在 Z=0）：
- 泵体：缸孔竖直。支撑打在进水嘴和阀块悬空处，缸孔里不要留支撑。
- 活塞：头部贴床，杆朝上。
- 喷嘴：喷孔竖直。内腔是收敛锥 + Ø2.2 喉部。若糊住用 2.0–2.2 mm 钻头从出口侧轻轻通，别磨到锥面，不要大于 2.8。
- 水箱：开口朝上。水箱盖：吸管朝上。加水塞：孔竖直。
- 缸尾导套：法兰面朝下，套筒朝上。
- 回位弹簧、卡簧、扳机、销、压片、胶垫类：已放平。

装配顺序（不用胶水螺丝）：
1. 活塞胶碗（TPU，Ø22 中孔 Ø3.6）套到活塞柱头的卡柱上，再把密封压片（Ø19.5 中孔 Ø4.0）使劲按过两道倒扣——压片把胶碗压在柱头面，倒扣防止脱出。胶碗Ø22 比缸孔大，边缘自然翻成唇边朝枪口。
2. 活塞整根从缸尾推进去（先别装导套），应能自己滑。
3. 缸尾导套从缸尾压上：套筒内凸脊挤过枪管外圆，咔进环槽。导套中孔套住活塞杆，活塞从此不会从尾部掉出来。
4. 单向阀：两腔各丢一片 TPU 出水/进水胶垫（Ø10×1）。阀盖端面槽里放 TPU 阀盖密封垫，盖到阀块上，两侧 U 型卡簧从上往下扣：下钳口钩住阀块侧面台阶、上钳口压住阀盖面。要伺候阀腔时掰开卡簧即可。
5. 喷嘴压进枪口座。两个头（短喷嘴/细长喷嘴）同一个 Ø8 插口，拔出来就能换。
6. 扳机放进枢轴耳，穿枢轴销（大头在下）；活塞扁榫放进扳机叉，穿活塞销。
7. 回位弹簧 ×2：前压板顶住缸尾导套法兰面，后压板的定位孔套到活塞横档两根 Ø5 定位柱上。簧在导套与横档之间受压，扣扳机推活塞前进、松手弹回。弹簧塌了就抽出来换，或者徒手提拉环复位也行。
8. 固定卡销：握把用 2 根短卡销从底板下方向上顶入泵体卡柱；水箱盖端面槽放 TPU 水箱密封垫后用 2 根长卡销从盖板下方向上顶入泵体卡孔；水箱套上止口，再用 2 根长卡销从盖板上面向下压入箱体卡柱。枞树卡销一次性压入，拆会伤倒扣。
9. 加水塞：塞杆槽里放 TPU 塞密封垫，塞回加水口。加水不要灌满，通气孔淹没了会漏。

试射：先在水桶上方抽几下直到喷出连续水柱。平举略向上 15°，一握到底约 9 ml，应在 2 米外打湿目标。
想再远：喷口维持 2.2 或收到 1.8。想更湿：钻到 2.5。超过 2.8 水柱会散。
若打不远或吸水慢，先查胶垫有没有垫正/被台阶卡死、喷口有没有毛刺、回位簧有没有脱位。
`;
writeFileSync(join(printDir, "打印说明.txt"), note, "utf8");
console.log(`说明 ${join(printDir, "打印说明.txt")}`);
