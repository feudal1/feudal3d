import fs from "node:fs/promises";
import path from "node:path";
import * as THREE from "three";
import Module from "manifold-3d";
import { bodyGeometry, matrixToTransformSI, worldMatrix, type NativeBody } from "../src/feudal3dNative.ts";
import { checkInterferences, type InterferenceMesh } from "../src/feudal3dSolidKernel.ts";
import { evaluateNativeBody } from "../src/feudal3dSolidKernel.ts";
import type { AssemblySnapshot } from "../src/Feudal3dAssembly.tsx";

// Run: npx tsx scripts/build-quadruped.mts [absolute-output.f3d.json]
// 四足版：复用六足关节/舵机包络/髋桥/脚掌模板，4 腿平地行走定位，
// 雷达（YDLIDAR X3 Pro）+ IMU + USB 相机按占位安装。小腿单件化，
// 无中段夹板；机身单件底盘 + 单层舱。全部打印件 ≤250mm。
const output = process.argv[2] || "E:/code/feudal3d/examples/quadruped/quadruped.f3d.json";
const isDevLayout = /quadruped-dev/i.test(path.basename(output));
const kernel = await Module();
kernel.setup();
type V = [number, number, number];
type Loop = number[][];
const C = { shell: "#dce3e9", frame: "#344855", accent: "#d97a39", dark: "#202c36", metal: "#91a5b4", rubber: "#34423f", blue: "#397b9d", glass: "#367b99", pcb: "#21665a" };
const project: AssemblySnapshot = {
  format: "feudal3d-assembly-2", name: "四足机器人 · 平地行走版（雷达+IMU+相机）", sourcePath: output,
  configuration: "默认", capturedAt: new Date().toISOString(), components: [], parts: {}, mates: [], motors: [], purchased: [], interferenceRules: [],
  warnings: [
    "四足12舵机：HTD-45H偏航×4、HTD-85H髋/膝×8，复用六足同型号包络与关节结构；舵机外形、安装孔距仍是待实物复测的包络占位。",
    "定位平地行走，不含爬梯要求；小腿改单件220mm（六足的两段式+中段夹板是300mm爬梯构型），打印件单件≤250mm。",
    "髋桥侧墙盘栓和小腿-t膝后盘栓为让M2.5×5探进盘面>3mm，沉孔底栓层仅0.5mm；若打印/装配强度不足，需改用更长螺丝或重排钳口缝。",
    "YDLIDAR X3 Pro雷达、前向USB相机、MPU6050 IMU按占位布置；雷达/相机安装孔、IMU固定孔位待实物到货复测。",
    "3S电池在顶盖上方绑带固定（绑带穿过顶盖长槽）；幻尔控制板、树莓派4B、IMU在舱内；电池实测43×133×27已入包络，绑带长度按实扣。",
    "当前姿态通过零实体干涉检查；完整关节扫掠、步态、实物扭矩与孔位均未验收，结构方案不是成品验证。",
  ],
};
if (isDevLayout) {
  project.name = "四足机器人 · 改型草案（身后三层电控）";
  project.warnings.unshift(
    "dev 草案（quadruped-dev.f3d.json）：舱内 3S 电池 + 身后打印件「身后三层电控台」——下层幻尔舵机板、中层树莓派 4B、上层雷达 USB 转接板（45×24）；转接板安装孔为占位，到货复测。",
  );
}
const templates = new Map<string, { bodies: NativeBody[]; printed: boolean }>();
// n默认96段：32段在小孔(Ø3级)上碎成多边形，测量拾取/读数都难看
function circle(r: number, cx = 0, cy = 0, n = 96): Loop {
  return Array.from({ length: n }, (_, i) => [cx + r * Math.cos(i * 2 * Math.PI / n), cy + r * Math.sin(i * 2 * Math.PI / n)]);
}
function rect(w: number, h: number, cx = 0, cy = 0): Loop { return [[cx-w/2,cy-h/2],[cx+w/2,cy-h/2],[cx+w/2,cy+h/2],[cx-w/2,cy+h/2]]; }
function chamfer(w: number, h: number, d = 6, cx = 0, cy = 0): Loop {
  return [[-w/2+d,-h/2],[w/2-d,-h/2],[w/2,-h/2+d],[w/2,h/2-d],[w/2-d,h/2],[-w/2+d,h/2],[-w/2,h/2-d],[-w/2,-h/2+d]].map(([x,y])=>[x+cx,y+cy]);
}
// 圆角矩形轮廓：四角 r 圆弧，消应力集中
function rounded(w: number, h: number, r: number, cx = 0, cy = 0, n = 16): Loop {
  const pts: number[][] = [];
  for (const [x, y, a0] of [[w/2-r,h/2-r,0],[-w/2+r,h/2-r,Math.PI/2],[-w/2+r,-h/2+r,Math.PI],[w/2-r,-h/2+r,-Math.PI/2]] as const)
    for (let i = 0; i <= n; i++) { const a = a0 + (i/n)*Math.PI/2; pts.push([cx + x + r*Math.cos(a), cy + y + r*Math.sin(a)]); }
  return pts;
}
// ---- 轮廓并集：凸耳片并进板轮廓画成一条线，接驳处外倒圆（免特征间碎边/接缝） ----
type Pt = [number, number];
function segX(a1: Pt, a2: Pt, b1: Pt, b2: Pt) {
  const dx = a2[0]-a1[0], dy = a2[1]-a1[1], ex = b2[0]-b1[0], ey = b2[1]-b1[1];
  const d = dx*ey - dy*ex; if (Math.abs(d) < 1e-12) return null;
  const t = ((b1[0]-a1[0])*ey - (b1[1]-a1[1])*ex) / d, s = ((b1[0]-a1[0])*dy - (b1[1]-a1[1])*dx) / d;
  if (t < -1e-9 || t > 1+1e-9 || s < -1e-9 || s > 1+1e-9) return null;
  return [a1[0]+dx*t, a1[1]+dy*t] as Pt;
}
function inPoly(p: Pt, poly: Loop) {
  let c = false;
  for (let i = 0, j = poly.length-1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a[1]>p[1]) !== (b[1]>p[1]) && p[0] < (b[0]-a[0])*(p[1]-a[1])/(b[1]-a[1])+a[0]) c = !c;
  }
  return c;
}
// 沿CCW折线从 x0(边e0上) 走到 x1(边e1上)，收中间整顶点
function walkChain(poly: Loop, e0: number, p0: Pt, e1: number, p1: Pt): Loop {
  const pts: Loop = [p0]; let e = e0;
  while (e !== e1) { e = (e+1) % poly.length; pts.push(poly[e]); }
  pts.push(p1); return pts;
}
type MarkedPt = { p: Pt; j?: boolean; t?: boolean; r?: number };
/** tab凸耳片并入base轮廓：恰有2交点剪掉base落在tab内的链、接tab外凸链；接驳点标j、tab外凸顶点标t。
 *  两段链方向必须首尾相接且tab链外凸——交点近时顶点内/外判据不可靠，改采边中点。 */
function mergeTab(base: MarkedPt[], tab: Loop): MarkedPt[] {
  const xs: { ai: number; bi: number; p: Pt }[] = [];
  const b = base.map(v => v.p);
  for (let ai = 0; ai < b.length; ai++) for (let bi = 0; bi < tab.length; bi++) {
    const x = segX(b[ai], b[(ai+1)%b.length], tab[bi], tab[(bi+1)%tab.length]);
    if (x) xs.push({ ai, bi, p: x });
  }
  if (xs.length !== 2) return base;
  const [x0, x1] = xs;
  const chainsInside = (ch: Loop, poly: Loop) => ch.slice(1,-1).some(p => inPoly(p, poly)) || ch.slice(0,-1).some((p, i) => {
    const q = ch[i+1]; return [0.25,0.5,0.75].some(k => inPoly([p[0]+(q[0]-p[0])*k, p[1]+(q[1]-p[1])*k], poly));
  });
  // 舌片包角时并集边界走tab反向段，正反两向都试；连通+外凸+base不穿tab三项定唯一解
  const bChains = [walkChain(b, x0.ai, x0.p, x1.ai, x1.p), walkChain(b, x1.ai, x1.p, x0.ai, x0.p)];
  const tChains = [walkChain(tab, x0.bi, x0.p, x1.bi, x1.p), walkChain(tab, x1.bi, x1.p, x0.bi, x0.p)];
  tChains.push([...tChains[0]].reverse(), [...tChains[1]].reverse());
  const signedArea = (l: Loop) => l.reduce((s, p, i) => { const q = l[(i+1)%l.length]; return s + p[0]*q[1] - q[0]*p[1]; }, 0) / 2;
  for (const keepB of bChains) for (const keepT of tChains) {
    const need0 = keepB[keepB.length-1];
    if (Math.hypot(need0[0]-keepT[0][0], need0[1]-keepT[0][1]) > 1e-6) continue; // 方向必须接上
    if (!keepT.slice(1,-1).some(p => !inPoly(p, b))) continue; // tab链必须含外凸顶点
    if (chainsInside(keepB, tab)) continue; // 保留的base链不能穿tab内部
    const merged: Loop = [...keepB, ...keepT.slice(1,-1)];
    if (signedArea(merged) < 0) continue; // 并集轮廓必须CCW
    const out = keepB.map((p, i) => {
      const m: MarkedPt = { ...(base[b.indexOf(p)] ?? {}), p };
      if (i === 0 || i === keepB.length-1) m.j = true; // 非端点不写j，保留既有标记
      return m;
    });
    for (const p of keepT.slice(1,-1)) out.push({ p, t: true });
    return out;
  }
  return base;
}
/** 折线顶点插圆角：切点沿折线回走/前走 d 距离（跨过微段顶点，不受紧邻采样点限位） */
const n2 = (a: Pt): Pt => { const l = Math.hypot(a[0], a[1]) || 1; return [a[0]/l, a[1]/l]; };
/** 从折线 i 点沿 dir=-1/+1 走 dist 距离，返回落点与消耗顶点数 */
function walkDist(b: Loop, i: number, dir: 1 | -1, dist: number): { p: Pt; consumed: number } {
  let cur = b[i], idx = i, left = dist, consumed = 0;
  for (let guard = 0; guard < b.length; guard++) {
    const ni = (idx + dir + b.length) % b.length;
    const seg = Math.hypot(b[ni][0]-cur[0], b[ni][1]-cur[1]);
    consumed++;
    if (seg >= left) { const k = left/seg; return { p: [cur[0]+(b[ni][0]-cur[0])*k, cur[1]+(b[ni][1]-cur[1])*k], consumed }; }
    left -= seg; cur = b[ni]; idx = ni;
  }
  return { p: cur, consumed };
}
function filletAt(b: Loop, i: number, r: number): { arc: Loop; backN: number; nextI: number } | null {
  const v = b[i], n = b.length;
  let ib = (i - 1 + n) % n, inx = (i + 1) % n, guard = 0;
  while (ib !== i && Math.hypot(b[ib][0]-v[0], b[ib][1]-v[1]) < 1e-6 && guard++ < n) ib = (ib - 1 + n) % n;
  guard = 0;
  while (inx !== i && Math.hypot(b[inx][0]-v[0], b[inx][1]-v[1]) < 1e-6 && guard++ < n) inx = (inx + 1) % n;
  if (ib === i || inx === i) return null;
  const u1 = n2([b[ib][0]-v[0], b[ib][1]-v[1]]), u2 = n2([b[inx][0]-v[0], b[inx][1]-v[1]]);
  const alpha = Math.acos(Math.max(-1, Math.min(1, u1[0]*u2[0]+u1[1]*u2[1])));
  if (alpha < 0.1 || alpha > Math.PI-0.1) return null;
  const d = r/Math.tan(alpha/2); // 切点距离不设帽——半径该多大就回走多远，边不够长时walkDist自然截到端点
  const back = walkDist(b, i, -1, d), fwd = walkDist(b, i, 1, d);
  const t1 = back.p, t2 = fwd.p;
  const bi = n2([u1[0]+u2[0], u1[1]+u2[1]]);
  const c: Pt = [v[0]+bi[0]*d/Math.cos(alpha/2), v[1]+bi[1]*d/Math.cos(alpha/2)];
  const rr = Math.hypot(t1[0]-c[0], t1[1]-c[1]);
  const a1 = Math.atan2(t1[1]-c[1], t1[0]-c[0]), a2 = Math.atan2(t2[1]-c[1], t2[0]-c[0]);
  let da = a2-a1; while (da > Math.PI) da -= 2*Math.PI; while (da < -Math.PI) da += 2*Math.PI;
  const arc: Loop = [t1];
  for (let k = 1; k <= 8; k++) { const a = a1 + da*k/8; arc.push([c[0]+rr*Math.cos(a), c[1]+rr*Math.sin(a)]); }
  return { arc, backN: back.consumed, nextI: i + fwd.consumed };
}
/** 标记点应用圆角：舌根接驳点是凹口顶，切线弧在凹口侧成凸肩——d=r/tan(α/2)=0.414r，
 *  r要给够弧才有跨距：R90→回走37mm、弧顶外鼓~26mm成饱满圆肩；耳尖R8。 */
