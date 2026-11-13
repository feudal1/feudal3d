// 纯打印机械水枪·拉栓版（零外购件、零弹簧、零 TPU）→ Feudal3D 装配 + 分件 STL
// 目标：徒手一握，连贯水柱大约 2 m。缸径 Ø20、行程 30 mm、喷口 Ø2.2（收敛锥进口）。
// 与 build-water-pistol.mts（买/剪两用版）同机构，差别仅在固定件全部改打印、取消回位簧、全部刚性件：
//   橡皮筋/回位簧 → 取消：活塞尾部双侧 T 型拉栓，打一发手动后拉复位（销钉顺带把扳机顶回）
//   活塞胶碗+压片 → 取消：活塞头三道迷宫密封环（Ø19.6 环/Ø16.8 槽，缸孔留 0.2 隙）
//   出水/进水胶垫（单向阀膜片）→ 打印 Ø6 阀球落锥面阀座，回流自动落座
//   阀盖密封垫+U 型卡簧 → 阀盖底锥塞楔入泵体锥口密封，2 根长卡销压紧（可拆）
//   水箱密封垫 → 进水嘴改锥管，楔进水箱盖直孔密封
//   塞密封垫 → 加水口改锥孔、加水塞改锥杆，瓶塞原理楔紧
//   M3 自攻螺丝 → 枞树倒扣卡销（一次压入）
//   缸尾打印导套（内凸脊卡进枪管环槽）：导杆、限程、防活塞脱出三合一
// 活塞销后移到 x=-70，扳机叉臂相应加长。全部零件 PLA 可打。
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
function revolveOp(
  id: string, name: string,
  ox: number, oy: number, oz: number,
  axis: number[], radial: number[], loop: number[][],
  type: "cutRevolve" | "addRevolve",
): NativeOperation {
  const y = [
    axis[1] * radial[2] - axis[2] * radial[1],
    axis[2] * radial[0] - axis[0] * radial[2],
    axis[0] * radial[1] - axis[1] * radial[0],
  ];
  return {
    id, name, type,
    origin: [ox, oy, oz], axis, depth: 1, diameter: 0, width: 0, height: 0,
    profile: { x: radial, y, loops: [loop] },
  };
}
const revCut = (id: string, name: string, ox: number, oy: number, oz: number, axis: number[], radial: number[], loop: number[][]) =>
  revolveOp(id, name, ox, oy, oz, axis, radial, loop, "cutRevolve");
