// 手摇双缸水枪·连珠（对置双缸 + 苏格兰轭 + 菌形止回阀 + 顶置枪管空气室）→ Feudal3D 装配 + 分件 STL
// 和 build-water-pistol*.mts 的「扳机直推柱塞」是两条路：这里没有扳机，摇右侧手轮经苏格兰轭带动一根两头带活塞的柱塞，
// 在对置的前后两缸里往复——每转一圈两缸各排一次水，出水连续，摇速只要单缸泵的一半。
// 外形：船体形水舱做肚子（液面低于阀，不摇就不滴），枪管顶置兼作空气室，右侧摇轮，曲轴箱朝摇轮一侧敞开能看见机构。
// 坐标：零件局部一律 X 朝前、Y 朝上、Z 朝右（摇轮侧）；装配位姿整体转成页面惯用的 Z 朝上，零件坐标和打印摆放不受影响。
// 目标：稳定淋湿 ≥2 m（仰角 15°）。缸径 Ø18、行程 18、喷口 Ø1.4。
// 全部零件零支撑打印、能徒手装配（曲柄拆成销盘 + 手轮轴 + 摇柄颈，出水阀导套从阀盖尾端压入）。
// 用法：npx tsx scripts/build-water-gun-crank.mts [输出.f3d.json]
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import Module from "manifold-3d";
import type { NativeBody, NativeOperation } from "../src/feudal3dNative.ts";
import { evaluateNativeBody } from "../src/feudal3dSolidKernel.ts";

const X: number[] = [1, 0, 0];
const Y: number[] = [0, 1, 0];
const Z: number[] = [0, 0, 1];
const r3 = (v: number) => +v.toFixed(3);
const deg = (d: number) => (d * Math.PI) / 180;

// ———————————— 性能与配合（mm）————————————————
const BORE = 18; // 缸径
const R_CRANK = 9; // 曲柄半径（= 半行程）
const STROKE = 2 * R_CRANK; // 行程 18
const PISTON_FACE = 41.5; // 中位时前活塞前端面 x
const PISTON_LEN = 14.6;
const X_OPEN = 16.5; // 缸口（曲轴箱一侧）
const X_STOP = 53.5; // 缸底；活塞前死点面在 50.5，留 3 mm 余隙
const X_CH0 = 55; // 阀腔 Ø17：缸底壁后面起
const X_CH1 = 62; // 阀腔止；往前是阀盖锥孔座
const X_END = 68; // 泵体端面
const PUMP_R = 15; // 泵体外径 Ø30
const CH_R = 8.5; // 阀腔半径
const X_VALVE = 57.5; // 进水阀轴线（前缸；后缸取负）
const Y_SEAT = -7.05; // 进水阀座面（锥小端），开在阀腔底垫出的平面上
const Y_WEB0 = 2.4; // 导向块底面 = 阀芯升程限位（阀芯头顶 -1.05 + 升程 3.45）
const NOZZLE_D = 1.4; // 喷口直径
const VOL_EFF = 0.85; // 容积效率（余隙、阀滞后、泄漏）
const WETTING_FACTOR = 0.32; // 散水柱相对真空弹道的经验比例（和 build-water-pistol.mts 同口径）
const TARGET_WET_M = 2;

// 曲柄 / 轭
const YOKE_HX = 5.5; // 轭板半宽（沿 X）
const YOKE_HY = 13.5; // 轭板半高（沿 Y）
const YOKE_HZ = 4; // 轭板半厚（沿 Z）
const SLOT_HW = 3.3; // 槽半宽（销 Ø6，单边隙 0.3）
const SLOT_R = 9; // 槽两端圆心 ±9（= 曲柄半径）
const PIN_D = 6;
const DISC_R = 13.5; // 曲柄盘半径
const DISC_Z0 = 5.5;
const DISC_Z1 = 9.5;
const PIN_Z0 = -5.5;
const PIN_Z1 = 6.5; // 销插进盘里 1 mm
const SHAFT_D = 8;
const PLATE_Z0 = -18.4; // 左侧板
const PLATE_Z1 = -14.2; // 曲轴箱内腔深 29.7：Ø27 的销盘竖着能在里头转过来
const POST_Z0 = 12.8; // 右轴承立柱
const POST_Z1 = 19;
const HUB_R = 10;
const HUB_Z0 = 11.5;
const HUB_Z1 = 20.5;
// 手轮轴：轴端一段双 D 榫插进销盘，轮毂内端面顶在轴承凸台外端面外侧
const D_AF = 6; // D 榫对边
const D_LAND0 = 5.2; // D 榫段（销盘厚 4，轴向游隙 0.6）
const D_LAND1 = 9.8;
const SHAFT_TIP = 4.6; // 轴端（轭板面在 z=4，留 0.6）
const WHEEL_HUB_Z0 = 20.8; // 轮毂内端面（轴承凸台外端面 20.5）
const RIM_R0 = 24;
const RIM_R1 = 29;
const RIM_Z0 = 26;
const RIM_Z1 = 30;
const KNOB_AT = 26.5; // 摇柄颈离轴距离
const NECK_Z0 = 25; // 摇柄颈下端（轮缘内端面 26）
const NECK_Z1 = 53.5;
const PIN_LO_Z = 32.5; // 下挡销：挡住摇柄颈不掉（轮面 30，销底离轮面 0.25）
const PIN_HI_Z = 51; // 上挡销：挡住摇柄套
const SLEEVE_Z0 = 36.5;
const SLEEVE_Z1 = 48.3;

// 水舱（船体）
const HULL_Y = -37; // 船体轴线
const HULL_R = 22; // 外径 Ø44
const HULL_RI = 19.8; // 内腔半径（壁厚 2.2）：腔顶 y=-17.2，低于进水阀座
const X_STERN = -68; // 船尾端面（和泵体尾端面齐平，竖打时一起贴床）
const X_BOW0 = 52; // 直段终点，往前是 45° 锥形艏（竖打时锥面自支撑，顶上只剩 Ø18 球冠桥一下）
const X_BOW_CONE = 65; // 锥段终点，半径收到 HULL_BOW_R
const HULL_BOW_R = 9;
const X_BOW = 68; // 浅球冠顶点，和泵体前端面齐平
const HULL_CAV0 = -65.8;
const HULL_CAV_BOW0 = 50;
const X_CAV_CONE = 63; // 内腔锥段终点；内外锥面平行，垂直壁厚约 3 mm
const CAV_CONE_R = 6.8;
const X_CAV_APEX = 65.3;

// 枪管 / 阀盖
const BARREL_Y = 26; // 枪管轴线高
const BARREL_R = 6;
const BARREL_RI = 4.5;
const BARREL_X0 = -88; // 后端封死段到 -83，让开后立管孔（-80.65）
const BARREL_X1 = 128;
const CAP_LEN = 19; // 阀盖长（内端面到外端面）
const RISER_XC = 15; // 阀盖局部：立管 / 锥管 / 压销轴线
const RISER_TOP = 20; // 立管顶面 = 枪管底面
const RISER_X = X_CH1 + RISER_XC; // 77
const PIN_Y = 33.6; // 压销轴线（贴枪管顶 y=32）
const PIN_X = RISER_X;
const X_GUIDE = 9.7; // 阀导套内端面（= 出水阀芯升程限位面）在阀盖局部 x