function roundMarked(pts: MarkedPt[]): Loop {
  const b = pts.map(q => q.p), n = pts.length;
  const arcs = new Map<number, Loop>(), skip = new Set<number>();
  for (let i = 0; i < n; i++) {
    const r = pts[i].r ?? (pts[i].j ? 90 : pts[i].t ? 8 : 0);
    if (!r) continue;
    const f = filletAt(b, i, r);
    if (!f) continue;
    arcs.set(i, f.arc);
    for (let k = 1; k < f.backN; k++) skip.add((i - k + n) % n); // 回走吞掉的顶点
    for (let k = 1; k < f.nextI - i; k++) skip.add((i + k) % n); // 前走吞掉的顶点
  }
  const out: Loop = [];
  for (let i = 0; i < n; i++) {
    const arc = arcs.get(i);
    if (arc) out.push(...arc);
    else if (!skip.has(i)) out.push(b[i]);
  }
  return out;
}
function plate(name: string, loops: Loop[], depth: number, origin: V, color: string, x: V = [1,0,0], y: V = [0,1,0], axis: V = [0,0,1]): NativeBody {
  return { type: "extrusion", name, loops, depth, origin, color, x, y, axis };
}
function block(name: string, size: V, at: V, color: string, bevel = 2): NativeBody {
  return plate(name,[chamfer(size[0],size[1],Math.min(bevel,size[0]/4,size[1]/4))],size[2],[at[0],at[1],at[2]-size[2]/2],color);
}
function tube(name: string, radius: number, length: number, at: V, color: string, axis: V = [0,0,1], bore = 0, n = 40): NativeBody {
  const a = new THREE.Vector3(...axis).normalize();
  const x = new THREE.Vector3(...(Math.abs(a.z) > .9 ? [1,0,0] as V : [0,0,1] as V));
  const y = a.clone().cross(x).normalize();
  const o = new THREE.Vector3(...at).addScaledVector(a,-length/2);
  return plate(name,[circle(radius,0,0,n),...(bore ? [circle(bore,0,0,n)] : [])],length,o.toArray() as V,color,x.toArray() as V,y.toArray() as V,a.toArray() as V);
}
function bolt(at: V, axis: V = [0,0,1]): NativeBody {
  return tube("M3内六角螺钉头",2.9,2.4,at,C.metal,axis,1.25,6);
}
function cable(name: string, points: V[], radius = 2, color = C.dark): NativeBody {
  const start=new THREE.Vector3(...points[0]), end=new THREE.Vector3(...points[1]);
  const firstAxis=end.clone().sub(start).normalize();
  const body=tube(name,radius,start.distanceTo(end)+1,start.clone().add(end).multiplyScalar(.5).toArray() as V,color,firstAxis.toArray() as V);
  body.operations=points.slice(1,-1).map((point,i)=>{
    const a=new THREE.Vector3(...point), b=new THREE.Vector3(...points[i+2]);
    const axis=b.clone().sub(a).normalize();
    return {id:`${name}-${i}`,name:`${name}分段${i+1}`,type:"addCylinder",origin:a.addScaledVector(axis,-1).toArray(),axis:axis.toArray(),depth:new THREE.Vector3(...point).distanceTo(b)+2,diameter:radius*2,width:0,height:0};
  });
  return body;
}
function pose(at: V, yaw = 0): number[] {
  const m = new THREE.Matrix4().makeRotationZ(yaw); m.setPosition(...at); return matrixToTransformSI(m);
}
function group(id: string, at: V, yaw = 0) {
  project.components.push({ id, name:id, parentId:"", path:`feudal3d:assembly:${id}`, configuration:"默认", assembly:true, fixed:false, suppressed:false, hidden:false, transformSI:pose(at,yaw) });
}
function define(key: string, bodies: NativeBody[], printed = true) {
  templates.set(key,{bodies,printed});
  project.parts[`feudal3d:quadruped-detail/${key}|默认`] = {nativeBodies:bodies};
}
function instance(key: string, id: string, at: V, yaw = 0, parentId = "") {
  if (!templates.has(key)) throw new Error(`Missing template ${key}`);
  project.components.push({id,name:id,parentId,path:`feudal3d:quadruped-detail/${key}`,configuration:"默认",assembly:false,fixed:id==="底盘",hidden:false,suppressed:false,transformSI:pose(at,yaw)});
}
function orientedInstance(key: string, id: string, a: V, b: V, tangent: V, parentId: string) {
  const x = new THREE.Vector3(...b).sub(new THREE.Vector3(...a)).normalize();
  const y = new THREE.Vector3(...tangent).normalize(); const z = x.clone().cross(y).normalize();
  instance(key,id,a,0,parentId);
  project.components.at(-1)!.transformSI = matrixToTransformSI(new THREE.Matrix4().makeBasis(x,y,z).setPosition(...a));
}
// 左腿镜像件：负局部y（t侧翻转）。基向量按 M=diag(1,-1,1) 变换后 y 列再取负翻回右手系；
// 草图点 (px,py)→(px,-py) 且点序倒转保旋向，外轮廓/孔的分类与原件一致。
function mirrorBodies(bodies: NativeBody[]): NativeBody[] {
  const my = (v: V): V => [v[0], -v[1], v[2]];
  return bodies.map(b => ({
    ...b,
    loops: b.loops.map(l => l.map(([x, y]) => [x, -y]).reverse()),
    origin: my(b.origin), x: my(b.x), y: [-b.y[0], b.y[1], -b.y[2]] as V, axis: my(b.axis),
    operations: b.operations?.map(o => ({ ...o, origin: o.origin ? my(o.origin as V) : o.origin, axis: o.axis ? my(o.axis as V) : o.axis })),
  }));
}