const revAdd = (id: string, name: string, ox: number, oy: number, oz: number, axis: number[], radial: number[], loop: number[][]) =>
  revolveOp(id, name, ox, oy, oz, axis, radial, loop, "addRevolve");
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
  revAdd("nipple", "进水嘴锥管", INLET_X, -24, 0, [0, -1, 0], X, [[0, 0], [5.55, 0], [5.1, 8], [0, 8]]),
  cylOp("boss-a", "握把卡柱A", 14, -11.5, 0, [0, -1, 0], 8.5, 12),
  cylOp("boss-b", "握把卡柱B", 34, -11.5, 0, [0, -1, 0], 8.5, 12),
  boxX("saddle", "握把鞍座", 24, -15.75, 0, 32, 8.5, 12),
  boxX("rib", "准星肋", 24, 15, 0, 32, 6, 5),
  cylOp("bore", `缸孔 Ø${BORE}`, -1, 0, 0, X, BORE_END + 1, BORE, "cutCylinder"),
  revCut("chamfer", "缸口倒角", 0, 0, 0, X, Y, [[10, -0.6], [12.4, -0.6], [10, 2.4]]),
  revCut("rear-groove", "导套卡槽", 0, 0, 0, X, Y, [[12.7, 3.2], [14.5, 3.2], [14.5, 5.4], [12.7, 5.4]]),
  cylOp("transfer", "前移流道", 54, 0, 0, X, 22, 6.5, "cutCylinder"),
  cylOp("out-seat", "出水阀座", OUTLET_X, -1, 0, Y, 6.2, 4.2, "cutCylinder"),
  revCut("out-cseat", "出水锥面座", OUTLET_X, 5.2, 0, [0, -1, 0], X, [[2.0, 0], [3.6, 0], [2.0, 1.5]]),
  cylOp("out-pocket", "出水球腔", OUTLET_X, 5.2, 0, Y, 8.1, 10.5, "cutCylinder"),
  cylOp("out-neck", "出水颈", OUTLET_X, 11, 0, Y, 6.2, 9, "cutCylinder"),
  revCut("cap-sink", "阀盖锥口", OUTLET_X, 16, 0, [0, -1, 0], X, [[4.4, 0], [13, 0], [4.4, 4]]),
  cylOp("gallery", "喷口流道", 72, NOZZLE_Y, 0, X, 28, 4.5, "cutCylinder"),
  cylOp("socket", "喷嘴座", 97.5, NOZZLE_Y, 0, X, 10, 8.35, "cutCylinder"),
  cylOp("in-seat", "进水阀座", INLET_X, -19, 0, [0, -1, 0], 10, 4.2, "cutCylinder"),
  revCut("in-cseat", "进水锥面座", INLET_X, -19, 0, [0, -1, 0], X, [[2.0, 0], [3.6, 0], [2.0, 1.5]]),
  cylOp("in-pocket", "进水球腔", INLET_X, -19, 0, Y, 7.5, 10.5, "cutCylinder"),
  cylOp("in-neck", "进水颈", INLET_X, -11.5, 0, Y, 3.5, 9, "cutCylinder"),
  cylOp("in-thru", "进水嘴孔", INLET_X, -29, 0, [0, -1, 0], 14, 6.4, "cutCylinder"),
  cylOp("stop-hole", "阀球挡销孔", INLET_X, -12, -15, Z, 30, 3.2, "cutCylinder"),
  cylOp("cap-tap-a", "阀盖卡孔A", 62, 16.5, -8, [0, -1, 0], 10, 3.2, "cutCylinder"),
  cylOp("cap-tap-b", "阀盖卡孔B", 86, 16.5, 8, [0, -1, 0], 10, 3.2, "cutCylinder"),
  cylOp("tap-a", "握把卡孔A", 14, -20.6, 0, Y, 7, 3.2, "cutCylinder"),
  cylOp("tap-b", "握把卡孔B", 34, -20.6, 0, Y, 7, 3.2, "cutCylinder"),
  cylOp("lid-tap-a", "水箱盖卡孔A", 64, -24.6, 12, Y, 10, 3.2, "cutCylinder"),
  cylOp("lid-tap-b", "水箱盖卡孔B", 64, -24.6, -12, Y, 10, 3.2, "cutCylinder"),
];
const pump: NativeBody = {
  type: "extrusion", name: "枪管", color: "#2f6f8f", opacity: 0.3,
  origin: [0, 0, 0], x: Y, y: Z, axis: X, depth: 64,
  loops: [circleLoop(0, 0, BARREL_R)],
  operations: pumpOps,
};

