// 平面铰链四杆：封建3D 现有配合只锁重合平面，没有转动副。
// 一条 feudal3dHINGE 把两个零件上的局部点（米，parametersFrame=local）钉在一起，只允许绕机架局部 Z（销轴）转。
// 四个铰链围成「一个固定件 + 两根接地杆 + 一根连杆」时，只剩绕销轴的一个转动。拖动仍会投影到曲柄转角，但控制轴只放开这个转动本身。
import * as THREE from "three";
import { matrixToTransformSI, worldMatrix } from "./feudal3dNative";

export const HINGE_MATE_TYPE = "feudal3dHINGE";
export const SLIDER_MATE_TYPE = "feudal3dSLIDER";
/** 齿轮/带轮速比：entities[0]=参照件，entities[1]=从动件，ratio=θ从动变化量/θ参照变化量（外啮合为负） */
export const RATIO_MATE_TYPE = "feudal3dRATIO";

type V = { x: number; y: number };
type Ent = { componentId: string; parametersSI?: number[]; parametersFrame?: string; direction?: number[] };
type Mate = { type: string; suppressed?: boolean; entities: Ent[]; ratio?: number; dimensionSI?: number };
type Comp = { id: string; fixed: boolean; transformSI?: number[] };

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
): PropagatedHinges {
  const matrices = new Map(s.components.map(c => [c.id, seed.get(c.id) ?? matrixOf(s, c.id)]));
  const angle0 = new Map(s.components.map(c => [c.id, compAngle(plane, matrixOf(s, c.id))]));
  const ratios = ratioMatesOf(s);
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

  for (let pass = 0; pass < 10 && !failed; pass++) {
    let changed = false;
    for (const comp of s.components) {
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
        const dAng = drives.length
          ? drives[0].k * wrapPi(compAngle(plane, matrices.get(drives[0].other)!) - angle0.get(drives[0].other)!)
          : 0;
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
    if (!changed) break;
  }
  return { poses: solved, failed };
}

/**
 * 主四杆闭环外的附加铰接件：滚子只有一个铰点（转动本身就是局部自由度，姿态任意），
 * 平行副连杆有两个铰点（它的约束和主连杆重复，是虚约束）。主环解完后按当前铰点把它们带到位；
 * 否则这些被动件会留在原地，应用内电机一走销钉就脱开。
 */
function solveAuxiliaryHinges(s: HingeAssembly, bar: Bar, core: Map<string, THREE.Matrix4>, plane: Plane): PropagatedHinges {
  const coreIds = new Set([bar.ground, bar.l1, bar.l2, bar.coupler]);
  return propagateHinges(s, coreIds, bar.joints, core, plane);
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
  let best = theta0, bestCost = cost(theta0);
  const currentCost = bestCost;
  for (let i = 0; i < 180; i++) {
    const theta = theta0 + (i / 180) * Math.PI * 2;
    const c = cost(theta);
    if (c < bestCost) { bestCost = c; best = theta; }
  }
  let step = (2 * Math.PI) / 180;
  for (let k = 0; k < 14; k++) {
    step *= 0.5;
    const left = cost(best - step), right = cost(best + step);
    if (left < bestCost && left <= right) { best -= step; bestCost = left; }
    else if (right < bestCost) { best += step; bestCost = right; }
  }
  if (!(bestCost < currentCost - 0.0025)) best = theta0;
  const asm = assembleSlider(s, bar, best, branch, offset);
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
function solveOpenChain<T extends HingeAssembly>(s: T, drivenId: string, delta: THREE.Matrix4): { snapshot: T; drivenDelta: THREE.Matrix4 } | null {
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
  const aux = propagateHinges(s, anchored, joints, seed, plane);
  const components = s.components.map(c => {
    const m = seed.get(c.id) ?? aux.poses.get(c.id);
    return m ? { ...c, transformSI: matrixToTransformSI(m) } : c;
  });
  return { snapshot: { ...s, components }, drivenDelta };
}

/**
 * 把驱动件上的刚体增量投影到机构的广义坐标。
 * 不在这套铰链里的零件返回 null，调用方继续走原来的重合配合。
 * 自由移动开关不放开铰链：销钉必须留在孔里。
 */
export function solvePlanarHinges<T extends HingeAssembly>(s: T, drivenId: string, delta: THREE.Matrix4): { snapshot: T; drivenDelta: THREE.Matrix4 } | null {
  return solveFourBarHinges(s, drivenId, delta) ?? solveSliderCrank(s, drivenId, delta) ?? solveOpenChain(s, drivenId, delta);
}

function solveFourBarHinges<T extends HingeAssembly>(s: T, drivenId: string, delta: THREE.Matrix4): { snapshot: T; drivenDelta: THREE.Matrix4 } | null {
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
  const requested = delta.clone().multiply(matrixOf(s, drivenId));
  const want = locals.map(slot => to2(plane, world3(requested, slot.local)));
  const cost = (theta: number) => {
    const asm = assemble(s, bar, theta, branch, curC, parallelOpen);
    if (!asm) return Infinity;
    let e = 0;
    for (let i = 0; i < locals.length; i++) e += d2(want[i], locals[i].solved(asm));
    return e;
  };
  let best = theta0, bestCost = cost(theta0);
  const currentCost = bestCost;
  for (let i = 0; i < 180; i++) {
    const theta = theta0 + (i / 180) * Math.PI * 2;
    const c = cost(theta);
    if (c < bestCost) { bestCost = c; best = theta; }
  }
  let step = (2 * Math.PI) / 180;
  for (let k = 0; k < 14; k++) {
    step *= 0.5;
    const left = cost(best - step), right = cost(best + step);
    if (left < bestCost && left <= right) { best -= step; bestCost = left; }
    else if (right < bestCost) { best += step; bestCost = right; }
  }
  // 改善不到 0.05mm 就保持当前转角，避免拖动噪声把杆抖开。
  if (!(bestCost < currentCost - 0.0025)) best = theta0;
  const asm = assemble(s, bar, best, branch, curC, parallelOpen);
  if (!asm) return { snapshot: s, drivenDelta: new THREE.Matrix4() };
  const before = matrixOf(s, drivenId);
  const after = asm.poses.get(drivenId) ?? before;
  const drivenDelta = after.clone().multiply(before.clone().invert());
  const auxiliary = solveAuxiliaryHinges(s, bar, asm.poses, plane);
  if (auxiliary.failed) return { snapshot: s, drivenDelta: new THREE.Matrix4() };
  const components = s.components.map(c => {
    const m = asm.poses.get(c.id) ?? auxiliary.poses.get(c.id);
    return m ? { ...c, transformSI: matrixToTransformSI(m) } : c;
  });
  return { snapshot: { ...s, components }, drivenDelta };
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
