// 平面铰链四杆：封建3D 现有配合只锁重合平面，没有转动副。
// 一条 feudal3dHINGE 把两个零件上的局部点（米，parametersFrame=local）钉在一起，只允许绕机架局部 Z（销轴）转。
// 四个铰链围成「一个固定件 + 两根接地杆 + 一根连杆」时，只剩绕销轴的一个转动。拖动仍会投影到曲柄转角，但控制轴只放开这个转动本身。
import * as THREE from "three";
import { matrixToTransformSI, worldMatrix } from "./feudal3dNative";

export const HINGE_MATE_TYPE = "feudal3dHINGE";
export const SLIDER_MATE_TYPE = "feudal3dSLIDER";
/** 齿轮/带轮速比：entities[0]=参照件，entities[1]=从动件，ratio=θ从动变化量/θ参照变化量（外啮合为负） */
export const RATIO_MATE_TYPE = "feudal3dRATIO";
/**
 * 销-槽高副：entities[0]=槽所在件（parametersSI=槽中线上的点，direction=槽方向，都是零件局部 XY；
 * 可选 limitsSI=[最小,最大]=销在槽里可动的一段的两个端点，沿槽方向、从该点起，米，超出即卡住），
 * entities[1]=销所在件（parametersSI=销的位置，零件局部 XY），
 * entities[2] 可选=在槽里滑动的滑块（parametersSI=滑块上套销的点；跟着销走、跟着槽转）。
 * 认两种拓扑：销所在件和槽所在件都铰在机架上 = 导杆机构（导杆后面可以再挂「连杆-滑枕」）；
 * 槽所在件自己在机架滑轨上 = 苏格兰轭。
 */
export const SLOT_MATE_TYPE = "feudal3dSLOT";
/**
 * 槽轮（外啮合）：entities[0]=拨盘（parametersSI=圆销位置，拨盘局部 XY），entities[1]=槽轮（点随便给，转轴取它到机架的铰链）。
 * 两根转轴各自到机架的铰链给出。圆销在两根转轴连线两侧的切线夹角里时槽轮跟着圆销转，出了这个角就停歇。
 */
export const GENEVA_MATE_TYPE = "feudal3dGENEVA";
/**
 * 万向节：entities[0]=输入叉，[1]=输出叉，[2]=十字轴，parametersSI=各自的十字中心（零件局部，米，三维）。
 * driverAxis / drivenAxis=输入、输出轴方向，driverArm / drivenArm=输入、输出叉臂方向（都是各自零件局部，装配时的位置）；
 * 十字轴约定局部 X 轴=输入叉那对臂、局部 Y 轴=输出叉那对臂。可以首尾相接（双万向节）。
 */
export const UJOINT_MATE_TYPE = "feudal3dUJOINT";
/**
 * 螺旋副（丝杆 + 螺母）：entities[0]=转的丝杆（或摇柄），entities[1]=跟着走的螺母/推料器。
 * axisSI=丝杆轴向（装配世界系），leadSI=导程（米/圈）。主动件绕该轴转 deg 度，从动件沿轴平移 lead×deg/360；
 * 从动件下面挂的子件（螺母、工件）一起走。规划在开链前面，摇柄转、推料器就往前走。
 */
export const SCREW_MATE_TYPE = "feudal3dSCREW";

type V = { x: number; y: number };
type Ent = { componentId: string; parametersSI?: number[]; parametersFrame?: string; direction?: number[]; limitsSI?: number[] };
type Mate = {
  type: string; suppressed?: boolean; entities: Ent[]; ratio?: number; dimensionSI?: number;
  driverAxis?: number[]; drivenAxis?: number[]; driverArm?: number[]; drivenArm?: number[];
  /** 螺旋副：轴向（装配世界系）与导程（米/圈） */
  axisSI?: number[]; leadSI?: number;
};
type Comp = { id: string; fixed: boolean; transformSI?: number[]; parentId?: string };

export type HingeAssembly = { components: Comp[]; mates: Mate[] };

type Joint = { a: string; b: string; aPt: V; bPt: V };
type Bar = {
  ground: string;
  l1: string;
  l2: string;
  coupler: string;
  gOn1: V; l1OnG: V;
  gOn2: V; l2OnG: V;
  l1OnC: V; cOn1: V;
  l2OnC: V; cOn2: V;
  /** 全部有效铰链（含主闭环外的被动滚子、平行副连杆等冗余件），主环解完后用它们把附加件带到位 */
  joints: Joint[];
};

type SliderBar = {
  ground: string;
  crank: string;
  coupler: string;
  slider: string;
  gOnCrank: V; crankOnG: V;
  crankOnC: V; cOnCrank: V;
  cOnS: V; sliderOnC: V;
  railOrigin: V;
  railDir: V;
  sliderOnRail: V;
};

const sub = (a: V, b: V): V => ({ x: a.x - b.x, y: a.y - b.y });
const add = (a: V, b: V): V => ({ x: a.x + b.x, y: a.y + b.y });
const dist = (a: V, b: V) => Math.hypot(a.x - b.x, a.y - b.y);
const d2 = (a: V, b: V) => { const dx = a.x - b.x, dy = a.y - b.y; return dx * dx + dy * dy; };

function localMm(e: Ent): V | null {
  const p = e.parametersSI;
  if (e.parametersFrame !== "local" || !p || p.length < 2) return null;
  if (!Number.isFinite(p[0]) || !Number.isFinite(p[1])) return null;
  return { x: p[0] * 1000, y: p[1] * 1000 };
}

/** 滑轨配合的地面侧直线：parametersSI 是线上一点，direction 是零件局部 XY 里的方向（无量纲）。 */
function localLineMm(e: Ent): { origin: V; dir: V } | null {
  const origin = localMm(e);
  const d = e.direction;
  if (!origin || !d || d.length < 2) return null;
  const len = Math.hypot(d[0], d[1]);
  if (!Number.isFinite(len) || len < 1e-9) return null;
  return { origin, dir: { x: d[0] / len, y: d[1] / len } };
}

type Plane = { n: THREE.Vector3; u: THREE.Vector3; v: THREE.Vector3; origin: THREE.Vector3 };

/** 销轴 = 机架局部 Z。运动坐标落在机架局部 XY 上，这样销轴沿世界 Y 时升降就在世界 Z。 */
function planeOf(m: THREE.Matrix4): Plane {
  const e = m.elements;
  const u = new THREE.Vector3(e[0], e[1], e[2]);
  const v = new THREE.Vector3(e[4], e[5], e[6]);
  const n = new THREE.Vector3(e[8], e[9], e[10]);
  if (u.lengthSq() < 1e-12 || v.lengthSq() < 1e-12 || n.lengthSq() < 1e-12) {
    return { n: new THREE.Vector3(0, 0, 1), u: new THREE.Vector3(1, 0, 0), v: new THREE.Vector3(0, 1, 0), origin: new THREE.Vector3() };
  }
  return { n: n.normalize(), u: u.normalize(), v: v.normalize(), origin: new THREE.Vector3(e[12], e[13], e[14]) };
}

function world3(m: THREE.Matrix4, p: V): THREE.Vector3 {
  return new THREE.Vector3(p.x, p.y, 0).applyMatrix4(m);
}

function to2(plane: Plane, p: THREE.Vector3): V {
  const d = p.clone().sub(plane.origin);
  return { x: d.dot(plane.u), y: d.dot(plane.v) };
}

/** 零件局部 XY 方向向量 → 机架平面坐标方向。 */
function direction2(plane: Plane, m: THREE.Matrix4, dir: V): V {
  const a = to2(plane, world3(m, { x: 0, y: 0 }));
  const b = to2(plane, world3(m, { x: dir.x, y: dir.y }));
  const out = sub(b, a);
  const len = Math.hypot(out.x, out.y);
  return len < 1e-9 ? { x: 1, y: 0 } : { x: out.x / len, y: out.y / len };
}

/** 零件局部 X 轴在机架平面坐标里的方向角（rad）。 */
function compAngle(plane: Plane, m: THREE.Matrix4): number {
  const e = m.elements;
  const x = new THREE.Vector3(e[0], e[1], e[2]);
  return Math.atan2(x.dot(plane.v), x.dot(plane.u));
}

const wrapPi = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/**
 * 电机件这一步相对基准姿态真正转过的角（不折叠到 ±180°）。
 * 页面里电机每帧都是从基准位姿直接解到绝对目标角；转过大半圈以后矩阵本身已经分不出走了哪边、转了几圈，只有电机知道。
 * 槽轮的转角是沿路径积分出来的、速比从动件要把参照件的转角乘 k，这两处都得用它。手动拖零件时没有，照旧走最短路径。
 */
type Travel = { componentId: string; deg: number; axis: THREE.Vector3 };

/** 收集速比配合（齿轮、带轮）：ref 转过 Δθ 时 driven 转 k·Δθ。 */
type RatioMate = { ref: string; driven: string; k: number };
function ratioMatesOf(s: HingeAssembly): RatioMate[] {
  const out: RatioMate[] = [];
  for (const m of s.mates) {
    if (m.suppressed || m.type !== RATIO_MATE_TYPE || m.entities.length !== 2) continue;
    const [e0, e1] = m.entities;
    const k = Number(m.ratio ?? m.dimensionSI);
    if (!e0.componentId || !e1.componentId || e0.componentId === e1.componentId || !Number.isFinite(k)) continue;
    out.push({ ref: e0.componentId, driven: e1.componentId, k });
  }
  return out;
}

/** 收集螺旋副（丝杆 + 螺母）：driver 绕 axis 转 θ 时，driven 沿 axis 平移 lead·θ/360。 */
type ScrewMate = { driver: string; driven: string; axis: THREE.Vector3; lead: number };
function screwMatesOf(s: HingeAssembly): ScrewMate[] {
  const out: ScrewMate[] = [];
  for (const m of s.mates) {
    if (m.suppressed || m.type !== SCREW_MATE_TYPE || m.entities.length < 2) continue;
    const [e0, e1] = m.entities;
    const lead = Number(m.leadSI);
    const ax = m.axisSI;
    if (!e0?.componentId || !e1?.componentId || e0.componentId === e1.componentId) continue;
    if (!Number.isFinite(lead) || Math.abs(lead) < 1e-9 || !ax || ax.length < 3) continue;
    const v = new THREE.Vector3(ax[0], ax[1], ax[2]);
    if (v.lengthSq() < 1e-12) continue;
    out.push({ driver: e0.componentId, driven: e1.componentId, axis: v.normalize(), lead });
  }
  return out;
}