// ———————————— 几何工具 ————————————
function circleLoop(cx: number, cy: number, r: number, n = 48): number[][] {
  const pts: number[][] = [];
  for (let i = 0; i < n; i++) {
    const t = (2 * Math.PI * i) / n;
    pts.push([r3(cx + r * Math.cos(t)), r3(cy + r * Math.sin(t))]);
  }
  return pts;
}
/** 平面圆弧点列（含两端） */
function arcPts(cx: number, cy: number, r: number, a0: number, a1: number, n: number): number[][] {
  return Array.from({ length: n + 1 }, (_, i) => {
    const a = deg(a0 + ((a1 - a0) * i) / n);
    return [r3(cx + r * Math.cos(a)), r3(cy + r * Math.sin(a))];
  });
}
/** 旋转轮廓用的球冠：[半径, 轴向]，从 (r, a0) 收到 (0, a1)，n 段 */
function dome(r: number, a0: number, a1: number, n = 10): number[][] {
  return arcPts(0, 0, 1, 90, 0, n).map(([c, s]) => [r3(s * r), r3(a0 + (a1 - a0) * (1 - c))]);
}
/** 圆角矩形轮廓（XY） */
function roundedRect(hw: number, hh: number, rc: number): number[][] {
  const pts: number[][] = [];
  const corner = (cx: number, cy: number, a0: number) => {
    for (let i = 0; i <= 6; i++) {
      const a = deg(a0 + (90 * i) / 6);
      pts.push([r3(cx + rc * Math.cos(a)), r3(cy + rc * Math.sin(a))]);
    }
  };
  corner(hw - rc, -hh + rc, -90);
  corner(hw - rc, hh - rc, 0);
  corner(-hw + rc, hh - rc, 90);
  corner(-hw + rc, -hh + rc, 180);
  return pts;
}
/** 腰形槽：沿 Y，两端圆心 ±L、半径 r */
function stadium(r: number, L: number, n = 16): number[][] {
  return [...arcPts(0, L, r, 0, 180, n), ...arcPts(0, -L, r, 180, 360, n)];
}
function cross(a: number[], b: number[]) {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}
type BoxType = "addBox" | "cutBox";
type CylType = "addCylinder" | "cutCylinder";
/** 轴对齐盒子：世界坐标范围 */
function box(id: string, name: string, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, type: BoxType = "addBox"): NativeOperation {
  return {
    id, name, type,
    origin: [x0, (y0 + y1) / 2, (z0 + z1) / 2], axis: X,
    depth: x1 - x0, diameter: 0, width: z1 - z0, height: y1 - y0,
  };
}
/** 圆柱/圆孔：起点 + 轴向 + 长 */
function cyl(id: string, name: string, base: number[], axis: number[], depth: number, diameter: number, type: CylType = "addCylinder"): NativeOperation {
  return { id, name, type, origin: base, axis, depth, diameter, width: 0, height: 0 };
}
/** 旋转切除/凸台：origin 轴上一点，radial 径向，loop = [半径, 轴向坐标] 闭合多边形（轴向沿 axis） */
function rev(id: string, name: string, type: "cutRevolve" | "addRevolve", origin: number[], radial: number[], axis: number[], loop: number[][]): NativeOperation {
  return {
    id, name, type, origin, axis, depth: 1, diameter: 0, width: 0, height: 0,
    profile: { x: radial, y: cross(axis, radial), loops: [loop] },
  };
}
/** 任意朝向的棱柱：草图面由 u、v 张成，loop 是面上 [u, v] 坐标，沿 axis 拉 depth */
function prism(id: string, name: string, type: "addSketch" | "cutSketch", origin: number[], u: number[], v: number[], axis: number[], depth: number, loop: number[][]): NativeOperation {
  return { id, name, type, origin, axis, depth, diameter: 0, width: 0, height: 0, profile: { x: u, y: v, loops: [loop] } };
}
/** 关于 X 轴的旋转轮廓前后镜像（轴向坐标取负） */
const mirror = (loop: number[][]) => loop.map(([r, a]) => [r, r3(-a)]);
function revolve(name: string, color: string, origin: number[], radial: number[], axis: number[], profile: number[][], segments = 96, operations: NativeOperation[] = [], opacity?: number): NativeBody {
  const body: NativeBody = { type: "revolve", name, color, origin, x: radial, axis, profile, segments, operations };
  if (opacity !== undefined) body.opacity = opacity;
  return body;
}
/** 沿 Z 的圆棒：基体在 z0，长 len，圆心 (cx,cy) */
function rodZ(name: string, color: string, z0: number, len: number, diameter: number, cx = 0, cy = 0, operations: NativeOperation[] = []): NativeBody {
  return {
    type: "extrusion", name, color, origin: [cx, cy, z0], x: X, y: Y, axis: Z, depth: len,
    loops: [circleLoop(0, 0, diameter / 2)], operations,
  };
}
/** 沿 X 的圆棒：基体在 x0，长 len，圆心 (cy,cz) */
function rodX(name: string, color: string, x0: number, len: number, diameter: number, cy = 0, cz = 0, operations: NativeOperation[] = []): NativeBody {
  return {
    type: "extrusion", name, color, origin: [x0, cy, cz], x: Y, y: Z, axis: X, depth: len,
    loops: [circleLoop(0, 0, diameter / 2)], operations,
  };
}

// ———————————— 菌形阀芯（进/出水共用，4 件同一个）————————————
// 局部 X = 水流方向，原点在锥尖。座口锥 45°（Ø4.5→Ø8.5），阀芯锥略窄（Ø4.5→Ø8 走 2.1），
// 锥尖外缘正好落在座口小端成线接触，往上都比座锥细、不卡。头 Ø8×3.9，杆 Ø3×5 穿导向孔。
// 升程 = 头顶到导向面的距离（进水、出水都是 3.45~3.5）。没有弹簧：进水阀靠重力 + 背压落座，出水阀靠背压落座。
const POPPET_PROFILE = [[0, 0], [2.25, 0], [4, 2.1], [4, 6], [1.5, 6], [1.5, 11], [0, 11]];
const poppet: NativeBody = revolve("阀芯", "#d64545", [0, 0, 0], Y, X, POPPET_PROFILE, 40);

