// 旋转木马 · 驾驶室在上：底座固定，转台连顶棚/木马/驾驶室绕竖轴一起转。
// 用法：npx tsx scripts/build-carousel.mts
// 输出：examples/carousel/carousel.f3d.json（Feudal3D 装配工程，FeudalWorld 的「旋转木马」工程物品也读这份）
//
// 尺寸：Feudal3D 里 1mm 进场景后按 1cm 显示（mm × 1/8 场景单位，角色约 20 单位高），
// 所以下面直接按「成品厘米」写：底面半径 225 → 4.5m 直径，台面高 116 → 1.16m。
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { NativeBody } from "../src/feudal3dNative";

type V3 = [number, number, number];

const X: V3 = [1, 0, 0];
const Y: V3 = [0, 1, 0];
const Z: V3 = [0, 0, 1];

const DEG = Math.PI / 180;
const r3 = (v: number) => Math.round(v * 1000) / 1000;

/** 绕 Z 轴、以 origin 为起点的回转体。profile 是 [径向 r, 轴向 z] 截面轮廓（mm，轴为 Z）。 */
function spinZ(name: string, color: string, profile: number[][], origin: V3 = [0, 0, 0], segments = 72): NativeBody {
  return { type: "revolve", name, color, origin, x: X, axis: Z, profile, segments };
}

/** 任意轴向回转体。profile 是 [径向 r, 轴向 a]（a 沿 axis）。 */
function spin(name: string, color: string, profile: number[][], origin: V3, axis: V3, radial: V3, segments = 48): NativeBody {
  return { type: "revolve", name, color, origin, x: radial, axis, profile, segments };
}

/** 轴对齐长方体（x0..x1 / y0..y1 / z0..z1，mm）。 */
function box(name: string, color: string, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number): NativeBody {
  return {
    type: "extrusion", name, color,
    origin: [x0, y0, z0], x: X, y: Y, axis: Z, depth: z1 - z0,
    loops: [[[0, 0], [x1 - x0, 0], [x1 - x0, y1 - y0], [0, y1 - y0]]],
  };
}

/** 任意朝向棱柱：草图坐标 (u,v) 由 x、y 张成，沿 axis 拉 depth。 */
function prism(name: string, color: string, loop: number[][], origin: V3, axis: V3, u: V3, v: V3, depth: number): NativeBody {
  return { type: "extrusion", name, color, origin, x: u, y: v, axis, depth, loops: [loop] };
}

function rect(u0: number, v0: number, u1: number, v1: number): number[][] {
  return [[u0, v0], [u1, v0], [u1, v1], [u0, v1]];
}

/** 球（回转半圆），中心 (0,0,zc)。 */
function ball(name: string, color: string, r: number, zc: number, origin: V3 = [0, 0, 0]): NativeBody {
  const profile: number[][] = [];
  const n = 10;
  for (let i = 0; i <= n; i++) {
    const a = -Math.PI / 2 + (Math.PI * i) / n;
    profile.push([r3(r * Math.cos(a)), r3(zc + r * Math.sin(a))]);
  }
  profile[0][0] = 0;
  profile[n][0] = 0;
  return spinZ(name, color, profile, origin, 32);
}

const translate = (x: number, y: number, z: number): number[] => [1, 0, 0, 0, 1, 0, 0, 0, 1, x / 1000, y / 1000, z / 1000, 1];
/** 先绕 Z 转 deg 度、再平移到 (x,y,z)（mm）的 transformSI */
const poseZ = (x: number, y: number, z: number, deg: number): number[] => {
  const c = Math.cos(deg * DEG), s = Math.sin(deg * DEG);
  return [c, s, 0, -s, c, 0, 0, 0, 1, x / 1000, y / 1000, z / 1000, 1];
};
const IDENT: number[] = [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1];