function findFourBar(s: HingeAssembly, preferId?: string): Bar | null {
  const joints: Joint[] = [];
  for (const m of s.mates) {
    if (m.suppressed || m.type !== HINGE_MATE_TYPE || m.entities.length !== 2) continue;
    const [e0, e1] = m.entities;
    const p0 = localMm(e0), p1 = localMm(e1);
    if (!p0 || !p1 || !e0.componentId || !e1.componentId || e0.componentId === e1.componentId) continue;
    joints.push({ a: e0.componentId, b: e1.componentId, aPt: p0, bPt: p1 });
  }
  const ids = [...new Set(joints.flatMap(j => [j.a, j.b]))];
  if (ids.length < 4 || joints.length < 4) return null;
  const comps = new Map(s.components.map(c => [c.id, c]));
  if (ids.some(id => !comps.has(id))) return null;
  const fixed = ids.filter(id => comps.get(id)!.fixed);
  if (fixed.length !== 1) return null;
  const ground = fixed[0];
  const touches = (j: Joint, id: string) => j.a === id || j.b === id;
  const between = (x: string, y: string) => joints.find(j => touches(j, x) && touches(j, y));
  // 在铰链图里找「机架—两根接地杆—连杆—机架」主闭环。铰链数/零件数可以大于 4：
  // 多出来的滚子、平行副连杆只是挂在主闭环上的被动件，不能因为它们存在就放弃求解。
  // 复合机构里会有多个四杆环：优先选包含被拖动/被电机驱动件的那个环作主闭环。
  const grounded = ids.filter(id => id !== ground && between(ground, id));
  let fallback: Bar | null = null;
  for (let i = 0; i < grounded.length; i++) for (let j = i + 1; j < grounded.length; j++) {
    const [l1, l2] = [grounded[i], grounded[j]];
    const coupler = ids.find(id => id !== ground && id !== l1 && id !== l2
      && between(id, l1) && between(id, l2) && !between(id, ground));
    if (!coupler) continue;
    const end = (jnt: Joint, id: string) => jnt.a === id ? jnt.aPt : jnt.bPt;
    const j1 = between(ground, l1)!, j2 = between(ground, l2)!, c1 = between(l1, coupler)!, c2 = between(l2, coupler)!;
    const out = {
      ground, l1, l2, coupler,
      gOn1: end(j1, ground), l1OnG: end(j1, l1),
      gOn2: end(j2, ground), l2OnG: end(j2, l2),
      l1OnC: end(c1, l1), cOn1: end(c1, coupler),
      l2OnC: end(c2, l2), cOn2: end(c2, coupler),
      joints,
    };
    if (!preferId || preferId === l1 || preferId === l2 || preferId === coupler) return out;
    fallback ??= out;
  }
  return fallback;
}

/** 识别「机架-曲柄-连杆-滑块」：3 条铰链 + 1 条滑轨。滑轨方向取机架局部 XY。 */
function findSliderCrank(s: HingeAssembly): SliderBar | null {
  const joints: Joint[] = [];
  const rails: { ground: string; slider: string; origin: V; dir: V; sliderPt: V }[] = [];
  for (const m of s.mates) {
    if (m.suppressed || m.entities.length !== 2) continue;
    const [e0, e1] = m.entities;
    if (m.type === HINGE_MATE_TYPE) {
      const p0 = localMm(e0), p1 = localMm(e1);
      if (!p0 || !p1 || !e0.componentId || !e1.componentId || e0.componentId === e1.componentId) continue;
      joints.push({ a: e0.componentId, b: e1.componentId, aPt: p0, bPt: p1 });
    } else if (m.type === SLIDER_MATE_TYPE) {
      const rail = localLineMm(e0), pt = localMm(e1);
      if (rail && pt && e0.componentId && e1.componentId && e0.componentId !== e1.componentId) {
        rails.push({ ground: e0.componentId, slider: e1.componentId, origin: rail.origin, dir: rail.dir, sliderPt: pt });
      }
    }
  }
  if (rails.length !== 1 || joints.length !== 3) return null;
  const rail = rails[0];
  const ids = [...new Set(joints.flatMap(j => [j.a, j.b]))];
  if (ids.length !== 4 || !ids.includes(rail.ground) || !ids.includes(rail.slider)) return null;
  const comps = new Map(s.components.map(c => [c.id, c]));
  if (ids.some(id => !comps.has(id)) || !comps.get(rail.ground)?.fixed) return null;
  const touches = (j: Joint, id: string) => j.a === id || j.b === id;
  const between = (x: string, y: string) => joints.find(j => touches(j, x) && touches(j, y));
  const crankJoint = joints.find(j => touches(j, rail.ground));
  if (!crankJoint || touches(crankJoint, rail.slider)) return null;
  const crank = crankJoint.a === rail.ground ? crankJoint.b : crankJoint.a;
  const coupler = ids.find(id => id !== rail.ground && id !== rail.slider && id !== crank);
  if (!coupler) return null;
  const jA = between(rail.ground, crank), jB = between(crank, coupler), jP = between(coupler, rail.slider);
  if (!jA || !jB || !jP) return null;
  const end = (j: Joint, id: string) => j.a === id ? j.aPt : j.bPt;
  return {
    ground: rail.ground,
    crank,
    coupler,
    slider: rail.slider,
    gOnCrank: end(jA, rail.ground), crankOnG: end(jA, crank),
    crankOnC: end(jB, crank), cOnCrank: end(jB, coupler),
    cOnS: end(jP, coupler), sliderOnC: end(jP, rail.slider),
    railOrigin: rail.origin,
    railDir: rail.dir,
    sliderOnRail: rail.sliderPt,
  };
}

function matrixOf(s: HingeAssembly, id: string): THREE.Matrix4 {
  return worldMatrix(s.components.find(c => c.id === id)?.transformSI);
}

/** 绕销轴转动，把局部点 A、B 送到平面上的目标。沿销轴的平移保持零件原来的叠放位置。 */
function pose(plane: Plane, localA: V, localB: V, worldA: V, worldB: V, current: THREE.Matrix4): THREE.Matrix4 {
  const lv = sub(localB, localA), wv = sub(worldB, worldA);
  if (lv.x * lv.x + lv.y * lv.y < 1e-12 || wv.x * wv.x + wv.y * wv.y < 1e-12) return current.clone();
  const phi = Math.atan2(wv.y, wv.x) - Math.atan2(lv.y, lv.x);
  const c = Math.cos(phi), s = Math.sin(phi);
  const x = plane.u.clone().multiplyScalar(c).addScaledVector(plane.v, s);
  const y = plane.u.clone().multiplyScalar(-s).addScaledVector(plane.v, c);
  const m = new THREE.Matrix4().makeBasis(x, y, plane.n);
  const la = x.clone().multiplyScalar(localA.x).addScaledVector(y, localA.y);
  const pin = new THREE.Vector3().setFromMatrixPosition(current).dot(plane.n);
  const wa = plane.origin.clone().addScaledVector(plane.u, worldA.x).addScaledVector(plane.v, worldA.y).addScaledVector(plane.n, pin);
  m.setPosition(wa.sub(la));
  return m;
}

/** 滑块只平移不转：保留当前姿态，把零件上的滑轨点送到平面目标。 */
function poseSliding(plane: Plane, localPoint: V, worldPoint: V, current: THREE.Matrix4): THREE.Matrix4 {
  const m = current.clone();
  const x = new THREE.Vector3(m.elements[0], m.elements[1], m.elements[2]);
  const y = new THREE.Vector3(m.elements[4], m.elements[5], m.elements[6]);
  const offset = x.multiplyScalar(localPoint.x).addScaledVector(y, localPoint.y);
  const pin = new THREE.Vector3().setFromMatrixPosition(current).dot(plane.n);
  const target = plane.origin.clone().addScaledVector(plane.u, worldPoint.x).addScaledVector(plane.v, worldPoint.y).addScaledVector(plane.n, pin);
  m.setPosition(target.sub(offset));
  return m;
}

type PropagatedHinges = { poses: Map<string, THREE.Matrix4>; failed: boolean };

/**
 * 主闭环外/开链的被动件传播：seeded（已解出的）件按铰链图往外带其它零件。
 * 只有一个铰点的件位置被钉住、姿态保持原样（自由滚子的局部自由度）；有两个不同铰点的件整体就位；
 * 带速比配合（齿轮/带轮）的件，在位置被铰点钉住的同时，转角按参照件的转角增量 ×k 追上去。
 * 两个未解件互相铰接、另一端分别铰在已解件上时是二杆三副杆组：先把中间铰点按两圆交点闭合成二级杆组，
 * 不能把其中一端先按单铰点开链拖走，否则第二级四杆/六杆复合机构的销钉会脱开。
 */