// ———————————— 泵身（固定件，承压）+ 水舱（同件另一实体）————————————
const SIDES = [1, -1] as const;
const THROAT_LEN = (s: 1 | -1) => (s === 1 ? 22 : 13.5); // 前缸压在锥形艏上，腔顶一路往下降，喉孔要够得到
const pumpOps: NativeOperation[] = [
  // 颈部：把泵体圆筒和水舱顶壁连成一体
  box("neck", "颈部", X_STERN, X_END, -18.5, -8, -10, 10),
  // 艏部吸水凸台：艏部外皮往前一路下降，颈部够不到，前缸吸水口四周在这里和水舱壁咬住
  // （底 -25.8：x=61 处外皮顶面 -24~-25.2，咬住 0.6 以上；内腔顶面最低 -26.95，不戳进水腔）
  box("apron", "吸水凸台", 54, 61, -25.8, -15, -5.5, 5.5),
  // 左侧板：连前后两缸，曲轴箱左侧封板
  box("plate", "左侧板", -21, 21, -15, 15, PLATE_Z0, PLATE_Z1),
  // 曲轴箱底板：托住左板和立柱；顶面 -15.3（轭板底 -13.5，留 1.8）
  box("deck", "曲轴箱底板", -21, 21, -19, -15.3, PLATE_Z0, POST_Z1),
  // 敞开曲轴箱：缸口之间、左板以内全部掏空，顶上和右侧都不封
  box("gap", "曲轴箱", -X_OPEN, X_OPEN, -15, 15.5, PLATE_Z1, 15.5, "cutBox"),
  // 曲轴箱口凸台：两口各垫一块 33×29.7 的方台。竖打时前缸体整段悬在曲轴箱上方，方台给了它落脚的边框
  box("mouth-r", "曲轴箱口凸台·后", -24, -X_OPEN, -15, 15.5, PLATE_Z1, 15.5),
  box("mouth-f", "曲轴箱口凸台·前", X_OPEN, 24, -15, 15.5, PLATE_Z1, 15.5),
  // 曲轴箱顶梁：两口方台之间、顶上左右各一根，落在方台的角上（曲柄盘半径 13.5、轭板厚 8 都扫不到这里）。
  // 竖打时它们是两根立柱托住前缸体；装配时销盘（厚 4）和轭板（厚 8）从两根梁中间下来，互不妨碍
  box("beam-l", "曲轴箱顶梁·左", -(X_OPEN + 2), X_OPEN + 2, 12, 15.5, -15.5, -11.5),
  box("beam-r", "曲轴箱顶梁·右", -(X_OPEN + 2), X_OPEN + 2, 12, 15.5, 11.5, 15.5), // 两头各埋进方台 2 mm，不然只是面贴面长不到一起
  // 曲轴箱底梁：和顶梁对称，贴着底板在 |z| 10~14.2 各补一根。曲柄盘只占 z 5.5~9.5、轭板只占 |z|≤4，
  // 这里整个转圈都扫不到；竖打时前缸口方台的四个角就都有立柱托着了
  box("sill-l", "曲轴箱底梁·左", -(X_OPEN + 2), X_OPEN + 2, -15.3, -9, PLATE_Z1, -10),
  box("sill-r", "曲轴箱底梁·右", -(X_OPEN + 2), X_OPEN + 2, -15.3, -9, 10, 14.2),
  // 右轴承立柱 + 轴承凸台（轴从曲柄盘悬伸到右边的摇轮）
  box("post-lo", "立柱下段", -6, 6, -20, -9, POST_Z0, POST_Z1),
  box("post-hi", "立柱上段", -9, 9, -10, 1, POST_Z0, POST_Z1),
  cyl("hub", "轴承凸台", [0, 0, HUB_Z0], Z, HUB_Z1 - HUB_Z0, HUB_R * 2),
  cyl("shaft-bore", "轴孔", [0, 0, 11], Z, 10, SHAFT_D + 0.5, "cutCylinder"),
];
// 缸口外导锥：竖打时前缸口那一圈从左板上起打印（Ø26 起步），不下垂
pumpOps.push(rev("lead-f", "缸口导锥", "cutRevolve", [0, 0, 0], Y, X, [[9, 16.3], [13, 16.3], [16, 19.3], [16, 16.3]]));
pumpOps.push(rev("lead-r", "缸口导锥", "cutRevolve", [0, 0, 0], Y, X, [[9, -16.3], [13, -16.3], [16, -19.3], [16, -16.3]]));
for (const s of SIDES) {
  const tag = s === 1 ? "前" : "后";
  // 缸孔 → 缸底 Ø12 通口（兼活塞限位）→ 阀腔 → 阀盖锥孔座（Ø17.3→Ø18.7，自锁锥）
  pumpOps.push(cyl(`bore-${s}`, `缸孔 Ø${BORE}·${tag}`, [s * (X_OPEN - 0.1), 0, 0], [s, 0, 0], X_STOP - X_OPEN + 0.1, BORE, "cutCylinder"));
  pumpOps.push(cyl(`port-${s}`, `缸底通口·${tag}`, [s * (X_STOP - 0.01), 0, 0], [s, 0, 0], X_CH0 - X_STOP + 0.11, 12, "cutCylinder"));
  pumpOps.push(cyl(`chamber-${s}`, `阀腔·${tag}`, [s * (X_CH0 - 0.1), 0, 0], [s, 0, 0], X_CH1 - X_CH0 + 0.11, CH_R * 2, "cutCylinder"));
  const seat = [[0, X_CH1 - 0.01], [8.65, X_CH1 - 0.01], [9.41, X_CH1 + 6.5], [0, X_CH1 + 6.5]];
  pumpOps.push(rev(`cap-seat-${s}`, `阀盖锥孔座·${tag}`, "cutRevolve", [0, 0, 0], Y, X, s === 1 ? seat : mirror(seat)));
  // 进水阀：阀腔底垫出一块平底（座口必须落在垂直于阀轴的平面上），座口锥朝上，喉孔向下穿到水舱
  pumpOps.push(box(`floor-${s}`, `进水阀座底·${tag}`, s === 1 ? 52.5 : -61.6, s === 1 ? 61.6 : -52.5, -8.6, -7, -6, 6));
  pumpOps.push(rev(`seat-in-${s}`, `进水阀座口·${tag}`, "cutRevolve", [s * X_VALVE, Y_SEAT, 0], X, Y,
    [[0, 0], [2.25, 0], [4.25, 2.0], [4.3, 2.3], [4.3, 2.6], [0, 2.6]]));
  pumpOps.push(cyl(`throat-${s}`, `进水喉孔·${tag}`, [s * X_VALVE, -7, 0], [0, -1, 0], THROAT_LEN(s), 4.5, "cutCylinder"));
  // 导向块：封住阀腔上半，中间 Ø3.5 杆孔；底面就是阀芯升程限位
  pumpOps.push(box(`web-${s}`, `进水阀导向块·${tag}`, s === 1 ? 53.6 : -61.4, s === 1 ? 61.4 : -53.6, Y_WEB0, 9, -6.5, 6.5));
  pumpOps.push(cyl(`stem-${s}`, `阀杆孔·${tag}`, [s * X_VALVE, Y_WEB0 - 0.1, 0], Y, 9.2, 3.5, "cutCylinder"));
}
// 通气孔：曲轴箱底板上 Ø1.8 直通水腔顶，摇水时补气；液面到腔顶就停，不会从这里往外漏
pumpOps.push(cyl("vent", "通气孔", [8, -14.5, -6], [0, -1, 0], 4.5, 1.8, "cutCylinder"));

const pumpBody: NativeBody = rodX("泵身", "#1f6f8b", X_STERN, X_END - X_STERN, PUMP_R * 2, 0, 0, pumpOps);
pumpBody.opacity = 0.5;