// ---------------------------------------------------------------- 尺寸
const BASE_R = 225;          // 底座半径（→ 场景 4.5m 直径）
const BASE_H = 22;           // 底座厚
const FLANGE_TOP = 112;      // 轴承法兰顶
const TURN_Z = 116;          // 转台基准面（转台局部 z=0）
const DECK_T = 14;           // 转台台面厚
const DECK_TOP = TURN_Z + DECK_T;
const DECK_R = 202;
const COL_R = 186;           // 顶棚立柱所在半径
const CANOPY_UNDER = 164;    // 顶棚伞面下沿
const COL_TOP = 163;         // 立柱/木马拉杆顶：到伞面下沿留 1mm 间隙，装配干涉检查不把接触当碰撞
const CANOPY_R = 214;
const HORSE_R = 128;         // 木马所在半径
const HORSE_Z0 = 40;         // 木马脚下沿高度（拉杆底座 14）
const SEAT_DX = 41.2;        // 副驾在驾驶位 -X 侧（场景单位 -5.15 → 41.2mm）
const SEAT_R = 110;          // 驾驶室中心离转轴的距离：坐上去跟着转盘绕圈，不是原地自转
const SEAT_ANG = -90;        // 驾驶室在 -Y 侧（场景 +Z 前方）
const SEAT_HEADING = 90;     // 座椅绕 Z 的朝向：在 -Y 侧朝 +X，正好朝着转盘逆时针切线方向
const SEAT_Z0 = DECK_TOP + 8.5; // 驾驶室组件原点 = 驾驶座底面（台面 + 8mm 基座，再留 0.5mm 不与台面求交）

// ---------------------------------------------------------------- 机架（固定）
function frameBodies(): NativeBody[] {
  const bodies: NativeBody[] = [
    spinZ("底座", "#56606a", [[0, 0], [BASE_R, 0], [BASE_R, BASE_H], [0, BASE_H]], [0, 0, 0], 96),
    spinZ("底座台阶", "#6a7580", [[0, BASE_H], [BASE_R - 26, BASE_H], [BASE_R - 26, BASE_H + 8], [0, BASE_H + 8]], [0, 0, 0], 72),
    spinZ("轴承座", "#46505a", [[0, BASE_H], [44, BASE_H], [44, 100], [0, 100]], [0, 0, 0], 48),
    spinZ("轴承法兰", "#8a949e", [[0, 96], [62, 96], [62, FLANGE_TOP], [0, FLANGE_TOP]], [0, 0, 0], 48),
    spinZ("法兰压圈", "#c9a24a", [[62, 100], [68, 100], [68, 110], [62, 110], [62, 100]], [0, 0, 0], 48),
  ];
  // 4 条三角加强肋，从轴承座斜撑到底座台阶
  for (const deg of [45, 135, 225, 315]) {
    const a = deg * DEG;
    const radial: V3 = [Math.cos(a), Math.sin(a), 0];
    const tangent: V3 = [-Math.sin(a), Math.cos(a), 0];
    const origin: V3 = [radial[0] * 0 - tangent[0] * 4, radial[1] * 0 - tangent[1] * 4, 0];
    bodies.push(prism(
      `加强肋 ${deg}°`, "#6f7a85",
      [[44, BASE_H + 8], [190, BASE_H + 8], [190, BASE_H + 16], [52, 104]],
      origin, tangent, radial, Z, 8,
    ));
  }
  return bodies;
}

// ---------------------------------------------------------------- 转台（随电机转）
function turntableBodies(): NativeBody[] {
  const bodies: NativeBody[] = [
    spinZ("转台面板", "#b2753f", [[0, 0], [DECK_R, 0], [DECK_R, DECK_T], [0, DECK_T]], [0, 0, 0], 96),
    spinZ("台面包边", "#d3a94e", [[DECK_R - 8, -2], [DECK_R + 6, -2], [DECK_R + 6, DECK_T + 2], [DECK_R - 8, DECK_T + 2], [DECK_R - 8, -2]], [0, 0, 0], 96),
  ];
  for (const deg of [30, 90, 150, 210, 270, 330]) {
    const a = deg * DEG;
    bodies.push(spinZ(
      `顶棚立柱 ${deg}°`, "#d2a94f",
      [[0, DECK_T], [6, DECK_T], [6, COL_TOP], [0, COL_TOP]],
      [COL_R * Math.cos(a), COL_R * Math.sin(a), 0], 24,
    ));
  }
  return bodies;
}