function propagateHinges(
  s: HingeAssembly,
  anchored: Set<string>,
  joints: Joint[],
  seed: Map<string, THREE.Matrix4>,
  plane: Plane,
  travel?: Travel,
): PropagatedHinges {
  const matrices = new Map(s.components.map(c => [c.id, seed.get(c.id) ?? matrixOf(s, c.id)]));
  const angle0 = new Map(s.components.map(c => [c.id, compAngle(plane, matrixOf(s, c.id))]));
  const ratios = ratioMatesOf(s);
  // 参照件相对基准姿态转过的角。矩阵里取出来只能折叠到 ±180°：参照件整周转的话，速比不是整数（3.5、−2/3）的从动件
  // 转到大半圈就错位。电机件用电机真正转过的角展开；按速比追上去的件转角是 k× 已知的，也留下来给下一级用。
  const turns = new Map<string, number>();
  if (travel && travel.componentId) {
    const along = travel.axis.dot(plane.n);
    const wrapped = wrapPi(compAngle(plane, matrices.get(travel.componentId)!) - angle0.get(travel.componentId)!);
    const full = (travel.deg * Math.PI / 180) * Math.sign(along);
    if (Math.abs(along) > 0.9 && Math.abs(wrapPi(full - wrapped)) < 1e-3) turns.set(travel.componentId, wrapped + 2 * Math.PI * Math.round((full - wrapped) / (2 * Math.PI)));
  }
  const refTurn = (id: string) => turns.get(id) ?? wrapPi(compAngle(plane, matrices.get(id)!) - angle0.get(id)!);
  const solved = new Map<string, THREE.Matrix4>();
  const end = (j: Joint, id: string) => j.a === id ? j.aPt : j.bPt;
  const worldOf = (id: string, local: V) => to2(plane, world3(matrices.get(id)!, local));
  const ready = (id: string) => anchored.has(id) || solved.has(id);
  const compOf = (id: string) => s.components.find(c => c.id === id);
  let failed = false;

  const readyLinks = (id: string, exclude?: string) => {
    const links: { other: string; selfPt: V; otherPt: V }[] = [];
    for (const j of joints) {
      const other = j.a === id ? j.b : j.b === id ? j.a : null;
      if (!other || other === exclude || !ready(other)) continue;
      links.push({ other, selfPt: end(j, id), otherPt: end(j, other) });
    }
    return links;
  };
  const selfPoints = (id: string) => {
    const pts: V[] = [];
    for (const j of joints) {
      if (j.a !== id && j.b !== id) continue;
      const p = end(j, id);
      if (!pts.some(q => dist(p, q) < 0.01)) pts.push(p);
    }
    return pts;
  };
  const waitingDyad = (id: string) => {
    for (const j of joints) {
      const other = j.a === id ? j.b : j.b === id ? j.a : null;
      if (!other || ready(other) || compOf(other)?.fixed) continue;
      if (readyLinks(id, other).length && readyLinks(other, id).length) return true;
    }
    return false;
  };

  // 先预跑几轮只闭二杆三副组（闭到没有可闭的），再进「单铰点开链 → 二杆组」的常规轮次。
  // 珀西里尔直线机构的菱形伸缩架里，后一对杆的「已解端」要等前一个二杆组闭合才出现：
  // 先按单铰点摆下去姿态就错了，后面的二杆组再也闭不回真解。
  let dyadsOnly = true;
  for (let pass = 0; pass < 24 && !failed; pass++) {
    let changed = false;
    for (const comp of dyadsOnly ? [] : s.components) {
      if (anchored.has(comp.id) || solved.has(comp.id) || comp.fixed) continue;
      const links = readyLinks(comp.id);
      const drives: { other: string; k: number }[] = [];
      for (const rm of ratios) {
        if (rm.driven === comp.id && ready(rm.ref)) drives.push({ other: rm.ref, k: rm.k });
        else if (rm.ref === comp.id && ready(rm.driven) && Math.abs(rm.k) > 1e-9) drives.push({ other: rm.driven, k: 1 / rm.k });
      }
      const distinct: typeof links = [];
      for (const link of links) {
        if (!distinct.some(x => dist(x.selfPt, link.selfPt) < 0.01)) distinct.push(link);
      }
      let next: THREE.Matrix4 | null = null;
      const current = matrices.get(comp.id)!;
      if (distinct.length >= 2) {
        const [p, q] = distinct;
        next = pose(plane, p.selfPt, q.selfPt, worldOf(p.other, p.otherPt), worldOf(q.other, q.otherPt), current);
      } else if ((links.length && (selfPoints(comp.id).length < 2 || !waitingDyad(comp.id))) || drives.length) {
        // 位置锚点：有铰点用铰点世界位置，没有就保持原位（纯速比驱动）
        const dAng = drives.length ? drives[0].k * refTurn(drives[0].other) : 0;
        if (drives.length) turns.set(comp.id, dAng);
        let pivot: THREE.Vector3;
        let translate = new THREE.Matrix4();
        if (links.length) {
          const p = links[0];
          pivot = world3(matrices.get(p.other)!, p.otherPt);
          const wCur = world3(current, p.selfPt);
          translate.makeTranslation(pivot.x - wCur.x, pivot.y - wCur.y, pivot.z - wCur.z);
        } else {
          pivot = new THREE.Vector3().setFromMatrixPosition(current);
        }
        next = new THREE.Matrix4()
          .makeTranslation(pivot.x, pivot.y, pivot.z)
          .multiply(new THREE.Matrix4().makeRotationAxis(plane.n, dAng))
          .multiply(new THREE.Matrix4().makeTranslation(-pivot.x, -pivot.y, -pivot.z))
          .multiply(translate)
          .multiply(current);
      }
      if (next) {
        solved.set(comp.id, next);
        matrices.set(comp.id, next);
        changed = true;
      }
    }

    // 二杆三副组：x/y 互相铰接，x 的另一端挂在已解点 X0、y 的另一端挂在已解点 Y0。
    // 中间铰点既在以 X0 为圆心 rx 为半径的圆上，也在以 Y0 为圆心 ry 为半径的圆上。
    const pending = s.components.filter(c => !anchored.has(c.id) && !solved.has(c.id) && !c.fixed);
    let dyadSolved = false;
    for (let xi = 0; xi < pending.length && !dyadSolved; xi++) {
      for (let yi = xi + 1; yi < pending.length && !dyadSolved; yi++) {
        const x = pending[xi].id, y = pending[yi].id;
        const mutual = joints.find(j => (j.a === x && j.b === y) || (j.a === y && j.b === x));
        if (!mutual) continue;
        const xInt = end(mutual, x), yInt = end(mutual, y);
        const xa = readyLinks(x, y).find(l => dist(l.selfPt, xInt) >= 0.01);
        const ya = readyLinks(y, x).find(l => dist(l.selfPt, yInt) >= 0.01);
        if (!xa || !ya) continue;
        const x0 = worldOf(xa.other, xa.otherPt);
        const y0 = worldOf(ya.other, ya.otherPt);
        const rx = dist(xa.selfPt, xInt);
        const ry = dist(ya.selfPt, yInt);
        const hits = circleHits(x0, rx, y0, ry);
        if (!hits.length) {
          failed = true;
          break;
        }
        const curX = to2(plane, world3(matrices.get(x)!, xInt));
        const curY = to2(plane, world3(matrices.get(y)!, yInt));
        let pin = hits[0], nearest = Infinity;
        for (const h of hits) {
          const score = d2(h, curX) + d2(h, curY);
          if (score < nearest) { nearest = score; pin = h; }
        }
        const nx = pose(plane, xa.selfPt, xInt, x0, pin, matrices.get(x)!);
        const ny = pose(plane, ya.selfPt, yInt, y0, pin, matrices.get(y)!);
        solved.set(x, nx);
        solved.set(y, ny);
        matrices.set(x, nx);
        matrices.set(y, ny);
        changed = true;
        dyadSolved = true;
      }
    }
    if (dyadsOnly) {
      if (dyadSolved) continue;
      dyadsOnly = false;
      continue;
    }
    if (!changed) break;
  }
  return { poses: solved, failed };
}

/**
 * 主四杆闭环外的附加铰接件：滚子只有一个铰点（转动本身就是局部自由度，姿态任意），
 * 平行副连杆有两个铰点（它的约束和主连杆重复，是虚约束）。主环解完后按当前铰点把它们带到位；
 * 否则这些被动件会留在原地，应用内电机一走销钉就脱开。
 */
function solveAuxiliaryHinges(s: HingeAssembly, bar: Bar, core: Map<string, THREE.Matrix4>, plane: Plane, travel?: Travel): PropagatedHinges {
  const coreIds = new Set([bar.ground, bar.l1, bar.l2, bar.coupler]);
  return propagateHinges(s, coreIds, bar.joints, core, plane, travel);
}

function circleHits(p: V, r1: number, q: V, r2: number): V[] {
  const dx = q.x - p.x, dy = q.y - p.y;
  const d = Math.hypot(dx, dy);
  if (d < 1e-8 || d > r1 + r2 + 1e-3 || d < Math.abs(r1 - r2) - 1e-3) return [];
  const a = (r1 * r1 - r2 * r2 + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, r1 * r1 - a * a));
  const xm = p.x + (a * dx) / d, ym = p.y + (a * dy) / d;
  if (h < 1e-5) return [{ x: xm, y: ym }];
  const rx = (-dy * h) / d, ry = (dx * h) / d;
  return [{ x: xm + rx, y: ym + ry }, { x: xm - rx, y: ym - ry }];
}

/** (C-B) × (D-C)。同一个装配分支符号不变，用来避免解交点时翻到交叉分支。 */
function branchSign(b: V, c: V, d: V): number {
  return (c.x - b.x) * (d.y - c.y) - (c.y - b.y) * (d.x - c.x);
}

type Asm = { b: V; c: V; j1: V; j2: V; poses: Map<string, THREE.Matrix4> };

function assemble(s: HingeAssembly, bar: Bar, theta: number, branch: number, preferC?: V, parallelOpen = false): Asm | null {
  const gM = matrixOf(s, bar.ground);
  const plane = planeOf(gM);
  const j1 = to2(plane, world3(gM, bar.gOn1));
  const j2 = to2(plane, world3(gM, bar.gOn2));
  const r1 = dist(bar.l1OnG, bar.l1OnC);
  const r2 = dist(bar.l2OnG, bar.l2OnC);
  const rc = dist(bar.cOn1, bar.cOn2);
  const b = add(j1, { x: Math.cos(theta) * r1, y: Math.sin(theta) * r1 });
  let c: V;
  if (parallelOpen && Math.abs(r1 - r2) < 1e-6 && Math.abs(rc - dist(j1, j2)) < 1e-6) {
    // 平行四边形在共线点两个圆交点重合，靠交点排序必然不稳；开口回路有解析解：连杆始终与机架平行。
    c = add(b, sub(j2, j1));
  } else {
    const hits = circleHits(b, rc, j2, r2);
    if (!hits.length) return null;
    c = hits[0];
    if (hits.length > 1 && preferC) {
      // 电机/拖动都是连续输入：两个圆交点里优先取离当前 C 最近的那个。
      let nearest = Infinity;
      for (const h of hits) {
        const score = d2(h, preferC);
        if (score < nearest) { nearest = score; c = h; }
      }
    } else if (hits.length > 1) {
      let best = -Infinity;
      for (const h of hits) {
        const score = branchSign(b, h, j2) * (branch || 1);
        if (score > best) { best = score; c = h; }
      }
    }
  }
  const poses = new Map<string, THREE.Matrix4>();
  poses.set(bar.l1, pose(plane, bar.l1OnG, bar.l1OnC, j1, b, matrixOf(s, bar.l1)));
  poses.set(bar.l2, pose(plane, bar.l2OnG, bar.l2OnC, j2, c, matrixOf(s, bar.l2)));
  poses.set(bar.coupler, pose(plane, bar.cOn1, bar.cOn2, b, c, matrixOf(s, bar.coupler)));
  return { b, c, j1, j2, poses };
}

function drivenLocals(bar: Bar, id: string): { local: V; solved: (asm: Asm) => V }[] {
  if (id === bar.l1) return [
    { local: bar.l1OnG, solved: asm => asm.j1 },
    { local: bar.l1OnC, solved: asm => asm.b },
  ];
  if (id === bar.l2) return [
    { local: bar.l2OnG, solved: asm => asm.j2 },
    { local: bar.l2OnC, solved: asm => asm.c },
  ];
  if (id === bar.coupler) return [
    { local: bar.cOn1, solved: asm => asm.b },
    { local: bar.cOn2, solved: asm => asm.c },
  ];
  return [];
}

type SliderAsm = { a: V; b: V; pin: V; rail: V; poses: Map<string, THREE.Matrix4> };
type SliderRail2 = { origin: V; dir: V };

function sliderRail2(plane: Plane, groundMatrix: THREE.Matrix4, bar: SliderBar): SliderRail2 {
  return {
    origin: to2(plane, world3(groundMatrix, bar.railOrigin)),
    dir: direction2(plane, groundMatrix, bar.railDir),
  };
}

/** 滑块上的铰点相对滑轨约束点的固定偏移（平面坐标）。常规模型两者都是 [0,0]，偏移就是零。 */
function sliderPinOffset(s: HingeAssembly, plane: Plane, bar: SliderBar): V {
  const sm = matrixOf(s, bar.slider);
  const rail = to2(plane, world3(sm, bar.sliderOnRail));
  const pin = to2(plane, world3(sm, bar.sliderOnC));
  return sub(pin, rail);
}