// 水舱：锥形艏的圆筒，内腔顶 y=-17.2（壁厚 2.2），低于进水阀座 → 不摇就不滴；
// 船尾端面开锥孔座配加水塞；底下一条龙骨让整机能立放。
const hullBase: number[][] = [[0, X_STERN], [HULL_R, X_STERN], [HULL_R, X_BOW0], [HULL_BOW_R, X_BOW_CONE], ...dome(HULL_BOW_R, X_BOW_CONE, X_BOW).slice(1)];
const hullCavity: number[][] = [[0, HULL_CAV0], [HULL_RI, HULL_CAV0], [HULL_RI, HULL_CAV_BOW0], [CAV_CONE_R, X_CAV_CONE], ...dome(CAV_CONE_R, X_CAV_CONE, X_CAV_APEX).slice(1)];
const hullOps: NativeOperation[] = [
  box("keel", "龙骨", X_STERN, 50, -61.5, -57.5, -11, 11), // 4 mm 厚：竖打时是一条 118 mm 高的立墙，太薄会晃；顶 -57.5 在腔底 -56.8 之下，不进水腔
  rev("cavity", "水腔", "cutRevolve", [0, HULL_Y, 0], Y, X, hullCavity),
  rev("fill-seat", "加水孔座", "cutRevolve", [0, HULL_Y, 0], Y, X, [[0, X_STERN - 0.5], [8.7, X_STERN - 0.5], [8.0, -60], [0, -60]]),
];
for (const s of SIDES) hullOps.push(cyl(`throat-${s}`, "进水喉孔", [s * X_VALVE, -7, 0], [0, -1, 0], THROAT_LEN(s), 4.5, "cutCylinder"));
hullOps.push(cyl("vent", "通气孔", [8, -14.5, -6], [0, -1, 0], 4.5, 1.8, "cutCylinder"));
const hull: NativeBody = revolve("水舱", "#48bfe3", [0, HULL_Y, 0], Y, X, hullBase, 96, hullOps, 0.38);

// ———————————— 柱塞（局部 = 泵体坐标，中位）：前后活塞 + 两根活塞杆 + 中间带竖槽的轭板 ————————————
// 活塞：前端 1×45° 倒角，三道环槽（槽底 Ø14.6、宽 2：空着是迷宫环，也可套 15×1.5 / 16×1.5 O 圈），台肩 Ø17.6 对 Ø18 缸孔
const PISTON_PROFILE = [
  [0, 0], [7.8, 0], [8.8, 1.0], [8.8, 2.2], [7.3, 2.2], [7.3, 4.2], [8.8, 4.2], [8.8, 6.2], [7.3, 6.2],
  [7.3, 8.2], [8.8, 8.2], [8.8, 10.2], [7.3, 10.2], [7.3, 12.2], [8.8, 12.2], [8.8, PISTON_LEN], [0, PISTON_LEN],
];
const ROD_D = 8;
const ROD_X0 = YOKE_HX - 1; // 杆插进轭板 1 mm（不进槽）
const ROD_X1 = PISTON_FACE - PISTON_LEN + 1; // 杆插进活塞 1 mm
const plungerBodies: NativeBody[] = [
  revolve("前活塞", "#efe6d6", [PISTON_FACE, 0, 0], Y, [-1, 0, 0], PISTON_PROFILE, 64),
  rodX("前活塞杆", "#efe6d6", ROD_X0, ROD_X1 - ROD_X0, ROD_D),
  {
    type: "extrusion", name: "轭板", color: "#efe6d6",
    origin: [0, 0, -YOKE_HZ], x: X, y: Y, axis: Z, depth: YOKE_HZ * 2,
    loops: [roundedRect(YOKE_HX, YOKE_HY, 2), stadium(SLOT_HW, SLOT_R)],
  },
  rodX("后活塞杆", "#efe6d6", -ROD_X1, ROD_X1 - ROD_X0, ROD_D),
  revolve("后活塞", "#efe6d6", [-PISTON_FACE, 0, 0], Y, [1, 0, 0], PISTON_PROFILE, 64),
];

// ———————————— 曲柄组（局部：原点在轴心、轴沿 Z，曲柄销在 (R_CRANK, 0)，+Z 是手轮一侧）————————————
// 拆成装得进去的几件：销盘从曲轴箱顶上放进去（销子顺着轭板竖槽落下）；手轮轴从右侧穿过轴承孔，
// 轴端双 D 榫插进销盘孔——销盘被挡在轴肩和轮缘之间拔不出来，手轮轴被轮毂和销盘夹住也退不出来。
// 摇柄颈穿过轮缘耳座的孔，下挡销搁在轮面上挡住它；摇柄套空套在颈上自由转，上挡销挡住套。
const SPOKE_LOOP = [[8, -2], [25, -2], [25, 2], [8, 2]];
const disc: NativeBody = rodZ("销盘", "#ff7f51", DISC_Z0, DISC_Z1 - DISC_Z0, DISC_R * 2, 0, 0, [
  cyl("pin", "曲柄销", [R_CRANK, 0, PIN_Z0], Z, PIN_Z1 - PIN_Z0, PIN_D),
  cyl("bore", "轴孔", [0, 0, DISC_Z0 - 0.5], Z, DISC_Z1 - DISC_Z0 + 1, SHAFT_D + 0.4, "cutCylinder"),
  box("flat-a", "D 榫槽", -SHAFT_D, SHAFT_D, D_AF / 2 + 0.1, SHAFT_D, DISC_Z0 - 0.5, DISC_Z1 + 0.5, "cutBox"),
  box("flat-b", "D 榫槽", -SHAFT_D, SHAFT_D, -SHAFT_D, -(D_AF / 2 + 0.1), DISC_Z0 - 0.5, DISC_Z1 + 0.5, "cutBox"),
]);
const wheelOps: NativeOperation[] = [
  cyl("hub", "轮毂", [0, 0, WHEEL_HUB_Z0], Z, RIM_Z1 - WHEEL_HUB_Z0, 20),
  rev("rim", "轮缘", "addRevolve", [0, 0, 0], X, Z, [[RIM_R0, RIM_Z0], [RIM_R1, RIM_Z0], [RIM_R1, RIM_Z1], [RIM_R0, RIM_Z1]]),
  cyl("boss", "摇柄耳座", [KNOB_AT, 0, RIM_Z0], Z, RIM_Z1 - RIM_Z0, 13),
];
[0, 90, 180, 270].forEach((a, i) => {
  const t = deg(a);
  wheelOps.push(prism(`spoke-${i}`, "轮辐", "addSketch", [0, 0, RIM_Z0], [r3(Math.cos(t)), r3(Math.sin(t)), 0], [r3(-Math.sin(t)), r3(Math.cos(t)), 0], Z, RIM_Z1 - RIM_Z0, SPOKE_LOOP));
});
wheelOps.push(
  box("flat-a", "轴端 D 榫", -5, 5, D_AF / 2, 5, D_LAND0, D_LAND1, "cutBox"),
  box("flat-b", "轴端 D 榫", -5, 5, -5, -D_AF / 2, D_LAND0, D_LAND1, "cutBox"),
  cyl("neck-hole", "摇柄颈孔", [KNOB_AT, 0, RIM_Z0 - 0.5], Z, RIM_Z1 - RIM_Z0 + 1, 7.2, "cutCylinder"),
);
const wheel: NativeBody = rodZ("手轮轴", "#ff7f51", SHAFT_TIP, RIM_Z1 - SHAFT_TIP, SHAFT_D, 0, 0, wheelOps);
const neck: NativeBody = rodZ("摇柄颈", "#ff7f51", NECK_Z0, NECK_Z1 - NECK_Z0, 7, KNOB_AT, 0, [
  cyl("pin-lo", "挡销孔", [KNOB_AT - 5, 0, PIN_LO_Z], X, 10, 3.2, "cutCylinder"),
  cyl("pin-hi", "挡销孔", [KNOB_AT - 5, 0, PIN_HI_Z], X, 10, 3.2, "cutCylinder"),
]);
// 摇柄套：直圆筒空套在 Ø7 的摇柄颈上能自由转
const sleeve: NativeBody = rodZ("摇柄套", "#222222", SLEEVE_Z0, SLEEVE_Z1 - SLEEVE_Z0, 14, KNOB_AT, 0, [
  cyl("bore", "套孔", [KNOB_AT, 0, SLEEVE_Z0 - 0.5], Z, SLEEVE_Z1 - SLEEVE_Z0 + 1, 7.4, "cutCylinder"),
]);
// 挡销（两根相同）：Ø3 杆穿 Ø3.2 孔，两端 Ø4.5 头
const PIN_PROFILE = [[0, -5], [2.25, -5], [2.25, -3.7], [1.5, -3.7], [1.5, 3.7], [2.25, 3.7], [2.25, 5], [0, 5]];
const knobPinLo: NativeBody = revolve("挡销·下", "#222222", [KNOB_AT, 0, PIN_LO_Z], X, Z, PIN_PROFILE, 32);
const knobPinHi: NativeBody = revolve("挡销·上", "#222222", [KNOB_AT, 0, PIN_HI_Z], X, Z, PIN_PROFILE, 32);