// ---------------- 机身 ----------------
// 单件底盘 140×150（电控只占中部，X内收）；四条腿的舱底支架安装孔由腿锚点反算，另有支柱/过线孔。
const strutXY = [[-52,-30],[52,-30],[-52,10],[52,10]] as [number,number][]; // 侧道±52：前柱y-30深压桅杆底板下(底板开Ø8让位穿孔可拧)、后柱y10贴电池前缘(y≥18.5)外
// 裙沿锁紧孔：壁带中线竖孔——围板开Ø2.1自攻引孔贯穿39mm（M2.6自攻），顶盖从上/底板从下各拧~10mm互不打架；
// 位在边中点带（垫板全在对角腿位，这里不沾垫板螺栓区），板盖开Ø3.0过孔。
const rimXY = [[-20,-71.5],[0,-71.5],[20,-71.5],[-20,71.5],[0,71.5],[20,71.5],[-66.5,-15],[-66.5,30],[66.5,-15],[66.5,30]] as [number,number][];
// 锚点在底盘投影外（同六足约定）：偏航舵机/舵盘/髋桥全部外悬，
// 舱底支架翼板伸进底盘下方栓接。腿x收到±90让舌尖并集≤250上256热床；舵盘 r20 距角点(70,75)需>20mm。
const legs = [
  {id:"左前",at:[-90,-87] as V,yaw:-3*Math.PI/4}, {id:"右前",at:[90,-87] as V,yaw:-Math.PI/4},
  {id:"左后",at:[-90,87] as V,yaw:3*Math.PI/4}, {id:"右后",at:[90,87] as V,yaw:Math.PI/4},
];
const wireHoles: Loop[] = [];
for (const leg of legs) {
  const u: V = [Math.cos(leg.yaw),Math.sin(leg.yaw),0];
  wireHoles.push(circle(3,leg.at[0]-84*u[0],leg.at[1]-84*u[1]));
}
const chassisBottomZ = 170; // 底板顶面 176
// 贴床面统一基准：底板底与垫板沉窝层底共用此局部z，两面必须共面——0.5台阶悬空撑不住打废过两次
const bedPlaneLocalZ = -3.5;
// 偏航钳口：45H翻转180°机身当舌板——甲板延伸垫板(下颚169.5..174)4栓往上拧前端面(实测u13/28×±7.5)、
// 顶盖延伸搭板(上颚215..220)3栓往下拧后端面(实测u20±7/u27)。盘朝下在垫板r11孔里转，
// 髋桥底板直接栓盘底面(horn取消)，垫板下方无扫掠件故可全宽；x-40内缩避开舱支柱(局部≈-46,r5)。
// 下颚垫板是钳口薄垫(舵机面压在其顶面)，厚度/高度都不同，保持独立实体——底板用45°切角与垫板走向平行，交界处干净
const jawArmBodies: NativeBody[] = [];
// 下颚栓头沉窝：M3杯头Ø5.5×3吃3.2深Ø6.5窝——垫板底到桥板顶只有1mm偏航扫掠缝，头凸出就蹭桥。
// Ø6.5窝与r11盘孔(沿0.77)/相邻窝(间距15)都不相交，四个独立圆窝，不用再并花生。
let coverOutline = rounded(140,150,16).map(p => ({ p: p as Pt }));
const tabBores: Loop[] = [];      // r11 盘孔——上下两层同开
const jawXY: Pt[] = [];           // 上颚栓孔位——下层Ø2.4过孔(M2×5实测)
const jawCskLoops: Loop[] = [];   // 上颚栓头Ø4.5沉窝（3个独立圆窝）——只开在上层
for (const leg of legs) {
  const u = [Math.cos(leg.yaw),Math.sin(leg.yaw)], t = [-u[1],u[0]];
  const L = (x:number,y:number):Pt => [leg.at[0]+x*u[0]+y*t[0], leg.at[1]+x*u[1]+y*t[1]];
  const lRect = (x0:number,y0:number,x1:number,y1:number):Loop => [L(x0,y0),L(x0,y1),L(x1,y1),L(x1,y0)];
  const lRounded = (w:number,h:number,r:number,cx:number,cy:number):Loop => rounded(w,h,r,cx,cy).map(([x,y])=>L(x,y));
  const tabLoop = lRect(-45,-16,34,16); // 加宽舌片吞掉板角，接驳圆角才有放R90的空间；舌尖34控整件≤250（腿x90+舌偏≈34.6→半宽≈124.6）
  coverOutline = mergeTab(coverOutline, tabLoop);
  tabBores.push(circle(11,...L(0,0)));
  jawXY.push(L(20,7),L(20,-7),L(27,0));
  for (const q of [[20,7],[27,0],[20,-7]] as [number,number][]) jawCskLoops.push(circle(2.25,...L(...q),32));
  // 下颚垫板：舌根外张喇叭肩与上颚（R90切线弧）同型——两侧肩不对称（底盘角在腿局部系偏一侧），
  // apex点后接楔段贴板边钻回板下，根边藏板内；根角戳出板边会露尖口。
  // 深肩永远在远离底盘角的一侧：角在局部系y的符号决定镜像（右前/左后深肩在+y，左前/右后在-y）
  const cornerY = (Math.sign(leg.at[0])*70-leg.at[0])*t[0]+(Math.sign(leg.at[1])*75-leg.at[1])*t[1];
  const fy = cornerY > 0 ? -1 : 1;
  const P = (x:number,y:number):Pt => L(x,y*fy);
  // 肩链各点标r6倒圆——折线角在渲染里是硬棱，用户要过渡平滑
  const padMarked: MarkedPt[] = [
    {p:[-51,-28],r:4},{p:[-51,20],r:4}, // 根边直边藏板内（支柱已挪局部≈-62，原咬口取消）
    {p:[-46,20.6],r:6},{p:[-38.6,23],r:6},{p:[-30.3,19.9],r:6},{p:[-21.7,17.7],r:6},{p:[-13,16.4],r:6},{p:[-4.2,16],r:6}, // 深肩：楔入→apex→舌边
    {p:[26,16]},...Array.from({length:5},(_,k)=>{const a=(k+1)/6*Math.PI/2;return {p:[26+8*Math.sin(a),8+8*Math.cos(a)] as Pt};}),
    {p:[34,8]},{p:[34,-8]},...Array.from({length:5},(_,k)=>{const a=(k+1)/6*Math.PI/2;return {p:[26+8*Math.cos(a),-8-8*Math.sin(a)] as Pt};}),
    {p:[26,-16]},
    {p:[4.1,-16],r:6},{p:[-10,-17.5],r:6},{p:[-16,-18.7],r:6},{p:[-22,-20],r:6}, // 浅肩：舌边→apex
    {p:[-43.6,-26.7],r:6}, // 浅肩楔段贴板边收
  ];
  const padLoop: Loop = roundMarked(padMarked).map(([x,y])=>P(x,y));
  jawArmBodies.push(
    plate("偏航甲板延伸垫板·沉窝层（机身下颚）",[padLoop,circle(11,...L(0,0)),...[[13,7.5],[13,-7.5],[28,7.5],[28,-7.5]].map(([x,y])=>circle(2.25,...L(x,y),32))],3.2,[0,0,bedPlaneLocalZ],C.frame),
    plate("偏航甲板延伸垫板·栓层",[padLoop,circle(11,...L(0,0)),...[-7.5,7.5].flatMap(y=>[13,28].map(x=>circle(1.2,...L(x,y))))],1.3,[0,0,-0.3],C.frame));
}
define("底盘",[
  // 底板下探0.5到bedPlaneLocalZ与垫板底齐平——底面一个平面，0.5台阶悬空撑不住打废过两次
  plate("140×150四足底板",[rounded(140,150,20),...strutXY.map(([x,y])=>circle(1.7,x,y)),...wireHoles,...rimXY.map(([x,y])=>circle(1.5,x,y))],6.5,[0,0,bedPlaneLocalZ],C.frame),
  ...jawArmBodies,
  plate("围板定位止口",[rounded(127.4,137.4,12),rounded(123.4,133.4,10)],4.5,[0,0,2.5],C.frame),
  // 电控板铜柱座：柱顶z8=板下5mm间隙，Ø2.5引孔自攻。树莓派58×48@(±29,40±24)；舵机板34×48@(±17,-25±24)。
  ...[...[-29,29].flatMap(x=>[16,64].map(y=>[x,y] as [number,number])),...[-17,17].flatMap(x=>[-49,-1].map(y=>[x,y] as [number,number]))]
    .map(([x,y])=>tube("电控板柱座（Ø2.5自攻引孔）",4,5.5,[x,y,5.25],C.metal,[0,0,1],1.25)),
]);
// 围板四角出脚：角两边各回退25、顶点沿对角外鼓8——兜住垫板肩部出板边那一段，看着有支撑；
// 脚尖外鼓到(78,83)止，再大就贴45H机身（局部x≥-10，余1.3）。出线窗取消——线全走舌片下缝。
// 壁带开10×Ø2.1竖向引孔：顶盖/底板上下对锁在裙沿上（M2.6自攻各占一端，孔通不管）。
define("舱壁",[plate("140×150围板（四角出脚·上下锁孔）",[roundMarked([
  {p:[70,50],r:2.5},{p:[78,83],r:6},{p:[50,75],r:2.5},
  {p:[-50,75],r:2.5},{p:[-78,83],r:6},{p:[-70,50],r:2.5},
  {p:[-70,-50],r:2.5},{p:[-78,-83],r:6},{p:[-50,-75],r:2.5},
  {p:[50,-75],r:2.5},{p:[78,-83],r:6},{p:[70,-50],r:2.5},
]),rounded(128,138,12),...rimXY.map(([x,y])=>circle(1.05,x,y))],39,[0,0,0],C.shell)]);
const mastHoleXY = [[-42,-67],[42,-67],[-42,-17],[42,-17]] as [number,number][];
// 顶盖分两层为沉孔（桥底板栓层/沉窝层同款画法）：下层Ø3.0通孔、上层3.2厚开Ø5.5/Ø6.5沉窝——
// M2.6杯头沉到盖面下0.8、上颚Ø5.5栓头沉0.2，桅杆底板/电池贴盖面坐都碰不到丝头，不用专门避让。
const coverLoops = (rim:Loop[],jaw:Loop[]):Loop[]=>[roundMarked(coverOutline),...[-60,-20,20,60].map(x=>chamfer(8,40,3,x,-45)),...strutXY.map(([x,y])=>circle(1.7,x,y)),...mastHoleXY.map(([x,y])=>circle(1.7,x,y)),rect(17,52,-35,40),rect(17,52,35,40.01),circle(6,-40,2),circle(6,40,2),circle(6,-48,-57),circle(6,48,-57),...tabBores,...jaw,...rim];
define("顶盖",[
  plate("可拆检修顶盖·下层（含偏航上颚舌形、绑带长槽）",coverLoops(rimXY.map(([x,y])=>circle(1.5,x,y)),jawXY.map(([x,y])=>circle(1.2,x,y))),1.8,[0,0,0],C.shell),
  // 上颚栓头M2(Ø~4)开沉窝3.2深：凸台底220.5只比舌板面220高0.5，头不沉下去偏航±1.5°就被桥扫到（实测撞45H机身栓）。
  plate("可拆检修顶盖·沉孔层（裙沿Ø5.5+上颚Ø4.5沉窝）",coverLoops(rimXY.map(([x,y])=>circle(2.75,x,y)),jawCskLoops),3.2,[0,0,1.8],C.shell),
  ...strutXY.map(([x,y])=>bolt([x,y,6])),
]);
define("支柱",[tube("M4中空支柱",5,39,[0,0,0],C.metal,[0,0,1],2.2)],false);
// 裙沿对锁螺钉（非打印示意件）：上10颗杯头沉进顶盖Ø5.5沉窝、丝杆过盖Ø3.0拧进裙沿引孔13mm；
// 下10颗从板底上来拧进裙沿引孔7mm。丝杆建Ø2.0<引孔Ø2.1——自攻过盈不画牙，免干涉误报。
const screwTopZ = chassisBottomZ+45, plateTopZ = chassisBottomZ+3;
define("裙沿锁紧螺钉",[
  ...rimXY.flatMap(([x,y])=>[
    tube("M2.6杯头Ø4.8（盖面沉窝）",2.4,2.4,[x,y,screwTopZ+3.0],C.metal,[0,0,1],1.05,6),
    tube("M2.6丝杆Ø2.0",1.0,13,[x,y,screwTopZ-6.5],C.metal)]),
  ...rimXY.flatMap(([x,y])=>[
    tube("M2.6杯头Ø4.8（板底）",2.4,2.4,[x,y,plateTopZ-4.7],C.metal,[0,0,1],1.05,6),
    tube("M2.6丝杆Ø2.0",1.0,13,[x,y,plateTopZ+3.0],C.metal)]),
],false);
// 偏航45H机身栓M2×5（实测，非打印示意件）：下颚4颗从垫板底沉窝上拧前端面、上颚3颗从舌板沉窝下拧后端面；
// M2杯头Ø4×2——两侧头全吃进Ø4.5×3.2沉窝：垫板下/桥凸台上都只有扫掠缝，头凸出就被偏航桥扫到。
const jawScrews: NativeBody[] = [];
for (const leg of legs) {
  const u = [Math.cos(leg.yaw),Math.sin(leg.yaw)], t = [-u[1],u[0]];
  const L = (x:number,y:number):V => [leg.at[0]+x*u[0]+y*t[0], leg.at[1]+x*u[1]+y*t[1], 0];
  for (const [x,y] of [[13,7.5],[13,-7.5],[28,7.5],[28,-7.5]] as [number,number][]) {
    const [px,py] = L(x,y);
    jawScrews.push(tube("M2杯头Ø4（下颚沉窝）",2,2,[px,py,171.7],C.metal,[0,0,1],0,6),
                   tube("M2丝杆",1.0,1.2,[px,py,173.3],C.metal));
  }
  for (const [x,y] of [[20,7],[20,-7],[27,0]] as [number,number][]) {
    const [px,py] = L(x,y);
    jawScrews.push(tube("M2杯头Ø4（上颚舌板沉窝）",2,2,[px,py,217.8],C.metal,[0,0,-1],0,6),
                   tube("M2丝杆",1.0,1.4,[px,py,216.1],C.metal,[0,0,-1]));
  }
}
define("机身舵机螺丝",jawScrews,false);
group("机身总成",[0,0,0]);
instance("底盘","底盘",[0,0,chassisBottomZ+3],0,"机身总成");
instance("舱壁","围板",[0,0,chassisBottomZ+6],0,"机身总成");
instance("顶盖","检修顶盖",[0,0,chassisBottomZ+45],0,"机身总成");
instance("裙沿锁紧螺钉","裙沿对锁螺钉M2.6×20",[0,0,0],0,"机身总成");
instance("机身舵机螺丝","45H机身栓M2×5",[0,0,0],0,"机身总成");
for (const [x,y] of strutXY) instance("支柱",`舱支柱${x}-${y}`,[x,y,chassisBottomZ+25.5],0,"机身总成");