/** 按曲柄角组装曲柄滑块。branch 选直线与连杆圆的前后两个交点，保持当前装配分支。 */
function assembleSlider(s: HingeAssembly, bar: SliderBar, theta: number, branch: number, offset: V): SliderAsm | null {
  const gM = matrixOf(s, bar.ground);
  const plane = planeOf(gM);
  const rail = sliderRail2(plane, gM, bar);
  const a = to2(plane, world3(gM, bar.gOnCrank));
  const r = dist(bar.crankOnG, bar.crankOnC);
  const rod = dist(bar.cOnCrank, bar.cOnS);
  const b = add(a, { x: Math.cos(theta) * r, y: Math.sin(theta) * r });
  // pin = railPoint + offset；把圆心平移到滑轨约束点的等价中心后再求线圆交点。
  const center = sub(b, offset);
  const rel = sub(center, rail.origin);
  const along = rel.x * rail.dir.x + rel.y * rail.dir.y;
  const perp = { x: rel.x - rail.dir.x * along, y: rel.y - rail.dir.y * along };
  const h2 = rod * rod - (perp.x * perp.x + perp.y * perp.y);
  if (h2 < -0.05) return null;
  const h = Math.sqrt(Math.max(0, h2));
  const side = branch >= 0 ? 1 : -1;
  const t = along + side * h;
  const railPoint = add(rail.origin, { x: rail.dir.x * t, y: rail.dir.y * t });
  const pin = add(railPoint, offset);
  const poses = new Map<string, THREE.Matrix4>();
  poses.set(bar.crank, pose(plane, bar.crankOnG, bar.crankOnC, a, b, matrixOf(s, bar.crank)));
  poses.set(bar.coupler, pose(plane, bar.cOnCrank, bar.cOnS, b, pin, matrixOf(s, bar.coupler)));
  poses.set(bar.slider, poseSliding(plane, bar.sliderOnRail, railPoint, matrixOf(s, bar.slider)));
  return { a, b, pin, rail: railPoint, poses };
}

function sliderBranch(s: HingeAssembly, plane: Plane, bar: SliderBar, offset: V): number {
  const gM = matrixOf(s, bar.ground);
  const rail = sliderRail2(plane, gM, bar);
  const crankM = matrixOf(s, bar.crank);
  const sliderM = matrixOf(s, bar.slider);
  const b = to2(plane, world3(crankM, bar.crankOnC));
  const pm = to2(plane, world3(sliderM, bar.sliderOnRail));
  const center = sub(b, offset);
  const rel = sub(center, rail.origin);
  const along = rel.x * rail.dir.x + rel.y * rail.dir.y;
  const projection = add(rail.origin, { x: rail.dir.x * along, y: rail.dir.y * along });
  const delta = sub(pm, projection);
  const side = delta.x * rail.dir.x + delta.y * rail.dir.y;
  return side >= 0 ? 1 : -1;
}

function drivenSliderLocals(bar: SliderBar, id: string): { local: V; solved: (asm: SliderAsm) => V }[] {
  if (id === bar.crank) return [
    { local: bar.crankOnG, solved: asm => asm.a },
    { local: bar.crankOnC, solved: asm => asm.b },
  ];
  if (id === bar.coupler) return [
    { local: bar.cOnCrank, solved: asm => asm.b },
    { local: bar.cOnS, solved: asm => asm.pin },
  ];
  if (id === bar.slider) return [
    { local: bar.sliderOnRail, solved: asm => asm.rail },
    { local: bar.sliderOnC, solved: asm => asm.pin },
  ];
  return [];
}

/** 曲柄滑块版本的同一个投影求解：驱动件增量 → 曲柄角，滑块铰点留在导轨直线上。 */
function solveSliderCrank<T extends HingeAssembly>(s: T, drivenId: string, delta: THREE.Matrix4): { snapshot: T; drivenDelta: THREE.Matrix4 } | null {
  const bar = findSliderCrank(s);
  if (!bar || (drivenId !== bar.crank && drivenId !== bar.coupler && drivenId !== bar.slider)) return null;
  const locals = drivenSliderLocals(bar, drivenId);
  const gM = matrixOf(s, bar.ground);
  const plane = planeOf(gM);
  const a = to2(plane, world3(gM, bar.gOnCrank));
  const curB = to2(plane, world3(matrixOf(s, bar.crank), bar.crankOnC));
  const theta0 = Math.atan2(curB.y - a.y, curB.x - a.x);
  const offset = sliderPinOffset(s, plane, bar);
  const branch = sliderBranch(s, plane, bar, offset);
  const requested = delta.clone().multiply(matrixOf(s, drivenId));
  const want = locals.map(slot => to2(plane, world3(requested, slot.local)));
  const cost = (theta: number) => {
    const asm = assembleSlider(s, bar, theta, branch, offset);
    if (!asm) return Infinity;
    let e = 0;
    for (let i = 0; i < locals.length; i++) e += d2(want[i], locals[i].solved(asm));
    return e;
  };
  // 改善不到 0.05mm 就保持当前转角，避免拖动噪声把杆抖开（searchTheta 里判）
  const asm = assembleSlider(s, bar, searchTheta(theta0, cost), branch, offset);
  if (!asm) return { snapshot: s, drivenDelta: new THREE.Matrix4() };
  const before = matrixOf(s, drivenId);
  const after = asm.poses.get(drivenId) ?? before;
  const drivenDelta = after.clone().multiply(before.clone().invert());
  const components = s.components.map(c => {
    const m = asm.poses.get(c.id);
    return m ? { ...c, transformSI: matrixToTransformSI(m) } : c;
  });
  return { snapshot: { ...s, components }, drivenDelta };
}

function hingeJoints(s: HingeAssembly): Joint[] {
  const joints: Joint[] = [];
  for (const m of s.mates) {
    if (m.suppressed || m.type !== HINGE_MATE_TYPE || m.entities.length !== 2) continue;
    const [e0, e1] = m.entities;
    const p0 = localMm(e0), p1 = localMm(e1);
    if (!p0 || !p1 || !e0.componentId || !e1.componentId || e0.componentId === e1.componentId) continue;
    joints.push({ a: e0.componentId, b: e1.componentId, aPt: p0, bPt: p1 });
  }
  return joints;
}

const endPt = (j: Joint, id: string) => (j.a === id ? j.aPt : j.bPt);

/**
 * 开链铰链机构（定轴轮系、行星轮系、带轮）：没有四杆闭环，驱动件铰在锚定件上绕销轴转，
 * 增量投影成绕销轴的转角后，沿铰链图 + 速比配合往外传播。
 * 驱动件没有任何铰链时返回 null，调用方按普通刚体移动处理。
 */
function solveOpenChain<T extends HingeAssembly>(s: T, drivenId: string, delta: THREE.Matrix4, travel?: Travel): { snapshot: T; drivenDelta: THREE.Matrix4 } | null {
  const joints = hingeJoints(s);
  if (!joints.length) return null;
  const comp = s.components.find(c => c.id === drivenId);
  if (!comp || comp.fixed) return null;
  const pivotJoint = joints.find(j => j.a === drivenId || j.b === drivenId);
  if (!pivotJoint) return null;
  const otherId = pivotJoint.a === drivenId ? pivotJoint.b : pivotJoint.a;
  const otherM = matrixOf(s, otherId);
  const plane = planeOf(otherM);
  const current = matrixOf(s, drivenId);
  // 销轴世界位置：优先取对方件上的铰点（对方没动过就是当前位）
  const pivotW = world3(otherM, endPt(pivotJoint, otherId));
  const pivot2 = to2(plane, pivotW);
  // 投影参考点：世界坐标里离销轴 10mm 的点换回零件局部系，和四杆一样把平移增量也投影成转角
  const probe = new THREE.Vector3(pivotW.x + plane.u.x * 10, pivotW.y + plane.u.y * 10, pivotW.z + plane.u.z * 10);
  const probeLocal3 = probe.clone().applyMatrix4(current.clone().invert());
  const probeLocal: V = { x: probeLocal3.x, y: probeLocal3.y };
  const requested = delta.clone().multiply(current);
  const cur = to2(plane, world3(current, probeLocal));
  const want = to2(plane, world3(requested, probeLocal));
  const theta = Math.atan2(want.y - pivot2.y, want.x - pivot2.x) - Math.atan2(cur.y - pivot2.y, cur.x - pivot2.x);
  const drivenDelta = new THREE.Matrix4()
    .makeTranslation(pivotW.x, pivotW.y, pivotW.z)
    .multiply(new THREE.Matrix4().makeRotationAxis(plane.n, theta))
    .multiply(new THREE.Matrix4().makeTranslation(-pivotW.x, -pivotW.y, -pivotW.z));
  const seed = new Map([[drivenId, drivenDelta.clone().multiply(current)]]);
  const anchored = new Set([...s.components.filter(c => c.fixed).map(c => c.id), drivenId]);
  const aux = propagateHinges(s, anchored, joints, seed, plane, travel);
  const components = s.components.map(c => {
    const m = seed.get(c.id) ?? aux.poses.get(c.id);
    return m ? { ...c, transformSI: matrixToTransformSI(m) } : c;
  });
  return { snapshot: { ...s, components }, drivenDelta };
}

/**
 * 螺旋副：主动件（丝杆/摇柄）绕轴转 travel.deg 度，从动件（螺母/推料器）沿轴平移 lead×deg/360。
 * 从动件下面挂的子件一起走；跟平面机构一样是逐帧增量（每帧从当前快照往前推）。
 */
function solveScrew<T extends HingeAssembly>(s: T, drivenId: string, delta: THREE.Matrix4, travel?: Travel): { snapshot: T; drivenDelta: THREE.Matrix4 } | null {
  const screw = screwMatesOf(s).find((x) => x.driver === drivenId);
  if (!screw) return null;
  const driven = s.components.find((c) => c.id === screw.driven);
  if (!driven || driven.fixed) return null;
  const deg = travel && travel.componentId === drivenId ? travel.deg : 0;
  if (!Number.isFinite(deg) || Math.abs(deg) < 1e-9) return null;
  // leadSI 是米，位姿矩阵按毫米算
  const move = (screw.lead * 1000 * deg) / 360;
  const shift = new THREE.Matrix4().makeTranslation(screw.axis.x * move, screw.axis.y * move, screw.axis.z * move);
  const kids = new Set<string>();
  for (let grew = true; grew;) {
    grew = false;
    for (const c of s.components) {
      if (!c.parentId || kids.has(c.id)) continue;
      if (c.parentId === screw.driven || kids.has(c.parentId)) { kids.add(c.id); grew = true; }
    }
  }
  const components = s.components.map((c) => {
    if (c.id === drivenId) return { ...c, transformSI: matrixToTransformSI(delta.clone().multiply(matrixOf(s, c.id))) };
    if (c.id === screw.driven || kids.has(c.id)) return { ...c, transformSI: matrixToTransformSI(shift.clone().multiply(matrixOf(s, c.id))) };
    return c;
  });
  return { snapshot: { ...s, components }, drivenDelta: delta };
}

/**
 * 把驱动件上的刚体增量投影到机构的广义坐标。
 * 不在这套铰链里的零件返回 null，调用方继续走原来的重合配合。
 * 自由移动开关不放开铰链：销钉必须留在孔里。
 */
export function solvePlanarHinges<T extends HingeAssembly>(s: T, drivenId: string, delta: THREE.Matrix4, travel?: Travel): { snapshot: T; drivenDelta: THREE.Matrix4 } | null {
  // 高副排在开链前面：导杆机构的曲柄也铰在机架上，先让开链拿到会把导杆当成挂在铰点上的被动件、原地不动。
  return solveFourBarHinges(s, drivenId, delta, travel) ?? solveSliderCrank(s, drivenId, delta)
    ?? solveSlotBar(s, drivenId, delta, travel) ?? solveGeneva(s, drivenId, delta, travel) ?? solveUJoints(s, drivenId, delta)
    ?? solveScrew(s, drivenId, delta, travel) ?? solveOpenChain(s, drivenId, delta, travel);
}

