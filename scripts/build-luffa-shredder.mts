// 四分丝瓜切丝器·手摇版（摇柄 + 丝杆推料 + 梳刀）→ Feudal3D 装配 + 分件 STL
// 机构：90° V 导槽把「去皮后纵向切成 1/4 的丝瓜」卡成棱朝下的长条，只能沿槽直线滑动；
// 出口处一排竖直单面刀片像梳子一样把整条 1/4 丝瓜纵向剖成 11 条丝；
// 推料器由一根 T8 导程丝杆（8 mm 导程）推：摇柄转一圈推 8 mm，14 圈推完 11 cm 的料，
// 丝杆自锁（放手不回退），推料器也随时能用手直接推（齿轮/螺母空转）。
// 用法：npx tsx scripts/build-luffa-shredder.mts [输出.f3d.json]
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import Module from "manifold-3d";
import type { ManifoldToplevel } from "manifold-3d";
import type { NativeBody, NativeOperation } from "../src/feudal3dNative.ts";
import { evaluateNativeBody } from "../src/feudal3dSolidKernel.ts";

// ========== 主要尺寸（mm）==========
// V 导槽：谷底 z=0，两侧 45° 槽壁升到 z=22（槽口 ±22），1/4 丝瓜的 90° 棱朝下正好落进去。
const GROOVE_HALF = 22;          // 槽口半宽（45° 壁 → 1/4 丝瓜半径 ≤ 22√2 ≈ 31，即整瓜直径 ≤ 62）
const BASE_W = 60;               // 机架宽（槽口两侧各留 8 肩台）
const BASE_L = 138;              // 机架长
const BASE_BOTTOM = -6;          // 机架底面
const VALLEY_R = 3;              // 谷底圆弧（不留尖角，好脱模也好擦洗）
const SHOULDER = GROOVE_HALF;    // 肩台高度 = 槽口高度

// 刀片组：单面刮脸刀片 38.1×19.05×0.25，10 片，间距 4 → 11 条 3.75 mm 的丝
const BLADE_W = 19.05;           // 刀片宽度（沿推进方向）
const SLOT_L = 19.3;             // 刀片槽沿 X 的长度（比刀片宽 0.25，好放也好取）
const BLADE_H = 38.1;            // 刀片长度（竖直方向 = 刃口长度）
const BLADE_T = 0.25;            // 刀片厚
const BLADE_COUNT = 10;
const BLADE_PITCH = 4;
const BLADE_TOP = 36;            // 刀片顶（相对谷底）：比最胖的 1/4 丝瓜（31）高 5
const BLADE_BOTTOM = BLADE_TOP - BLADE_H;   // -2.1
const SLOT_W = 0.8;              // 打印槽宽：0.25 刀片 + 余量（0.8 = 两个挤出线宽，切片器最容易漏空）
const SLOT_BOTTOM = -2.4;        // 槽底（刀片下沿再让 0.3）
const SLOT_TOP = 48;             // 槽切到机架上方空气里，保证槽口开透
const BLADE_X0 = 112;            // 刀片区起点
const BLADE_X1 = BLADE_X0 + SLOT_L;         // 131.3
const BLADE_XC = (BLADE_X0 + BLADE_X1) / 2; // 121.65

// 压刀盖（上梳，压住刀片上端并当护手）
const BAR_UNDER = 32;            // 盖底面：比最胖 1/4 丝瓜（31）高 1
const BAR_TOP = 40;
const BAR_X0 = BLADE_X0;
const BAR_X1 = BLADE_X1;
const POST_Y_IN = 23;            // 立柱（长在机架上）内 / 外面
const POST_Y_OUT = BASE_W / 2;   // 30
const SCREW_Y = (POST_Y_IN + POST_Y_OUT) / 2;  // 26.5
const SCREW_X = BLADE_XC;
const SLIT_DEPTH = 4.5;          // 盖底盲槽深度（刀片顶端吃进 3.5~4）

// 推料器
const PUSH_NOSE_L = 30;          // 鼻长（贴槽推料、自动扶正方向）
const PUSH_PLATE_T = 4;          // 推料立板厚
const PUSH_PLATE_Z0 = SHOULDER + 0.3;   // 立板底：骑在肩台上，留 0.3 滑动间隙
const PUSH_PLATE_Z1 = 44.5;
const PUSH_PLATE_HALF = 28;      // 立板半宽 = 机架半宽
const PUSH_CLEAR = 1.5;          // 鼻面与 V 槽壁的单边间隙
const NOSE_Y = GROOVE_HALF - 1.5;           // 20.5：鼻子的半宽上限
const NOSE_APEX = PUSH_CLEAR * Math.SQRT2;  // 2.12：45° 偏置后的鼻尖高度
const PUSH_HOME = 8;             // 推料器「原位」：立板前沿在 x=8（进料口留 42 mm 空位放料）

// 手摇丝杆（T8×8 导程，Ø8 杆 + Ø10 螺母，螺母夹在推料器立柱里）
const ROD_Z = 52;                // 丝杆轴线高度（比刀片顶 36 高 16，比压刀盖顶 40 高 12）
const ROD_D = 8;
const NUT_OD = 10, NUT_LEN = 15;
const LEAD = 8;                  // T8x8 导程：摇柄一圈推 8 mm（螺旋副的 leadSI）
const TOWER_X0 = 6, TOWER_X1 = 22;     // 推料器上的螺母立柱（沿 X 厚 16）
const TOWER_HALF_Y = 11;
const TOWER_Z0 = 40, TOWER_Z1 = 62;
const TOWER_SLIT_Z = 57.4;             // 夹紧缝（在螺母孔上方 0.2）
const TOWER_SCREW_Y = 8;               // 夹紧螺丝孔（M3）
const PORTAL_X0 = 132, PORTAL_X1 = BASE_L;   // 丝杆前端轴承门架
const CRANK_HUB_X0 = PORTAL_X1;        // 摇柄轮毂从门架外侧面起
const CRANK_HUB_X1 = 155;
const CRANK_HUB_D = 20;
const CRANK_R = 30;                    // 摇柄半径（推力 ≈ 10 kgf × 8/(2π·30) ≈ 0.4 kgf）
const CRANK_ARM_T = 4;
const CRANK_PIN_D = 5;
const CRANK_PIN_LEN = 16;