// ---------------- 舵机与关节（复用六足包络/支架/舵盘/髋桥） ----------------
const yawServoZ = 194.5;                 // 45H原点：面174.45/背214.55
const hipZ = 199.5;                      // 髋轴不动：耳板加高补偿盘下移
const bridgeZ = 165.5;                   // 底板163.5..168.5贴盘底面(留0.5)，耳孔local z34→髋轴199.5
const upperPitch = 0.3;
define("HTD-85H总线舵机包络",[
  // 轴偏-x侧：轴心离-x端面~12→壳体x-12..53；前后端面各有安装孔（用户实物确认），24×24阵近轴边孔离轴24→u{24,48}。
  // 注：端面孔距/舵盘仍是猜测占位，之前误套45H实测已回退，待85H实物复测。
  // 官方外形65.01×30×62.2——62.2是整机轴向全厚（含前后盘轴），壳体本体实测48.5（大腿板内档按48.5贴装）。
  block("HTD-85H铝合金壳体（官方：65×30×62.2整机，壳体48.5实测，轴偏心）",[65,30,48.5],[20.5,0,0],C.dark,4),
  // 端面孔无侧耳：前端面4孔u{24,48}×z±12（猜测值待实测）；后端面实测3孔三角阵——
  // u37一对间隔24(y±12)+u50居中(y0)。
  ...[24,48].flatMap(x=>[-12,12].flatMap(y=>[
    tube("85H前端面安装孔位（待实测）",2.2,1.6,[x,y,23.45],C.blue,[0,0,1],0)])),
  ...[[37,12],[37,-12],[50,0]].map(([x,y])=>tube("85H后端面安装孔位（实测）",2.2,1.6,[x,y,-23.45],C.blue,[0,0,1],0)),
  // 输出盘z29..32→t41.5..44.5贴被驱板外面；盘孔距24=±12（猜测值待实测），与腿关节栓圈同位。
  tube("HTD-85H输出轴占位",7,8.5,[0,0,27.75],C.metal,[0,0,1],0),
  tube("HTD-85H输出舵盘占位（Ø30待实测）",15,3,[0,0,30.5],C.accent,[0,0,1],7.5),
  tube("HTD-85H后轴占位",7,6.5,[0,0,-26.75],C.metal,[0,0,1],0),
  tube("HTD-85H后轴轴承盘占位",15,4,[0,0,-28],C.accent,[0,0,1],0),
  block("HTD-85H总线插头",[13,7,8],[20.5,18,-14],C.accent,1),
],false);
define("HTD-45H总线舵机包络",[
  // 用户实测壳体40×20.1×40；整机含前后轴/盘轴向约53（20×40×53带盘）。
  // 实测轴偏-x侧：轴心离近端面10mm→壳体x-10..30（不居中）。
  block("HTD-45H铝合金壳体（实测：40×20.1×40，整机带盘53，轴偏心）",[40,20.1,40],[10,0,0],C.dark,4),
  // 无耳片——实测安装孔在两端面：前端面4孔15×15阵、近列离轴13→u{13,28}×z±7.5；
  // 后端面3孔：u20竖排间距14(y±7)+u27轴线上1个(y0)。翻转180°装：前端面(下)栓甲板垫板、后端面(上)栓顶盖搭板，两端面全用。
  ...[13,28].flatMap(x=>[-7.5,7.5].map(y=>tube("45H前端面安装孔位",1.1,1,[x,y,20.1],C.blue,[0,0,1],0))),
  ...[-7,7].map(y=>tube("45H后端面安装孔位",1.1,1,[20,y,-20.4],C.blue,[0,0,1],0)),
  tube("45H后端面安装孔位",1.1,1,[27,0,-20.4],C.blue,[0,0,1],0),
  // 整机含轴53、两端对称各伸6.5：盘到端面缝1.5、舵盘Ø20×4(21.5..25.5)、轴尖Ø8凸出盘面1mm到26.5；后轴尖-26.5。
  // 舵盘8×M2螺纹在Ø14分度圆(r7)（实测M2×5）+中心固定孔（Ø8轴尖过孔→内r4）。
  tube("HTD-45H输出轴占位",7,1.5,[0,0,20.75],C.metal,[0,0,1],0),
  tube("HTD-45H输出舵盘占位（实测Ø20×4）",10,4,[0,0,23.5],C.accent,[0,0,1],4),
  tube("HTD-45H轴尖占位（凸出盘1mm）",4,5,[0,0,24],C.metal,[0,0,1],0),
  ...[0,1,2,3,4,5,6,7].map(i=>tube("45H舵盘M2孔位",1.1,0.6,[7*Math.cos(i*Math.PI/4),7*Math.sin(i*Math.PI/4),25.8],C.blue,[0,0,1],0)),
  // 后端同款Ø20×4圆盘（对称布局：缝1.5、盘4、轴尖出1）+8×Ø14分度孔位标记。
  tube("HTD-45H后轴占位",7,1.5,[0,0,-20.75],C.metal,[0,0,1],0),
  tube("HTD-45H后舵盘占位（实测Ø20×4）",10,4,[0,0,-23.5],C.accent,[0,0,1],4),
  tube("HTD-45H后轴尖占位",4,5,[0,0,-24],C.metal,[0,0,1],0),
  ...[0,1,2,3,4,5,6,7].map(i=>tube("45H后舵盘M2孔位",1.1,0.6,[7*Math.cos(i*Math.PI/4),7*Math.sin(i*Math.PI/4),-25.8],C.blue,[0,0,1],0)),
  block("HTD-45H总线插头",[13,7,8],[10,11,-13],C.accent,1),
],false);
// 关节栓圈（±12=假设盘孔距24，待实测）：被驱板穿板拧舵盘。
const jointBolt = (jx:number):Loop[]=>[[12,0],[-12,0],[0,12],[0,-12]].map(([dx,dz])=>circle(1.7,jx+dx,dz));
const disc8 = [0,1,2,3,4,5,6,7].map(i=>[7*Math.cos(i*Math.PI/4),7*Math.sin(i*Math.PI/4)] as [number,number]);
const hipWallOutline: Loop = [[18,-3],[68,-3],[76,3],[76,42.5],[68,48.5],[48,48.5],[48,56],[18,56],[15,53],[15,0]];
const hipWallBoltXZ = [[48,34],[72,34],[60,22],[60,46]] as [number,number][];
const hipWallHoles = hipWallBoltXZ.map(([x,z])=>circle(1.5,x,z));
const hipWallCounterbores = hipWallBoltXZ.map(([x,z])=>circle(2.25,x,z));
define("髋桥",[
  // 底板直接栓45H朝下的盘底面（horn取消）：8×Ø14分度圆(r7)Ø3.0过孔拧盘M2.5螺纹，
  // r5中心孔过轴尖(r4)；底面r10沉台4.5深整窝收8颗Ø4头（螺丝M2.5×5）——栓层只留1.5，丝杆探盘3.5(>3)。
  // 注：孔环不得互相相交/嵌套（奇偶规则会生成碎片实体）——r1.5@r7边到8.5>r8故中心孔限r5.3内；
  // 沉窝层r10已全包r1.5孔位，不再重复画孔（嵌套会变实心岛），栓轴穿过窝腔即可。
  plate("髋桥底板·栓层",[chamfer(40,32,4,5,0),circle(5,0,0),...disc8.map(([x,y])=>circle(1.5,x,y))],1.5,[0,0,1.5],C.accent),
  plate("髋桥底板·沉窝层",[chamfer(40,32,4,5,0),circle(10,0,0)],4.5,[0,0,-3],C.accent),
  // —— 桥体（重画一体版）：绕偏航轴t0全对称；腿整体偏-t13.5收中后盘面±31、立墙±32.25..42.25 ——
  // 横梁一体板：x5..46满跨t±42.25，耳板带±32.25..42.25伸x48嵌侧墙2mm；
  // 栓孔/沉窝让位只在左缘咬r11圆缺（盖沉窝r10+余量、无应力角）——比原矩形缺口少切大半、外观填实。
  plate("髋桥横梁",[[[5,-42.25],[48,-42.25],[48,-32.25],[46,-32.25],[46,32.25],[48,32.25],[48,42.25],[5,42.25],[5,9.798],[7.778,7.778],[9.526,5.5],[10.648,2.853],[11,0],[10.648,-2.853],[9.526,-5.5],[7.778,-7.778],[5,-9.798]]],6,[0,0,-3],C.accent),
  // 双侧立墙一体：肋段x15..46·z≤56满高（填掉肋顶↔臂帽底↔立柱↔臂搭围出的方窗、顶嵌臂帽1mm）+
  // 耳段x46..76·z≤48.5（外延伸到76兜住x72孔的Ø4.5沉孔）；10mm厚、内面离各自盘面1.25直栓±12栓圈，r7.5过髋轴尖；墙根跨横梁、立柱内端嵌进x15。
  // 盘栓改M2.5×5：孔开Ø3.0、外侧开Ø4.5沉孔。5mm丝杆要越过0.5栓层+1.25缝隙后探盘3.25(>3)，10mm墙外侧沉孔9.5深。
  plate("髋桥侧墙·栓层(+t)",[hipWallOutline,circle(7.5,60,34),...hipWallHoles],0.5,[0,32.75,0],C.frame,[1,0,0],[0,0,1],[0,-1,0]),
  plate("髋桥侧墙·沉孔层(+t)",[hipWallOutline,circle(7.5,60,34),...hipWallCounterbores],9.5,[0,42.25,0],C.frame,[1,0,0],[0,0,1],[0,-1,0]),
  plate("髋桥侧墙·栓层(-t)",[hipWallOutline,circle(7.5,60,34),...hipWallHoles],0.5,[0,-32.25,0],C.frame,[1,0,0],[0,0,1],[0,-1,0]),
  plate("髋桥侧墙·沉孔层(-t)",[hipWallOutline,circle(7.5,60,34),...hipWallCounterbores],9.5,[0,-32.75,0],C.frame,[1,0,0],[0,0,1],[0,-1,0]),
  // 凸台z55..60栓45H后盘顶面(0.5栓拉缝)：对称端帽±32.25..39跨x-14..48与臂搭/立柱顶嵌合、身x-14..15跨t-39..39；
  // 8×Ø3.0@r7拧后盘M2.5、r5过轴尖——输出轴上下两头锚死，机身+大腿绕定轴转。
  // M2.5×5穿5mm台平头咬不住——台顶开r10沉台3.5深整窝收头（底板同款），栓层留1.5，丝杆探盘3.5(>3)。
  plate("髋桥凸台·栓层（栓后盘·上下锁）",[roundMarked([{p:[-14,-39],r:12},{p:[48,-39]},{p:[48,-32.25]},{p:[15,-32.25]},{p:[15,32.25]},{p:[48,32.25]},{p:[48,39]},{p:[15,39]},{p:[-14,39],r:12}]),circle(5,0,0),...disc8.map(([x,y])=>circle(1.5,x,y))],1.5,[0,0,55],C.accent),
  plate("髋桥凸台·沉窝层",[roundMarked([{p:[-14,-39],r:12},{p:[48,-39]},{p:[48,-32.25]},{p:[15,-32.25]},{p:[15,32.25]},{p:[48,32.25]},{p:[48,39]},{p:[15,39]},{p:[-14,39],r:12}]),circle(10,0,0)],3.5,[0,0,56.5],C.accent),
  // 立柱对称±32.25..39：x5..17——内端x15..17嵌侧墙2mm、底嵌横梁1mm、顶z56嵌凸台臂帽1mm。
  block("髋桥上下锁立柱",[12,6.75,54],[11,35.625,29],C.accent,1),
  block("髋桥上下锁立柱(-t)",[12,6.75,54],[11,-35.625,29],C.accent,1),
]);
// 大腿 110mm：双侧板内宽48.5（-11..37.5）贴85H壳体两端面栓接（壳体实测48.5），两端Ø30盘/凸台嵌进板r17孔内。
const upperLen = 110;
// 底边拉平到-24：整边着床，立打零支撑；平边同时充当底部加强脊。
// 板两端加长包端面栓孔：髋侧到-30、膝侧到164（膝端最远栓孔u158）。
const upperOutline: Loop = [[-30,-10],[-14,-24],[155,-24],[164,-14],[164,18],[112,23],[88,19],[40,23],[5,25],[-27,16]];