function solveFourBarHinges<T extends HingeAssembly>(s: T, drivenId: string, delta: THREE.Matrix4, travel?: Travel): { snapshot: T; drivenDelta: THREE.Matrix4 } | null {
  const bar = findFourBar(s, drivenId);
  if (!bar || (drivenId !== bar.l1 && drivenId !== bar.l2 && drivenId !== bar.coupler)) return null;
  const locals = drivenLocals(bar, drivenId);
  const gM = matrixOf(s, bar.ground);
  const plane = planeOf(gM);
  const j1 = to2(plane, world3(gM, bar.gOn1));
  const j2 = to2(plane, world3(gM, bar.gOn2));
  const curB = to2(plane, world3(matrixOf(s, bar.l1), bar.l1OnC));
  const curC = to2(plane, world3(matrixOf(s, bar.coupler), bar.cOn2));
  const theta0 = Math.atan2(curB.y - j1.y, curB.x - j1.x);
  const branch = branchSign(curB, curC, j2);
  const groundVec = sub(j2, j1);
  const couplerVec = sub(curC, curB);
  const groundLen = Math.hypot(groundVec.x, groundVec.y);
  const couplerLen = Math.hypot(couplerVec.x, couplerVec.y);
  const parallelOpen = groundLen > 1e-9 && couplerLen > 1e-9
    && Math.abs(dist(bar.l1OnG, bar.l1OnC) - dist(bar.l2OnG, bar.l2OnC)) < 1e-6
    && Math.abs(dist(bar.cOn1, bar.cOn2) - groundLen) < 1e-6
    && ((groundVec.x * couplerVec.x + groundVec.y * couplerVec.y) / (groundLen * couplerLen)) > 0.9;
  // 两个圆交点按装配分支选：不穿过共点位置，分支不会变。按「离当前 C 最近」选在页面里会翻——
  // 页面每帧的「当前」是基准位姿，目标角离基准远时（双曲柄、大摆角的双摇杆），真解比镜像解离基准 C 更远。
  // 只有基准位姿本身就接近共线、分支号靠不住时，才退回「离当前 C 最近」。
  const preferC = Math.abs(branch) > 1 ? undefined : curC;
  const requested = delta.clone().multiply(matrixOf(s, drivenId));
  const want = locals.map(slot => to2(plane, world3(requested, slot.local)));
  const cost = (theta: number) => {
    const asm = assemble(s, bar, theta, branch, preferC, parallelOpen);
    if (!asm) return Infinity;
    let e = 0;
    for (let i = 0; i < locals.length; i++) e += d2(want[i], locals[i].solved(asm));
    return e;
  };
  const asm = assemble(s, bar, searchTheta(theta0, cost), branch, preferC, parallelOpen);
  if (!asm) return { snapshot: s, drivenDelta: new THREE.Matrix4() };
  const before = matrixOf(s, drivenId);
  const after = asm.poses.get(drivenId) ?? before;
  const drivenDelta = after.clone().multiply(before.clone().invert());
  const auxiliary = solveAuxiliaryHinges(s, bar, asm.poses, plane, travel);
  if (auxiliary.failed) return { snapshot: s, drivenDelta: new THREE.Matrix4() };
  const components = s.components.map(c => {
    const m = asm.poses.get(c.id) ?? auxiliary.poses.get(c.id);
    return m ? { ...c, transformSI: matrixToTransformSI(m) } : c;
  });
  return { snapshot: { ...s, components }, drivenDelta };
}

// ---------------------------------------------------------------- 高副：销-槽、槽轮、万向节

/**
 * 在 theta0 起的一圈里找让 cost 最小的角：粗扫 180 点，找出每个「谷」的最低采样点，再各自折半细化 14 次。
 * 几个谷一样准时取离 theta0 最近的那个——电机 / 拖动是连续输入，解要沿着当前分支走。
 * 连杆比主动杆短的四杆里（珀西里尔直线机构的 O-B-C-P 环），把主动杆翻到镜像位置同样能让连杆点落到目标上，
 * 只比代价大小会跳到镜像分支：另一个支点跟着压到同一个位置，后面的二杆组就闭不上了。
 * 改善不到 0.05mm² 就保持 theta0。
 */
function searchTheta(theta0: number, cost: (theta: number) => number): number {
  const SCAN = 180;
  const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
  const currentCost = cost(theta0);
  const samples = Array.from({ length: SCAN }, (_, i) => cost(theta0 + (i / SCAN) * 2 * Math.PI));
  // 从一个谷的最低采样点出发折半下山：第一步是半个采样间隔，走不出这个谷
  const refine = (start: number, startCost: number) => {
    let best = start, bestCost = startCost;
    let step = (2 * Math.PI) / SCAN / 2;
    for (let k = 0; k < 14; k++) {
      const left = cost(best - step), right = cost(best + step);
      if (left < bestCost && left <= right) { best -= step; bestCost = left; }
      else if (right < bestCost) { best += step; bestCost = right; }
      step *= 0.5;
    }
    return { theta: best, cost: bestCost };
  };
  const basins = samples
    .map((c, i) => ({ c, i }))
    .filter(({ c, i }) => Number.isFinite(c) && c <= samples[(i + SCAN - 1) % SCAN] && c <= samples[(i + 1) % SCAN]);
  if (!basins.length) return theta0;
  const refined = basins.map(({ c, i }) => refine(theta0 + (i / SCAN) * 2 * Math.PI, c));
  const bestCost = Math.min(...refined.map((r) => r.cost));
  if (!(bestCost < currentCost - 0.0025)) return theta0;
  return refined
    .filter((r) => r.cost <= bestCost + 1e-6)
    .sort((a, b) => Math.abs(wrap(a.theta - theta0)) - Math.abs(wrap(b.theta - theta0)))[0].theta;
}

type SlotJoint = {
  owner: string;
  /** 槽中线上的点和方向（槽所在件的局部 XY） */
  origin: V;
  dir: V;
  /** 销在槽里可动的一段的两个端点（沿槽方向、从 origin 起，mm）；没给就是不限 */
  limits: [number, number] | null;
  pin: string;
  /** 销的位置（销所在件的局部 XY） */
  pinPt: V;
  /** 在槽里滑动的滑块：跟着销走、跟着槽转 */
  carrier: string | null;
  carrierPt: V | null;
};

function slotJointOf(m: Mate): SlotJoint | null {
  if (m.type !== SLOT_MATE_TYPE || m.entities.length < 2) return null;
  const [e0, e1, e2] = m.entities;
  const origin = localMm(e0), d = e0.direction, pinPt = localMm(e1);
  if (!origin || !d || d.length < 2 || !pinPt || !e0.componentId || !e1.componentId || e0.componentId === e1.componentId) return null;
  const len = Math.hypot(d[0], d[1]);
  if (!Number.isFinite(len) || len < 1e-9) return null;
  const lim = e0.limitsSI;
  const carrierPt = e2 ? localMm(e2) : null;
  return {
    owner: e0.componentId, origin, dir: { x: d[0] / len, y: d[1] / len },
    limits: lim && lim.length >= 2 && Number.isFinite(lim[0]) && Number.isFinite(lim[1]) ? [lim[0] * 1000, lim[1] * 1000] : null,
    pin: e1.componentId, pinPt,
    carrier: e2 && carrierPt && e2.componentId ? e2.componentId : null, carrierPt,
  };
}

type Rail = { ground: string; slider: string; origin: V; dir: V; sliderPt: V };

/** 机架-滑轨配合（和曲柄滑块用的是同一种） */
function sliderRails(s: HingeAssembly): Rail[] {
  const out: Rail[] = [];
  for (const m of s.mates) {
    if (m.suppressed || m.type !== SLIDER_MATE_TYPE || m.entities.length !== 2) continue;
    const [e0, e1] = m.entities;
    const line = localLineMm(e0), pt = localMm(e1);
    if (line && pt && e0.componentId && e1.componentId && e0.componentId !== e1.componentId) {
      out.push({ ground: e0.componentId, slider: e1.componentId, origin: line.origin, dir: line.dir, sliderPt: pt });
    }
  }
  return out;
}

/**
 * 销-槽机构：曲柄（销所在件）铰在机架上，销在槽里走。
 * lever 非空 = 导杆机构：槽所在件是铰在机架上的导杆，槽线过它的转轴；导杆后面可以挂「连杆-滑枕」，滑枕在机架滑轨上。
 * lever 为空 = 苏格兰轭：槽所在件自己沿机架滑轨平移，槽和滑轨垂直。
 */
type SlotBar = {
  ground: string;
  crank: string;
  /** 拨盘轴：机架局部 / 曲柄局部 */
  gOnCrank: V;
  crankOnG: V;
  slot: SlotJoint;
  lever: string | null;
  /** 导杆转轴：机架局部 / 导杆局部 */
  gOnLever: V;
  leverOnG: V;
  /** 沿机架滑轨走的件：轭机构的轭，或导杆后级的滑枕 */
  slider: string | null;
  sliderOnRail: V | null;
  /** 它的机架滑轨（机架局部 XY） */
  rail: { origin: V; dir: V } | null;
  /** 导杆-连杆-滑枕的连杆 */
  rod: string | null;
  leverOnRod: V | null;
  rodOnLever: V | null;
  rodOnSlider: V | null;
  sliderOnRod: V | null;
};