// 摇柄 → 切片横扫：一对 1:1 齿轮把转动引到机器上方的中间轴，中间轴的曲柄销再推刀座
const TR_TEETH = 15, TR_MOD = 2, TR_PR = (TR_TEETH * TR_MOD) / 2;   // 节圆 r=15，两轴中心距 30
const TR_Z = ROD_Z + 2 * TR_PR;          // 中间轴 z=82（在丝杆 52 正上方）
const TR_X0 = 104, TR_X1 = 148;          // 中间轴长度
const TR_GEAR_X = 140, TR_GEAR_T = 9;    // 齿轮位置（摇柄轮毂上 / 中间轴外端）
const TR_PIN_R = 20, TR_PIN_D = 6;       // 中间轴曲柄销：横扫 ±20
const TR_FORK_Y = 7;                     // 刀座叉腿到中心（让开丝杆 Ø8）
const TR_FORK_TOP = TR_Z + TR_PIN_R + 4; // 叉顶 106（销最高 102）

/** 梯形齿廓（模数 2 左右够用）：齿顶 r+1.8、齿根 r-2.2，phaseDeg 定齿的相对角度 */
function gearLoop(teeth: number, r: number, phaseDeg: number): number[][] {
  const p = (2 * Math.PI) / teeth, ph = (phaseDeg * Math.PI) / 180, out: number[][] = [];
  const rTip = r + 1.5, rRoot = r - 2.2;
  for (let i = 0; i < teeth; i++) {
    const a = ph + i * p;
    for (const [da, rr] of [[-0.36, rRoot], [-0.13, rTip], [0.13, rTip], [0.36, rRoot]] as const) {
      const t = a + da * p;
      out.push([round(rr * Math.cos(t)), round(rr * Math.sin(t))]);
    }
    const mid = a + p * 0.5;
    out.push([round(rRoot * Math.cos(mid)), round(rRoot * Math.sin(mid))]);
  }
  return out;
}

// 切片模块（换头）：拆下压刀盖，换上「切片刀架 + 切片刀座 + 一片 44 mm 美工刀片」
const SLICE_X = BLADE_X0;              // 切刀平面 = 刀片区起点（机架上开一道横向过刀槽）
const SLICE_NOTCH_W = 0.9;             // 过刀槽宽（沿 X）：刀片 0.5，卡得紧才好带
const SLICE_NOTCH_BOTTOM = 0.5;        // 槽底：比谷底圆弧(1.243)低，刀尖能把 1/4 丝瓜的棱切透
const SLICE_BAR_X0 = BLADE_X0 - 12;    // 切片刀架比压刀盖往前伸 12（切刀在 112）
const SLICE_BAR_HALF_Y = 42;           // 刀架要够宽：刀片 18 宽、要横扫 ±20
const SLICE_CAR_X0 = 106, SLICE_CAR_X1 = 118;
const SLICE_CAR_Z0 = BAR_TOP, SLICE_CAR_Z1 = 46;   // 刀座（滑块）骑在刀架顶上，让开丝杆（48）
const SLICE_CAR_HALF_Y = 12;
const SLICE_BLADE_T = 0.5;             // 18 mm 美工刀片厚
const SLICE_BLADE_LEN = 42;            // 掰一段（~4 节），刀尖到 0.5、顶进刀座槽 42.5
const SLICE_BLADE_Z0 = SLICE_NOTCH_BOTTOM;   // 刀尖落在过刀槽槽底
const SLICE_BLADE_HALF_Y = 9;          // 刀片宽 18
const SLICE_STROKE = 40;               // 滑块横扫（刀尖从 y=-20 扫到 +20）
const SLICE_MOD_Y = 95, SLICE_MOD_DROP = -38;   // 备用模块摆在机器旁，落在桌面

// 丝瓜试样（参照件，不打印）
const LUFFA_R = 28;
const LUFFA_X0 = 44, LUFFA_LEN = 66;
// 棱尖比谷底圆弧最高点(1.243)略高：真实丝瓜软，棱会陷进圆弧里；试样取相切偏上
const LUFFA_Z = 1.3;

const kernel = await (Module as unknown as () => Promise<ManifoldToplevel>)();
kernel.setup();

const round = (v: number) => Math.round(v * 1000) / 1000;
const bladeYs = Array.from({ length: BLADE_COUNT }, (_, i) => round(-(BLADE_PITCH * (BLADE_COUNT - 1)) / 2 + i * BLADE_PITCH));

// ========== 机架 ==========
function baseProfile(): number[][] {
  const c = VALLEY_R * Math.SQRT2;   // 谷底圆弧圆心高度
  const pts: [number, number][] = [
    [-BASE_W / 2, BASE_BOTTOM], [BASE_W / 2, BASE_BOTTOM],
    [BASE_W / 2, SHOULDER], [GROOVE_HALF, SHOULDER],
  ];
  const N = 12;
  for (let i = 0; i <= N; i++) {     // 右槽壁切线 → 谷底圆弧 → 左槽壁切线
    const t = Math.PI / 4 - (i / N) * (Math.PI / 2);
    pts.push([VALLEY_R * Math.sin(t), c - VALLEY_R * Math.cos(t)]);
  }
  pts.push([-GROOVE_HALF, SHOULDER], [-BASE_W / 2, SHOULDER]);
  return pts.map(([y, z]) => [round(y + BASE_W / 2), round(z - BASE_BOTTOM)]);   // 相对 origin (0,-30,-6)
}