// ========== 活塞（局部：前端面 x=0，杆向 -X；三道迷宫环 Ø19.6 对 Ø20 缸孔）==========
const pistonOps: NativeOperation[] = [
  cylOp("nose", "密封柱头", -10.5, 0, 0, X, 10.5, 14),
  cylOp("land-f", "迷宫环1", -12, 0, 0, X, 2.5, 19.6),
  cylOp("seal-bed", "迷宫槽1", -14.5, 0, 0, X, 2.5, 16.8),
  cylOp("land-r", "迷宫环2", -17, 0, 0, X, 2.5, 19.6),
  cylOp("seal-bed2", "迷宫槽2", -19.5, 0, 0, X, 2.5, 16.8),
  cylOp("land-3", "迷宫环3", -22, 0, 0, X, 2.5, 19.6),
  boxX("tang", "扁榫", -79, 0, 0, 44, 12, 4.6),
  cylOp("pin-boss", "销孔座", PIN.x - FACE, 0, -3.5, Z, 7, 9),
  cylOp("knob", "拉栓根", -110, 0, 0, X, 14, 14),
  cylOp("bolt-stem", "拉栓杆", -100, 0, -26, Z, 52, 9),
  cylOp("bolt-knob-l", "拉栓球左", -100, 0, 22, Z, 6, 15),
  cylOp("bolt-knob-r", "拉栓球右", -100, 0, -30, Z, 6, 15),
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

// ========== 阀盖（底锥塞楔入泵体锥口密封，2 根长卡销压紧，可拆）==========
const cap: NativeBody = {
  type: "extrusion", name: "阀盖板", color: "#3d4c5c", opacity: 0.45,
  origin: [74, 16.35, 0], x: X, y: Z, axis: Y, depth: 6.4,
  loops: [rectLoop(0, 0, 28, 32)],
  operations: [
    cylOp("stop", "阀球限位", OUTLET_X, 14.8, 0, Y, 4.5, 8.2),
    revAdd("cone", "锥塞", OUTLET_X, 16.35, 0, [0, -1, 0], X, [[0, 0], [13.2, 0], [4.7, 2.9], [0, 2.9]]),
    cylOp("hole-a", "卡销孔A", 62, 16.2, -8, Y, 7, 4.6, "cutCylinder"),
    cylOp("hole-b", "卡销孔B", 86, 16.2, 8, Y, 7, 4.6, "cutCylinder"),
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
  type: "extrusion", name: "握把", color: "#243044",
  origin: [21, -24.3, 0], x: X, y: Z, axis: Y, depth: 4,
  loops: [rectLoop(2, 0, 42, 32)],
  operations: frameOps,
};

// ========== 水箱 ==========
const tank: NativeBody = {
  type: "extrusion", name: "水箱外壳", color: "#8ecae6", opacity: 0.38,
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
  type: "extrusion", name: "盖板", color: "#d6e4ee", opacity: 0.45,
  origin: [63, -30.4, 0], x: X, y: Z, axis: Y, depth: 6,
  loops: [rectLoop(0, 0, 62, 48)],
  operations: [
    boxY("skirt", "止口", 63, -35.2, 0, 48, 12, 34),
    boxY("skirt-in", "止口内腔", 63, -36.4, 0, 42, 11.4, 28, "cutBox"),
    cylOp("tube-boss", "吸管根", INLET_X, -36.5, 0, Y, 7.5, 14),
    cylOp("tube", "吸水管", INLET_X, -35, 0, [0, -1, 0], 77, 8),
    cylOp("nipple-hole", "进水嘴孔", INLET_X, -24, 0, [0, -1, 0], 10, 10.6, "cutCylinder"),
    cylOp("tube-id", "吸管孔", INLET_X, -33.2, 0, [0, -1, 0], 80, 5, "cutCylinder"),
    revCut("fill", "加水口锥孔", 72, -23.8, 0, [0, -1, 0], X, [[0, 0], [8.3, 0], [7.8, 9], [0, 9]]),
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
// ========== 加水塞（锥杆楔进加水口锥孔，瓶塞原理；Ø2 通气孔保留）==========
const plug: NativeBody = {
  type: "revolve", name: "塞杆", color: "#f2f4f6",
  origin: [72, -32.8, 0], x: X, axis: Y,
  profile: [[0, 0], [7.6, 0], [8.05, 9], [12, 9], [12, 11], [0, 11]],
  segments: 40,
  operations: [
    boxY("tab", "提耳", 72, -20.8, 9, 8, 3, 10),
    cylOp("vent", "塞通气", 72, -20.6, 0, [0, -1, 0], 14, 2, "cutCylinder"),
  ],
};

// ========== 阀球（Ø6 打印球，出/进水单向阀共用；落锥面阀座自动密封）==========
const valveBall: NativeBody = {
  type: "revolve", name: "阀球", color: "#e0a33c",
  origin: [0, 0, 0], x: X, axis: Y,
  profile: [
    [0, 0], [0.93, 0.15], [1.76, 0.57], [2.43, 1.23], [2.85, 2.07], [3, 3],
    [2.85, 3.93], [2.43, 4.77], [1.76, 5.43], [0.93, 5.85], [0, 6],
  ],
  segments: 40,
};

// ========== 阀球挡销（从泵体侧面插进球腔上方，限位进水阀球）==========
const stopPin: NativeBody = {
  type: "revolve", name: "挡销", color: "#e0a33c",
  origin: [INLET_X, -12, 16.6], x: X, axis: [0, 0, -1],
  profile: [[0.4, 0], [3.2, 0], [3.2, 1.6], [1.65, 1.6], [1.65, 17.6], [0.4, 17.6]],
  segments: 24,
};

// ========== 缸尾导套（打印，内凸脊卡进枪管环槽；导杆 + 限程 + 挡活塞）==========
const guideCap: NativeBody = {
  type: "extrusion", name: "导套法兰", color: "#5b8c5a", opacity: 0.5,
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
  { id: "喷嘴-1", name: "喷嘴", fixed: false, print: true, printMap: (x, y, z) => [y, z, -x], pivot: [0, 0, 0], bodies: [nozzle] },
  { id: "细长喷嘴-1", name: "细长喷嘴", fixed: false, print: true, printMap: (x, y, z) => [y, z, -x], pivot: [0, 0, 0], bodies: [nozzleLong] },
  { id: "阀盖-1", name: "阀盖", fixed: false, print: true, printMap: (x, y, z) => [x, z, y], pivot: [0, 0, 0], bodies: [cap] },
  { id: "扳机-1", name: "扳机", fixed: false, print: true, pivot: [PIVOT.x, PIVOT.y, 0], rotateZ: phi, bodies: [trigger] },
  { id: "握把-1", name: "握把", fixed: false, print: true, pivot: [0, 0, 0], bodies: [frame] },
  { id: "水箱-1", name: "水箱", fixed: false, print: true, printMap: (x, y, z) => [x, z, -y], pivot: [0, 0, 0], bodies: [tank] },
  { id: "水箱盖-1", name: "水箱盖", fixed: false, print: true, printMap: (x, y, z) => [x, z, -y], pivot: [0, 0, 0], bodies: [lid] },
  { id: "加水塞-1", name: "加水塞", fixed: false, print: true, printMap: (x, y, z) => [x, z, -y], pivot: [0, 0, 0], bodies: [plug] },
  { id: "缸尾导套-1", name: "缸尾导套", fixed: false, print: true, printMap: (x, y, z) => [y, z, x], pivot: [0, 0, 0], bodies: [guideCap] },
  { id: "枢轴销-1", name: "枢轴销", fixed: false, print: true, pivot: [0, 0, 0], bodies: [pivotPin] },
  { id: "活塞销-1", name: "活塞销", fixed: false, print: true, pivot: [0, 0, 0], bodies: [pistonPin] },
  { id: "挡销-1", name: "阀球挡销", fixed: false, print: true, printMap: (x, y, z) => [x, y, -z], pivot: [0, 0, 0], bodies: [stopPin] },
];

// 打印球：出水/进水单向阀各一（球嵌进锥面座，球心 = 座口沿 + 0.64）
const BALL_OUT_Y = 5.84 - 3;
const BALL_IN_Y = -18.36 - 3;
const ballInstanced: InstSpec = {
  base: { id: "阀球", name: "阀球", fixed: false, print: true, pivot: [0, 0, 0], bodies: [valveBall] },
  instances: [
    { id: "阀球-出", name: "出水阀球", tx: txSI(ROT_ID, OUTLET_X, BALL_OUT_Y, 0) },
    { id: "阀球-进", name: "进水阀球", tx: txSI(ROT_ID, INLET_X, BALL_IN_Y, 0) },
  ],
};

const instanced: InstSpec[] = [
  ballInstanced,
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
      { id: "长卡销-5", name: "长卡销5", tx: txSI(ROT_X180, 62, 24.3, -8) },
      { id: "长卡销-6", name: "长卡销6", tx: txSI(ROT_X180, 86, 24.3, 8) },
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

// —— 平面铰链四杆（装配页电机/拖动演示用）——
// 真机构是「销在扳机叉槽里滑动」的曲柄滑块，四杆求解器只认纯铰链，
// 所以把活塞近似成绕下方远点转动的摇杆（半径 4 m → 行程内近似水平滑动）：
//   机架=泵体  摇杆=扳机  连杆=活塞销  滑杆=活塞（远点铰）
// 铰点：枢轴(PIN 销心) / 叉销接触(PIN) / 销-塞耦合(-30,0) / 远点(-10,-4000)
// 验算：扳机 -62° → 活塞推满 30 mm；反向约 +40° 求解器脱开=天然限位。
function localSI(part: PartSpec, w: { x: number; y: number }): number[] {
  const rz = part.rotateZ ?? 0;
  const dx = w.x - part.pivot[0], dy = w.y - part.pivot[1];
  const c = Math.cos(rz), s = Math.sin(rz);
  return [(c * dx + s * dy) / 1000, (-s * dx + c * dy) / 1000];
}
const partById = (id: string) => parts.find(p => p.id === id)!;
const hingeMate = (name: string, aId: string, wa: { x: number; y: number }, bId: string, wb: { x: number; y: number }) => ({
  id: `@mate/${name}`,
  scope: "",
  name,
  type: "feudal3dHINGE",
  alignment: "swMateAlignALIGNED",
  suppressed: false,
  entities: [
    { componentId: aId, type: "reference", parametersSI: localSI(partById(aId), wa), parametersFrame: "local" },
    { componentId: bId, type: "reference", parametersSI: localSI(partById(bId), wb), parametersFrame: "local" },
  ],
});
const W_ROD = { x: -30, y: 0 };
const W_FAR = { x: -10, y: -4000 };
const mates = [
  hingeMate("铰链·扳机枢轴", "泵体-1", PIVOT, "扳机-1", PIVOT),
  hingeMate("铰链·叉槽销", "扳机-1", PIN, "活塞销-1", PIN),
  hingeMate("铰链·销塞耦合", "活塞销-1", W_ROD, "活塞-1", W_ROD),
  hingeMate("铰链·滑杆远点", "活塞-1", W_FAR, "泵体-1", W_FAR),
];
const motors = [
  {
    id: "motor-扳机",
    name: "扳机",
    componentId: "扳机-1",
    axis: "z",
    angleDeg: 0,
    speedDegPerSec: -30,
    baseTransformSI: transformOf(partById("扳机-1")),
  },
];

const snapshot = {
  format: "feudal3d-assembly-2",
  name: "纯打印水枪·拉栓版",
  sourcePath: "feudal3d://local",
  configuration,
  capturedAt: new Date().toISOString(),
  components,
  mates,
  motors,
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

const note = `纯打印水枪·拉栓版（零外购件、零弹簧、全 PLA 刚性件）  打印与装配
目标：连贯水柱大约 2 米。缸径 Ø20、行程 30 mm、单发约 9 ml。全部零件都是 PLA 打印件：不用买螺丝、橡皮筋、钢珠，不用剪内胎，也不用 TPU——密封全靠刚性结构：活塞三道迷宫环、阀球落锥面阀座、加水口/进水嘴锥面楔紧。没有弹簧，打完一发双手配合：一手扣住枪身，一手捏尾部 T 型拉栓向后拉到底——活塞退回复位，扳机被销钉顶回待发位，再扣扳机打下一发。

材料与工艺：
- 全部 PLA。层高 0.2，泵体/活塞/喷嘴/阀盖 4 层壁、填充 40% 以上；活塞、喷嘴建议 100%。
- 活塞迷宫环 Ø19.6 对 Ø20 缸孔，单边 0.2 隙：打完插不进去或太紧就用砂纸轻磨环外圆；太松（漏得厉害）可以在迷宫槽里缠一圈生料带——这是唯一能接受的非打印辅材，没有也能打就是力小点。
- 阀球 ×2：球小，建议带裙边/支撑打；出模后把支撑面磨一磨，球面越光密封越好。
- 枞树卡销共 8 根（短×2 + 长×6），一次压入，拆会伤倒扣。另阀球挡销 ×1（泵体侧面横插，限位进水阀球）。

打印摆放（STL 已转到推荐方向，底面在 Z=0）：
- 泵体：缸孔竖直。支撑打在进水嘴和阀块悬空处，缸孔里不要留支撑。
- 活塞：头部贴床，杆朝上，尾部拉栓悬空——拉栓杆横躺着打强度最好，若要竖打拉栓请开支撑/裙边。
- 喷嘴：喷孔竖直。内腔是收敛锥 + Ø2.2 喉部。若糊住用 2.0–2.2 mm 钻头从出口侧轻轻通，别磨到锥面，不要大于 2.8。
- 水箱：开口朝上。水箱盖：吸管朝上。加水塞：提耳朝上。
- 缸尾导套：法兰面朝下，套筒朝上。阀盖：锥塞朝下贴床。
- 阀球、扳机、销类：已放平。

装配顺序（不用胶水螺丝）：
1. 进水阀球：枪口朝下，把 Ø6 阀球从缸孔底面 Ø9 颈孔（进水阀上方的小孔）丢进球腔，球自己落到锥面座上。这步必须在装活塞之前做，活塞进了缸就丢不进去了。
2. 阀球挡销：从泵体侧面 Ø3.2 孔水平捅进，头部留在外面按到贴壁——它在球腔上方拦住阀球。有点紧是正常的（轻压配）。
3. 出水阀球：从泵体顶面球腔口把球丢进腔里，落座在锥面座上。
4. 阀盖：底锥塞对准泵体顶面锥口压下去，再用 2 根长卡销从盖板上面向下压入卡孔锁紧。要伺候阀腔时撬出卡销即可。
5. 活塞整根从缸尾推进去（先别装导套），三道迷宫环进缸口时会有点紧，旋着推。推到底应能来回滑。
6. 缸尾导套从缸尾压上：套筒内凸脊挤过枪管外圆，咔进环槽。导套中孔套住活塞杆，活塞从此不会从尾部掉出来。
7. 喷嘴压进枪口座。两个头（短喷嘴/细长喷嘴）同一个 Ø8 插口，拔出来就能换。
8. 扳机放进枢轴耳，穿枢轴销（大头在下）；活塞扁榫放进扳机叉，穿活塞销。
9. 固定卡销：握把用 2 根短卡销从底板下方向上顶入泵体卡柱；水箱盖用 2 根长卡销从盖板下方向上顶入泵体卡孔；水箱套上止口，再用 2 根长卡销从盖板上面向下压入箱体卡柱。
10. 加水塞：锥杆塞进加水口锥孔按紧，越按越密封。加水不要灌满，通气孔淹没了会漏。

试射：先在水桶上方抽拉几下拉栓直到喷出连续水柱。平举略向上 15°，一握到底约 9 ml，应在 2 米外打湿目标。
想再远：喷口维持 2.2 或收到 1.8。想更湿：钻到 2.5。超过 2.8 水柱会散。
若打不远或吸水慢：先查阀球有没有落在阀座上、球腔里有没有支撑渣卡住球；活塞迷宫环太松就缠一圈生料带；喷口有无毛刺。拉栓拉不动就检查活塞销有没有在销槽里卡歪。水箱盖和加水口是锥面楔密，按不到底就磨一下毛刺再压。
`;
writeFileSync(join(printDir, "打印说明.txt"), note, "utf8");
console.log(`说明 ${join(printDir, "打印说明.txt")}`);