// ———————————— 阀盖（前后同一个，后件翻 180°）+ 阀导套 ————————————
// 局部 X 朝外，原点在盖的内端面（泵体系 x=±62）。水从端面 Ø4.5 喉口进，顶开阀芯，进盖内 Ø13 阀腔，
// 沿阀导套外壁两道过水槽走到立管口，再从 Ø4.5 上行经锥管进枪管。
// 阀腔尾端是通的：出水阀芯从尾端放进去，再压入阀导套（阀杆导向 + 升程限位）；导套法兰被水压压在盖子端面上。
const capOps: NativeOperation[] = [
  rev("cavity", "阀腔", "cutRevolve", [0, 0, 0], Y, X, [[0, -0.5], [2.25, -0.5], [2.25, 0.2], [4.25, 2.25], [6.5, 2.25], [6.5, CAP_LEN + 0.5], [0, CAP_LEN + 0.5]]),
  box("riser", "立管", RISER_XC - 4, CAP_LEN, 10, RISER_TOP, -5, 5),
  // 压板耳：根子要埋进 Ø26 法兰里（法兰面上 z=7.8 处只到 y=10.4），所以从 y=9 起
  box("fin-a", "压板耳", RISER_XC - 4, CAP_LEN, 9, 36, 6.2, 7.8),
  box("fin-b", "压板耳", RISER_XC - 4, CAP_LEN, 9, 36, -7.8, -6.2),
  // 锥管只在枪管壁厚（y 20~21.5）里从 Ø6.9 收到 Ø7.24 楔紧孔口；壁厚以上不再变粗，免得顶到枪管内壁的弧面
  rev("spigot", "锥管", "addRevolve", [RISER_XC, 0, 0], X, Y, [[2.25, 19], [3.45, 19], [3.62, 21.5], [3.62, 22.6], [2.25, 22.6]]),
  cyl("port", "出水口", [RISER_XC, 0, 0], Y, 22.7, 4.5, "cutCylinder"),
  cyl("pin-hole", "压销孔", [RISER_XC, PIN_Y, -8.5], Z, 17, 3.2, "cutCylinder"),
  rev("groove-a", "防滑槽", "cutRevolve", [0, 0, 0], Y, X, [[12.2, 6.9], [13.5, 6.9], [13.5, 7.6], [12.2, 7.6]]),
  rev("groove-b", "防滑槽", "cutRevolve", [0, 0, 0], Y, X, [[12.2, 8.3], [13.5, 8.3], [13.5, 9.0], [12.2, 9.0]]),
];
const cap: NativeBody = revolve("阀盖", "#3d4c5c", [0, 0, 0], Y, X, [[0, 0], [8.55, 0], [8.55, 0.3], [9.325, 6.5], [13, 6.5], [13, CAP_LEN], [0, CAP_LEN]], 96, capOps, 0.55);
// 阀导套：Ø12.8 圆柱塞进 Ø13 阀腔尾端（单边隙 0.1），中心 Ø3.5 盲孔导阀杆（孔底在盖内 x=16.7，阀芯升程到不了），外壁两道过水槽
// 从内端面开到盖内 x=17.4，槽尾到法兰留 1.6 mm 导向段；法兰 Ø18 贴住盖子端面，水压越压越紧。
const GUIDE_LEN = CAP_LEN - X_GUIDE; // 9.3
const guidePlug: NativeBody = rodX("阀导套", "#3d4c5c", 0, GUIDE_LEN, 12.8, 0, 0, [
  rev("flange", "法兰", "addRevolve", [0, 0, 0], Y, X, [[0, GUIDE_LEN], [9, GUIDE_LEN], [9, GUIDE_LEN + 1.5], [0, GUIDE_LEN + 1.5]]),
  cyl("stem", "阀杆孔", [-0.5, 0, 0], X, 7.5, 3.5, "cutCylinder"),
  cyl("flute-a", "过水槽", [-0.5, 6.5, 0], X, GUIDE_LEN - 1.1, 4.5, "cutCylinder"),
  cyl("flute-b", "过水槽", [-0.5, -6.5, 0], X, GUIDE_LEN - 1.1, 4.5, "cutCylinder"),
]);
// 压销：横穿两片压板耳，挡住落在立管顶上的枪管不被顶起、碰掉
const retainerPin: NativeBody = revolve("压销", "#222222", [0, 0, 0], X, Z, [[0, -9.6], [2.5, -9.6], [2.5, -8.6], [1.55, -8.6], [1.55, 8.6], [2.5, 8.6], [2.5, 9.6], [0, 9.6]], 32);

// ———————————— 枪管（顶置，兼作空气室）：后端封死，中段鼓泡存气稳流，前端开口配喷嘴 ————————————
const BARREL_LOOP = [
  [6, BARREL_X0], [6, -42], [10, -35], [10, 35], [6, 42], [6, BARREL_X1],
  [4.5, BARREL_X1], [4.5, 42], [8, 35], [8, -35], [4.5, -42], [4.5, BARREL_X0 + 5], [0, BARREL_X0 + 5], [0, BARREL_X0],
];
const barrel: NativeBody = revolve("枪管", "#9fb4c7", [0, BARREL_Y, 0], Y, X, BARREL_LOOP, 64, [
  cyl("riser-hole-f", "立管孔", [RISER_X, 18, 0], Y, 5, 7.3, "cutCylinder"),
  cyl("riser-hole-r", "立管孔", [-RISER_X, 18, 0], Y, 5, 7.3, "cutCylinder"),
], 0.45);