function baseOperations(): NativeOperation[] {
  const ops: NativeOperation[] = [];
  bladeYs.forEach((y, i) => ops.push({
    id: `slot-${i + 1}`, name: `刀片槽${i + 1}`, type: "cutBox",
    origin: [BLADE_XC, y, SLOT_BOTTOM], axis: [0, 0, 1],
    depth: SLOT_TOP - SLOT_BOTTOM, diameter: 0, width: SLOT_L, height: SLOT_W,
  }));
  for (const [tag, y] of [["左", -SCREW_Y], ["右", SCREW_Y]] as const) {
    ops.push({
      id: `post-${tag}`, name: `压刀盖立柱·${tag}`, type: "addBox",
      origin: [BLADE_XC, y, SHOULDER], axis: [0, 0, 1],
      depth: BAR_UNDER - SHOULDER, diameter: 0, width: BAR_X1 - BAR_X0, height: POST_Y_OUT - POST_Y_IN,
    });
    ops.push({
      id: `pilot-${tag}`, name: `M3自攻底孔·${tag}`, type: "cutCylinder",
      origin: [SCREW_X, y, BAR_UNDER], axis: [0, 0, -1],
      depth: 13, diameter: 2.6, width: 0, height: 0,
    });
  }
  // 丝杆前端门架：两条腿 + 横梁 + 中央轴承座
  const px = (PORTAL_X0 + PORTAL_X1) / 2;
  for (const [tag, y] of [["左", -26], ["右", 26]] as const) {
    ops.push({
      id: `portal-leg-${tag}`, name: `丝杆门架腿·${tag}`, type: "addBox",
      origin: [px, y, SHOULDER], axis: [0, 0, 1],
      depth: 44 - SHOULDER, diameter: 0, width: PORTAL_X1 - PORTAL_X0, height: 8,
    });
  }
  ops.push({
    id: "portal-bar", name: "丝杆门架横梁", type: "addBox",
    origin: [px, 0, 44], axis: [0, 0, 1],
    depth: ROD_Z - 44, diameter: 0, width: PORTAL_X1 - PORTAL_X0, height: BASE_W,
  });
  ops.push({
    id: "portal-boss", name: "丝杆轴承座", type: "addBox",
    origin: [px, 0, ROD_Z - 4], axis: [0, 0, 1],
    depth: 16, diameter: 0, width: PORTAL_X1 - PORTAL_X0, height: 12,
  });
  ops.push({
    id: "rod-bore", name: "丝杆轴承孔 Ø8.2", type: "cutCylinder",
    origin: [PORTAL_X0 - 1, 0, ROD_Z], axis: [1, 0, 0],
    depth: PORTAL_X1 - PORTAL_X0 + 2, diameter: 8.2, width: 0, height: 0,
  });
  // 横向过刀槽：切片模块的刀片从这里横扫过去（槽底 0.5，比谷底低）
  ops.push({
    id: "slice-notch", name: "切片过刀槽", type: "cutBox",
    origin: [SLICE_X, 0, SLICE_NOTCH_BOTTOM], axis: [0, 0, 1],
    depth: 26 - SLICE_NOTCH_BOTTOM, diameter: 0, width: SLICE_NOTCH_W, height: 46,
  });
  return ops;
}

const baseBody: NativeBody = {
  type: "extrusion", name: "机架", color: "#3f7bb6",
  origin: [0, -BASE_W / 2, BASE_BOTTOM], x: [0, 1, 0], y: [0, 0, 1], axis: [1, 0, 0],
  depth: BASE_L, loops: [baseProfile()], operations: baseOperations(),
};

// ========== 压刀盖 ==========
const barOps: NativeOperation[] = [];
bladeYs.forEach((y, i) => barOps.push({
  // 盲槽：只从盖底往上吃 4.5，盖上留 3.5 连成一片（开透会把盖切成 10 个齿）
  id: `slit-${i + 1}`, name: `刀片过槽${i + 1}`, type: "cutBox",
  origin: [BLADE_XC, y, BAR_UNDER], axis: [0, 0, 1],
  depth: SLIT_DEPTH, diameter: 0, width: BAR_X1 - BAR_X0, height: SLOT_W,
}));
for (const [tag, y] of [["左", -SCREW_Y], ["右", SCREW_Y]] as const) {
  barOps.push({
    id: `clear-${tag}`, name: `M3过孔·${tag}`, type: "cutCylinder",
    origin: [SCREW_X, y, BAR_UNDER - 2], axis: [0, 0, 1],
    depth: BAR_TOP - BAR_UNDER + 4, diameter: 3.4, width: 0, height: 0,
  });
  barOps.push({
    id: `csk-${tag}`, name: `沉头窝·${tag}`, type: "cutCylinder",
    origin: [SCREW_X, y, BAR_TOP - 4.5], axis: [0, 0, 1],
    depth: 6, diameter: 6.6, width: 0, height: 0,
  });
}
const barBody: NativeBody = {
  type: "extrusion", name: "压刀盖", color: "#e0813b",
  origin: [BAR_X0, -BASE_W / 2, BAR_UNDER], x: [1, 0, 0], y: [0, 1, 0], axis: [0, 0, 1],
  depth: BAR_TOP - BAR_UNDER,
  loops: [[[0, 0], [BAR_X1 - BAR_X0, 0], [BAR_X1 - BAR_X0, BASE_W], [0, BASE_W]]],
  operations: barOps,
};