function findSlotBar(s: HingeAssembly): SlotBar | null {
  const slots = s.mates.map(slotJointOf).filter((x): x is SlotJoint => !!x);
  if (slots.length !== 1) return null;
  const slot = slots[0];
  const fixed = s.components.filter(c => c.fixed);
  if (fixed.length !== 1) return null;
  const ground = fixed[0].id;
  const comps = new Map(s.components.map(c => [c.id, c]));
  if (!comps.has(slot.owner) || !comps.has(slot.pin) || (slot.carrier && !comps.has(slot.carrier))) return null;
  const joints = hingeJoints(s);
  const touches = (j: Joint, id: string) => j.a === id || j.b === id;
  const otherOf = (j: Joint, id: string) => (j.a === id ? j.b : j.b === id ? j.a : null);
  const toGround = (id: string) => joints.find(j => touches(j, id) && touches(j, ground));
  const jCrank = toGround(slot.pin);
  if (!jCrank) return null;
  const out: SlotBar = {
    ground, crank: slot.pin, gOnCrank: endPt(jCrank, ground), crankOnG: endPt(jCrank, slot.pin), slot,
    lever: null, gOnLever: { x: 0, y: 0 }, leverOnG: { x: 0, y: 0 }, slider: null, sliderOnRail: null, rail: null,
    rod: null, leverOnRod: null, rodOnLever: null, rodOnSlider: null, sliderOnRod: null,
  };
  const rails = sliderRails(s).filter(r => r.ground === ground);
  const jLever = toGround(slot.owner);
  if (!jLever) {
    // 苏格兰轭：槽所在件自己沿机架滑轨平移
    const rail = rails.find(r => r.slider === slot.owner);
    if (!rail) return null;
    out.slider = slot.owner;
    out.sliderOnRail = rail.sliderPt;
    out.rail = { origin: rail.origin, dir: rail.dir };
    return out;
  }
  out.lever = slot.owner;
  out.gOnLever = endPt(jLever, ground);
  out.leverOnG = endPt(jLever, slot.owner);
  // 只认槽线过导杆转轴的导杆机构（槽不过转轴时销到转轴的距离不再只由方向决定，这里不解）
  const off = sub(slot.origin, out.leverOnG);
  if (Math.abs(off.x * slot.dir.y - off.y * slot.dir.x) > 1e-3) return null;
  // 导杆后面的「连杆-滑枕」：导杆上另一个铰点 → 连杆 → 滑枕，滑枕在机架滑轨上
  for (const j of joints) {
    if (!touches(j, slot.owner)) continue;
    const rod = otherOf(j, slot.owner)!;
    if (rod === ground || rod === slot.pin || rod === slot.carrier) continue;
    const jRam = joints.find(k => k !== j && touches(k, rod) && otherOf(k, rod) !== ground && otherOf(k, rod) !== slot.owner);
    if (!jRam) continue;
    const ram = otherOf(jRam, rod)!;
    const rail = rails.find(r => r.slider === ram);
    if (!rail) continue;
    out.rod = rod;
    out.leverOnRod = endPt(j, slot.owner);
    out.rodOnLever = endPt(j, rod);
    out.rodOnSlider = endPt(jRam, rod);
    out.sliderOnRod = endPt(jRam, ram);
    out.slider = ram;
    out.sliderOnRail = rail.sliderPt;
    out.rail = { origin: rail.origin, dir: rail.dir };
    break;
  }
  return out;
}

/** 按曲柄角组装销-槽机构：a 拨盘轴、b 销、c 导杆转轴、j 导杆上的连杆铰点、pin 滑枕铰点、slotAngle 槽在平面里的方向角。销出了槽的可动范围、连杆够不着滑轨时返回 null（卡住）。 */
type SlotAsm = { a: V; b: V; c: V | null; j: V | null; pin: V | null; railPoint: V | null; slotAngle: number; poses: Map<string, THREE.Matrix4> };

/** 导杆后级的滑枕铰点相对滑轨约束点的固定偏移（平面坐标）。滑枕铰点就是约束点时为零。 */
function slotPinOffset(s: HingeAssembly, plane: Plane, bar: SlotBar): V {
  if (!bar.slider || !bar.sliderOnRail || !bar.sliderOnRod) return { x: 0, y: 0 };
  const sm = matrixOf(s, bar.slider);
  return sub(to2(plane, world3(sm, bar.sliderOnRod)), to2(plane, world3(sm, bar.sliderOnRail)));
}

/** 按曲柄角组装销-槽机构。销出了槽的可动范围、连杆够不着滑轨时返回 null（卡住）。 */
function assembleSlot(s: HingeAssembly, bar: SlotBar, theta: number, offset: V): SlotAsm | null {
  const gM = matrixOf(s, bar.ground);
  const plane = planeOf(gM);
  const a = to2(plane, world3(gM, bar.gOnCrank));
  const r = dist(bar.crankOnG, bar.slot.pinPt);
  const b = add(a, { x: Math.cos(theta) * r, y: Math.sin(theta) * r });
  const poses = new Map<string, THREE.Matrix4>();
  poses.set(bar.crank, pose(plane, bar.crankOnG, bar.slot.pinPt, a, b, matrixOf(s, bar.crank)));
  const dir = (ang: number): V => ({ x: Math.cos(ang), y: Math.sin(ang) });
  const outOfSlot = (along: number) => {
    const lim = bar.slot.limits;
    return !!lim && (along < lim[0] - 1e-6 || along > lim[1] + 1e-6);
  };
  const rail = bar.rail ? { origin: to2(plane, world3(gM, bar.rail.origin)), dir: direction2(plane, gM, bar.rail.dir) } : null;

  if (!bar.lever) {
    // 轭：只平移不转，槽方向在平面里不变；沿导轨挪 t，让槽线正好穿过销
    const slider = bar.slider!, sliderOnRail = bar.sliderOnRail!, sliderM = matrixOf(s, slider);
    const railOrigin = rail!.origin, railDir = rail!.dir;
    const slotDir = direction2(plane, sliderM, bar.slot.dir);
    const slotOrigin = to2(plane, world3(sliderM, bar.slot.origin));
    const den = railDir.x * slotDir.y - railDir.y * slotDir.x;
    if (Math.abs(den) < 1e-9) return null;   // 槽和导轨平行：挪轭也追不上销
    const t = ((b.x - slotOrigin.x) * slotDir.y - (b.y - slotOrigin.y) * slotDir.x) / den;
    if (outOfSlot((b.x - slotOrigin.x - railDir.x * t) * slotDir.x + (b.y - slotOrigin.y - railDir.y * t) * slotDir.y)) return null;
    const cur = to2(plane, world3(sliderM, sliderOnRail));
    const railPoint = add(cur, { x: railDir.x * t, y: railDir.y * t });
    poses.set(slider, poseSliding(plane, sliderOnRail, railPoint, sliderM));
    return { a, b, c: null, j: null, pin: null, railPoint, slotAngle: 0, poses };
  }

  const leverM = matrixOf(s, bar.lever);
  const c = to2(plane, world3(gM, bar.gOnLever));
  const sigma = Math.atan2(bar.slot.dir.y, bar.slot.dir.x);
  const psi = Math.atan2(b.y - c.y, b.x - c.x);
  const dL = dir(sigma), dW = dir(psi);
  // 导杆：槽线必须过销 → 导杆方向 = 转轴指向销的方向，再减掉槽相对导杆局部 X 的偏角
  const leverNext = pose(plane, bar.leverOnG, add(bar.leverOnG, { x: dL.x * 10, y: dL.y * 10 }), c, add(c, { x: dW.x * 10, y: dW.y * 10 }), leverM);
  poses.set(bar.lever, leverNext);
  const slotDir = direction2(plane, leverNext, bar.slot.dir);
  const slotOrigin = to2(plane, world3(leverNext, bar.slot.origin));
  if (outOfSlot((b.x - slotOrigin.x) * slotDir.x + (b.y - slotOrigin.y) * slotDir.y)) return null;
  // 滑块：和导杆转同一个角（纯转动，不是绕导杆转轴），再把自己套销的点挪到销的新位置
  if (bar.slot.carrier) {
    const carrierM = matrixOf(s, bar.slot.carrier);
    const p = world3(poses.get(bar.crank)!, bar.slot.pinPt);
    const q = world3(carrierM, bar.slot.carrierPt!);
    const turn = wrapPi(compAngle(plane, leverNext) - compAngle(plane, leverM));
    poses.set(bar.slot.carrier, new THREE.Matrix4().makeTranslation(p.x, p.y, p.z)
      .multiply(new THREE.Matrix4().makeRotationAxis(plane.n, turn))
      .multiply(new THREE.Matrix4().makeTranslation(-q.x, -q.y, -q.z))
      .multiply(carrierM));
  }
  // 连杆-滑枕：滑枕铰点 = 以导杆上铰点为圆心、连杆长为半径的圆，和滑轨（平移过铰点偏移）的交点，取离当前近的那个
  if (bar.rod && bar.slider && bar.sliderOnRail && bar.sliderOnRod && bar.rodOnSlider && bar.leverOnRod && bar.rodOnLever && rail) {
    const j = to2(plane, world3(leverNext, bar.leverOnRod));
    const rodLen = dist(bar.rodOnLever, bar.rodOnSlider);
    const railOrigin = rail.origin, railDir = rail.dir;
    const rel = sub(sub(j, offset), railOrigin);
    const along = rel.x * railDir.x + rel.y * railDir.y;
    const px = rel.x - railDir.x * along, py = rel.y - railDir.y * along;
    const h2 = rodLen * rodLen - (px * px + py * py);
    if (h2 < -0.05) return null;
    const h = Math.sqrt(Math.max(0, h2));
    const sliderM = matrixOf(s, bar.slider);
    const cur = to2(plane, world3(sliderM, bar.sliderOnRail));
    const at = (t: number) => add(railOrigin, { x: railDir.x * t, y: railDir.y * t });
    const c1 = at(along + h), c2 = at(along - h);
    const railPoint = d2(c1, cur) <= d2(c2, cur) ? c1 : c2;
    const pin = add(railPoint, offset);
    poses.set(bar.rod, pose(plane, bar.rodOnLever, bar.rodOnSlider, j, pin, matrixOf(s, bar.rod)));
    poses.set(bar.slider, poseSliding(plane, bar.sliderOnRail, railPoint, sliderM));
    return { a, b, c, j, pin, railPoint, slotAngle: psi, poses };
  }
  return { a, b, c, j: null, pin: null, railPoint: null, slotAngle: psi, poses };
}

function slotDrivenLocals(bar: SlotBar, id: string): { local: V; solved: (asm: SlotAsm) => V }[] {
  if (id === bar.crank) return [
    { local: bar.crankOnG, solved: asm => asm.a },
    { local: bar.slot.pinPt, solved: asm => asm.b },
  ];
  if (bar.slot.carrier === id && bar.slot.carrierPt) return [{ local: bar.slot.carrierPt, solved: asm => asm.b }];
  if (!bar.lever) {
    if (id === bar.slider && bar.sliderOnRail) return [{ local: bar.sliderOnRail, solved: asm => asm.railPoint! }];
    return [];
  }
  if (id === bar.lever) {
    // 没挂连杆时用槽方向上离转轴 10mm 的点探转角
    const far = bar.leverOnRod ?? add(bar.leverOnG, { x: bar.slot.dir.x * 10, y: bar.slot.dir.y * 10 });
    const tip = (asm: SlotAsm) => asm.j ?? add(asm.c!, { x: Math.cos(asm.slotAngle) * 10, y: Math.sin(asm.slotAngle) * 10 });
    return [{ local: bar.leverOnG, solved: asm => asm.c! }, { local: far, solved: tip }];
  }
  if (id === bar.rod && bar.rodOnLever && bar.rodOnSlider) return [
    { local: bar.rodOnLever, solved: asm => asm.j! },
    { local: bar.rodOnSlider, solved: asm => asm.pin! },
  ];
  if (id === bar.slider && bar.sliderOnRail && bar.sliderOnRod) return [
    { local: bar.sliderOnRail, solved: asm => asm.railPoint! },
    { local: bar.sliderOnRod, solved: asm => asm.pin! },
  ];
  return [];
}

