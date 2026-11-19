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
    "YDLIDAR X3 Pro雷达、前向USB相机、MPU6050 IMU按占位布置；雷达/相机安装孔、IMU固定孔位待实物到货复测。",
    "3S电池在顶盖上方绑带固定（绑带穿过顶盖长槽）；幻尔控制板、树莓派4B、IMU在舱内；电池实际外形与绑带长度待实测。",
    "当前姿态通过零实体干涉检查；完整关节扫掠、步态、实物扭矩与孔位均未验收，结构方案不是成品验证。",
  ],
};
const templates = new Map<string, { bodies: NativeBody[]; printed: boolean }>();
// n默认96段：32段在小孔(Ø3级)上碎成多边形，测量拾取/读数都难看
function circle(r: number, cx = 0, cy = 0, n = 96): Loop {
  return Array.from({ length: n }, (_, i) => [cx + r * Math.cos(i * 2 * Math.PI / n), cy + r * Math.sin(i * 2 * Math.PI / n)]);
}
function rect(w: number, h: number, cx = 0, cy = 0): Loop { return [[cx-w/2,cy-h/2],[cx+w/2,cy-h/2],[cx+w/2,cy+h/2],[cx-w/2,cy+h/2]]; }
function chamfer(w: number, h: number, d = 6, cx = 0, cy = 0): Loop {
  return [[-w/2+d,-h/2],[w/2-d,-h/2],[w/2,-h/2+d],[w/2,h/2-d],[w/2-d,h/2],[-w/2+d,h/2],[-w/2,h/2-d],[-w/2,-h/2+d]].map(([x,y])=>[x+cx,y+cy]);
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
// 单件底盘 200×150；四条腿的舱底支架安装孔由腿锚点反算，另有支柱/过线孔。
const strutXY = [-82, 82].flatMap(x=>[-58,58].map(y=>[x,y] as [number,number]));
// 锚点在底盘投影外（同六足约定）：偏航舵机/舵盘/髋桥全部外悬，
// 舱底支架翼板伸进底盘下方栓接。舵盘 r20 距角点(100,75)需>20mm。
const legs = [
  {id:"左前",at:[-118,-87] as V,yaw:-3*Math.PI/4}, {id:"右前",at:[118,-87] as V,yaw:-Math.PI/4},
  {id:"左后",at:[-118,87] as V,yaw:3*Math.PI/4}, {id:"右后",at:[118,87] as V,yaw:Math.PI/4},
];
const bracketHoles: Loop[] = [];
const wireHoles: Loop[] = [];
for (const leg of legs) {
  const u: V = [Math.cos(leg.yaw),Math.sin(leg.yaw),0], t: V = [-u[1],u[0],0];
  // 栓带-76..-56×s±8贯通栓配舱内压板夹甲板。浅端避让：舱支柱局部≈-46±5、围板脚|x|95/|y|70。
  for (const dx of [-76,-70,-62,-56]) for (const s of [-8,8]) {
    const hx = leg.at[0]+dx*u[0]+s*t[0], hy = leg.at[1]+dx*u[1]+s*t[1];
    bracketHoles.push(circle(1.7,hx,hy));
  }
  wireHoles.push(circle(3,leg.at[0]-84*u[0],leg.at[1]-84*u[1]));
}
const chassisBottomZ = 170; // 底板顶面 176
// 偏航钳口（舌板锁在顶盖/底板延伸之间）：全宽臂被舵盘扫掠区(|y|<22,z<179.5)和围板脚卡死，
// 只能走双侧带——底板延伸带在|y|22..27、甲板面高度(z170..175.5)从围板底缝穿出到舷外，
// 顶盖搭板全宽平伸。舌板翼缘进槽：下翼缘贴带上、上翼缘贴搭板底，各自栓付不贯通。
const jawArmBodies: NativeBody[] = [], jawTabBodies: NativeBody[] = [];
for (const leg of legs) {
  const u = [Math.cos(leg.yaw),Math.sin(leg.yaw)], t = [-u[1],u[0]];
  const L = (x:number,y:number):[number,number] => [leg.at[0]+x*u[0]+y*t[0], leg.at[1]+x*u[1]+y*t[1]];
  const lRect = (x0:number,y0:number,x1:number,y1:number):Loop => [L(x0,y0),L(x0,y1),L(x1,y1),L(x1,y0)];
  for (const s of [1,-1]) {
    jawArmBodies.push(plate("偏航甲板延伸带（舵盘扫掠外）",[lRect(-62,Math.min(s*22,s*27),20,Math.max(s*22,s*27)),circle(1.7,...L(-2,s*24.5)),circle(1.7,...L(6,s*24.5)),circle(1.7,...L(14,s*24.5))],5.5,[0,0,-3],C.frame));
  }
  // 顶盖搭板全宽一块（z215无舵盘扫掠限制），6孔从上拧舌板上翼缘Ø2.5引孔。
  jawTabBodies.push(plate("偏航顶盖延伸搭板",[lRect(-55,-28,26,28),...[-24.5,24.5].flatMap(y=>[-2,6,14].map(x=>circle(1.7,...L(x,y))))],5,[0,0,0],C.shell));
}
define("底盘",[
  plate("200×150四足底板",[chamfer(200,150,20),...strutXY.map(([x,y])=>circle(1.7,x,y)),...bracketHoles,...wireHoles],6,[0,0,-3],C.frame),
  ...jawArmBodies,
  plate("围板定位止口",[chamfer(189.4,139.4,12),chamfer(185.4,135.4,10)],4.5,[0,0,2.5],C.frame),
  // 电控板铜柱座：柱顶z8=板下5mm间隙，Ø2.5引孔自攻。树莓派58×48@(±29,40±24)；舵机板34×48@(±17,-25±24)。
  ...[...[-29,29].flatMap(x=>[16,64].map(y=>[x,y] as [number,number])),...[-17,17].flatMap(x=>[-49,-1].map(y=>[x,y] as [number,number]))]
    .map(([x,y])=>tube("电控板柱座（Ø2.5自攻引孔）",4,5.5,[x,y,5.25],C.metal,[0,0,1],1.25)),
]);
define("舱壁",[plate("200×150围板（前端出线窗）",[chamfer(200,150,20),chamfer(190,140,12),rect(30,3.6,0,-72.7)],39,[0,0,0],C.shell)]);
const mastHoleXY = [[-42,-60],[42,-60],[-42,-10],[42,-10]] as [number,number][];
define("顶盖",[
  plate("可拆检修顶盖（含绑带长槽）",[chamfer(200,150,20),...[-60,-20,20,60].map(x=>chamfer(8,40,3,x,-45)),...strutXY.map(([x,y])=>circle(1.7,x,y)),...mastHoleXY.map(([x,y])=>circle(1.7,x,y)),rect(17,44,-35,39),rect(17,44,35,41),circle(6,70,-13),circle(6,70,67)],5,[0,0,0],C.shell),
  ...jawTabBodies,
  ...strutXY.map(([x,y])=>bolt([x,y,6])),
]);
define("前侧装甲",[plate("前斜切防撞装甲",[chamfer(140,24,9),...[-40,0,40].map(x=>chamfer(20,4,2,x,0))],5,[0,0,0],C.accent,[1,0,0],[0,0,1],[0,-1,0])]);
define("支柱",[tube("M4中空支柱",5,39,[0,0,0],C.metal,[0,0,1],2.2)],false);
group("机身总成",[0,0,0]);
instance("底盘","底盘",[0,0,chassisBottomZ+3],0,"机身总成");
instance("舱壁","围板",[0,0,chassisBottomZ+6],0,"机身总成");
instance("顶盖","检修顶盖",[0,0,chassisBottomZ+45],0,"机身总成");
for (const [x,y] of strutXY) instance("支柱",`舱支柱${x}-${y}`,[x,y,chassisBottomZ+25.5],0,"机身总成");
instance("前侧装甲","前端护杠",[0,-76.5,chassisBottomZ+25],0,"机身总成");

// ---------------- 舵机与关节（复用六足包络/支架/舵盘/髋桥） ----------------
define("HTD-85H总线舵机包络",[
  // 轴偏-x侧：轴心离-x端面~12→壳体x-12..53；安装孔全在+x单侧（前端面24×24阵，近轴边孔离轴24→u{24,48}）。
  // 注：端面孔/舵盘全是猜测占位，之前误套45H实测已回退，待85H实物复测。
  // 官方外形65.01×30×62.2——62.2是整机轴向全厚（含前后盘轴），壳体本体49。
  block("HTD-85H铝合金壳体（官方：65×30×62.2整机，壳体49，轴偏心）",[65,30,49],[20.5,0,0],C.dark,4),
  // 端面孔无侧耳：前端面4孔u{24,48}×z±12（猜测值待实测）——+t板穿板栓位。
  ...[24,48].flatMap(x=>[-12,12].map(y=>tube("85H前端面安装孔位（待实测）",2.2,1.6,[x,y,24.1],C.blue,[0,0,1],0))),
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
  // 后端面3孔：u20竖排间距14(y±7)+u27轴线上1个(y0)。安装走前端面栓板（见支架），背面孔暂只画标记。
  ...[13,28].flatMap(x=>[-7.5,7.5].map(y=>tube("45H前端面安装孔位",1.1,1,[x,y,20.1],C.blue,[0,0,1],0))),
  ...[-7,7].map(y=>tube("45H后端面安装孔位",1.1,1,[20,y,-20.4],C.blue,[0,0,1],0)),
  tube("45H后端面安装孔位",1.1,1,[27,0,-20.4],C.blue,[0,0,1],0),
  // 整机含轴53、两端对称各伸6.5：盘到端面缝1.5、舵盘Ø20×4(21.5..25.5)、轴尖Ø8凸出盘面1mm到26.5；后轴尖-26.5。
  // 舵盘8×M3螺纹在Ø14分度圆(r7)+中心固定孔（Ø8轴尖过孔→内r4）。
  tube("HTD-45H输出轴占位",7,1.5,[0,0,20.75],C.metal,[0,0,1],0),
  tube("HTD-45H输出舵盘占位（实测Ø20×4）",10,4,[0,0,23.5],C.accent,[0,0,1],4),
  tube("HTD-45H轴尖占位（凸出盘1mm）",4,5,[0,0,24],C.metal,[0,0,1],0),
  ...[0,1,2,3,4,5,6,7].map(i=>tube("45H舵盘M3孔位",1.1,0.6,[7*Math.cos(i*Math.PI/4),7*Math.sin(i*Math.PI/4),25.8],C.blue,[0,0,1],0)),
  // 后端同款Ø20×4圆盘（对称布局：缝1.5、盘4、轴尖出1）+8×Ø14分度孔位标记。
  tube("HTD-45H后轴占位",7,1.5,[0,0,-20.75],C.metal,[0,0,1],0),
  tube("HTD-45H后舵盘占位（实测Ø20×4）",10,4,[0,0,-23.5],C.accent,[0,0,1],4),
  tube("HTD-45H后轴尖占位",4,5,[0,0,-24],C.metal,[0,0,1],0),
  ...[0,1,2,3,4,5,6,7].map(i=>tube("45H后舵盘孔位",1.1,0.6,[7*Math.cos(i*Math.PI/4),7*Math.sin(i*Math.PI/4),-25.8],C.blue,[0,0,1],0)),
  block("HTD-45H总线插头",[13,7,8],[10,11,-13],C.accent,1),
],false);
define("水平舵盘",[
  // 10.5mm跨距：底面贴45H盘面、顶面离髋桥底板0.5（栓拉贴紧）。内圈8×Ø14分度圆=舵盘实测M3孔位：上层开r10
  // 中心沉窝4.5深留6mm栓层（M3×10=6栓层+4盘牙正好）——8孔相邻距5.36mm，Ø10法兰头放不下，
  // 内圈要用内六角/圆头M3（头Ø≤5.5，沉窝r10正好收）；窝边到外圈栓孔(±12,r1.7)留0.3壁。
  // 中心孔Ø10过轴尖(凸出1mm)；外圈±12通孔接髋桥底板（穿板拧horn顶螺纹）。
  plate("带八孔内圈的铝舵盘·栓层",[circle(20),circle(5),...[-12,12].map(x=>circle(1.7,x,0)),...[-12,12].map(y=>circle(1.7,0,y)),
    ...[0,1,2,3,4,5,6,7].map(i=>circle(1.7,7*Math.cos(i*Math.PI/4),7*Math.sin(i*Math.PI/4)))],6,[0,0,0],C.accent),
  plate("带八孔内圈的铝舵盘·沉头窝层",[circle(20),circle(10),...[-12,12].map(x=>circle(1.7,x,0)),...[-12,12].map(y=>circle(1.7,0,y))],4.5,[0,0,6],C.accent),
  // 中心压盖凸出顶面2.5伸进髋桥r8中心孔当定位台（原bore7.5>r7是退化壳，改实心）。
  tube("舵盘中心压盖",7,8,[0,0,9],C.metal,[0,0,1]),
]);
define("舱底舵机固定支架",[
  // 翼板延长到x-80：栓带-76/-70/-62/-56×s±8共8栓贯通进舱内压板（三明治夹甲板）；
  // 栓带自攻拧压板Ø2.5引孔（4翼板+0.5缝+6甲板+压板=14.5）；底盘孔同步。
  plate("舱底安装翼板",[rect(54,38,-53),...[[-76,8],[-76,-8],[-70,8],[-70,-8],[-62,8],[-62,-8],[-56,8],[-56,-8]].map(([x,y])=>circle(1.7,x,y))],4,[0,0,3],C.metal),
  // 前端面栓板4mm(下层2mm带Ø3.4过孔、上层2mm带Ø10沉头窝)：舵机前端面在支架系z1
  // （舵机原点低于支架19），实测端面4孔u{13,28}×z±7.5穿板拧面螺纹；
  // 中心孔r11：舵盘Ø20占local z2.5..6.5与栓板重叠，盘在孔里转。
  // 沉头窝层开整块矩形沉窝(x6.75..33.25,y±13)收4颗法兰头——单个Ø10窝会跟r11中心孔相贯破边界。
  plate("偏航前端面栓板",[rect(64,44,20),circle(11),...[13,28].flatMap(x=>[-7.5,7.5].map(y=>circle(1.7,x,y)))],2,[0,0,1],C.metal),
  plate("偏航前端面栓板（沉头窝层）",[rect(64,44,20),rect(45,26,10.75)],2,[0,0,3],C.metal),
  // 托框只做机身定位（45H无耳片，耳孔删）：内窗偏x-12.5..32.5包偏心机身-10..30。
  plate("偏航机身定位托框",[rect(100,38,3),rect(45,29,10)],4,[0,0,-8],C.metal),
  // 角隅楔板：原10mm窄腹板是单臂梁；楔板x到-38为止。
  plate("舱体到舵耳角隅楔板",[[[-47,-8],[-38,-8],[-38,4],[-42.5,6],[-47,6]]],38,[0,19,0],C.frame,[1,0,0],[0,0,1],[0,-1,0]),
  // 双侧x-z侧墙：楔板顶拉到端面栓板(z5)串成桁架；墙在机身(y±10)外。
  // 舵机段下延到z-20并开2个Ø3.2栓孔——下笼侧墙贴内面横栓对接（上下锁，舵机不再单端面悬臂）。
  ...[-17.7,21.7].map(y=>plate("托框侧拉墙",[[[-42,-4],[-15,-4],[-15,-20],[52,-20],[52,5],[-42,5]],circle(1.6,-5,-15),circle(1.6,28,-15)],4,[0,y,0],C.frame,[1,0,0],[0,0,1],[0,-1,0])),
  // 舌板钳口（双侧槽钢，舌板锁在顶盖搭板/底板延伸带之间）：全宽舌板过不了舵盘扫掠区(|y|<22)+围板脚，
  // 改走y±22..27双侧带。立壁x21..25从过桥生根(z4)爬到顶盖底(z52)；下翼缘直接贴延伸带顶面
  // (local z13..17=世界175.5..179.5，顶面让髋桥横梁底180留0.5)通孔+母、
  // 上翼缘贴搭板底(留0.5)Ø2.5引孔；过桥x18..26 z0..8把立壁焊进侧墙/栓板。
  ...[22,-27].map(y=>plate("钳口立壁过桥",[rect(6,10,24,Math.sign(y)*22)],8,[0,0,0],C.frame)),
  ...[22,-27].map(y=>plate("偏航钳口立壁",[rect(5,48,Math.sign(y)*24.5,28)],4,[21,0,0],C.frame,[0,1,0],[0,0,1],[1,0,0])),
  ...[22,-27].map(y=>plate("偏航舌板下翼缘",[rect(33,5,6.5,Math.sign(y)*24.5),circle(1.7,-2,Math.sign(y)*24.5),circle(1.7,6,Math.sign(y)*24.5),circle(1.7,14,Math.sign(y)*24.5)],4,[0,0,13],C.metal)),
  ...[22,-27].map(y=>plate("偏航舌板上翼缘",[rect(33,5,6.5,Math.sign(y)*24.5),circle(1.25,-2,Math.sign(y)*24.5),circle(1.25,6,Math.sign(y)*24.5),circle(1.25,14,Math.sign(y)*24.5)],4,[0,0,48],C.metal)),
]);
// 偏航下笼（独立件，后装）：舵机后端面也锁住——底板贴面(local z-39)拧实测3孔(20,±7)/(27,0)，
// r11过后舵盘；笼墙(y±13.7..17.6)贴支架墙内面(留0.1栓拉缝)、Ø2.5自攻孔对支架墙Ø3.2。
// 装配序：舵机从下方滑入拧前端面→下笼从下面套上(后盘进r11孔)→4横栓锁墙+3栓锁后端面。
define("偏航下笼",[
  plate("下笼底板（后盘过孔r11）",[rect(51,35.4,10.5),circle(11),circle(1.7,20,7),circle(1.7,20,-7),circle(1.7,27,0)],4,[0,0,-43],C.metal),
  // +y墙开插头窗(x3..17,z-36.5..-27.5)：插头凸出机身面到y14.5穿过墙体；-y墙无插头。
  plate("下笼侧墙（插头窗）",[[[-15,-43],[36,-43],[36,-10],[-15,-10]],rect(14,9,10,-32),circle(1.25,-5,-15),circle(1.25,28,-15)],4,[0,17.6,0],C.metal,[1,0,0],[0,0,1],[0,-1,0]),
  plate("下笼侧墙（插头窗，镜像腿插头在-y侧故双侧开窗）",[[[-15,-43],[36,-43],[36,-10],[-15,-10]],rect(14,9,10,-32),circle(1.25,-5,-15),circle(1.25,28,-15)],4,[0,-13.6,0],C.metal,[1,0,0],[0,0,1],[0,-1,0]),
]);
// 偏航舱内压板（甲板顶面夹板）：翼板+甲板+压板三明治，贯通栓自攻进压板Ø2.5引孔。
// 覆盖x-80..-52：浅边离支柱(局部-46,r5边到-51)1mm、离围板内边(x95)留裕度；y±12盖s±8栓。
define("偏航舱内压板",[
  plate("甲板顶面夹板",[rect(28,24,-66,0),...[[-76,8],[-76,-8],[-70,8],[-70,-8],[-62,8],[-62,-8],[-56,8],[-56,-8]].map(([x,y])=>circle(1.25,x,y))],4,[0,0,0],C.metal),
]);
// 关节栓圈（±12=假设盘孔距24，待实测）：被驱板穿板拧舵盘。
const jointBolt = (jx:number):Loop[]=>[[12,0],[-12,0],[0,12],[0,-12]].map(([dx,dz])=>circle(1.7,jx+dx,dz));
define("髋桥",[
  plate("髋桥底板",[chamfer(40,32,4,5,0),circle(8,0,0),...[ [12,0],[-12,0],[0,12],[0,-12] ].map(([x,y])=>circle(1.7,x,y))],6,[0,0,-3],C.accent),
  // 耳板随大腿：内面47(+t留5.5舵盘位)/-32.5(-t包外面-32留0.5)，横梁托轨跟随。
  // 横梁断成两段让开底板栓孔区：栓孔(12,0)/中心孔r8边(x5..8)要求y-9..9无梁；+x不能移（会撞舵机耳片u19+）。
  block("髋桥横梁",[10,25.5,6],[10,-21.75,0],C.accent,1),
  block("髋桥横梁",[10,43,6],[10,30.5,0],C.accent,1),
  // 托轨加高到11(z-3..8)：6×6悬臂托耳板是最弱环节，上方空间空着不花钱。
  ...[-35.5,49.5].map(y=>block("髋桥外侧托轨",[56,6,11],[43,y,2.5],C.accent,1)),
  // 耳板下沿拉到-3与托轨/横梁熔接（原底边5.5悬空2.5mm）。
  // 耳板向外加厚5→8（内侧贴面不动）：薄板抗侧弯是最弱方向。
  ...[55,-32.5].map(y=>plate("髋关节双侧耳板",[chamfer(24,30.5,6,58,12.25),circle(7.5,60,16.5)],8,[0,y,0],C.frame,[1,0,0],[0,0,1],[0,-1,0])),
]);
// 大腿 110mm：髋/膝孔 r7.5，双侧板内宽63.5（-26..37.5）容纳62级舵机机身（实测要求>62）。
const upperLen = 110;
// 底边拉平到-24：整边着床，立打零支撑；平边同时充当底部加强脊。
// 板两端加长包端面栓孔：髋侧到-30、膝侧到164（膝端最远栓孔u158）。
const upperOutline: Loop = [[-30,-10],[-14,-24],[118,-24],[162,-14],[164,14],[112,23],[88,19],[40,23],[5,25],[-27,16]];

// 减重槽缩成z±7通槽：让开端面栓孔(z±12)与两端关节栓圈。
const upperHoles = [circle(7.5),circle(7.5,upperLen),...jointBolt(0),...jointBolt(upperLen),[[26,-6],[96,-6],[96,7],[26,7]]];
// -t板关节孔改轴承座孔r15.5：85H后盘Ø30自带轴承嵌入座孔；该侧无舵盘，栓圈孔省去。
// 减重槽右端收96→93：r15.5孔边到94.5，再远与孔相交。
const upperHolesRear = [circle(15.5),circle(15.5,upperLen),[[26,-6],[93,-6],[93,7],[26,7]]];
// 85H前端面安装孔（猜测值待实测）：24×24阵单侧+x、近轴边孔离轴24——每关节4孔(u+{24,48},z±12)穿板拧端面。
const upperFaceHoles = [0,upperLen].flatMap(j=>[24,48].flatMap(x=>[-12,12].map(z=>circle(1.7,j+x,z))));
// 大腿板按舵机端面贴装：+t板4mm占37.5..41.5（内面留0.5缝、外面贴舵盘背、端面栓孔穿板拧舵机面）；
// -t板(6mm)外移-26..-32：内档-26..37.5=63.5>62舵机整机含盘实测要求；
// r15.5孔是后轴销轴过孔——62整机后轴承盘只到t-17.5够不着板，销从外侧板穿此孔探后轴。
define("大腿双侧连杆",[
  plate("镂空大腿侧板（舵机端面栓侧）",[upperOutline,...upperHoles,...upperFaceHoles],4,[0,41.5,0],C.shell,[1,0,0],[0,0,1],[0,-1,0]),
  plate("镂空大腿侧板",[upperOutline,...upperHolesRear],6,[0,-26,0],C.shell,[1,0,0],[0,0,1],[0,-1,0]),
  // 撑块避开两端舵机包络：壳体x-12..53→髋占-12..53、膝占98..163，中间53..98留空放撑块。
  // 撑块下延到侧板底边-24从床面生根（block的at为中心），两端各嵌板2mm（内面-26/37.5嵌到-28/39.5）。
  ...[62,82].map(x=>block("大腿横向撑块",[10,67.5,34],[x,5.75,-7],C.frame,2)),
]);
// 小腿单件 220mm：膝孔 r7.5；板跟随大腿——-t板内面-32.5包大腿外面-32，
// +t板内面46给膝舵盘留4.5位，足端双叉板夹踝座。
const lowerLen = 220;
// 底边拉平到-23：整边着床零支撑，平边即底部加强脊。
const lowerOutline: Loop = [[-16,-9],[-12,-23],[205,-23],[214,-14],[lowerLen+7,-8],[lowerLen+10,7],[lowerLen-12,13],[31,19],[0,22],[-15,11]];
const lowerHoles = [circle(7.5),...jointBolt(0),[[45,-9],[110,-7],[95,10],[45,11]],[[130,-8],[190,-6],[175,9],[130,10]]];
define("小腿连杆",[
  // -t板足端开Ø19检修孔，居中罩住两颗踝栓轴——螺丝是Ø10法兰头，孔要让头能过；
  // 不然螺栓孔被侧板+过渡块夹死，起子进不去。
  plate("小腿镂空肋板",[lowerOutline,...lowerHoles,circle(9.5,215.5,-2,48)],5,[0,-32.5,0],C.frame,[1,0,0],[0,0,1],[0,-1,0]),
  // +t板内面收到45（板厚5→6）：膝输出盘到t44.5，原46内面留1.5缝栓不紧盘；现留0.5垫片位。
  plate("小腿镂空肋板",[lowerOutline,...lowerHoles],6,[0,51,0],C.frame,[1,0,0],[0,0,1],[0,-1,0]),
  // 桥撑/足端件下延到侧板底边-23从床面生根（block的at为中心）。
  // 桥撑两端嵌板2mm（内面-32.5/46嵌到-34.5/48）；-t过渡块收短贴新板位。
  ...[60,150].map(x=>block("小腿桥撑",[14,82.5,30.5],[x,6.75,-7.75],C.accent,2)),
  // 薄过渡块收到x≤210只做叉板根部拉条，栓区(x214/218)裸露——Ø10法兰头螺丝
  // 从-t板Ø19孔直接进入空档，头压在叉板外面，自攻进凸舌。
  // y向跨侧板内面-32.5到叉板-14（两端各嵌2mm）。
  block("足端叉板过渡",[8,20.5,35],[lowerLen-14,-24.25,-5.5],C.accent,1),
  // +y侧过渡块34mm深没法进起子，踝栓单侧(-y)两颗M3即可；舌孔是通孔。
  block("足端叉板过渡",[20,34,35],[lowerLen-8,31,-5.5],C.accent,1),
  // 叉板开Ø3.2过孔，配踝座凸舌Ø2.5自攻孔；螺栓沿侧向(y)从-y侧拧入。
  ...[-14.5,14.5].map(y=>plate("足端连接叉板",[chamfer(20,35,2,lowerLen-8,-5.5),circle(1.6,214,-6),circle(1.6,218,1)],4,[0,y+2,0],C.accent,[1,0,0],[0,0,1],[0,-1,0])),
]);
define("脚掌",[
  plate("可换脚掌（PLA硬底，靠底部横齿防滑）",[chamfer(54,42,12),circle(2.2,-12),circle(2.2,12)],12,[0,0,4],C.rubber),
  // 踝座上伸凸舌插进小腿叉板缝(内口25mm/舌宽24)，两颗M3沿侧向锁。
  plate("脚踝座+凸舌",[[[-14,12],[14,12],[14,24],[4,24],[4,33],[-13,33],[-13,24],[-14,24]],circle(1.25,-7.8,30.4),circle(1.25,0.2,29.2)],24,[0,12,0],C.accent,[1,0,0],[0,0,1],[0,-1,0]),
  ...[-15,-5,5,15].map(y=>block("防滑横向齿",[42,3,3],[0,y,3],C.dark,.7)),
]);
// 左腿用镜像模板（y不对称的件才出镜像版；脚掌/支架/舵盘/围板等y对称件左右共用）。
define("左髋桥", mirrorBodies(templates.get("髋桥")!.bodies));
define("左大腿双侧连杆", mirrorBodies(templates.get("大腿双侧连杆")!.bodies));
define("左小腿连杆", mirrorBodies(templates.get("小腿连杆")!.bodies));
define("左HTD-45H总线舵机包络", mirrorBodies(templates.get("HTD-45H总线舵机包络")!.bodies), false);

// ---------------- 四条腿 ----------------
// 垂直链（沿用六足偏移）：支架翼板顶=底板底-0.5；舵机/舵盘/髋桥/髋轴按固定间距。
const bracketZ = chassisBottomZ - 7.5;   // 翼板顶 169.5
const yawServoZ = bracketZ - 19;         // 143.5：舵耳底与托框顶贴合（零体积）
const discZ = 169;                       // 舵盘贴实测45H输出盘面（local z25.5→world169）；horn11mm跨到髋桥底板180，轴尖探入horn中心孔1mm
const hipZ = bracketZ + 37;              // 199.5
const bridgeZ = hipZ - 16.5;             // 183：耳板r7.5孔须与髋轴共轴，与舵盘高解耦
const upperPitch = 0.3;
for (const leg of legs) {
  const anchor: V = [leg.at[0],leg.at[1],0];
  group(`${leg.id}腿总成`,[leg.at[0],leg.at[1],0],leg.yaw);
  const u: V = [Math.cos(leg.yaw),Math.sin(leg.yaw),0], t: V = [-u[1],u[0],0];
  const left = leg.id.startsWith("左"), sgn = left ? -1 : 1;
  const p = (d:number,z:number): V => [anchor[0]+u[0]*d,anchor[1]+u[1]*d,z];
  const hip = p(60,hipZ), knee = p(60+upperLen*Math.cos(upperPitch),hipZ+upperLen*Math.sin(upperPitch));
  const drop = knee[2]-27, reach = Math.sqrt(lowerLen**2-drop**2);
  const foot: V = [knee[0]+u[0]*reach,knee[1]+u[1]*reach,27];
  instance(left?"左HTD-45H总线舵机包络":"HTD-45H总线舵机包络",`${leg.id}偏航舵机（HTD-45H）`,p(0,yawServoZ),leg.yaw,`${leg.id}腿总成`);
  instance("舱底舵机固定支架",`${leg.id}舱底固定式偏航支架`,p(0,bracketZ),leg.yaw,"机身总成");
  instance("偏航下笼",`${leg.id}偏航下笼（后端面锁付）`,p(0,bracketZ),leg.yaw,"机身总成");
  // 压板浮甲板顶0.5（避共面伪干涉），栓拉后贴紧——翼板+甲板+压板三明治上下锁。
  instance("偏航舱内压板",`${leg.id}偏航舱内压板`,p(0,chassisBottomZ+6.5),leg.yaw,"机身总成");
  instance("水平舵盘",`${leg.id}偏航舵盘`,p(0,discZ),leg.yaw,`${leg.id}腿总成`);
  instance(left?"左髋桥":"髋桥",`${leg.id}髋桥`,p(0,bridgeZ),leg.yaw,`${leg.id}腿总成`);
  // 85H整机含盘轴向62：偏+12.5t→输出盘面+37贴大腿板内面37.5（左腿取-t）；后轴承盘t-17.5..-13.5，-t板-26留空8.5（后轴辅助端不撑，装的时候62整机才塞得进）。
  // 髋：舵盘在大腿板外面；膝：轴穿大腿板r7.5孔，轴尖44探入小腿侧舵盘(板内46)约3mm。
  // 左腿基向量绕u转180°（y=+z,z=-t）让输出面朝-t，仍是右手系变换。
  for (const [label,at] of [["髋俯仰",[hip[0]+t[0]*12.5*sgn,hip[1]+t[1]*12.5*sgn,hip[2]]],["膝俯仰",[knee[0]+t[0]*12.5*sgn,knee[1]+t[1]*12.5*sgn,knee[2]]]] as const) {
    instance("HTD-85H总线舵机包络",`${leg.id}${label}舵机（HTD-85H）`,[...at],0,`${leg.id}腿总成`);
    const basis = new THREE.Matrix4().makeBasis(new THREE.Vector3(...u),new THREE.Vector3(0,0,-sgn),new THREE.Vector3(t[0]*sgn,t[1]*sgn,0)).setPosition(...at);
    project.components.at(-1)!.transformSI = matrixToTransformSI(basis);
  }
  orientedInstance(left?"左大腿双侧连杆":"大腿双侧连杆",`${leg.id}镂空大腿`,hip,knee,t,`${leg.id}腿总成`);
  orientedInstance(left?"左小腿连杆":"小腿连杆",`${leg.id}小腿`,knee,foot,t,`${leg.id}腿总成`);
  instance("脚掌",`${leg.id}脚掌`,[foot[0],foot[1],0],leg.yaw,`${leg.id}腿总成`);
  const rise=knee[2]-hip[2], run=Math.hypot(knee[0]-hip[0],knee[1]-hip[1]);
  const wireKey=`${leg.id}线束`, wy = -62*sgn;
  define(wireKey,[cable("关节总线保护线束",[[40,wy,-42],[45,wy,-10],[65,wy,8],[100,wy,18+rise*.2],[60+run*.65,wy,rise*.65+23],[60+run-10,wy,rise+18],[60+run+8,wy,rise],[60+run+8,wy,rise-10]],2.2,C.dark),
    cable("总线识别线",[[67,wy,29],[100,wy,32+rise*.2],[60+run*.65,wy,rise*.65+23],[60+run-12,wy,rise+18]],.8,C.accent)],false);
  instance(wireKey,`${leg.id}关节总线线束`,p(0,hipZ),leg.yaw,`${leg.id}腿总成`);
}

// ---------------- 舱内电子 ----------------
define("幻尔控制板",[
  block("幻尔总线控制板PCB占位（实测43×59）",[43,59,1.6],[0,0,0.8],C.pcb,2),
  block("舵机动力螺丝端子占位",[16,10,6],[-10,25,4],C.accent,2),
  block("总线接口排占位",[20,8,6],[8,26,4],C.accent,2),
],false);
instance("幻尔控制板","幻尔总线舵机控制板（43×59，柱座安装）",[0,-25,chassisBottomZ+11]);
define("树莓派4B",[
  block("树莓派4B PCB占位",[85,56,1.6],[0,0,1],C.pcb,2),
  block("树莓派散热器占位",[35,35,7],[0,0,6],C.metal,2),
  ...[-12,-6,0,6,12].map(x=>block("散热鳍片",[2,34,7],[x,0,13],C.frame,.4)),
  ...[-16,4,22].map(y=>block("树莓派USB/网口占位",[18,14,15],[36,y,10],C.metal,1)),
  block("树莓派40针GPIO占位",[53,5,7],[-7,-22,5],C.dark,1),
],false);
instance("树莓派4B","树莓派4B主控（85×56占位）",[0,40,chassisBottomZ+11]);
define("IMU",[block("MPU6050 IMU板",[25,25,2],[0,0,0],C.pcb),block("IMU芯片",[8,8,2],[0,0,2],C.dark)],false);
// IMU 挂顶盖下表面机身中心：板顶/芯片顶与盖底贴合。
instance("IMU","机身IMU（MPU6050，孔位待实测）",[0,0,chassisBottomZ+41]);

// ---------------- 顶面：电池 + 传感器桅杆 ----------------
define("3S电池包",[block("3S 11.1V 3000mAh电池包络（尺寸待实测）",[105,34,24],[0,0,12],C.dark,4),block("3S电池标签",[70,30,1],[0,0,24.5],C.accent,3)],false);
// 绑带环抱 34×24 截面（内圈 36×26），沿 X 拉伸出 16mm 带身。
define("电池绑带",[plate("尼龙绑带",[rect(40,32),rect(36,28)],16,[0,0,0],C.frame,[0,1,0],[0,0,1],[1,0,0])],false);
const coverTopZ = chassisBottomZ + 50; // 220
instance("3S电池包","3S 11.1V 3000mAh动力电池包（尺寸待实测）",[0,40,coverTopZ+0.5]);
// 带心对准电池中心 232：底横带 217..219 穿顶盖长槽，侧立带 y 20..22/58..60 避让桅杆。
for(const x of [-35,35])instance("电池绑带",`电池绑带${x}`,[x-8,40,coverTopZ+12]);
define("传感器桅杆",[
  plate("雷达/相机桅杆底板",[chamfer(110,75,8),...[-42,42].flatMap(x=>[-25,25].map(y=>circle(1.7,x,y)))],5,[0,0,0],C.accent),
  ...[-35,35].map(x=>plate("带走线孔的桅杆侧板",[chamfer(38,102,8,0,51),chamfer(16,60,5,0,53)],6,[x,0,0],C.frame,[0,1,0],[0,0,1],[1,0,0])),
  block("桅杆中部横撑",[82,26,8],[0,0,55],C.accent,3),
  // 雷达台板：实测固定位Ø80四等分(±28.3对角分布)；+y向电机避让孔(电机在Ø80圆边相切，朝后侧板空档)；r8走线。
  plate("雷达安装台板",[chamfer(95,95,8),...[-28.3,28.3].flatMap(x=>[-28.3,28.3].map(y=>circle(1.7,x,y))),circle(11,0,36),circle(8,0,0),...[-20.5,20.5].flatMap(x=>[2,22].map(y=>circle(1.25,x,y)))],5,[0,0,100],C.accent),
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
  block("雷达USB转接板占位（实测45×24）",[45,24,5],[0,12,-7.5],C.pcb,2),
],false);
const mastZ = coverTopZ + 0.5; // 桅杆底板落在顶盖上方留 0.5 贴合间隙
instance("传感器桅杆","中心雷达/相机双柱桅杆",[0,-35,mastZ]);
instance("YDLIDAR X3 Pro","YDLIDAR X3 Pro雷达（Ø80四等分固定位）",[0,-35,mastZ+105]);
// 相机吊在雷达台板前缘下：顶面贴台板底(局部z48..100)、背面贴侧板前沿(y-19)；顶面孔距17.5拧台板底孔。
instance("USB相机","前向USB AI相机（实测高52厚36）",[0,-72,mastZ+74]);
// 急停按钮盒：双Ø12钮、孔距80沿y；盒在桅杆底板(x±55)右侧占位。
define("急停",[block("急停按钮盒占位（双Ø12孔距80）",[18,90,45],[0,0,22.5],C.dark,3),block("红色急停钮",[16,16,10],[0,-40,45],"#b74438",3),block("急停钮",[16,16,10],[0,40,45],C.metal,3)],false);
instance("急停","顶盖急停开关盒",[70,27,coverTopZ+0.5]);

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
for (const [key,{bodies,printed}] of templates) {
  for (const body of bodies) {
    try { body.evaluated = evaluateNativeBody(kernel,body); }
    catch(error) { throw new Error(`${key}/${body.name}: ${String(error)}`); }
    if (!(body.evaluated.volumeMm3 > 0)) throw new Error(`Invalid solid: ${key}/${body.name}`);
    const geometry = bodyGeometry(body); geometry.computeBoundingBox();
    const size = geometry.boundingBox!.getSize(new THREE.Vector3()); geometry.dispose();
    if (printed) {
      const extent = Math.max(size.x,size.y,size.z); maxPrinted=Math.max(maxPrinted,extent);
      if (extent > 250.01) throw new Error(`Print size exceeds 250mm: ${key}/${body.name} ${size.toArray()}`);
    }
    bodyCount++;
  }
}
const bounds = new THREE.Box3();
for(const c of project.components.filter(c=>!c.assembly)) {
  const bodies=project.parts[`${c.path}|${c.configuration}`].nativeBodies!;
  for(const body of bodies) {const g=bodyGeometry(body);g.applyMatrix4(worldMatrix(c.transformSI));g.computeBoundingBox();bounds.union(g.boundingBox!);g.dispose();}
}
if (project.components.filter(c=>c.name.includes("HTD-85H")).length !== 8) throw new Error("HTD-85H count mismatch");
if (project.components.filter(c=>c.name.includes("HTD-45H")).length !== 4) throw new Error("HTD-45H count mismatch");
for (const required of ["3S 11.1V 3000mAh动力电池包（尺寸待实测）", "树莓派4B主控（85×56占位）", "YDLIDAR X3 Pro雷达（Ø80四等分固定位）", "幻尔总线舵机控制板（43×59，柱座安装）", "机身IMU（MPU6050，孔位待实测）", "前向USB AI相机（实测高52厚36）"]) {
  if (!project.components.some(c=>c.name === required)) throw new Error(`Missing required hardware component: ${required}`);
}
const servoComponents = project.components.filter(c=>/偏航舵机|髋俯仰舵机|膝俯仰舵机/.test(c.name));
if (servoComponents.length !== 12) throw new Error(`Servo count mismatch: ${servoComponents.length}`);
await fs.mkdir(path.dirname(output),{recursive:true});
try {
  const previous=await fs.readFile(output,"utf8");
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
  if (sweep.pairs.length||sweep.uncheckable.length) {
    const lines=[...sweep.pairs.map(p=>`  ${p.componentA} × ${p.componentB}  ${p.volumeMm3.toFixed(2)} mm³`),...sweep.uncheckable.map(u=>`  无法检查 ${u.componentId} body${u.bodyIndex}：${u.reason}`)];
    throw new Error(`零干涉断言失败：${sweep.pairs.length} 对实体相交 / ${sweep.uncheckable.length} 项无法检查\n${lines.join("\n")}`);
  }
}
console.log(JSON.stringify({output,components:project.components.length,uniqueParts:templates.size,uniqueBodies:bodyCount,maxPrintedMm:maxPrinted,assemblyMm:bounds.getSize(new THREE.Vector3()).toArray(),servoCount:12,servoBreakdown:{HTD85H:8,HTD45H:4},requiredHardware:['3S battery','Raspberry Pi 4B','YDLIDAR X3 Pro','USB camera','MPU6050 IMU','Hiwonder bus controller'],purchased:project.purchased.length},null,2));