// ========== 推料器（立板 + V 鼻 + 螺母立柱）==========
const PUSH_ROUND = 6;
function plateProfile(): number[][] {
  const pts: [number, number][] = [
    [-PUSH_PLATE_HALF, PUSH_PLATE_Z0], [PUSH_PLATE_HALF, PUSH_PLATE_Z0],
    [PUSH_PLATE_HALF, PUSH_PLATE_Z1 - PUSH_ROUND],
  ];
  const N = 8;
  for (let i = 1; i <= N; i++) {   // 右上圆角
    const a = (i / N) * (Math.PI / 2);
    pts.push([PUSH_PLATE_HALF - PUSH_ROUND + PUSH_ROUND * Math.cos(a), PUSH_PLATE_Z1 - PUSH_ROUND + PUSH_ROUND * Math.sin(a)]);
  }
  for (let i = 1; i <= N; i++) {   // 左上圆角
    const a = Math.PI / 2 + (i / N) * (Math.PI / 2);
    pts.push([-(PUSH_PLATE_HALF - PUSH_ROUND) + PUSH_ROUND * Math.cos(a), PUSH_PLATE_Z1 - PUSH_ROUND + PUSH_ROUND * Math.sin(a)]);
  }
  return pts.map(([y, z]) => [round(y), round(z)]);
}
const noseProfile: number[][] = [
  [0, NOSE_APEX], [NOSE_Y, NOSE_Y + NOSE_APEX], [NOSE_Y, 26], [-NOSE_Y, 26], [-NOSE_Y, NOSE_Y + NOSE_APEX],
].map(([y, z]) => [round(y), round(z)]);
const towerCx = PUSH_PLATE_T / 2;
const pushOps: NativeOperation[] = [{
  // 推料立板：圆角矩形沿 X 挤出（4 mm 厚），底面骑在肩台上
  id: "plate", name: "推料立板", type: "addSketch",
  origin: [0, 0, 0], axis: [1, 0, 0], depth: PUSH_PLATE_T, diameter: 0, width: 0, height: 0,
  profile: { x: [0, 1, 0], y: [0, 0, 1], loops: [plateProfile()] },
}, {
  // 螺母立柱：里面夹一颗 T8 螺母，靠顶部一条缝 + M3 螺丝夹紧
  id: "tower", name: "螺母立柱", type: "addBox",
  origin: [towerCx, 0, TOWER_Z0], axis: [0, 0, 1],
  depth: TOWER_Z1 - TOWER_Z0, diameter: 0, width: TOWER_X1 - TOWER_X0, height: TOWER_HALF_Y * 2,
}, {
  id: "nut-bore", name: `螺母孔 Ø${NUT_OD + 0.4}`, type: "cutCylinder",
  origin: [towerCx - (TOWER_X1 - TOWER_X0) / 2 - 1, 0, ROD_Z], axis: [1, 0, 0],
  depth: TOWER_X1 - TOWER_X0 + 2, diameter: NUT_OD + 0.4, width: 0, height: 0,
}, {
  id: "tower-slit", name: "夹紧缝", type: "cutBox",
  origin: [towerCx, TOWER_HALF_Y / 2 + 0.5, TOWER_SLIT_Z], axis: [0, 0, 1],
  depth: 0.6, diameter: 0, width: TOWER_X1 - TOWER_X0, height: TOWER_HALF_Y + 2,
}, {
  id: "tower-screw", name: "夹紧螺丝孔 M3", type: "cutCylinder",
  origin: [towerCx, TOWER_SCREW_Y, TOWER_Z1 + 1], axis: [0, 0, -1],
  depth: TOWER_Z1 - TOWER_SLIT_Z + 7, diameter: 2.6, width: 0, height: 0,
}];
const pushBody: NativeBody = {
  type: "extrusion", name: "推料器", color: "#2f9e8f",
  origin: [PUSH_PLATE_T, 0, 0], x: [0, 1, 0], y: [0, 0, 1], axis: [1, 0, 0],
  depth: PUSH_NOSE_L, loops: [noseProfile], operations: pushOps,
};

// ========== 摇柄（轮毂 + 摇臂 + 手柄轴）==========
const crankHubR = CRANK_HUB_D / 2;
const crankOps: NativeOperation[] = [{
  id: "arm", name: "摇臂", type: "addBox",
  origin: [CRANK_HUB_X1 - 1, 0, ROD_Z + CRANK_R / 2], axis: [1, 0, 0],
  depth: CRANK_ARM_T, diameter: 0, width: CRANK_R, height: 10,
}, {
  id: "pin", name: `手柄轴 Ø${CRANK_PIN_D}`, type: "addCylinder",
  origin: [CRANK_HUB_X1 - 1, 0, ROD_Z + CRANK_R], axis: [1, 0, 0],
  depth: CRANK_PIN_LEN, diameter: CRANK_PIN_D, width: 0, height: 0,
}, {
  id: "gear", name: `齿轮 ${TR_TEETH}T`, type: "addSketch",
  origin: [TR_GEAR_X, 0, ROD_Z], axis: [1, 0, 0], depth: TR_GEAR_T, diameter: 0, width: 0, height: 0,
  profile: { x: [0, 1, 0], y: [0, 0, 1], loops: [gearLoop(TR_TEETH, TR_PR, 90)] },
}, {
  id: "rod-hole", name: `丝杆孔 Ø${ROD_D + 0.2}`, type: "cutCylinder",
  origin: [CRANK_HUB_X0 - 1, 0, ROD_Z], axis: [1, 0, 0],
  depth: CRANK_HUB_X1 - CRANK_HUB_X0 + 2, diameter: ROD_D + 0.2, width: 0, height: 0,
}, {
  id: "clamp-hole", name: "锁紧螺丝孔 M3", type: "cutCylinder",
  origin: [CRANK_HUB_X1 - 3, 0, ROD_Z + crankHubR], axis: [0, 0, -1],
  depth: 6, diameter: 2.6, width: 0, height: 0,
}];
const crankBody: NativeBody = {
  type: "extrusion", name: "摇柄", color: "#d94f4f",
  origin: [CRANK_HUB_X0, 0, ROD_Z], x: [0, 1, 0], y: [0, 0, 1], axis: [1, 0, 0],
  depth: CRANK_HUB_X1 - CRANK_HUB_X0,
  loops: [Array.from({ length: 32 }, (_, i) => {
    const a = (i / 32) * Math.PI * 2;
    return [round(crankHubR * Math.cos(a)), round(crankHubR * Math.sin(a))];
  })],
  operations: crankOps,
};

// ========== 摇柄把手 ==========
const knobBody: NativeBody = {
  type: "extrusion", name: "摇柄把手", color: "#f0c419",
  origin: [159, 0, ROD_Z + CRANK_R], x: [0, 1, 0], y: [0, 0, 1], axis: [1, 0, 0],
  depth: 14,
  loops: [Array.from({ length: 28 }, (_, i) => {
    const a = (i / 28) * Math.PI * 2;
    return [round(7 * Math.cos(a)), round(7 * Math.sin(a))];
  })],
  operations: [{
    id: "knob-bore", name: `手柄轴孔 Ø${CRANK_PIN_D + 0.6}`, type: "cutCylinder",
    origin: [158, 0, ROD_Z + CRANK_R], axis: [1, 0, 0],
    depth: 16, diameter: CRANK_PIN_D + 0.6, width: 0, height: 0,
  }],
};