// ---------------------------------------------------------------- 顶棚（随电机转）
function canopyBodies(): NativeBody[] {
  return [
    spinZ("顶棚伞面", "#c14b45", [[0, 232], [10, 228], [72, 208], [160, 182], [208, 168], [CANOPY_R, 166], [0, 164]], [0, 0, 0], 96),
    spinZ("顶棚金边", "#dcb45c", [[CANOPY_R - 6, 160], [CANOPY_R + 8, 160], [CANOPY_R + 8, 174], [CANOPY_R - 6, 174], [CANOPY_R - 6, 160]], [0, 0, 0], 96),
    spinZ("顶棚顶珠座", "#b8903f", [[0, 230], [9, 230], [9, 236], [0, 236]], [0, 0, 0], 32),
    ball("顶棚顶珠", "#e2bc62", 8, 244),
  ];
}

// ---------------------------------------------------------------- 木马（随电机转）
function horseBodies(): NativeBody[] {
  const bodies: NativeBody[] = [];
  const leg = (u0: number, u1: number) => rect(u0, 0, u1, 12);
  for (const deg of [45, 135, 225, 315]) {
    const a = deg * DEG;
    const radial: V3 = [Math.cos(a), Math.sin(a), 0];
    const tangent: V3 = [-Math.sin(a), Math.cos(a), 0];
    const cx = HORSE_R * Math.cos(a), cy = HORSE_R * Math.sin(a);
    const origin: V3 = [cx - radial[0] * 6, cy - radial[1] * 6, HORSE_Z0];
    const add = (name: string, color: string, loop: number[][]) =>
      bodies.push(prism(`木马 ${deg}° ${name}`, color, loop, origin, radial, tangent, Z, 12));
    add("马身", "#ecdcb8", rect(-26, 12, 16, 30));
    add("马颈", "#ecdcb8", [[6, 28], [18, 30], [32, 46], [24, 48]]);
    add("马头", "#ecdcb8", [[22, 46], [38, 50], [42, 44], [28, 38]]);
    add("马耳", "#ecdcb8", [[24, 48], [26, 56], [30, 50]]);
    add("马尾", "#8b5a36", [[-26, 24], [-38, 30], [-40, 20], [-28, 16]]);
    add("前腿一", "#ecdcb8", leg(6, 11));
    add("前腿二", "#ecdcb8", leg(1, 6));
    add("后腿一", "#ecdcb8", leg(-22, -17));
    add("后腿二", "#ecdcb8", leg(-15, -10));
    add("鞍垫", "#38636a", rect(-12, 30, 2, 34));
    bodies.push(spinZ(
      `木马立杆 ${deg}°`, "#d2a94f",
      [[0, DECK_T], [3.4, DECK_T], [3.4, COL_TOP], [0, COL_TOP]],
      [cx, cy, 0], 16,
    ));
  }
  return bodies;
}

// ---------------------------------------------------------------- 驾驶室（随电机转，原点 = 驾驶座底面中心）
function cockpitBodies(): NativeBody[] {
  const bodies: NativeBody[] = [];
  // 驾驶室底座（驾驶座底面之下 8mm）
  bodies.push(spinZ("驾驶室底座", "#59636d", [[0, -8], [66, -8], [66, 0], [0, 0]], [0, 0, 0], 64));
  for (const [sx, label] of [[0, "驾驶座"], [-SEAT_DX, "副驾座"]] as const) {
    const p = (name: string, color: string, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number) =>
      bodies.push(box(`${label}${name}`, color, sx + x0, sx + x1, y0, y1, z0, z1));
    p("底板", "#59636a", -12.4, 12.4, -8.8, 8.8, 0, 2.72);
    p("立柱", "#4d3828", -4.2, 4.2, -3, 5.4, 1.36, 32.56);
    p("座面托板", "#59636a", -6.2, 6.2, -1.4, 4.2, 30.2, 33.8);
    p("座框", "#765538", -22, 22, -17.2, 17.2, 31.4, 36.6);
    p("软垫", sx === 0 ? "#38636a" : "#406d74", -20.6, 20.6, -16.44, 15.16, 36.6, 40.2);
    p("靠背板", "#765538", -22, 22, 14.08, 18.72, 37.2, 77.2);
    p("靠背垫", sx === 0 ? "#38636a" : "#406d74", -18.4, 18.4, 12.4, 15.12, 55.6, 59.6);
    for (const ax of [-20.4, 20.4]) {
      p("扶手柱", "#765538", ax - 1.8, ax + 1.8, 9.8, 13.4, 37.6, 51.2);
      p("扶手", "#765538", ax - 1.8, ax + 1.8, -13, 13, 49.28, 52.32);
    }
  }
  // 仪表台（驾驶座前方 = CAD -Y）
  bodies.push(box("仪表台", "#3f4a53", -70, 30, -46, -31, 8, 36));
  bodies.push(box("仪表台面", "#2f3941", -70, 30, -48, -32, 36, 40));
  // 方向盘：圆环 + 立柱
  const torus: number[][] = [];
  for (let i = 0; i <= 16; i++) {
    const t = (i / 16) * Math.PI * 2;
    torus.push([r3(14 + 2.4 * Math.cos(t)), r3(2.4 * Math.sin(t))]);
  }
  bodies.push(spin("方向盘", "#2b3237", torus, [0, -40, 56], Y, X, 40));
  bodies.push(spin("方向柱", "#59636a", [[0, 0], [3, 0], [3, 9], [0, 9]], [0, -40, 56], Y, X, 24));
  // 操作杆（驾驶座右侧）
  bodies.push(spinZ("操作杆", "#59636a", [[0, 40], [2.2, 40], [2.2, 54], [0, 54]], [24, -26, 0], 16));
  bodies.push(ball("操作杆球头", "#d2a94f", 4, 56, [24, -26, 0]));
  return bodies;
}