// 喷嘴：锥塞插进枪管前端 Ø9 孔（自锁锥 + 端面贴合），裙边包住管口；里面 22° 收敛锥接 Ø1.4 直段喷孔
const NOZZLE_ORIGIN = [BARREL_X1, BARREL_Y, 0];
const nozzle: NativeBody = revolve("喷嘴", "#d7e2ea", NOZZLE_ORIGIN, Y, X,
  [[0, -7], [4.375, -7], [4.475, 0], [8, 0], [8, 8], [5.5, 12.5], [4, 16], [0, 16]], 64, [
    rev("bore", `喷孔 Ø${NOZZLE_D}`, "cutRevolve", NOZZLE_ORIGIN, Y, X, [[0, -7.5], [3, -7.5], [3, 8], [0.7, 13.5], [0.7, 16.5], [0, 16.5]]),
    rev("recess", "枪管座", "cutRevolve", NOZZLE_ORIGIN, Y, X, [[4.45, -0.5], [6.15, -0.5], [6.15, 8.01], [4.45, 8.01]]),
  ]);

// 加水塞：船尾端面锥孔座配锥塞，外带提手；枪口朝上从船尾灌水
const fillPlug: NativeBody = revolve("加水塞", "#f2f4f6", [0, HULL_Y, 0], Y, X,
  [[0, -60.5], [7.95, -60.5], [8.6, -67.7], [8.6, -68.1], [12, -68.1], [12, -71.5], [0, -71.5]], 64, [
    box("tab", "提手", -76, -71.4, HULL_Y - 4, HULL_Y + 4, -6, 6),
  ]);

// ———————————— 零件模板与装配实例 ————————————
type Map3 = (x: number, y: number, z: number) => [number, number, number];
type Template = {
  path: string;
  label: string;
  bodies: NativeBody[];
  /** 打印件：哪几个实体并成一件、按什么朝向摆（都调到零支撑：大平面朝下、孔轴竖直） */
  print: { name: string; bodies: number[]; map: Map3 }[];
};
/** 零件 X 轴转到打印 Z（缸孔、水腔、喷孔、锥塞都竖直打印） */
const upX: Map3 = (x, y, z) => [y, z, x];
// 打印摆放必须是纯旋转（行列式 +1）：写成镜像的话导出的 STL 就是反手件。
/** 绕 Y 转 +90°：零件 X 轴朝下（X 大的那头端面贴床：阀盖/阀导套的法兰面、加水塞的锥塞小头），Y 不变所以立管还朝上 */
const downX: Map3 = (x, y, z) => [z, y, -x];
/** 绕 X 转 180°：零件 Z 轴朝下（销盘的外端面、手轮轴的轮面贴床，都是又大又平的底面，销子和轴朝上长） */
const downZ: Map3 = (x, y, z) => [x, -y, -z];
const flat: Map3 = (x, y, z) => [x, y, z];
/** 销类躺着打（零件 Z 轴 → 打印 X），细长件不立着 */
const lieX: Map3 = (x, y, z) => [z, x, y];
const templates: Template[] = [
  { path: "泵体", label: "泵体", bodies: [pumpBody, hull], print: [{ name: "泵体（含水舱）", bodies: [0, 1], map: upX }] },
  { path: "柱塞", label: "柱塞", bodies: plungerBodies, print: [{ name: "柱塞", bodies: [0, 1, 2, 3, 4], map: upX }] },
  {
    path: "曲柄", label: "曲柄", bodies: [disc, wheel, neck, sleeve, knobPinLo, knobPinHi],
    print: [
      { name: "销盘", bodies: [0], map: downZ }, { name: "手轮轴", bodies: [1], map: downZ },
      { name: "摇柄颈", bodies: [2], map: flat }, { name: "摇柄套", bodies: [3], map: flat },
      { name: "挡销（2 件相同）", bodies: [4], map: lieX },
    ],
  },
  { path: "阀盖", label: "阀盖", bodies: [cap], print: [{ name: "阀盖", bodies: [0], map: downX }] },
  { path: "阀导套", label: "阀导套", bodies: [guidePlug], print: [{ name: "阀导套", bodies: [0], map: downX }] },
  { path: "阀芯", label: "阀芯", bodies: [poppet], print: [{ name: "阀芯", bodies: [0], map: upX }] },
  { path: "枪管", label: "枪管", bodies: [barrel], print: [{ name: "枪管", bodies: [0], map: upX }] },
  { path: "喷嘴", label: "喷嘴", bodies: [nozzle], print: [{ name: "喷嘴", bodies: [0], map: upX }] },
  { path: "加水塞", label: "加水塞", bodies: [fillPlug], print: [{ name: "加水塞", bodies: [0], map: downX }] },
  { path: "压销", label: "压销", bodies: [retainerPin], print: [{ name: "压销", bodies: [0], map: lieX }] },
];
type Instance = { id: string; path: string; fixed?: boolean; pivot: [number, number, number]; rotZ?: number; /** 绕 Y 翻 180°（后缸一侧的镜像件） */ flip?: boolean };
const instances: Instance[] = [
  { id: "泵体-1", path: "泵体", fixed: true, pivot: [0, 0, 0] },
  { id: "柱塞-1", path: "柱塞", pivot: [0, 0, 0] },
  { id: "曲柄-1", path: "曲柄", pivot: [0, 0, 0], rotZ: 90 }, // 静止时销在正上方，柱塞停在中位；摇柄跟着一起转
  { id: "阀盖-1", path: "阀盖", pivot: [X_CH1, 0, 0] },
  { id: "阀盖-2", path: "阀盖", pivot: [-X_CH1, 0, 0], flip: true },
  { id: "阀导套-1", path: "阀导套", pivot: [X_CH1 + X_GUIDE, 0, 0] },
  { id: "阀导套-2", path: "阀导套", pivot: [-(X_CH1 + X_GUIDE), 0, 0], flip: true },
  { id: "进水阀芯-1", path: "阀芯", pivot: [X_VALVE, Y_SEAT, 0], rotZ: 90 },
  { id: "进水阀芯-2", path: "阀芯", pivot: [-X_VALVE, Y_SEAT, 0], rotZ: 90 },
  { id: "出水阀芯-1", path: "阀芯", pivot: [X_CH1 + 0.2, 0, 0] },
  { id: "出水阀芯-2", path: "阀芯", pivot: [-(X_CH1 + 0.2), 0, 0], flip: true },
  { id: "枪管-1", path: "枪管", pivot: [0, 0, 0] },
  { id: "喷嘴-1", path: "喷嘴", pivot: [0, 0, 0] },
  { id: "加水塞-1", path: "加水塞", pivot: [0, 0, 0] },
  { id: "压销-1", path: "压销", pivot: [PIN_X, PIN_Y, 0] },
  { id: "压销-2", path: "压销", pivot: [-PIN_X, PIN_Y, 0] },
];

/**
 * 列主序装配位姿（米）：R = Rz(rotZ)·Ry(flip·180°)，再整体左乘 mount 转成页面的 Z 朝上。
 * 零件局部坐标还是「X 朝前、Y 朝上、Z 朝右（摇轮侧）」，只有装配位姿换到页面坐标：X 朝前、Z 朝上、摇轮在 -Y。
 */