// ========== 传动轴（摇柄 → 切片横扫）==========
const trOps: NativeOperation[] = [{
  id: "shaft", name: `轴 Ø6`, type: "addCylinder",
  origin: [TR_X0, 0, TR_Z], axis: [1, 0, 0], depth: TR_X1 - TR_X0, diameter: 6, width: 0, height: 0,
}, {
  // 曲柄臂：把曲柄销和轴连起来
  id: "web", name: "曲柄臂", type: "addBox",
  origin: [TR_X0 + 6, 0, TR_Z + TR_PIN_R / 2], axis: [1, 0, 0],
  depth: 10, diameter: 0, width: TR_PIN_R + 12, height: 8,
}, {
  id: "pin", name: `曲柄销 r${TR_PIN_R}`, type: "addCylinder",
  origin: [TR_X0 + 2, 0, TR_Z + TR_PIN_R], axis: [1, 0, 0],
  depth: 8, diameter: TR_PIN_D, width: 0, height: 0,
}];
const trBody: NativeBody = {
  type: "extrusion", name: "传动轴", color: "#c9a227",
  origin: [TR_GEAR_X, 0, TR_Z], x: [0, 1, 0], y: [0, 0, 1], axis: [1, 0, 0],
  depth: TR_GEAR_T,
  loops: [gearLoop(TR_TEETH, TR_PR, 90)],
  operations: trOps,
};

// ========== 切片模块：切片刀架（换下压刀盖）==========
const sliceFrameOps: NativeOperation[] = [{
  // 横穿过刀槽：刀片在丝杆下方横扫
  id: "slice-slot", name: "过刀长槽", type: "cutBox",
  origin: [SLICE_X, 0, BAR_UNDER], axis: [0, 0, 1],
  depth: BAR_TOP - BAR_UNDER, diameter: 0, width: SLICE_NOTCH_W, height: 76,
}, {
  // 顶面导轨槽：刀座底下的导轨在里面滑
  id: "car-rail-slot", name: "刀座导轨槽", type: "cutBox",
  origin: [SLICE_X, 0, BAR_TOP - 2], axis: [0, 0, 1],
  depth: 2, diameter: 0, width: 4, height: SLICE_BAR_HALF_Y * 2,
}];
for (const [tag, y] of [["左", -SCREW_Y], ["右", SCREW_Y]] as const) {
  sliceFrameOps.push({
    id: `clear-${tag}`, name: `M3过孔·${tag}`, type: "cutCylinder",
    origin: [SCREW_X, y, BAR_UNDER - 2], axis: [0, 0, 1],
    depth: BAR_TOP - BAR_UNDER + 4, diameter: 3.4, width: 0, height: 0,
  });
  sliceFrameOps.push({
    id: `csk-${tag}`, name: `沉头窝·${tag}`, type: "cutCylinder",
    origin: [SCREW_X, y, BAR_TOP - 4.5], axis: [0, 0, 1],
    depth: 6, diameter: 6.6, width: 0, height: 0,
  });
}
// 中间轴轴承立柱：把摇柄的转动托到 z=82（切片模式装传动轴用）
sliceFrameOps.push({
  id: "tr-post", name: "传动轴立柱", type: "addBox",
  origin: [126, 0, BAR_TOP], axis: [0, 0, 1],
  depth: TR_Z - BAR_TOP + 4, diameter: 0, width: 8, height: 8,
}, {
  id: "tr-bore", name: "传动轴轴承孔 Ø6.4", type: "cutCylinder",
  origin: [125, 0, TR_Z], axis: [1, 0, 0],
  depth: 10, diameter: 6.4, width: 0, height: 0,
});
const sliceFrameBody: NativeBody = {
  type: "extrusion", name: "切片刀架", color: "#8e6fbf",
  origin: [SLICE_BAR_X0, -SLICE_BAR_HALF_Y, BAR_UNDER], x: [1, 0, 0], y: [0, 1, 0], axis: [0, 0, 1],
  depth: BAR_TOP - BAR_UNDER,
  loops: [[[0, 0], [BAR_X1 - SLICE_BAR_X0, 0], [BAR_X1 - SLICE_BAR_X0, SLICE_BAR_HALF_Y * 2], [0, SLICE_BAR_HALF_Y * 2]]],
  operations: sliceFrameOps,
};

// ========== 切片模块：切片刀座（导轨 + 手柄 + 刀片槽）==========
const sliceCarCx = (SLICE_CAR_X0 + SLICE_CAR_X1) / 2;
const sliceCarOps: NativeOperation[] = [{
  id: "rail", name: "导轨", type: "addBox",
  origin: [sliceCarCx, 0, BAR_TOP - 1.8], axis: [0, 0, 1],
  depth: 1.8, diameter: 0, width: 3.8, height: SLICE_CAR_HALF_Y * 2,
}, {
  id: "blade-slot", name: `刀片槽 ${SLICE_BLADE_T + 0.2}`, type: "cutBox",
  origin: [SLICE_X, 0, SLICE_CAR_Z0 - 2], axis: [0, 0, 1],
  depth: 4.5, diameter: 0, width: SLICE_BLADE_T + 0.2, height: SLICE_BLADE_HALF_Y * 2 + 0.4,
}, {
  id: "grip", name: "推拉手柄", type: "addBox",
  origin: [(SLICE_CAR_X0 + SLICE_CAR_X1) / 2, 6, SLICE_CAR_Z1], axis: [0, 0, 1],
  depth: 10, diameter: 0, width: 10, height: 14,
}, {
  // 叉腿：跨过丝杆（Ø8）两侧
  id: "fork-leg-l", name: "叉腿·左", type: "addBox",
  origin: [sliceCarCx, -(TR_FORK_Y - 1.25), SLICE_CAR_Z0], axis: [0, 0, 1],
  depth: 22, diameter: 0, width: 6, height: 2.5,
}, {
  id: "fork-leg-r", name: "叉腿·右", type: "addBox",
  origin: [sliceCarCx, TR_FORK_Y - 1.25, SLICE_CAR_Z0], axis: [0, 0, 1],
  depth: 20, diameter: 0, width: 6, height: 2.5,
}, {
  // 叉顶竖槽板（Y-Z 板，竖槽吃中间轴曲柄销）
  id: "fork-plate", name: "叉顶竖槽板", type: "addBox",
  origin: [sliceCarCx, 0, TR_Z - TR_PIN_R - 2], axis: [0, 0, 1],
  depth: TR_FORK_TOP - (TR_Z - TR_PIN_R - 2), diameter: 0, width: 6, height: 20,
}, {
  id: "fork-slot", name: `叉槽 ${TR_PIN_D + 0.4}×${2 * TR_PIN_R + 6}`, type: "cutBox",
  origin: [sliceCarCx - 4, 0, TR_Z + 1], axis: [1, 0, 0],
  depth: 8, diameter: 0, width: 2 * TR_PIN_R + 6, height: TR_PIN_D + 0.4,
}];
const sliceCarBody: NativeBody = {
  type: "extrusion", name: "切片刀座", color: "#c46b9a",
  origin: [SLICE_CAR_X0, -SLICE_CAR_HALF_Y, SLICE_CAR_Z0], x: [1, 0, 0], y: [0, 1, 0], axis: [0, 0, 1],
  depth: SLICE_CAR_Z1 - SLICE_CAR_Z0,
  loops: [[[0, 0], [SLICE_CAR_X1 - SLICE_CAR_X0, 0], [SLICE_CAR_X1 - SLICE_CAR_X0, SLICE_CAR_HALF_Y * 2], [0, SLICE_CAR_HALF_Y * 2]]],
  operations: sliceCarOps,
};