// 减重槽缩成z±7通槽：让开端面栓孔(z±12)与两端关节栓圈。
// 输出轴静锚定方案：大腿板不栓舵盘（栓圈孔删——栓了就把关节锁死），板靠端面栓孔持机身绕定轴转；
// 两端孔统一r17.5（Ø35>Ø30）——Ø30盘嵌进孔不挤缝、±12栓圈(半径16.97)穿孔栓盘留0.53缝；栓圈打在耳板/小腿板上。
// 减重槽右端同收91：r17.5孔边到92.5，槽端正切会退化。
// 膝端顶角抬到18：端面栓孔part系横平竖直(z±12)后高位栓头Ø10顶到17，原顶边x158处仅15兜不住头。
// 85H前后端面安装孔（猜测值待实测）：24×24阵单侧+x、近轴边孔离轴24——每关节每面4孔(u+{24,48},z±12)穿板拧端面。
// 实测螺丝M2.5×5（头Ø4）：板开Ø3.0过孔；丝杆只有5长，全部锁螺丝孔外侧开Ø4.5沉孔，栓层只留1.5——丝杆探进舵机端面3.5(>3)。
// 85H机身随大腿pitch——孔阵part系横平竖直，不用逆旋转。
const toPartXZ = (u:number,z:number,pitch:number):[number,number]=>[u*Math.cos(pitch)+z*Math.sin(pitch), -u*Math.sin(pitch)+z*Math.cos(pitch)];
const upperFrontBoltXZ = [0,upperLen].flatMap(j=>[24,48].flatMap(x=>[-12,12].map(z=>[j+x,z] as [number,number])));
const upperRearBoltXZ = [0,upperLen].flatMap(j=>[[37,-12],[37,12],[50,0]].map(([x,z])=>[j+x,z] as [number,number]));
const upperBoltHoles = (pts:[number,number][],r:number)=>pts.map(([x,z])=>circle(r,x,z));
const upperFaceHoles = upperBoltHoles(upperFrontBoltXZ,1.5);
const upperFaceCounterbores = upperBoltHoles(upperFrontBoltXZ,2.25);
const upperRearHoles = upperBoltHoles(upperRearBoltXZ,1.5);
const upperRearCounterbores = upperBoltHoles(upperRearBoltXZ,2.25);
const upperHoles = [circle(17.5),circle(17.5,upperLen),[[55,-6],[91,-6],[91,7],[55,7]]];
// -t座孔r17.5：耳板/小腿板的后盘栓（±12圈）穿此孔探后盘——孔内留0.53穿栓缝；该侧无栓圈。
// 减重槽右端收91：r17.5孔边到92.5，槽端留1.5不切。
// 85H后端面安装孔实测3孔：u37一对±12 + u50居中——-t板髋/膝端各开3孔；沉孔后栓头不凸板面，膝端不再被小腿-t板挡住。
// 减重槽起点收到x57：后栓孔(50,0)Ø4.5沉孔右边到52.25，槽起点再往前孔缘就压到槽口。
const upperRearBaseHoles = [circle(17.5),circle(17.5,upperLen),[[57,-6],[91,-6],[91,7],[57,7]]];
// 大腿板按舵机端面贴装：两板内面贴壳体两端面（壳体偏+12.5t→端面-11.75/36.75，内档48.5=壳体实测48.5）；
// +t板4mm占36.75..40.75，拆2.5沉孔层+1.5栓层；-t板6mm占-17.75..-11.75，拆4.5沉孔层+1.5栓层。
// 两端Ø30盘嵌进r17孔内：后盘-17.5..-13.5嵌4mm，前盘41.5起在板外。
define("大腿双侧连杆",[
  plate("镂空大腿侧板（舵机端面栓侧）·沉孔层",[upperOutline,...upperHoles,...upperFaceCounterbores],2.5,[0,40.75,0],C.shell,[1,0,0],[0,0,1],[0,-1,0]),
  plate("镂空大腿侧板（舵机端面栓侧）·栓层",[upperOutline,...upperHoles,...upperFaceHoles],1.5,[0,38.25,0],C.shell,[1,0,0],[0,0,1],[0,-1,0]),
  plate("镂空大腿侧板·栓层",[upperOutline,...upperRearBaseHoles,...upperRearHoles],1.5,[0,-11.75,0],C.shell,[1,0,0],[0,0,1],[0,-1,0]),
  plate("镂空大腿侧板·沉孔层",[upperOutline,...upperRearBaseHoles,...upperRearCounterbores],4.5,[0,-13.25,0],C.shell,[1,0,0],[0,0,1],[0,-1,0]),
  // 撑块避开两端舵机包络：壳体x-12..53→髋占-12..53、膝占98..163，中间53..98留空放撑块。
  // 撑块下延到侧板底边-24从床面生根（block的at为中心），两端各嵌板2mm（内面-11.75/36.75嵌到-13.75/38.75）。
  ...[62,82].map(x=>block("大腿横向撑块",[10,52.5,34],[x,12.5,-7],C.frame,2)),
]);
// 小腿单件 220mm：膝孔 r7.5；板跟随大腿——-t板内面-18.75包大腿外面-17.75留1mm钳口缝，
// +t板内面45给膝舵盘留4.5位，足端双叉板夹踝座。
const lowerLen = 220;
// 小腿part系pitch=atan2(-drop,reach)≈-68.6°：膝盘±12栓圈同病——孔标若按水平系须逆pitch旋转。
const calfDrop = hipZ + upperLen*Math.sin(upperPitch) - 27;
const calfPitch = Math.atan2(-calfDrop, Math.sqrt(lowerLen**2 - calfDrop**2));
// 底边拉平到-23：整边着床零支撑，平边即底部加强脊。
const lowerOutline: Loop = [[-16,-9],[-12,-23],[205,-23],[214,-14],[lowerLen+7,-8],[lowerLen+10,7],[lowerLen-12,13],[31,19],[0,22],[-15,11]];
const kneeBoltXZ = [[12,0],[-12,0],[0,12],[0,-12]].map(([dx,dz])=>toPartXZ(dx,dz,calfPitch));
const lowerBaseHoles: Loop[] = [circle(7.5),[[45,-9],[110,-7],[95,10],[45,11]],[[130,-8],[190,-6],[175,9],[130,10]]];
const lowerKneeHoles = kneeBoltXZ.map(([px,pz])=>circle(1.5,px,pz));
const lowerKneeCounterbores = kneeBoltXZ.map(([px,pz])=>circle(2.25,px,pz));
const lowerHoles = [...lowerBaseHoles,...lowerKneeHoles];
const lowerCounterboreHoles = [...lowerBaseHoles,...lowerKneeCounterbores];
const ankleBoltXZ = [[214,-6],[218,1]] as [number,number][];
const ankleHoles = ankleBoltXZ.map(([x,z])=>circle(1.5,x,z));
const ankleCounterbores = ankleBoltXZ.map(([x,z])=>circle(2.25,x,z));
const forkOutline = chamfer(20,35,2,lowerLen-8,-5.5);
define("小腿连杆",[
  // 膝盘栓改M2.5×5（头Ø4）：孔开Ø3.0、外侧面开Ø4.5沉孔。-t板内面-18.75离后盘面-17.5还有1.25，
  // 要让丝杆探进盘面>3，栓层只能留0.5（5-0.5-1.25=3.25）；+t板留1（5-1-0.5=3.5）。
  // -t板足端开Ø19检修孔，居中罩住两颗踝栓轴——不然螺栓孔被侧板+过渡块夹死，起子进不去。
  plate("小腿镂空肋板·栓层(-t)",[lowerOutline,...lowerHoles,circle(9.5,215.5,-2,48)],0.5,[0,-18.75,0],C.frame,[1,0,0],[0,0,1],[0,-1,0]),
  plate("小腿镂空肋板·沉孔层(-t)",[lowerOutline,...lowerCounterboreHoles,circle(9.5,215.5,-2,48)],4.5,[0,-19.25,0],C.frame,[1,0,0],[0,0,1],[0,-1,0]),
  // +t板内面45、膝输出盘面44.5，留0.5垫片位；沉孔层5mm+栓层1mm。
  plate("小腿镂空肋板·沉孔层(+t)",[lowerOutline,...lowerCounterboreHoles],5,[0,51,0],C.frame,[1,0,0],[0,0,1],[0,-1,0]),
  plate("小腿镂空肋板·栓层(+t)",[lowerOutline,...lowerHoles],1,[0,46,0],C.frame,[1,0,0],[0,0,1],[0,-1,0]),
  // 膝-t后盘直栓：板上±12栓圈穿大腿板r17孔直栓盘（栓径16.97<17过孔）——不再需要撑管，膝输出轴两端照样全锚定。
  // 桥撑/足端件下延到侧板底边-23从床面生根（block的at为中心）。
  // 桥撑两端嵌板2mm（内面-18.75/45嵌到-20.75/47）；-t过渡块收短贴新板位。
  ...[60,150].map(x=>block("小腿桥撑",[14,67.75,30.5],[x,13.125,-7.75],C.accent,2)),
  // 薄过渡块收到x≤210只做叉板根部拉条，栓区(x214/218)裸露——M2.5螺丝头沉进叉板，
  // 从-t板Ø19孔进入空档，自攻进凸舌。y向跨侧板内面-18.75到叉板-14（两端各嵌2mm）。
  block("足端叉板过渡",[8,6.75,35],[lowerLen-16,-17.375,-5.5],C.accent,1),
  // +y侧过渡块34mm深没法进起子，踝栓单侧(-y)两颗M2.5即可；舌孔是通孔。
  block("足端叉板过渡",[20,34,35],[lowerLen-8,31,-5.5],C.accent,1),
  // -y叉板拆3mm沉孔层+1mm栓层：栓层+0.5装配缝后5mm丝杆探进凸舌3.5；+y叉板只留Ø3.0过孔。
  plate("足端连接叉板·沉孔层(-y)",[forkOutline,...ankleCounterbores],3,[0,-13.5,0],C.accent,[1,0,0],[0,0,1],[0,-1,0]),
  plate("足端连接叉板·栓层(-y)",[forkOutline,...ankleHoles],1,[0,-12.5,0],C.accent,[1,0,0],[0,0,1],[0,-1,0]),
  plate("足端连接叉板(+y)",[forkOutline,...ankleHoles],4,[0,16.5,0],C.accent,[1,0,0],[0,0,1],[0,-1,0]),
]);
define("脚掌",[
  plate("可换脚掌（PLA硬底，靠底部横齿防滑）",[chamfer(54,42,12),circle(2.2,-12),circle(2.2,12)],12,[0,0,4],C.rubber),
  // 踝座上伸凸舌插进小腿叉板缝(内口25mm/舌宽24)，两颗M2.5沿侧向锁（凸舌Ø2.1自攻引孔）。
  plate("脚踝座+凸舌",[[[-14,12],[14,12],[14,24],[4,24],[4,33],[-13,33],[-13,24],[-14,24]],circle(1.05,-7.8,30.4),circle(1.05,0.2,29.2)],24,[0,12,0],C.accent,[1,0,0],[0,0,1],[0,-1,0]),
  ...[-15,-5,5,15].map(y=>block("防滑横向齿",[42,3,3],[0,y,3],C.dark,.7)),
]);
// 左腿用镜像模板（y不对称的件才出镜像版；脚掌/支架/舵盘/围板等y对称件左右共用）。
define("左髋桥", mirrorBodies(templates.get("髋桥")!.bodies));
define("左大腿双侧连杆", mirrorBodies(templates.get("大腿双侧连杆")!.bodies));
define("左小腿连杆", mirrorBodies(templates.get("小腿连杆")!.bodies));
define("左HTD-45H总线舵机包络", mirrorBodies(templates.get("HTD-45H总线舵机包络")!.bodies), false);
// ---------------- 舵机螺丝（非打印示意件）：髋/膝/踝锁栓M2.5×5头Ø4 ----------------
// 丝杆只建到被栓面（螺纹段藏进端面/盘面不画）——包络孔标/盘占位是实体，丝杆伸入会误报干涉。
define("髋桥螺丝",[
  // 底盘面8×M2.5×5：头Ø4收r10沉台(4.5深肩z1.5)、丝杆穿1.5栓层探盘底面（面z3，尖停2.85），实际探盘3.5。
  ...disc8.flatMap(([x,y])=>[tube("M2.5×5杯头Ø4（髋桥底沉孔）",2,2.4,[x,y,0.3],C.metal),tube("M2.5丝杆",1.25,1.35,[x,y,2.175],C.metal)]),
  // 凸台后盘8×M2.5×5：头Ø4收台顶沉窝(3.5深肩z56.5)、丝杆下探后盘面（面z55，尖停55.15），实际探盘3.5。
  ...disc8.flatMap(([x,y])=>[tube("M2.5×5杯头Ø4（髋桥凸台沉孔）",2,2.4,[x,y,57.7],C.metal),tube("M2.5丝杆",1.25,1.35,[x,y,55.825],C.metal)]),
  // 耳墙盘栓4×M2.5×5/侧：头Ø4沉进Ø4.5深孔，0.5栓层+1.25缝隙后实际探盘3.25；丝杆画到离盘面0.15。
  ...hipWallBoltXZ.flatMap(([x,z]):NativeBody[]=>[
    tube("M2.5×5杯头Ø4（髋桥侧墙+t沉孔）",2,2.4,[x,33.95,z],C.metal,[0,-1,0]),
    tube("M2.5丝杆",1.25,1.6,[x,31.95,z],C.metal,[0,-1,0]),
    tube("M2.5×5杯头Ø4（髋桥侧墙-t沉孔）",2,2.4,[x,-33.95,z],C.metal,[0,1,0]),
    tube("M2.5丝杆",1.25,1.6,[x,-31.95,z],C.metal,[0,1,0])]),
],false);
define("大腿螺丝",[
  // 85H端面栓14×M2.5×5/腿：+t板8颗（髋/膝机前端面各4）、-t板6颗（髋/膝机后端面三角阵各3）。
  // 头Ø4全沉进Ø4.5沉孔；栓层厚1.5，5mm丝杆探进舵机端面3.5(>3)。螺纹段藏进端面不画，可见丝杆画到离端面0.15。
  ...upperFrontBoltXZ.flatMap(([x,z]):NativeBody[]=>[
    tube("M2.5×5杯头Ø4（沉孔）",2,2.4,[x,39.45,z],C.metal,[0,-1,0]),
    tube("M2.5丝杆",1.25,1.35,[x,37.575,z],C.metal,[0,-1,0])]),
  ...upperRearBoltXZ.flatMap(([x,z]):NativeBody[]=>[
    tube("M2.5×5杯头Ø4（沉孔）",2,2.4,[x,-14.45,z],C.metal,[0,1,0]),
    tube("M2.5丝杆",1.25,1.35,[x,-12.575,z],C.metal,[0,1,0])]),
],false);
define("小腿螺丝",[
  // 膝盘栓4×M2.5×5/侧：+t栓输出盘(面44.5)、-t栓后轴承盘(面-17.5，丝杆穿大腿板r17孔探盘)；
  // 头Ø4沉进Ø4.5沉孔。螺纹段藏进盘面不画，可见丝杆画到离盘面0.15；孔位随板孔同转calfPitch。
  ...kneeBoltXZ.flatMap(([px,pz]):NativeBody[]=>[
    tube("M2.5×5杯头Ø4（膝+t沉孔）",2,2.4,[px,47.2,pz],C.metal,[0,-1,0]),
    tube("M2.5丝杆",1.25,1.35,[px,45.325,pz],C.metal,[0,-1,0]),
    tube("M2.5×5杯头Ø4（膝-t沉孔）",2,2.4,[px,-20.45,pz],C.metal,[0,1,0]),
    tube("M2.5丝杆",1.25,1.6,[px,-18.45,pz],C.metal,[0,1,0])]),
  // 踝栓2×M2.5×5：头Ø4沉进-y叉板Ø4.5沉孔、丝杆过1mm栓层+0.5缝探凸舌(面-12)3.5。
  ...ankleBoltXZ.flatMap(([x,z]):NativeBody[]=>[
    tube("M2.5×5杯头Ø4（踝沉孔）",2,2.4,[x,-14.7,z],C.metal,[0,1,0]),
    tube("M2.5丝杆",1.25,1.35,[x,-12.825,z],C.metal,[0,1,0])]),
],false);
define("左髋桥螺丝", mirrorBodies(templates.get("髋桥螺丝")!.bodies), false);
define("左大腿螺丝", mirrorBodies(templates.get("大腿螺丝")!.bodies), false);
define("左小腿螺丝", mirrorBodies(templates.get("小腿螺丝")!.bodies), false);