/** 销-槽机构的同一个投影求解：驱动件增量 → 曲柄角。曲柄、导杆、滑块、轭、连杆、滑枕都能拖。 */
function solveSlotBar<T extends HingeAssembly>(s: T, drivenId: string, delta: THREE.Matrix4, travel?: Travel): { snapshot: T; drivenDelta: THREE.Matrix4 } | null {
  const bar = findSlotBar(s);
  if (!bar) return null;
  const locals = slotDrivenLocals(bar, drivenId);
  if (!locals.length) return null;
  const gM = matrixOf(s, bar.ground);
  const plane = planeOf(gM);
  const a = to2(plane, world3(gM, bar.gOnCrank));
  const curB = to2(plane, world3(matrixOf(s, bar.crank), bar.slot.pinPt));
  const theta0 = Math.atan2(curB.y - a.y, curB.x - a.x);
  const offset = slotPinOffset(s, plane, bar);
  const requested = delta.clone().multiply(matrixOf(s, drivenId));
  const want = locals.map(slot => to2(plane, world3(requested, slot.local)));
  const cost = (theta: number) => {
    const asm = assembleSlot(s, bar, theta, offset);
    if (!asm) return Infinity;
    let e = 0;
    for (let i = 0; i < locals.length; i++) e += d2(want[i], locals[i].solved(asm));
    return e;
  };
  const asm = assembleSlot(s, bar, searchTheta(theta0, cost), offset);
  if (!asm) return { snapshot: s, drivenDelta: new THREE.Matrix4() };
  const before = matrixOf(s, drivenId);
  const after = asm.poses.get(drivenId) ?? before;
  const drivenDelta = after.clone().multiply(before.clone().invert());
  const auxiliary = propagateHinges(s, new Set(asm.poses.keys()), hingeJoints(s), asm.poses, plane, travel);
  if (auxiliary.failed) return { snapshot: s, drivenDelta: new THREE.Matrix4() };
  const components = s.components.map(c => {
    const m = asm.poses.get(c.id) ?? auxiliary.poses.get(c.id);
    return m ? { ...c, transformSI: matrixToTransformSI(m) } : c;
  });
  return { snapshot: { ...s, components }, drivenDelta };
}

/** 拨盘轴 / 槽轮轴是机架局部坐标；拨盘轴在拨盘自己零件局部里的点另存一个 */
type Geneva = { ground: string; crank: string; wheel: string; gOnCrank: V; crankOnG: V; pin: V; wheelOnG: V };

function findGeneva(s: HingeAssembly): Geneva | null {
  const joints = hingeJoints(s);
  const fixed = s.components.filter(c => c.fixed);
  if (fixed.length !== 1) return null;
  const ground = fixed[0].id;
  const touches = (j: Joint, id: string) => j.a === id || j.b === id;
  for (const m of s.mates) {
    if (m.suppressed || m.type !== GENEVA_MATE_TYPE || m.entities.length < 2) continue;
    const [e0, e1] = m.entities;
    const pin = localMm(e0);
    if (!pin || !e0.componentId || !e1.componentId || e0.componentId === e1.componentId) continue;
    const jC = joints.find(j => touches(j, e0.componentId) && touches(j, ground));
    const jW = joints.find(j => touches(j, e1.componentId) && touches(j, ground));
    if (!jC || !jW) continue;
    return { ground, crank: e0.componentId, wheel: e1.componentId, gOnCrank: endPt(jC, ground), crankOnG: endPt(jC, e0.componentId), pin, wheelOnG: endPt(jW, ground) };
  }
  return null;
}

/**
 * 拨盘从 theta0 走到 theta1，槽轮跟着圆销转过的角。theta1 − theta0 是拨盘实际走过的行程（可以跨好几圈）。
 * 圆销落在两个切点之间（拨盘角相对「拨盘轴→槽轮轴」不超过 90°−β）时径向槽才被带着走，这一段里槽轮转角 =
 * 圆销相对「轮心→拨盘轴」方向角的增量；其余时间停歇。只看方向角不够：圆销转到拨盘另一侧时方向角同样落在夹角里。
 * 分小步走，每一步里圆销在槽内的那一段精确截出来。整圈部分一圈一圈地算，不用把几圈都拆成小步。
 */
function genevaTurn(psiOf: (theta: number) => number, gamma: number, reach: number, theta0: number, theta1: number): number {
  const total = theta1 - theta0;
  const twoPi = 2 * Math.PI;
  if (Math.abs(total) > twoPi) {
    const full = Math.trunc(total / twoPi);
    return full * genevaTurn(psiOf, gamma, reach, theta0, theta0 + Math.sign(full) * twoPi)
      + genevaTurn(psiOf, gamma, reach, theta0, theta0 + (total - full * twoPi));
  }
  const n = Math.max(1, Math.ceil(Math.abs(total) / (Math.PI / 90)));
  let acc = 0;
  for (let k = 0; k < n; k++) {
    const ta = theta0 + (total * k) / n, tb = theta0 + (total * (k + 1)) / n;
    const ea = wrapPi(ta - gamma), eb = ea + (tb - ta);
    const lo = Math.max(Math.min(ea, eb), -reach), hi = Math.min(Math.max(ea, eb), reach);
    if (lo >= hi) continue;
    acc += psiOf(ta + (hi - ea)) - psiOf(ta + (lo - ea));
  }
  return acc;
}

/** 槽轮：beta = asin(圆销半径/中心距)。圆销进槽后径向槽始终指向圆销，出槽（过切点）槽轮停住。 */
function solveGeneva<T extends HingeAssembly>(s: T, drivenId: string, delta: THREE.Matrix4, travel?: Travel): { snapshot: T; drivenDelta: THREE.Matrix4 } | null {
  const g = findGeneva(s);
  if (!g || (drivenId !== g.crank && drivenId !== g.wheel)) return null;
  const gM = matrixOf(s, g.ground);
  const plane = planeOf(gM);
  const a = to2(plane, world3(gM, g.gOnCrank));
  const c = to2(plane, world3(gM, g.wheelOnG));
  const r = dist(g.crankOnG, g.pin), d = dist(a, c);
  if (r < 1e-9 || d < 1e-9 || r >= d) return null;
  const beta = Math.asin(r / d);
  const u = sub(a, c);
  const psiOf = (theta: number) => {
    const b = add(a, { x: Math.cos(theta) * r, y: Math.sin(theta) * r });
    const v = sub(b, c);
    return { b, psi: Math.atan2(u.x * v.y - u.y * v.x, u.x * v.x + u.y * v.y) };
  };
  const wheelM = matrixOf(s, g.wheel);
  const c3 = world3(gM, g.wheelOnG);
  const curB = to2(plane, world3(matrixOf(s, g.crank), g.pin));
  const theta0 = Math.atan2(curB.y - a.y, curB.x - a.x);
  const gamma = Math.atan2(c.y - a.y, c.x - a.x);
  const turn = (theta: number, along = true) => genevaTurn(t => psiOf(t).psi, gamma, Math.PI / 2 - beta, theta0, along ? theta : theta0 + wrapPi(theta - theta0));
  const wheelAt = (theta: number, along = true) => {
    const spin = turn(theta, along);
    return new THREE.Matrix4().makeTranslation(c3.x, c3.y, c3.z)
      .multiply(new THREE.Matrix4().makeRotationAxis(plane.n, spin))
      .multiply(new THREE.Matrix4().makeTranslation(-c3.x, -c3.y, -c3.z))
      .multiply(wheelM);
  };
  const requested = delta.clone().multiply(matrixOf(s, drivenId));
  let theta: number;
  if (drivenId === g.crank) {
    const want = to2(plane, world3(requested, g.pin));
    theta = searchTheta(theta0, t => d2(want, psiOf(t).b));
    // 槽轮转角和拨盘怎么走到这儿有关（进槽才走、停歇段不走）：页面里电机每帧都是从基准位姿直接解到目标角，
    // 目标离基准超过半圈时最短路径是倒着绕的，槽轮会摆到错的位置。有电机真正转过的角就按它走。
    if (travel) {
      const along = travel.axis.dot(plane.n);
      const end = theta0 + (travel.deg * Math.PI / 180) * Math.sign(along);
      if (Math.abs(along) > 0.9 && Math.abs(wrapPi(end - theta)) < 1e-3) theta = end;
    }
  } else {
    // 拖槽轮：只有圆销在槽里的时候它才推得动拨盘；停歇段怎么拖都停在原处。探针取槽轮局部 +X 上 30mm 的点
    const probe: V = { x: 30, y: 0 };
    const want = to2(plane, world3(requested, probe));
    theta = searchTheta(theta0, t => d2(want, to2(plane, world3(wheelAt(t, false), probe))));
  }
  const poses = new Map<string, THREE.Matrix4>();
  poses.set(g.crank, pose(plane, g.crankOnG, g.pin, a, psiOf(theta).b, matrixOf(s, g.crank)));
  poses.set(g.wheel, wheelAt(theta, drivenId === g.crank));
  const before = matrixOf(s, drivenId);
  const drivenDelta = poses.get(drivenId)!.clone().multiply(before.clone().invert());
  const auxiliary = propagateHinges(s, new Set(poses.keys()), hingeJoints(s), poses, plane, travel);
  if (auxiliary.failed) return { snapshot: s, drivenDelta: new THREE.Matrix4() };
  const components = s.components.map(c => {
    const m = poses.get(c.id) ?? auxiliary.poses.get(c.id);
    return m ? { ...c, transformSI: matrixToTransformSI(m) } : c;
  });
  return { snapshot: { ...s, components }, drivenDelta };
}

type UJoint = {
  driver: string;
  driven: string;
  spider: string | null;
  driverCenter: THREE.Vector3;
  drivenCenter: THREE.Vector3;
  spiderCenter: THREE.Vector3;
  driverAxis: THREE.Vector3;
  drivenAxis: THREE.Vector3;
  driverArm: THREE.Vector3;
  drivenArm: THREE.Vector3;
};

function uJointsOf(s: HingeAssembly): UJoint[] {
  const out: UJoint[] = [];
  for (const m of s.mates) {
    if (m.suppressed || m.type !== UJOINT_MATE_TYPE || m.entities.length < 2) continue;
    const [e0, e1, e2] = m.entities;
    const vec = (a: number[] | undefined) =>
      a && a.length >= 3 && a[0] * a[0] + a[1] * a[1] + a[2] * a[2] > 1e-12 ? new THREE.Vector3(a[0], a[1], a[2]).normalize() : null;
    const point = (e?: Ent) => e && e.parametersFrame === "local" && e.parametersSI && e.parametersSI.length >= 3 && [0, 1, 2].every(i => Number.isFinite(e.parametersSI![i]))
      ? new THREE.Vector3(e.parametersSI[0] * 1000, e.parametersSI[1] * 1000, e.parametersSI[2] * 1000) : null;
    const driverAxis = vec(m.driverAxis), drivenAxis = vec(m.drivenAxis), driverArm = vec(m.driverArm), drivenArm = vec(m.drivenArm);
    if (!driverAxis || !drivenAxis || !driverArm || !drivenArm || !e0?.componentId || !e1?.componentId || e0.componentId === e1.componentId) continue;
    const driverCenter = point(e0), drivenCenter = point(e1);
    if (!driverCenter || !drivenCenter) continue;
    const spider = e2?.componentId && e2.componentId !== e0.componentId && e2.componentId !== e1.componentId ? e2.componentId : null;
    out.push({
      driver: e0.componentId, driven: e1.componentId, spider,
      driverCenter, drivenCenter, spiderCenter: (spider && point(e2!)) || new THREE.Vector3(),
      driverAxis, drivenAxis, driverArm, drivenArm,
    });
  }
  return out;
}