// ========== 参照件：刀片 / 丝瓜试样 / 丝杆 / 螺母 ==========
const bladeBodies: NativeBody[] = bladeYs.map((y, i) => ({
  type: "extrusion", name: `刀片${i + 1}`, color: "#c9d4de", opacity: 0.55,
  origin: [BLADE_X0, round(y - BLADE_T / 2), round(BLADE_BOTTOM)], x: [0, 1, 0], y: [0, 0, 1], axis: [1, 0, 0],
  depth: BLADE_W, loops: [[[0, 0], [BLADE_T, 0], [BLADE_T, BLADE_H], [0, BLADE_H]]],
}));

function luffaProfile(): number[][] {
  const xz: [number, number][] = [[0, LUFFA_Z]];
  const N = 24;
  for (let i = 0; i <= N; i++) {
    const t = Math.PI / 4 - (i / N) * (Math.PI / 2);
    xz.push([LUFFA_R * Math.sin(t), LUFFA_Z + LUFFA_R * Math.cos(t)]);
  }
  return xz.map(([y, z]) => [round(y), round(z)]);
}
const luffaBody: NativeBody = {
  type: "extrusion", name: "丝瓜试样", color: "#8dbf5a", opacity: 0.62,
  origin: [LUFFA_X0, 0, 0], x: [0, 1, 0], y: [0, 0, 1], axis: [1, 0, 0],
  depth: LUFFA_LEN, loops: [luffaProfile()],
};

const sliceBladeBody: NativeBody = {
  type: "extrusion", name: "切片刀片", color: "#dfe6ec", opacity: 0.6,
  origin: [SLICE_X - SLICE_BLADE_T / 2, -SLICE_BLADE_HALF_Y, SLICE_BLADE_Z0], x: [0, 1, 0], y: [0, 0, 1], axis: [1, 0, 0],
  depth: SLICE_BLADE_T,
  loops: [[[0, 0], [SLICE_BLADE_HALF_Y * 2, 0], [SLICE_BLADE_HALF_Y * 2, SLICE_BLADE_LEN], [0, SLICE_BLADE_LEN]]],
};

const rodBody: NativeBody = {
  type: "extrusion", name: "丝杆 T8", color: "#9aa4ad", opacity: 0.6,
  origin: [-45, 0, ROD_Z - ROD_D / 2], x: [0, 1, 0], y: [0, 0, 1], axis: [1, 0, 0],
  depth: 200,
  loops: [Array.from({ length: 24 }, (_, i) => {
    const a = (i / 24) * Math.PI * 2;
    return [round((ROD_D / 2) * Math.cos(a)), round(ROD_D / 2 + (ROD_D / 2) * Math.sin(a))];
  })],
};
const nutBody: NativeBody = {
  type: "extrusion", name: "螺母 T8", color: "#b58b5a", opacity: 0.7,
  origin: [round(towerCx - NUT_LEN / 2), 0, ROD_Z - NUT_OD / 2], x: [0, 1, 0], y: [0, 0, 1], axis: [1, 0, 0],
  depth: NUT_LEN,
  loops: [Array.from({ length: 24 }, (_, i) => {
    const a = (i / 24) * Math.PI * 2;
    return [round((NUT_OD / 2) * Math.cos(a)), round(NUT_OD / 2 + (NUT_OD / 2) * Math.sin(a))];
  })],
  operations: [{
    id: "nut-bore", name: `丝杆过孔 Ø${ROD_D + 0.2}`, type: "cutCylinder",
    origin: [round(towerCx - NUT_LEN / 2) - 1, 0, ROD_Z], axis: [1, 0, 0],
    depth: NUT_LEN + 2, diameter: ROD_D + 0.2, width: 0, height: 0,
  }],
};

// ========== 求值 ==========
const bodies = new Map<string, NativeBody[]>([
  ["机架", [baseBody]], ["压刀盖", [barBody]], ["推料器", [pushBody]],
  ["摇柄", [crankBody]], ["摇柄把手", [knobBody]],
  ["切片刀架", [sliceFrameBody]], ["切片刀座", [sliceCarBody]], ["切片刀片", [sliceBladeBody]], ["传动轴", [trBody]],
  ["刀片", bladeBodies], ["丝瓜试样", [luffaBody]], ["丝杆", [rodBody]], ["螺母", [nutBody]],
]);
function evalAll(body: NativeBody): NativeBody {
  const ev = evaluateNativeBody(kernel, body);
  const xs: number[][] = [[], [], []];
  for (let i = 0; i < ev.positions.length; i += 3) { xs[0].push(ev.positions[i]); xs[1].push(ev.positions[i + 1]); xs[2].push(ev.positions[i + 2]); }
  console.log(`${body.name}  体积 ${ev.volumeMm3.toFixed(0)} mm³  三角 ${ev.indices.length / 3}  ` +
    `x ${Math.min(...xs[0]).toFixed(1)}..${Math.max(...xs[0]).toFixed(1)}  ` +
    `y ${Math.min(...xs[1]).toFixed(1)}..${Math.max(...xs[1]).toFixed(1)}  ` +
    `z ${Math.min(...xs[2]).toFixed(1)}..${Math.max(...xs[2]).toFixed(1)}`);
  sizes.set(body.name, [Math.max(...xs[0]) - Math.min(...xs[0]), Math.max(...xs[1]) - Math.min(...xs[1]), Math.max(...xs[2]) - Math.min(...xs[2])]);
  return { ...body, evaluated: ev };
}
const sizes = new Map<string, number[]>();
const parts: Record<string, { nativeBodies: NativeBody[] }> = {};
for (const [name, list] of bodies) parts[`feudal3d:${name}|默认`] = { nativeBodies: list.map(evalAll) };