// ---------------- 四条腿 ----------------
// 垂直链：45H翻转180°机身插钳口——前端面174.45朝下栓甲板垫板、后端面214.55朝上栓顶盖搭板；
// 盘朝下(底面169)髋桥底板直接栓付(顶168.5留0.5栓拉缝)，horn取消。髋桥改落座框：底板降到
// 162.5..168.5、耳板加高17mm托住髋轴199.5原位——腿/膝/踝几何全不变。
for (const leg of legs) {
  const anchor: V = [leg.at[0],leg.at[1],0];
  group(`${leg.id}腿总成`,[leg.at[0],leg.at[1],0],leg.yaw);
  const u: V = [Math.cos(leg.yaw),Math.sin(leg.yaw),0], t: V = [-u[1],u[0],0];
  const left = leg.id.startsWith("左"), sgn = left ? -1 : 1;
  const p = (d:number,z:number): V => [anchor[0]+u[0]*d,anchor[1]+u[1]*d,z];
  const hip = p(60,hipZ), knee = p(60+upperLen*Math.cos(upperPitch),hipZ+upperLen*Math.sin(upperPitch));
  const drop = knee[2]-27, reach = Math.sqrt(lowerLen**2-drop**2);
  const foot: V = [knee[0]+u[0]*reach,knee[1]+u[1]*reach,27];
  // 关节整体居中：85H输出端比后端长，前后盘面对称中心在t+13.5*sgn——全链放置沿t移-13.5*sgn，
  // 收中后盘面±31、耳板±32.25..42.25绕偏航轴对称；髋轴直线不动（平移方向就是轴向）。
  const tOff = -13.5*sgn, hipS: V = [hip[0]+t[0]*tOff,hip[1]+t[1]*tOff,hip[2]],
    kneeS: V = [knee[0]+t[0]*tOff,knee[1]+t[1]*tOff,knee[2]],
    footS: V = [foot[0]+t[0]*tOff,foot[1]+t[1]*tOff,foot[2]];
  // 45H翻转180°（局部+z朝下）：机身插钳口，前端面(下)栓甲板垫板、后端面(上)栓顶盖搭板。
  const at45 = p(0,yawServoZ);
  instance(left?"左HTD-45H总线舵机包络":"HTD-45H总线舵机包络",`${leg.id}偏航舵机（HTD-45H）`,at45,leg.yaw,`${leg.id}腿总成`);
  project.components.at(-1)!.transformSI = matrixToTransformSI(new THREE.Matrix4().makeBasis(new THREE.Vector3(...u),new THREE.Vector3(-t[0],-t[1],0),new THREE.Vector3(0,0,-1)).setPosition(...at45));
  instance(left?"左髋桥":"髋桥",`${leg.id}髋桥`,p(0,bridgeZ),leg.yaw,`${leg.id}腿总成`);
  instance(left?"左髋桥螺丝":"髋桥螺丝",`${leg.id}桥螺丝`,p(0,bridgeZ),leg.yaw,`${leg.id}腿总成`);
  // 85H整机含盘轴向62：机身偏输出端、盘面对称中心在t+13.5→放置点=hipS+12.5t即机身中面t-1；
  // 后轴承盘嵌进-t板r17座孔、前舵盘在+t板外，两端±12栓圈由耳板/小腿板直栓盘面。
  // 左腿基向量绕u转180°（y=+z,z=-t）让输出面朝-t，仍是右手系变换。
  for (const [label,at] of [["髋俯仰",[hipS[0]+t[0]*12.5*sgn,hipS[1]+t[1]*12.5*sgn,hipS[2]]],["膝俯仰",[kneeS[0]+t[0]*12.5*sgn,kneeS[1]+t[1]*12.5*sgn,kneeS[2]]]] as const) {
    instance("HTD-85H总线舵机包络",`${leg.id}${label}舵机（HTD-85H）`,[...at],0,`${leg.id}腿总成`);
    // 85H机身随大腿pitch（用户要求与腿方向一致，不水平）：x=髋→膝向，输出轴仍沿t，y=z×x保右手系。
    const xd = new THREE.Vector3(kneeS[0]-hipS[0],kneeS[1]-hipS[1],kneeS[2]-hipS[2]).normalize();
    const zd = new THREE.Vector3(t[0]*sgn,t[1]*sgn,0);
    const basis = new THREE.Matrix4().makeBasis(xd,zd.clone().cross(xd),zd).setPosition(...at);
    project.components.at(-1)!.transformSI = matrixToTransformSI(basis);
  }
  orientedInstance(left?"左大腿双侧连杆":"大腿双侧连杆",`${leg.id}镂空大腿`,hipS,kneeS,t,`${leg.id}腿总成`);
  orientedInstance(left?"左大腿螺丝":"大腿螺丝",`${leg.id}大腿面栓`,hipS,kneeS,t,`${leg.id}腿总成`);
  orientedInstance(left?"左小腿连杆":"小腿连杆",`${leg.id}小腿`,kneeS,footS,t,`${leg.id}腿总成`);
  orientedInstance(left?"左小腿螺丝":"小腿螺丝",`${leg.id}小腿栓`,kneeS,footS,t,`${leg.id}腿总成`);
  instance("脚掌",`${leg.id}脚掌`,[footS[0],footS[1],0],leg.yaw,`${leg.id}腿总成`);
  const rise=knee[2]-hip[2], run=Math.hypot(knee[0]-hip[0],knee[1]-hip[1]);
  const wireKey=`${leg.id}线束`, wy = -62*sgn;
  define(wireKey,[cable("关节总线保护线束",[[40,wy,-42],[45,wy,-10],[65,wy,8],[100,wy,18+rise*.2],[60+run*.65,wy,rise*.65+23],[60+run-10,wy,rise+18],[60+run+8,wy,rise],[60+run+8,wy,rise-10]],2.2,C.dark),
    cable("总线识别线",[[67,wy,29],[100,wy,32+rise*.2],[60+run*.65,wy,rise*.65+23],[60+run-12,wy,rise+18]],.8,C.accent)],false);
  instance(wireKey,`${leg.id}关节总线线束`,[anchor[0]+t[0]*tOff,anchor[1]+t[1]*tOff,hipZ],leg.yaw,`${leg.id}腿总成`);
  // 动作：髋俯仰电机——支点=髋点(轴线上t任取点都行：腿沿t平移后轴线原位，pivot仍在轴上)，轴=髋轴t。
  // 输出轴两端锚死在桥上不动，随动=85H机身+大腿+小腿+脚掌+线束整条远端链。
  // 行程约束（48.5内档+桥-t件外移后全链扫掠实测）：-77.4°撞检修顶盖、+14.9°擦检修顶盖——
  // 桥-t柱/凸台指外移让开板扫掠带，负向行程从-17°找回-77.4°。限位内收1°余量。
  const thigh = project.components.find(c=>c.id===`${leg.id}镂空大腿`)!;
  project.motors!.push({
    id:`motor-${leg.id}hip`, name:`${leg.id}髋俯仰`, componentId:`${leg.id}镂空大腿`,
    componentIds:[`${leg.id}髋俯仰舵机（HTD-85H）`,`${leg.id}膝俯仰舵机（HTD-85H）`,`${leg.id}大腿面栓`,`${leg.id}小腿`,`${leg.id}小腿栓`,`${leg.id}脚掌`,`${leg.id}关节总线线束`],
    axis:"x", axisVecSI:[t[0],t[1],t[2]], pivotSI:[hip[0]/1000,hip[1]/1000,hip[2]/1000],
    angleDeg:0, speedDegPerSec:45, minDeg:-76, maxDeg:14, baseTransformSI:[...(thigh.transformSI??[])],
  });
  // 偏航电机：45H机身钳口固定、朝下舵盘带髋桥——整条腿(桥+两85H+大腿+小腿+脚掌+线束)绕偏航轴(z过锚点)转。
  // 行程未实测，先给±45演示值，撞件再收。
  const bridge = project.components.find(c=>c.id===`${leg.id}髋桥`)!;
  project.motors!.push({
    id:`motor-${leg.id}yaw`, name:`${leg.id}偏航`, componentId:`${leg.id}髋桥`,
    componentIds:[`${leg.id}髋俯仰舵机（HTD-85H）`,`${leg.id}膝俯仰舵机（HTD-85H）`,`${leg.id}桥螺丝`,`${leg.id}镂空大腿`,`${leg.id}大腿面栓`,`${leg.id}小腿`,`${leg.id}小腿栓`,`${leg.id}脚掌`,`${leg.id}关节总线线束`],
    axis:"x", axisVecSI:[0,0,1], pivotSI:[leg.at[0]/1000,leg.at[1]/1000,yawServoZ/1000],
    angleDeg:0, speedDegPerSec:45, minDeg:-45, maxDeg:45, baseTransformSI:[...(bridge.transformSI??[])],
  });
  // 膝俯仰电机：膝85H机身随大腿定，输出盘驱小腿+脚掌绕膝轴(t过膝点)折；线束不随动。
  // 行程未实测，先给-90..30演示值，撞件再收。
  const calf = project.components.find(c=>c.id===`${leg.id}小腿`)!;
  project.motors!.push({
    id:`motor-${leg.id}knee`, name:`${leg.id}膝俯仰`, componentId:`${leg.id}小腿`,
    componentIds:[`${leg.id}脚掌`],
    axis:"x", axisVecSI:[t[0],t[1],t[2]], pivotSI:[knee[0]/1000,knee[1]/1000,knee[2]/1000],
    angleDeg:0, speedDegPerSec:45, minDeg:-90, maxDeg:30, baseTransformSI:[...(calf.transformSI??[])],
  });
}

// ---------------- 舱内电子 ----------------
define("幻尔控制板",[
  block("幻尔总线控制板PCB占位（实测43×59）",[43,59,1.6],[0,0,0.8],C.pcb,2),
  block("舵机动力螺丝端子占位",[16,10,6],[-10,25,4],C.accent,2),
  block("总线接口排占位",[20,8,6],[8,26,4],C.accent,2),
  // 实测全高17是USB插孔撑的：口开在-y侧缘，插头插进来还需竖向17mm；占位外扩出板缘10mm包插头
  block("USB插孔+插头占位（侧缘，高17含插头）",[14,15,17],[0,-32,8.5],C.metal,1.5),
],false);
if (!isDevLayout) instance("幻尔控制板","幻尔总线舵机控制板（43×59，桅杆底板外置）",[0,-42,chassisBottomZ+56]);
define("树莓派4B",[
  block("树莓派4B PCB占位",[85,56,1.6],[0,0,1],C.pcb,2),
  block("树莓派散热器占位",[35,35,7],[0,0,6],C.metal,2),
  ...[-12,-6,0,6,12].map(x=>block("散热鳍片",[2,34,7],[x,0,13],C.frame,.4)),
  ...[-16,4,22].map(y=>block("树莓派USB/网口占位",[18,14,15],[36,y,10],C.metal,1)),
  block("树莓派40针GPIO占位",[53,5,7],[-7,-22,5],C.dark,1),
],false);
// 树莓派平转90°后舱内无平地：唯一放得下85长的是y≤26.5长道，全被舵机板(y≤4.5)挡住——
// 转接桥：甲板z19..22架过舵机板顶(顶18)留1缝；面开48×58Ø2.5引孔(孔距随板旋转)，
// 板平转-90°接口朝-y、底贴桥面z22。桥腿不打丝(甲板盖死孔位+M3×10穿腿11mm够不到柱顶)——
// 装法：M3×10先拧进柱座Ø2.5引孔当定位销(丝头Ø5.5/六角6.35留柱顶)，桥腿Ø6.8通孔扣上去限位、板丝压紧。
define("树莓派转接桥",[
  plate("转接桥甲板",[chamfer(60,86,6,0,25.5),...[-24,24].flatMap(x=>[-3,55].map(y=>circle(1.25,x,y)))],3,[0,0,19],C.frame),
  ...[...[-29,29].flatMap(x=>[16,64].map(y=>[x,y] as [number,number]))]
    .map(([x,y])=>tube("桥腿Ø8.8×8(Ø6.8销孔)",4.4,8,[x,y,15],C.frame,[0,0,1],3.4)),
]);
if (!isDevLayout) {
  instance("树莓派转接桥","树莓派90°转接桥（骑原柱座）",[0,0,chassisBottomZ]);
  instance("树莓派4B","树莓派4B主控（85×56占位）",[0,26,chassisBottomZ+22],-Math.PI/2);
}
define("雷达USB转接板",[
  block("雷达USB转接板PCB（实测45×24）",[45,24,1.6],[0,0,0.8],C.pcb,2),
  block("转接板USB塑插头占位（朝+y外）",[12,10,12],[0,17,6],C.metal,1.5),
],false);
define("IMU",[block("MPU6050 IMU板",[25,25,2],[0,0,0],C.pcb),block("IMU芯片",[8,8,2],[0,0,2],C.dark)],false);
// IMU 挂顶盖下表面机身中心：板顶/芯片顶与盖底贴合（dev 改挂身后中层）。
if (!isDevLayout) instance("IMU","机身IMU（MPU6050，孔位待实测）",[0,0,chassisBottomZ+41]);