function transformOf(i: Instance): number[] {
  const a = deg(i.rotZ ?? 0), c = Math.cos(a), s = Math.sin(a), f = i.flip ? -1 : 1;
  // M = Rz·Ry：行主序 [[c·f, -s, 0], [s·f, c, 0], [0, 0, f]]，平移 (px, py, pz)
  const m = [[c * f, -s, 0], [s * f, c, 0], [0, 0, f]];
  const px = i.pivot[0] / 1000, py = i.pivot[1] / 1000, pz = i.pivot[2] / 1000;
  // mount = 绕 X 转 90°：(x, y, z) → (x, -z, y)。行：x' = x 行；y' = -z 行；z' = y 行
  const row = (r: number[]) => r.map((v) => r3(v));
  const [rx, ry, rz] = [row(m[0]), row(m[2].map((v) => -v)), row(m[1])];
  return [rx[0], ry[0], rz[0], rx[1], ry[1], rz[1], rx[2], ry[2], rz[2], px, -pz, py, 1]; // 平移是米，不能按 3 位小数取整（会挪零点几毫米）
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
function dropToBed(pos: number[], map: Map3) {
  const out: number[] = [];
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity;
  for (let i = 0; i < pos.length; i += 3) {
    const p = map(pos[i], pos[i + 1], pos[i + 2]);
    out.push(p[0], p[1], p[2]);
    minX = Math.min(minX, p[0]); maxX = Math.max(maxX, p[0]);
    minY = Math.min(minY, p[1]); maxY = Math.max(maxY, p[1]);
    minZ = Math.min(minZ, p[2]);
  }
  const dx = (minX + maxX) / 2, dy = (minY + maxY) / 2;
  for (let i = 0; i < out.length; i += 3) { out[i] -= dx; out[i + 1] -= dy; out[i + 2] -= minZ; }
  return out;
}
function writeBinarySTL(path: string, positions: number[], indices: number[]) {
  const triCount = indices.length / 3;
  const buffer = new ArrayBuffer(84 + triCount * 50);
  const view = new DataView(buffer);
  const header = "feudal3d crank water gun";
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

// ———————————— 弹道（和 simulation/water_pistol_jet.py 同一套算法）————————————————
const RHO_W = 1000, RHO_A = 1.2, SIGMA = 0.0728, G = 9.81, MU_AIR = 1.8e-5;
function cdSphere(re: number) {
  if (re <= 0) return 0.44;
  if (re < 1000) return Math.min(3.0, (24 / re) * (1 + 0.15 * re ** 0.687));
  return 0.44;
}
type Decel = (v: number) => number;
const dropletDecel = (d: number): Decel => (v) => {
  const re = (RHO_A * v * d) / MU_AIR;
  return (0.75 * cdSphere(re) * RHO_A * v * v) / (RHO_W * d);
};
const slugDecel = (len: number): Decel => (v) => (0.5 * 0.9 * RHO_A * v * v) / (RHO_W * len);
/** 质点弹道：返回落地水平距离（米） */
function fly(v0: number, angleDeg: number, y0: number, decel: Decel, dt = 2e-4) {
  const th = deg(angleDeg);
  let x = 0, y = y0, vx = v0 * Math.cos(th), vy = v0 * Math.sin(th), t = 0;
  while (y > 0 && t < 10) {
    const sp = Math.hypot(vx, vy);
    const a = decel(sp);
    if (sp > 1e-9) { vx -= (a * vx * dt) / sp; vy -= (a * vy * dt) / sp; }
    vy -= G * dt;
    x += vx * dt; y += vy * dt; t += dt;
  }
  return x;
}
function vacuumRange(speed: number, angleDeg: number, muzzleY = 1) {
  const th = deg(angleDeg);
  const vx = speed * Math.cos(th), vy = speed * Math.sin(th);
  return (vx * (vy + Math.sqrt(vy * vy + 19.6 * muzzleY))) / 9.8;
}
/** 先连贯飞碎裂长度，再按 Rayleigh 主滴径接着飞 */
function twoStage(v0: number, angleDeg: number) {
  const we = (RHO_W * v0 * v0 * (NOZZLE_D / 1000)) / SIGMA;
  const lb = Math.min(19.5 * Math.sqrt(we), 8.51 * we ** 0.32) * (NOZZLE_D / 1000);
  const th = deg(angleDeg), y0 = 1;
  const rVac = vacuumRange(v0, angleDeg, y0);
  if (lb * Math.cos(th) >= rVac) return rVac;
  const tLb = lb / v0;
  const yLb = y0 + v0 * Math.sin(th) * tLb - 0.5 * G * tLb * tLb;
  if (yLb <= 0) return rVac;
  const vx = v0 * Math.cos(th), vy = v0 * Math.sin(th) - G * tLb;
  return lb * Math.cos(th) + fly(Math.hypot(vx, vy), (Math.atan2(vy, vx) * 180) / Math.PI, yLb, dropletDecel(1.89 * (NOZZLE_D / 1000)));
}

// ———————————— 求值 + 导出 ————————————
const kernel = await Module();
kernel.setup();
type Many = { volume: () => number; add: (o: unknown) => Many; intersect: (o: unknown) => Many; delete: () => void; decompose: () => Many[]; getMesh: () => { vertProperties: Float32Array; triVerts: Uint32Array }; boundingBox: () => { min: number[]; max: number[] } };
function manifoldOf(pos: number[], idx: number[]): Many {
  const mesh = new kernel.Mesh({ numProp: 3, vertProperties: new Float32Array(pos), triVerts: new Uint32Array(idx), tolerance: 0.00001 });
  mesh.merge();
  return new kernel.Manifold(mesh) as Many;
}
const out = process.argv[2] || join(dirname(fileURLToPath(import.meta.url)), "..", "examples", "water-gun-crank", "water-gun-crank.f3d.json");
mkdirSync(dirname(out), { recursive: true });
const printDir = join(dirname(out), "手摇双缸水枪-打印");
rmSync(printDir, { recursive: true, force: true }); // 这个目录全是本脚本的产物，先清掉免得留旧件
mkdirSync(printDir, { recursive: true });

const configuration = "默认";
const components = instances.map((i) => ({
  id: i.id, parentId: "", name: i.path, path: `feudal3d:${i.path}`, configuration,
  assembly: false, suppressed: false, hidden: false, fixed: !!i.fixed, transformSI: transformOf(i),
}));
const partRows: Record<string, { nativeBodies: NativeBody[] }> = {};
for (const tpl of templates) {
  const evaluated = tpl.bodies.map((body) => {
    const mesh = evaluateNativeBody(kernel, body);
    console.log(`${tpl.path} / ${body.name}  体积 ${mesh.volumeMm3.toFixed(1)} mm³  三角 ${mesh.indices.length / 3}`);
    return { ...body, evaluated: mesh } as NativeBody;
  });
  partRows[`feudal3d:${tpl.path}|${configuration}`] = { nativeBodies: evaluated };
  // 打印件：一件由几个实体并成的先布尔并集，再转打印朝向、落到 Z=0
  const pieces = tpl.print.map((p) => ({ name: p.name, map: p.map, parts: p.bodies.map((b) => evaluated[b].evaluated!) }));
  for (const piece of pieces) {
    let acc = manifoldOf(piece.parts[0].positions, piece.parts[0].indices);
    for (const p of piece.parts.slice(1)) {
      const next = acc.add(manifoldOf(p.positions, p.indices));
      acc.delete();
      acc = next;
    }
    const mesh = acc.getMesh();
    const chunks = acc.decompose();
    console.log(`  打印件 ${piece.name}：体积 ${acc.volume().toFixed(0)} mm³，连通块 ${chunks.length}`);
    for (const c of chunks) c.delete();
    acc.delete();
    writeBinarySTL(join(printDir, `${piece.name}.stl`), dropToBed(Array.from(mesh.vertProperties), piece.map), Array.from(mesh.triVerts));
  }
}

// ———————————— 性能账 ————————————
const area = Math.PI * (BORE / 2) ** 2;
const perChamber = (area * STROKE) / 1000; // ml
const perRev = perChamber * 2 * VOL_EFF;
const nozzleArea = Math.PI * (NOZZLE_D / 2) ** 2;
console.log(`\n缸径 Ø${BORE} 行程 ${STROKE}：单缸 ${perChamber.toFixed(2)} ml × 2 缸 × 容积效率 ${VOL_EFF} = 每转 ${perRev.toFixed(2)} ml`);
console.log(`喷口 Ø${NOZZLE_D}（面积 ${nozzleArea.toFixed(3)} mm²），枪口高 1 m、仰角 15°`);
console.log("  摇速      流量      喉部流速   缸压    真空弹道   淋湿(×0.32)  两阶段(碎裂+水滴阻力)");
let nominalV = 0;
for (const rps of [1.5, 2, 2.5, 3]) {
  const flow = perRev * rps; // ml/s
  const v = (flow * 1e-6) / (nozzleArea * 1e-6); // m/s
  if (rps === 2) nominalV = v;
  const p = 0.5 * RHO_W * (v / 0.9) ** 2 / 1e5; // 喷口流量系数 0.9
  const vac = vacuumRange(v, 15);
  console.log(`  ${rps.toFixed(1)} 转/s   ${flow.toFixed(1).padStart(5)} ml/s   ${v.toFixed(1).padStart(4)} m/s   ${p.toFixed(2)} bar   ${vac.toFixed(1).padStart(4)} m     ${(vac * WETTING_FACTOR).toFixed(2).padStart(4)} m      ${twoStage(v, 15).toFixed(2)} m`);
}
const peakTorque = 0.5 * RHO_W * (nominalV / 0.9) ** 2 * area * 1e-6 * (R_CRANK / 1000); // 同一时刻只有一个缸在排水
console.log(`名义工况 2 转/s（120 rpm）：缸压约 ${(0.5 * RHO_W * (nominalV / 0.9) ** 2 / 1e5).toFixed(2)} bar，活塞力约 ${(0.5 * RHO_W * (nominalV / 0.9) ** 2 * area * 1e-6).toFixed(0)} N，峰值扭矩约 ${peakTorque.toFixed(2)} N·m（摇柄半径 26.5 mm 上约 ${(peakTorque / 0.0265).toFixed(0)} N），水功率约 ${(0.5 * RHO_W * (nominalV / 0.9) ** 2 * perRev * 2 * 1e-6).toFixed(1)} W`);
const hullMl = (Math.PI * HULL_RI ** 2 * (HULL_CAV_BOW0 - HULL_CAV0)
  + (Math.PI / 3) * (X_CAV_CONE - HULL_CAV_BOW0) * (HULL_RI ** 2 + HULL_RI * CAV_CONE_R + CAV_CONE_R ** 2)
  + (2 / 3) * Math.PI * CAV_CONE_R ** 2 * (X_CAV_APEX - X_CAV_CONE)) / 1000;
console.log(`水舱约 ${hullMl.toFixed(0)} ml（腔顶 y=${(HULL_Y + HULL_RI).toFixed(1)}，低于进水阀座 y=${Y_SEAT}` + `）；空气室约 ${(Math.PI * 8 ** 2 * 70 / 1000 + Math.PI * 4.5 ** 2 * 130 / 1000).toFixed(0)} ml`);

// ———————————— 配合与电机（装配页运行仿真用）————————————————
// 苏格兰轭：机架-曲柄铰链（轴）+ 机架-柱塞滑轨（沿 X）+ 轭板竖槽里的曲柄销（带行程限位）。
// 求解器只认「1 条销槽 + 槽所在件躺在机架滑轨上」这一种写法，所以整份文档只能有这 3 条配合。
const byId = (id: string) => instances.find((i) => i.id === id)!;
const local = (id: string, x: number, y: number) => ({ componentId: id, type: "reference", parametersSI: [x / 1000, y / 1000], parametersFrame: "local" });
const mates = [
  { id: "@mate/轴·泵体-曲柄", scope: "", name: "轴·泵体-曲柄", type: "feudal3dHINGE", alignment: "swMateAlignALIGNED", suppressed: false, entities: [local("泵体-1", 0, 0), local("曲柄-1", 0, 0)] },
  {
    id: "@mate/滑轨·泵体-柱塞", scope: "", name: "滑轨·泵体-柱塞", type: "feudal3dSLIDER", alignment: "swMateAlignALIGNED", suppressed: false,
    entities: [
      { componentId: "泵体-1", type: "reference", parametersSI: [0, 0], parametersFrame: "local", direction: [1, 0] },
      local("柱塞-1", 0, 0),
    ],
  },
  {
    id: "@mate/销槽·轭板-曲柄销", scope: "", name: "销槽·轭板-曲柄销", type: "feudal3dSLOT", alignment: "swMateAlignALIGNED", suppressed: false,
    entities: [
      { componentId: "柱塞-1", type: "reference", parametersSI: [0, 0], parametersFrame: "local", direction: [0, 1], limitsSI: [(-SLOT_R - 0.5) / 1000, (SLOT_R + 0.5) / 1000] },
      local("曲柄-1", R_CRANK, 0),
    ],
  },
];
const crankTransform = transformOf(byId("曲柄-1"));
// 页面 Z 朝上，曲柄轴（零件局部 Z）落在世界 -Y 上，电机绑世界 Y
const motors = [{
  id: "motor-曲柄", name: "摇柄转速", componentId: "曲柄-1", axis: "y", angleDeg: 0, speedDegPerSec: 540, baseTransformSI: crankTransform,
}];

const snapshot = {
  format: "feudal3d-assembly-2",
  name: "手摇双缸水枪·连珠",
  sourcePath: "examples/water-gun-crank/water-gun-crank.f3d.json",
  configuration,
  capturedAt: new Date().toISOString(),
  components,
  mates,
  motors,
  warnings: [
    "对置双缸苏格兰轭泵：摇右侧手轮，曲柄销在轭板竖槽里滑动，带动两头带活塞的柱塞沿缸轴往复；每转一圈前后两缸各排一次水。",
    "曲柄是一个装配节点里的 6 个零件：销盘（带曲柄销）、手轮轴、摇柄颈、摇柄套和两根挡销，跟着电机一起转。手轮轴的双 D 榫插进销盘，销盘被夹在轴肩和轮缘之间。",
    "4 个菌形阀芯是同一个零件：进水阀在泵体阀腔底部（座口朝上），出水阀装在阀盖里（座口朝内），阀导套从阀盖尾端压入导向阀杆。没有弹簧，靠背压落座。",
    "曲轴箱朝摇轮一侧（-Y）敞开，从摇轮那一侧看进去能看见曲柄销在轭槽里滑动；泵身、水舱、阀盖、枪管是半透明的，里面结构可见。",
  ],
  purchased: [],
  interferenceRules: [],
  parts: partRows,
};
writeFileSync(out, JSON.stringify(snapshot));
console.log(`\n已写入 ${out}`);
console.log(`STL ${printDir}`);