// ========== 装配文档 ==========
const configuration = "默认";
const tId = [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1];
const at = (dx: number) => [1, 0, 0, 0, 1, 0, 0, 0, 1, dx / 1000, 0, 0, 1];
const at3 = (dx: number, dy: number, dz: number) => [1, 0, 0, 0, 1, 0, 0, 0, 1, dx / 1000, dy / 1000, dz / 1000, 1];
const comp = (name: string, fixed: boolean, transformSI = tId, parentId = "") => ({
  id: `${name}-1`, parentId, name, path: `feudal3d:${name}`, configuration,
  assembly: false, suppressed: false, hidden: false, fixed, transformSI,
});
const snapshot = {
  format: "feudal3d-assembly-2",
  name: "四分丝瓜切丝器·手摇（摇柄丝杆推料）",
  sourcePath: "feudal3d://local",
  configuration,
  capturedAt: new Date().toISOString(),
  components: [
    comp("机架", true),
    comp("压刀盖", false),
    comp("推料器", false, at(PUSH_HOME)),
    comp("摇柄", false),
    comp("摇柄把手", false),
    comp("刀片", false),
    comp("丝瓜试样", false, tId, "推料器-1"),
    comp("丝杆", false),
    comp("螺母", false, at(PUSH_HOME), "推料器-1"),
    // 切片模块（换头）：备用状态摆在机器旁（+Y 95、落到桌面），装上时替下压刀盖
    comp("切片刀架", false, at3(0, SLICE_MOD_Y, SLICE_MOD_DROP)),
    comp("切片刀座", false, at3(0, SLICE_MOD_Y, SLICE_MOD_DROP)),
    comp("传动轴", false),   // 装在切片刀架的轴承立柱上（切丝模式空转）
    { ...comp("切片刀片", false), hidden: true },
  ],
  // 运动源：摇柄绕丝杆轴线（X，过 y=0 / z=52）转，把手和丝杆跟着转；
  // 螺旋副把转角换成推料器沿 X 的进给（8 mm/圈），应用里「运行仿真」就能整机走。
  motors: [{
    id: "motor-摇柄", name: "摇柄", componentId: "摇柄-1",
    componentIds: ["摇柄把手-1", "丝杆-1"],
    axis: "x", angleDeg: 0, speedDegPerSec: 300,
    pivotSI: [0, 0, ROD_Z / 1000],
    baseTransformSI: tId,
  }],
  mates: [{
    id: "@mate/螺旋副·丝杆推料", scope: "", name: "螺旋副·丝杆推料", type: "feudal3dSCREW",
    alignment: "swMateAlignALIGNED", suppressed: false,
    entities: [
      { componentId: "摇柄-1", type: "reference" },
      { componentId: "推料器-1", type: "reference" },
    ],
    axisSI: [1, 0, 0], leadSI: LEAD / 1000,
  }],
  warnings: [],
  parts,
  notes: `90° V 导槽 + ${BLADE_COUNT} 片竖直单面刀片的梳刀 + 手摇丝杆推料。` +
    `T8×8 导程丝杆（Ø8 杆、Ø10 螺母）转一圈推 8 mm，自锁不回收；推料器也随时能用手直接推（螺母空转）。
` +
    `运动源：电机「摇柄」（绕丝杆轴线 X、过 y=0 / z=52，300°/s）+ 螺旋副「丝杆推料」（feudal3dSCREW，导程 8 mm）——应用里「运行仿真」摇柄转、推料器就走。
` +
    `适用 1/4 丝瓜：棱角 90°，单边 ≤ 31 mm，单段长 ≤ 11 cm（整瓜直径约 45~62 mm）。` +
    `刀片 = 单面刮脸刀片 ${BLADE_H}×${BLADE_W}×${BLADE_T} × ${BLADE_COUNT}，间距 ${BLADE_PITCH} mm（丝宽约 ${round(BLADE_PITCH - BLADE_T)} mm）。
` +
    `切片模块：换下压刀盖和梳刀，把「切片刀架 + 切片刀座」装到同一对立柱上（同一组 M3×16），刀座槽里插一片 18 mm 美工刀片掰的 42 mm 一段（刃口朝推拉方向），摇柄摇 0.35 圈（≈2.8 mm）拉一次手柄就是一片。\n` +
    `五金：T8×8 导程丝杆 200 mm ×1、Ø10 T8 螺母 ×1、M3×16 自攻 ×2（压刀盖）、M3×10 ×1（螺母夹紧）、M3×8 ×1（摇柄锁紧）。` +
    `刀片 / 丝瓜试样 / 丝杆 / 螺母为参照件，不打印。`,
};

const out = process.argv[2] || "examples/luffa-shredder/丝瓜切丝器.f3d.json";
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify(snapshot));
console.log(`已写出 ${out}`);

// ========== 分件 STL（打印摆放已摆正）==========
function dropToBed(pos: number[], map: (x: number, y: number, z: number) => [number, number, number]) {
  const out: number[] = [];
  for (let i = 0; i < pos.length; i += 3) {
    const p = map(pos[i], pos[i + 1], pos[i + 2]);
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
  view.setUint32(80, triCount, true);
  const px = (t: number, v: number) => positions[indices[t * 3 + v] * 3];
  const py = (t: number, v: number) => positions[indices[t * 3 + v] * 3 + 1];
  const pz = (t: number, v: number) => positions[indices[t * 3 + v] * 3 + 2];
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
      view.setFloat32(off, px(t, v), true); view.setFloat32(off + 4, py(t, v), true); view.setFloat32(off + 8, pz(t, v), true);
      off += 12;
    }
    view.setUint16(off, 0, true);
    off += 2;
  }
  writeFileSync(path, Buffer.from(buffer));
}