// ---------------- 顶面：电池 + 传感器桅杆 ----------------
define("3S电池包",[block("3S 11.1V 3000mAh电池包络（实测43×133×27，长边沿x）",[133,43,27],[0,0,13.5],C.dark,4),block("3S电池标签",[70,30,1],[0,0,27.5],C.accent,3)],false);
// 绑带环抱实测 43×27 截面：内圈 46×30 留装配裕度、壁厚2，沿 X 拉伸出 16mm 带身。
define("电池绑带",[plate("尼龙绑带",[rect(50,34),rect(46,30)],16,[0,0,0],C.frame,[0,1,0],[0,0,1],[1,0,0])],false);
const coverTopZ = chassisBottomZ + 50; // 220
if (isDevLayout) {
  // 长边沿 y 放进 138 内腔；z 13.5 中心落在舱底+14
  instance("3S电池包","3S 11.1V 3000mAh动力电池包（舱内，实测133×43×27）",[0,0,chassisBottomZ+13.5],Math.PI/2);
} else {
  instance("3S电池包","3S 11.1V 3000mAh动力电池包（实测133×43×27）",[0,40,coverTopZ+0.5]);
  // 带心对准电池中心 234：底横带 217..219 穿顶盖长槽，侧立带避让桅杆。
  for (const x of [-35, 35]) instance("电池绑带",`电池绑带${x}`,[x-8,40,coverTopZ+14]);
}
define("传感器桅杆",[
  // 舵机板挪上板顶两墙之间(x±32内腔容43)：板孔位34×48对(±17,±24)开Ø2.5引孔M3×10自攻；
  // (±52,12)r4是盖支撑耳锁芯穿位勿动；走线孔Ø12放法兰(±48,-15)与顶盖(±48,-57)直通舱内引总线(过5264插头)
  plate("雷达/相机桅杆底板",[chamfer(118,66,8),...[-42,42].flatMap(x=>[-25,25].map(y=>circle(1.7,x,y))),...[-17,17].flatMap(x=>[-24,24].map(y=>circle(1.25,x,y))),circle(4,-52,12),circle(4,52,12),circle(6,-48,-15),circle(6,48,-15)],5,[0,0,0],C.accent),
  // 侧板高102→100：台板独立成件后坐在板顶上，原2mm嵌合是整件打印画法，拆开就是实体相交。
  ...[-35,35].map(x=>plate("带走线孔的桅杆侧板",[chamfer(38,100,8,0,50),chamfer(16,60,5,0,53)],6,[x,0,0],C.frame,[0,1,0],[0,0,1],[1,0,0])),
  block("桅杆中部横撑",[82,26,8],[0,0,55],C.accent,3),
  // 相机托板：相机底面孔(距17.5)从板下往上拧。板探出侧板前沿(y-19)向前悬挑，嵌侧板3mm。
  plate("相机托板",[chamfer(84,40,4,0,-36),circle(1.25,-8.75,-37),circle(1.25,8.75,-37)],4,[0,0,44],C.frame),
  // 托板下斜撑：y-z面三角肋，嵌侧板前沿3mm、顶嵌托板底1mm。
  ...[35,-35].map(x=>plate("相机托板斜撑",[[[-16,29],[-16,45],[-50,45]]],6,[x,0,0],C.frame,[0,1,0],[0,0,1],[1,0,0])),
]);
define("USB相机",[
  block("USB相机外壳占位（实测高52厚36）",[70,36,52],[0,0,0],C.shell,5),
  block("USB镜头占位",[24,3,24],[0,-19.5,0],C.glass,3),
],false);
define("YDLIDAR X3 Pro",[
  tube("X3 Pro雷达本体（实测Ø80×27）",40,27,[0,0,13.5],C.dark,[0,0,1],0),
  tube("雷达底部电机占位（Ø80圆边相切）",9,8,[0,36,-4],C.metal,[0,0,1],0),
],false);
// 雷达台板独立成件（用户要求）。雷达不直接贴板——4根Ø10×15六角台座立柱垫高15。
// 雷达耳孔只能过M2(Ø2.4即M3自攻引孔)、手头只有M3×10无螺母：丝从上自攻穿7mm耳再咬柱顶3mm(全长吃满)；
// 实测孔位两排梯形：排距57，-y排孔距62、+y排孔距50。
// +y向电机避让位Ø30(电机在Ø80圆边相切)——超板边，外轮廓顶边x±9.63断开沿圆280°凹弧成U槽；r8走线。(±35,±12)四孔对两侧板中线，M3自攻进板顶沿固定。
const motorNotch: Loop = [];
{ const a0 = Math.atan2(11.5, 9.627), a1 = Math.atan2(11.5, -9.627) - 2*Math.PI;
  for (let i = 0; i <= 48; i++) { const a = a0 + (a1 - a0) * i / 48; motorNotch.push([15*Math.cos(a), 36 + 15*Math.sin(a)]); } }
const radarPlateOutline = [...chamfer(95,95,8).slice(0,5), ...motorNotch, ...chamfer(95,95,8).slice(5)];
const radarFoot = [[-31,-28.5],[31,-28.5],[-25,28.5],[25,28.5]] as [number,number][];
define("雷达台板",[
  plate("雷达安装台板",[radarPlateOutline,circle(8,0,0),...[-20.5,20.5].flatMap(x=>[2,22].map(y=>circle(1.25,x,y))),...[-35,35].flatMap(x=>[-12,12].map(y=>circle(1.7,x,y)))],5,[0,0,0],C.accent),
  // M3×10自上自攻：穿耳7mm→咬柱顶3mm（Ø2.5引孔即已打印版本，无需螺母）
  ...radarFoot.map(([x,y])=>tube("雷达台座立柱Ø10×15(Ø2.5引孔)",5,15,[x,y,12.5],C.frame,[0,0,1],1.25,6)),
]);
const mastZ = coverTopZ + 0.5; // 桅杆底板落在顶盖上方留 0.5 贴合间隙
instance("传感器桅杆","中心雷达/相机双柱桅杆",[0,-42,mastZ]);
instance("雷达台板","雷达安装台板",[0,-42,mastZ+100]);
instance("YDLIDAR X3 Pro","YDLIDAR X3 Pro雷达（梯形孔位垫15台座）",[0,-42,mastZ+120]);
// 相机吊在雷达台板前缘下：顶面贴台板底(局部z48..100)、背面贴侧板前沿(y-19)；顶面孔距17.5拧台板底孔。
instance("USB相机","前向USB AI相机（实测高52厚36）",[0,-79,mastZ+74]);
if (!isDevLayout) instance("雷达USB转接板", "雷达USB转接板（雷达线缆占位）", [0, -30, mastZ + 112.5], 0);
// 急停按钮盒：双Ø12钮、孔距80沿x；盒横放桅杆与电池间空档(y±9)。
define("急停",[block("急停按钮盒占位（双Ø12孔距80）",[90,18,45],[0,0,22.5],C.dark,3),block("红色急停钮",[16,16,10],[-40,0,45],"#b74438",3),block("急停钮",[16,16,10],[40,0,45],C.metal,3)],false);
// 桅杆底板(y-75..-5)与电池(y≥18.5)夹缝横放(y-7..11)，过线孔跟钮(x±40,y2)。
instance("急停","顶盖急停开关盒",[0,2,coverTopZ+0.5]);

// ---------------- dev：身后三层电控台（下舵机板 / 中树莓派 / 上雷达转接） ----------------
if (isDevLayout) {
  const conDep = 40; // 台板探出 +y（远离机身中心）
  const conH = 64;
  const shelfT = 3;
  const z1 = 10; // 下层台面底
  const z2 = 34; // 中层
  const z3 = 56; // 上层（雷达转接）
  const shelfLoops = (w: number, d: number, holes: [number, number][]) => [
    chamfer(w, d, 4, 0, d / 2),
    ...holes.map(([x, y]) => circle(1.25, x, y + d / 2 - 4)),
    circle(5, 0, d / 2 - 4), // 中层走线孔
  ];
  const busHoles = [-17, 17].flatMap(x => [-24, 24].map(y => [x, y] as [number, number]));
  const piHoles = [-29, 29].flatMap(x => [-22.5, 22.5].map(y => [x, y] as [number, number]));
  // 转接板 45×24：占位孔 38×17（待实测）
  const radarUsbHoles = [-19, 19].flatMap(x => [-8.5, 8.5].map(y => [x, y] as [number, number]));
  define("身后三层电控台", [
    // 后贴墙法兰：贴在围板外侧面 y+，自攻进围板；台体沿 +y 外伸
    plate("后贴墙法兰", [
      chamfer(102, conH, 4),
      ...[-38, 38].flatMap(x => [16, 46].map(z => circle(1.05, x, z - conH / 2))),
    ], 2.5, [0, -1.2, conH / 2], C.shell, [1, 0, 0], [0, 0, 1], [0, 1, 0]),
  plate("下层安装台（舵机板 34×48）", shelfLoops(76, conDep, busHoles), shelfT, [0, conDep / 2, z1], C.accent),
    plate("中层安装台（树莓派 58×49）", shelfLoops(92, conDep, piHoles), shelfT, [0, conDep / 2, z2], C.accent),
    plate("上层安装台（雷达 USB 转接 45×24）", [
      chamfer(56, 34, 3, 0, conDep / 2 - 1), // 前缘加长 4mm，USB 插头探出外沿
      ...radarUsbHoles.map(([x, y]) => circle(1.25, x, y + conDep / 2 - 3)),
    ], shelfT, [0, conDep / 2, z3], C.accent),
    ...[-1, 1].map(sx => plate(`侧封板${sx > 0 ? "右" : "左"}`, [
      chamfer(conH - 4, conDep + 2, 3, 0, conDep / 2),
      rect(16, 26, 0, conDep / 2 - 2),
    ], 2.5, [sx * 50, conDep / 2, conH / 2], C.frame, [0, 1, 0], [0, 0, 1], [1, 0, 0])),
    ...busHoles.map(([x, y], i) => tube(`下层铜柱座${i}`, 3.5, 5.5, [x, y + conDep / 2 - 4, z1 + shelfT + 5.5 / 2], C.metal, [0, 0, 1], 1.25)),
    ...piHoles.map(([x, y], i) => tube(`中层铜柱座${i}`, 3.5, 11, [x, y + conDep / 2 - 4, z2 + shelfT + 11 / 2], C.metal, [0, 0, 1], 1.25)),
    ...radarUsbHoles.map(([x, y], i) => tube(`上层铜柱座${i}`, 3, 4.5, [x, y + conDep / 2 - 3, z3 + shelfT + 4.5 / 2], C.metal, [0, 0, 1], 1.1)),
    block("侧向加强撑", [3, conDep, 18], [52, conDep / 2 - 4, z2 + 9], C.frame, 1),
    block("侧向加强撑", [3, conDep, 18], [-52, conDep / 2 - 4, z2 + 9], C.frame, 1),
  ]);
  group("身后电控总成", [0, 75, chassisBottomZ + 6]);
  instance("身后三层电控台", "身后三层电控台（下舵机·中树莓派·上雷达转接）", [0, 0, 0], 0, "身后电控总成");
  // 舵机板 USB 朝 +y 外；板系局部 -y 为 USB 侧 → 翻转 180°
  instance("幻尔控制板", "幻尔总线舵机控制板（身后下层）", [0, 18, z1 + shelfT + 5.5 + 2.4], Math.PI, "身后电控总成");
  instance("树莓派4B", "树莓派4B主控（身后中层）", [0, 20, z2 + shelfT + 11 + 9], -Math.PI / 2, "身后电控总成");
  instance("雷达USB转接板", "雷达USB转接板（身后上层）", [0, 16, z3 + shelfT + 4.5 + 3.2], 0, "身后电控总成");
  if (isDevLayout) {
    instance("IMU", "机身IMU（身后中层侧贴）", [32, 14, z2 + shelfT + 8], 0, "身后电控总成");
  }
  project.interferenceRules!.push(
    { componentA: "身后三层电控台（下舵机·中树莓派·上雷达转接）", componentB: "3S 11.1V 3000mAh动力电池包（舱内，实测133×43×27）", reason: "电控台在后围板外，舱内电池分置", source: "dev-layout" },
    { componentA: "身后三层电控台（下舵机·中树莓派·上雷达转接）", componentB: "幻尔总线舵机控制板（身后下层）", reason: "板用铜柱座拴在同一打印件孔位上", source: "dev-layout" },
    { componentA: "身后三层电控台（下舵机·中树莓派·上雷达转接）", componentB: "树莓派4B主控（身后中层）", reason: "板用铜柱座拴在同一打印件孔位上", source: "dev-layout" },
    { componentA: "身后三层电控台（下舵机·中树莓派·上雷达转接）", componentB: "雷达USB转接板（身后上层）", reason: "板用铜柱座拴在同一打印件孔位上", source: "dev-layout" },
    { componentA: "围板", componentB: "3S 11.1V 3000mAh动力电池包（舱内，实测133×43×27）", reason: "软包电池入舱贴壁占位，实体包络大于舱壁到角圆弧", source: "dev-layout" },
    { componentA: "裙沿对锁螺钉M2.6×20", componentB: "3S 11.1V 3000mAh动力电池包（舱内，实测133×43×27）", reason: "螺钉示意件非实体紧固", source: "dev-layout" },
    { componentA: "树莓派4B主控（身后中层）", componentB: "雷达USB转接板（身后上层）", reason: "两层板之间留出 8mm 走线缝，包络外扩重叠", source: "dev-layout" },
  );
}