// ---------------------------------------------------------------- 装配
const comp = (id: string, fixed: boolean, transformSI: number[]) => ({
  id, parentId: "", name: id, path: `feudal3d:${id}`, configuration: "默认",
  assembly: false, suppressed: false, hidden: false, fixed, transformSI,
});

const turnTransform = translate(0, 0, TURN_Z);
const seatXY: [number, number] = [SEAT_R * Math.cos(SEAT_ANG * DEG), SEAT_R * Math.sin(SEAT_ANG * DEG)];
const seatTransform = poseZ(seatXY[0], seatXY[1], SEAT_Z0, SEAT_HEADING);
const components = [
  comp("机架", true, IDENT),
  comp("转台", false, turnTransform),
  comp("顶棚", false, translate(0, 0, TURN_Z)),
  comp("木马", false, translate(0, 0, TURN_Z)),
  comp("驾驶室", false, seatTransform),
];

const parts: Record<string, { nativeBodies: NativeBody[] }> = {
  "feudal3d:机架|默认": { nativeBodies: frameBodies() },
  "feudal3d:转台|默认": { nativeBodies: turntableBodies() },
  "feudal3d:顶棚|默认": { nativeBodies: canopyBodies() },
  "feudal3d:木马|默认": { nativeBodies: horseBodies() },
  "feudal3d:驾驶室|默认": { nativeBodies: cockpitBodies() },
};

const snapshot = {
  format: "feudal3d-assembly-2",
  name: "旋转木马 · 驾驶室在上",
  sourcePath: "examples/carousel/carousel.f3d.json",
  configuration: "默认",
  capturedAt: new Date().toISOString(),
  components,
  mates: [],
  motors: [{
    id: "carousel-motor",
    name: "转盘电机",
    componentId: "转台",
    componentIds: ["顶棚", "木马", "驾驶室"],
    axis: "z",
    angleDeg: 0,
    speedDegPerSec: 24,
    baseTransformSI: turnTransform,
  }],
  warnings: [
    "旋转木马：机架固定，转盘电机绕竖轴带动转台、顶棚、木马和驾驶室。",
    "驾驶室（驾驶座 + 副驾座）在台面半径 110mm 处、朝旋转切线方向，坐上后随转盘绕圈；顶棚与立柱净空可容纳坐姿乘客。",
  ],
  purchased: [],
  interferenceRules: [],
  parts,
};

const out = join(dirname(fileURLToPath(import.meta.url)), "..", "examples", "carousel", "carousel.f3d.json");
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify(snapshot));
console.log(`写出 ${out}`);
for (const [key, row] of Object.entries(parts)) {
  console.log(`  ${key}: ${row.nativeBodies.length} 实体`);
}
console.log(`  驾驶室组件原点 ${SEAT_Z0}mm（= 台面 ${DECK_TOP} + 8），在半径 ${SEAT_R}mm、朝向 ${SEAT_HEADING}°`);