/**
 * 输入叉从 M0 走到 M1，输出叉和十字轴跟着走：输出叉臂方向 = n2 × a1（同时垂直输出轴和输入叉臂），十字轴两臂分别对齐两者。
 * 分步走（每步不超过 15°）：输出叉臂方向有 ± 两个候选，一步跨过 90° 会取到镜像那一个。
 */
function followUJoint(s: HingeAssembly, u: UJoint, M0: THREE.Matrix4, M1: THREE.Matrix4): { out: THREE.Matrix4; spider: THREE.Matrix4 | null } | null {
  let out = matrixOf(s, u.driven);
  const n2 = u.drivenAxis.clone().transformDirection(out);
  const p0 = new THREE.Vector3(), p1 = new THREE.Vector3(), scl = new THREE.Vector3();
  const q0 = new THREE.Quaternion(), q1 = new THREE.Quaternion();
  M0.decompose(p0, q0, scl);
  M1.decompose(p1, q1, scl);
  const angle = 2 * Math.acos(Math.min(1, Math.abs(q1.clone().multiply(q0.clone().invert()).w)));
  const steps = Math.max(1, Math.ceil(angle / (Math.PI / 12)));
  const M = new THREE.Matrix4();
  let spider: THREE.Matrix4 | null = null;
  for (let k = 1; k <= steps; k++) {
    const t = k / steps;
    M.compose(p0.clone().lerp(p1, t), q0.clone().slerp(q1, t), scl);
    const a1 = u.driverArm.clone().transformDirection(M);
    const a2 = new THREE.Vector3().crossVectors(n2, a1);
    if (a2.lengthSq() < 1e-12) return null;   // 输入叉臂和输出轴平行：万向节装不出来
    a2.normalize();
    const armNow = u.drivenArm.clone().transformDirection(out);
    if (a2.dot(armNow) < 0) a2.negate();
    const turn = Math.atan2(n2.dot(new THREE.Vector3().crossVectors(armNow, a2)), armNow.dot(a2));
    const o = u.driverCenter.clone().applyMatrix4(M);
    out = new THREE.Matrix4().makeTranslation(o.x, o.y, o.z)
      .multiply(new THREE.Matrix4().makeRotationAxis(n2, turn))
      .multiply(new THREE.Matrix4().makeTranslation(-o.x, -o.y, -o.z))
      .multiply(out);
    if (u.spider) {
      spider = new THREE.Matrix4().makeBasis(a1, a2, new THREE.Vector3().crossVectors(a1, a2));
      const at = u.spiderCenter.clone().applyMatrix4(spider);
      spider.setPosition(o.clone().sub(at));
    }
  }
  return { out, spider };
}

/** 万向节（可以首尾相接）：驱动件增量 → 绕输入轴的转角 → 沿配合一条条往外传。输入叉、输出叉、十字轴都能拖。 */
function solveUJoints<T extends HingeAssembly>(s: T, drivenId: string, delta: THREE.Matrix4): { snapshot: T; drivenDelta: THREE.Matrix4 } | null {
  const joints = uJointsOf(s);
  const owner = joints.find(u => u.driver === drivenId || u.driven === drivenId || u.spider === drivenId);
  if (!owner) return null;
  const current = matrixOf(s, drivenId);
  const requested = delta.clone().multiply(current);
  const seeds = new Map<string, THREE.Matrix4>();
  const stall: { snapshot: T; drivenDelta: THREE.Matrix4 } | null = { snapshot: s, drivenDelta: new THREE.Matrix4() };
  if (owner.driver === drivenId) {
    seeds.set(drivenId, requested);
  } else {
    // 拖的是输出叉或十字轴：把它上面的探针点投影回输入轴的转角
    const M0 = matrixOf(s, owner.driver);
    const n1 = owner.driverAxis.clone().transformDirection(M0);
    const o = owner.driverCenter.clone().applyMatrix4(M0);
    const own = drivenId === owner.driven;
    const center = own ? owner.drivenCenter : owner.spiderCenter;
    const probe = [center, center.clone().addScaledVector(own ? owner.drivenArm : new THREE.Vector3(1, 0, 0), 30), center.clone().addScaledVector(own ? owner.drivenAxis : new THREE.Vector3(0, 1, 0), 30)];
    const want = probe.map(p => p.clone().applyMatrix4(requested));
    const spinAt = (angle: number) => new THREE.Matrix4().makeTranslation(o.x, o.y, o.z)
      .multiply(new THREE.Matrix4().makeRotationAxis(n1, angle))
      .multiply(new THREE.Matrix4().makeTranslation(-o.x, -o.y, -o.z));
    const angle = searchTheta(0, deg => {
      const r = followUJoint(s, owner, M0, spinAt(deg).multiply(M0));
      const m = own ? r?.out : r?.spider;
      if (!m) return Infinity;
      let e = 0;
      for (let i = 0; i < probe.length; i++) e += probe[i].clone().applyMatrix4(m).distanceToSquared(want[i]);
      return e;
    });
    if (angle === 0) return stall;
    seeds.set(owner.driver, spinAt(angle).multiply(M0));
  }
  // 沿万向节配合往外传：输入件已有新位姿的那一条先走，双万向节的中间轴由此带动第二节
  for (let pass = 0; pass <= joints.length; pass++) {
    let changed = false;
    for (const u of joints) {
      const to = seeds.get(u.driver);
      if (!to || seeds.has(u.driven)) continue;
      const r = followUJoint(s, u, matrixOf(s, u.driver), to);
      if (!r) return stall;
      seeds.set(u.driven, r.out);
      if (u.spider && r.spider) seeds.set(u.spider, r.spider);
      changed = true;
    }
    if (!changed) break;
  }
  const components = s.components.map(c => {
    const m = seeds.get(c.id);
    return m ? { ...c, transformSI: matrixToTransformSI(m) } : c;
  });
  return { snapshot: { ...s, components }, drivenDelta: seeds.get(drivenId)!.clone().multiply(current.clone().invert()) };
}

const ASSEMBLY_AXIS_CHANNELS = ["tx", "ty", "tz", "rx", "ry", "rz"] as const;
export type AssemblyAxisChannel = typeof ASSEMBLY_AXIS_CHANNELS[number];

/** 和装配面板同一套全局轴：平移沿世界轴，旋转绕零件原点的世界轴。 */
export function assemblyAxisProbe(origin: THREE.Vector3, channel: AssemblyAxisChannel): THREE.Matrix4 {
  if (channel[0] === "t") {
    const amount = 2;
    return new THREE.Matrix4().makeTranslation(channel === "tx" ? amount : 0, channel === "ty" ? amount : 0, channel === "tz" ? amount : 0);
  }
  const axis = channel === "rx" ? new THREE.Vector3(1, 0, 0) : channel === "ry" ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(0, 0, 1);
  const rotation = new THREE.Matrix4().makeRotationAxis(axis, (2 * Math.PI) / 180);
  return new THREE.Matrix4()
    .makeTranslation(origin.x, origin.y, origin.z)
    .multiply(rotation)
    .multiply(new THREE.Matrix4().makeTranslation(-origin.x, -origin.y, -origin.z));
}

/** 与提交移动时的「没动」判定一致：平移 < 1e-4.5 mm 且转角 < 1e-6 rad。 */
export function rigidDeltaMoves(delta: THREE.Matrix4): boolean {
  const pos = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  delta.decompose(pos, quat, new THREE.Vector3());
  const angle = 2 * Math.acos(Math.min(1, Math.abs(quat.w)));
  return pos.lengthSq() >= 1e-9 || angle >= 1e-6;
}

/** 铰链销轴在世界坐标里的方向。平面铰链的局部点在零件 XY 上，销轴就是机架的局部 Z。 */
export function hingePinAxis(s: HingeAssembly, drivenId: string): THREE.Vector3 | null {
  const bar = findFourBar(s, drivenId);
  const slider = findSliderCrank(s);
  let ground = bar && (drivenId === bar.l1 || drivenId === bar.l2 || drivenId === bar.coupler)
    ? bar.ground
    : slider && (drivenId === slider.crank || drivenId === slider.coupler || drivenId === slider.slider)
      ? slider.ground
      : null;
  if (!ground) {
    // 开链：驱动件铰在别的零件上（齿轮、行星架），销轴取对方件的局部 Z
    for (const j of hingeJoints(s)) {
      if (j.a !== drivenId && j.b !== drivenId) continue;
      ground = j.a === drivenId ? j.b : j.a;
      break;
    }
  }
  if (!ground) {
    // 高副平面机构（导杆、苏格兰轭、槽轮）：销轴同样是机架局部 Z；没有铰链的滑块、轭也走这里
    for (const m of s.mates) {
      if (m.suppressed || (m.type !== SLOT_MATE_TYPE && m.type !== GENEVA_MATE_TYPE)) continue;
      if (!m.entities.some(e => e.componentId === drivenId)) continue;
      const fixed = s.components.filter(c => c.fixed);
      if (fixed.length === 1) ground = fixed[0].id;
      break;
    }
  }
  if (!ground) {
    // 万向节：输入叉和十字轴跟输入轴的那一个转动，输出叉跟输出轴的那一个转动
    for (const u of uJointsOf(s)) {
      const followsInput = u.driver === drivenId || u.spider === drivenId;
      if (!followsInput && u.driven !== drivenId) continue;
      return (followsInput ? u.driverAxis : u.drivenAxis).clone().transformDirection(matrixOf(s, followsInput ? u.driver : u.driven));
    }
  }
  if (!ground) return null;
  const m = matrixOf(s, ground);
  const axis = new THREE.Vector3(m.elements[8], m.elements[9], m.elements[10]);
  if (axis.lengthSq() < 1e-12) return new THREE.Vector3(0, 0, 1);
  return axis.normalize();
}

/**
 * 四杆浮动件上，哪个全局控制轴本身就是剩下的自由度。
 * 铰链把销钉钉在平面里，平移不是刚体自由度：求解器虽然能把移 X、移 Y 投影成曲柄转角，按钮仍然灰掉。
 * 只放开与销轴平行的那一个转动（销轴沿世界 Z 时是转 Z；沿别的世界轴就只放开那一根）。
 * 销轴不跟任一世界轴重合时，三个转动都不是这个控制本身，全部灰掉。不在这套铰链里返回 null。
 */
export function hingeAxisMoves(s: HingeAssembly, drivenId: string): Record<AssemblyAxisChannel, boolean> | null {
  const axis = hingePinAxis(s, drivenId);
  if (!axis) return null;
  const world: Record<"rx" | "ry" | "rz", THREE.Vector3> = {
    rx: new THREE.Vector3(1, 0, 0),
    ry: new THREE.Vector3(0, 1, 0),
    rz: new THREE.Vector3(0, 0, 1),
  };
  const moves: Record<AssemblyAxisChannel, boolean> = { tx: false, ty: false, tz: false, rx: false, ry: false, rz: false };
  for (const channel of ["rx", "ry", "rz"] as const) {
    if (Math.abs(axis.dot(world[channel])) > 0.999) moves[channel] = true;
  }
  return moves;
}