// ---------------- 外购清单（参考选型，非停购） ----------------
project.purchased = [
  {id:"servo-85h",name:"幻尔HTD-85H智能总线舵机（髋/膝）",spec:"9~14.8V；堵转85kg·cm@11.1V；0.2s/60°；0~240°；153g；UART总线",qty:"8",unit:"只",vendor:"幻尔旗舰店（淘宝）",note:"参考价¥200/只≈¥1600。若与六足共用库存需合计数量。来源：https://www.hiwonder.com/"},
  {id:"servo-45h",name:"幻尔HTD-45H智能总线舵机（偏航）",spec:"9~12.6V；堵转45kg·cm@11.1V；0.18s/60°；0~240°；约60g",qty:"4",unit:"只",vendor:"幻尔旗舰店（淘宝）",note:"参考价¥110/只≈¥440。注意耐压上限12.6V，3S满电恰好，不可用4S。来源：https://www.hiwonder.com/products/htd-45h"},
  {id:"bus-board",name:"幻尔总线舵机控制板",spec:"幻尔总线舵机控制器；型号待确认",qty:"1",unit:"块",vendor:"幻尔旗舰店",note:"参考价¥139。需确认串口协议开放与舵机供电走线方式。"},
  {id:"controller",name:"树莓派4B主控",spec:"视觉/雷达数据汇聚；UART驱总线板",qty:"1",unit:"块",vendor:"淘宝",note:"参考价¥400~600按内存容量。也可用已有备件。"},
  {id:"lidar",name:"YDLIDAR X3 Pro",spec:"三角测距12m，4000点/秒，UART TTL，ROS2官方驱动",qty:"1",unit:"台",vendor:"YDLIDAR渠道",note:"参考价¥174。安装孔位到货复测。"},
  {id:"camera",name:"USB相机720p+",spec:"前向AI识别/图传",qty:"1",unit:"只",vendor:"淘宝",note:"参考价¥50。"},
  {id:"imu",name:"MPU6050六轴IMU",spec:"I2C姿态反馈",qty:"1",unit:"块",vendor:"淘宝",note:"参考价¥5。"},
  {id:"battery",name:"3S 11.1V锂电3000mAh（限额）",spec:"XT60+平衡口；12舵机平地行走持续按15A估",qty:"1",unit:"块",vendor:"正规航模商",note:"整项限额¥120。HTD-85H 9~14.8V与HTD-45H上限12.6V兼容3S直供。"},
  {id:"charger",name:"B3/B6平衡充（2S~4S）",spec:"含电源",qty:"1",unit:"台",vendor:"正规航模商",note:"整项限额¥60，已有可复用则不买。"},
  {id:"logic-buck",name:"XT60转USB降压线（5V3A）",spec:"输入XT60；输出USB-A直插树莓派/雷达/相机",qty:"1",unit:"块",vendor:"淘宝",note:"参考价¥20。"},
  {id:"distribution",name:"配电（限额）",spec:"XT60延长×2、WAGO 221×10、20A保险、3S低压报警",qty:"1",unit:"批",vendor:"电气辅料",note:"整项限额¥35。"},
  {id:"hardware",name:"紧固与连杆标准件（限额）",spec:"M3/M4螺丝螺母、法兰轴承、支腿螺栓",qty:"1",unit:"批",vendor:"标准件商",note:"整项限额¥45。"},
  {id:"bus-cables",name:"总线舵机线缆（5264-3P）",spec:"四腿菊花链，10/20/30cm搭配",qty:"1",unit:"批",vendor:"幻尔旗舰店",note:"整项限额¥15。"},
  {id:"stop",name:"急停与快插（限额）",spec:"自锁按钮+电池快插",qty:"1",unit:"批",vendor:"电气商",note:"整项限额¥20。"},
  {id:"misc",name:"辅料（限额）",spec:"杜邦线、热缩管、扎带、魔术贴",qty:"1",unit:"批",vendor:"辅料商",note:"整项限额¥15。"},
];

// ---------------- 求值与验收 ----------------
let maxPrinted = 0, bodyCount = 0;
// 打印尺寸按 part 并集 bbox 量（多实体合并后整体是一个打印件，按 body 量会漏报外悬特征）
const partBBox = new Map<string, { printed: boolean; mn: number[]; mx: number[] }>();
for (const [key,{bodies,printed}] of templates) {
  for (const body of bodies) {
    try { body.evaluated = evaluateNativeBody(kernel,body); }
    catch(error) { throw new Error(`${key}/${body.name}: ${String(error)}`); }
    if (!(body.evaluated.volumeMm3 > 0)) throw new Error(`Invalid solid: ${key}/${body.name}`);
    if (printed) {
      const ps = body.evaluated.positions;
      let rec = partBBox.get(key);
      if (!rec) { rec = { printed, mn: [1e9,1e9,1e9], mx: [-1e9,-1e9,-1e9] }; partBBox.set(key, rec); }
      for (let i = 0; i < ps.length; i += 3) for (let k = 0; k < 3; k++) { rec.mn[k] = Math.min(rec.mn[k], ps[i+k]); rec.mx[k] = Math.max(rec.mx[k], ps[i+k]); }
    }
    bodyCount++;
  }
}
const oversize: string[] = [];
for (const [key, rec] of partBBox) {
  const size = rec.mx.map((v, i) => v - rec.mn[i]);
  const extent = Math.max(...size); maxPrinted = Math.max(maxPrinted, extent);
  if (extent > 250.01) oversize.push(`${key} ${size.map(v => v.toFixed(0)).join("×")}`);
}
if (oversize.length) console.warn(`⚠ 打印件并集超 250mm 成型尺寸(${oversize.length}): ${oversize.join("；")} —— 需分件打印或放大床`);
// 安装孔通畅检测：打印件内每个小孔(轮廓外接≤Ø18)沿拉伸轴±2mm拉成探柱，被同件其他实体填>35%判定为孔被挡。
// 大孔(沉窝r10/轴承座r15.5/长槽)是凹槽与座孔非穿栓孔道不检；非打印包络件不检；
// 豁免孔内本来就穿件的有意配合（舵盘含轴尖/轴、叉板栓孔含过渡块、脚掌孔配凸舌）。
const holeBlocked: string[] = [];
const holeBlockExempt = (blocker: string) => /轴尖|输出轴占位|后轴占位|叉板过渡|脚踝座\+凸舌|垫板·栓层/.test(blocker);
const manifoldOf = (b: { evaluated?: { positions: number[]; indices: number[] } }) => {
  const mesh = new kernel.Mesh({ numProp: 3, vertProperties: new Float32Array(b.evaluated!.positions), triVerts: new Uint32Array(b.evaluated!.indices), tolerance: .00001 });
  mesh.merge(); return new kernel.Manifold(mesh);
};
for (const [key,{bodies,printed}] of templates) {
  if (!printed) continue;
  const solids = bodies.map(b => b.evaluated ? manifoldOf(b) : null);
  bodies.forEach((body, bi) => {
    if (body.type !== "extrusion" || !body.loops || body.loops.length < 2 || !body.axis || body.depth == null) return;
    const ax = new THREE.Vector3(...body.axis).normalize();
    for (let li = 1; li < body.loops.length; li++) {
      if ((body as { suppressedLoops?: number[] }).suppressedLoops?.includes(li)) continue;
      const lp = body.loops[li], xs = lp.map(p => p[0]), ys = lp.map(p => p[1]);
      if (Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) > 18) continue;
      const probe: NativeBody = { ...body, loops: [lp], depth: body.depth + 4, origin: [body.origin[0] - ax.x * 2, body.origin[1] - ax.y * 2, body.origin[2] - ax.z * 2] };
      const pm = manifoldOf({ evaluated: evaluateNativeBody(kernel, probe) });
      const pv = pm.volume();
      solids.forEach((s, si) => {
        if (si === bi || !s || holeBlockExempt(bodies[si].name)) return;
        const hit = pm.intersect(s), v = hit.status() === "NoError" ? hit.volume() : 0; hit.delete();
        if (v > Math.max(.05, .35 * pv)) holeBlocked.push(`${key}/${body.name} 孔#${li} × ${bodies[si].name}：堵 ${v.toFixed(1)}mm³(占孔道 ${(100 * v / pv).toFixed(0)}%)`);
      });
      pm.delete();
    }
  });
  solids.forEach(s => s?.delete());
}
if (holeBlocked.length) throw new Error(`安装孔被遮挡 ${holeBlocked.length} 处：\n  ${holeBlocked.join("\n  ")}`);
const bounds = new THREE.Box3();
for(const c of project.components.filter(c=>!c.assembly)) {
  const bodies=project.parts[`${c.path}|${c.configuration}`].nativeBodies!;
  for(const body of bodies) {const g=bodyGeometry(body);g.applyMatrix4(worldMatrix(c.transformSI));g.computeBoundingBox();bounds.union(g.boundingBox!);g.dispose();}
}
if (project.components.filter(c=>c.name.includes("HTD-85H")).length !== 8) throw new Error("HTD-85H count mismatch");
if (project.components.filter(c=>c.name.includes("HTD-45H")).length !== 4) throw new Error("HTD-45H count mismatch");
const requiredHardware = isDevLayout
  ? ["3S 11.1V 3000mAh动力电池包（舱内，实测133×43×27）", "树莓派4B主控（身后中层）", "YDLIDAR X3 Pro雷达（梯形孔位垫15台座）", "幻尔总线舵机控制板（身后下层）", "雷达USB转接板（身后上层）", "机身IMU（身后中层侧贴）", "前向USB AI相机（实测高52厚36）"]
  : ["3S 11.1V 3000mAh动力电池包（实测133×43×27）", "树莓派4B主控（85×56占位）", "YDLIDAR X3 Pro雷达（梯形孔位垫15台座）", "幻尔总线舵机控制板（43×59，桅杆底板外置）", "机身IMU（MPU6050，孔位待实测）", "前向USB AI相机（实测高52厚36）"];
for (const required of requiredHardware) {
  if (!project.components.some(c => c.name === required)) throw new Error(`Missing required hardware component: ${required}`);
}
const servoComponents = project.components.filter(c=>/偏航舵机|髋俯仰舵机|膝俯仰舵机/.test(c.name));
if (servoComponents.length !== 12) throw new Error(`Servo count mismatch: ${servoComponents.length}`);
const buildForce = process.argv.includes("--force");
await fs.mkdir(path.dirname(output),{recursive:true});
try {
  const previous=await fs.readFile(output,"utf8");
  try {
    const prevDoc = JSON.parse(previous) as { readOnly?: boolean; readOnlyNote?: string };
    if (prevDoc.readOnly && !buildForce) {
      throw new Error(`输出 ${output} 已标为只读（${prevDoc.readOnlyNote || "打印件已按此版加工"}）。续改几何请另指定 .f3d.json，或加 --force 覆盖正本。`);
    }
  } catch (e) {
    if (e instanceof Error && (e.message.includes("只读") || e.message.includes("--force"))) throw e;
  }
  const backup=output.replace(/\.f3d\.json$/i,".before-detail.json.bak");
  try {await fs.writeFile(backup,previous,{flag:"wx"});} catch(e) {if((e as NodeJS.ErrnoException).code!=="EEXIST")throw e;}
} catch(e) {if((e as NodeJS.ErrnoException).code!=="ENOENT")throw e;}
await fs.writeFile(output,JSON.stringify(project));
// 零干涉断言：任何组件对存在正体积交集、或存在无法检查的实体，都视为生成失败。
// 全装配只允许贴合面（零体积）与穿孔间隙。断言在写盘后执行，快照供定位。
{
  const meshes: InterferenceMesh[] = [];
  for (const c of project.components.filter(c=>!c.assembly)) {
    const bodies=project.parts[`${c.path}|${c.configuration}`].nativeBodies!;
    bodies.forEach((body,i)=>{ if(body.evaluated) meshes.push({componentId:c.id,componentName:c.name,bodyIndex:i,positions:body.evaluated.positions,indices:body.evaluated.indices,matrix:worldMatrix(c.transformSI).elements.slice(),source:"native"}); });
  }
  const sweep=checkInterferences(kernel,meshes);
  const ruleFor = (a: string, b: string) => (project.interferenceRules ?? []).find(r => (r.componentA === a && r.componentB === b) || (r.componentA === b && r.componentB === a));
  const undeclared = sweep.pairs.filter(p => !ruleFor(p.componentA, p.componentB));
  if (undeclared.length || sweep.uncheckable.length) {
    const lines=[...undeclared.map(p=>`  ${p.componentA} × ${p.componentB}  ${p.volumeMm3.toFixed(2)} mm³`),...sweep.uncheckable.map(u=>`  无法检查 ${u.componentId} body${u.bodyIndex}：${u.reason}`)];
    throw new Error(`零干涉断言失败：${undeclared.length} 对未声明实体相交 / ${sweep.uncheckable.length} 项无法检查\n${lines.join("\n")}`);
  }
}
console.log(JSON.stringify({output,components:project.components.length,uniqueParts:templates.size,uniqueBodies:bodyCount,maxPrintedMm:maxPrinted,assemblyMm:bounds.getSize(new THREE.Vector3()).toArray(),servoCount:12,servoBreakdown:{HTD85H:8,HTD45H:4},requiredHardware:['3S battery','Raspberry Pi 4B','YDLIDAR X3 Pro','USB camera','MPU6050 IMU','Hiwonder bus controller'],purchased:project.purchased.length},null,2));