// 打印摆放：
// 机架：V 槽朝上直接打（45° 槽壁、竖直刀片槽、门架都不用支撑）
// 压刀盖：平躺（19×60 面朝下），刀片盲槽开口正对床面
// 推料器：绕 Y 转 -90°（x→z），推料立板平贴床面，鼻子和螺母立柱立起来，全程无悬垂
// 摇柄：绕 Z 转 90°（x→y），轮毂横放、摇臂竖起来，只有手柄轴是横向小圆柱
// 摇柄把手：孔朝上
const printDir = join(dirname(out), "打印件");
mkdirSync(printDir, { recursive: true });
const stl = (name: string, map: (x: number, y: number, z: number) => [number, number, number]) => {
  const body = parts[`feudal3d:${name}|默认`].nativeBodies[0];
  const ev = body.evaluated!;
  writeBinarySTL(join(printDir, `${name}.stl`), dropToBed(ev.positions, map), ev.indices);
};
stl("机架", (x, y, z) => [x, y, z]);
stl("压刀盖", (x, y, z) => [x, y, z]);
stl("推料器", (x, y, z) => [-z, y, x]);
stl("摇柄", (x, y, z) => [-y, x, z]);
stl("摇柄把手", (x, y, z) => [-z, y, x]);
stl("切片刀架", (x, y, z) => [x, y, z]);
stl("切片刀座", (x, y, z) => [x, y, z]);
stl("传动轴", (x, y, z) => [-y, x, z]);
console.log(`STL ${printDir}\\机架.stl / 压刀盖.stl / 推料器.stl / 摇柄.stl / 摇柄把手.stl / 切片刀架.stl / 切片刀座.stl / 传动轴.stl`);

const stripW = round(BLADE_PITCH - BLADE_T);
const size = (name: string) => (sizes.get(name) ?? [0, 0, 0]).map((v) => v.toFixed(0)).join("×");
const note = `四分丝瓜切丝器（手摇）· 打印说明

五件全部 FDM 打印（PLA / PETG 都行，不用支撑）：
1. 机架.stl     ${size("机架")}，V 槽朝上直接打。
   刀片槽是 ${SLOT_W} mm 竖缝，切片预览里要确认缝是空的（别被 gap fill 糊住）；
   打毛了就趁热用美工刀沿缝划一遍，或用 ${SLOT_W} mm 钻头 / 锉刀通一下。
2. 压刀盖.stl   ${size("压刀盖")}，平躺打（刀片盲槽朝下贴床）。
3. 推料器.stl   已按「立板平贴床、鼻子和螺母立柱立起来」摆正。
4. 摇柄.stl     已按「轮毂横放、摇臂竖起来」摆正（底面是 Ø20 轮毂的圆弧，建议开 brim 防倒）。
5. 摇柄把手.stl 孔朝上打。\n6. 切片刀架.stl 平放（长槽/导轨槽朝上）。\n7. 切片刀座.stl 平放（导轨朝下、叉和手柄朝上）。\n8. 传动轴.stl   绕 Z 转 90° 摆正（轴水平、齿轮竖起来）。

建议参数：0.4 喷嘴 / 0.2 层高 / 3 圈墙 / 15% 填充；机架够大够重，直接打不用底筏。
PETG 更耐水、更不容易被刀片压出印子。

五金：T8×8 导程丝杆 200 mm ×1（普通 3D 打印机 Z 轴那种，导程 8 = 转一圈走 8 mm）；
      Ø10 外径 T8 螺母 ×1（夹进推料器的螺母立柱，Ø${NUT_OD + 0.4} 孔 + 顶部 M3 夹紧螺丝）；
      单面刮脸刀片 ${BLADE_H}×${BLADE_W}×${BLADE_T} × ${BLADE_COUNT}（可以只装 4~${BLADE_COUNT} 片，少装更省力、丝更粗）；\n      18 mm 美工刀片 1 片（切片用，掰一段 ~42 mm）；
      M3×16 自攻 ×2（压刀盖）、M3×10 ×1（螺母夹紧）、M3×8 ×1（摇柄锁紧）。

装配：
1. 机架平放，刀片从刀片区上方逐片插进 ${SLOT_W} mm 槽。刃口（薄的那条长边）朝进料端 / 推料方向；
   戴手套，用尖嘴钳夹住刀背往下送，插到底（槽底会挡住）。
2. 压刀盖扣到两根立柱上，让刀片上端进入盖底盲槽（${SLIT_DEPTH} mm 深），拧紧 2 颗 M3×16。
3. 把 T8 螺母塞进推料器顶部立柱的 Ø${NUT_OD + 0.4} 孔，拧 M3×10 夹紧。
4. 丝杆从机架前端的轴承孔穿过去，先拧过推料器的螺母，再套上摇柄，
   用 M3×8 锁紧摇柄轮毂（轮毂贴住门架外侧面，丝杆的轴向力就压在门架上）。
5. 摇柄把手按到摇柄手柄轴上（能自由转）。

使用：
- 丝瓜去皮，纵向切成 4 条 1/4（棱角 90°），每段再切成 ≤11 cm（机身进料口就这么长）。
  整瓜直径约 45~62 mm 最合适（1/4 的单边 ≤ ${GROOVE_HALF}√2 ≈ 31 mm）。
- 1/4 丝瓜棱角朝下从上方放进 V 槽，尾巴顶住推料器鼻子；摇摇柄（一圈 8 mm）推过去，
  ${stripW} mm 宽的丝从出口掉下去。丝杆自锁，松手不会回退。
- 想快也可以直接用手推推料器（螺母会跟着空转），摇柄只当省力用。
- 推到底鼻子顶到刀片停住：最后 ${round(SLOT_L)} mm 已经在刀片区里剖成 ${BLADE_COUNT + 1} 段短丝，
  留在刀片区里，下一段推过去会顶出来（或拿筷子捅一下）。
- 想更省力就少装几片刀片；想更细就 ${BLADE_COUNT} 片全装（丝宽 ${stripW} mm）。

注意：
- 刀片很利，装拆戴手套；清洗时先拧下压刀盖、把刀片取出来再冲。
- 丝杆和螺母别沾干了的瓜汁，用前抹一点点食用油更顺。
- 机架别进洗碗机高温洗（PLA 会变形），40 ℃ 以下水冲即可。
`;
writeFileSync(join(printDir, "打印说明.md"), note, "utf8");
console.log(`说明 ${printDir}\\打印说明.md`);
