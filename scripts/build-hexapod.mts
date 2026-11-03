import fs from "node:fs/promises";
import path from "node:path";
import * as THREE from "three";
import Module from "manifold-3d";
import { bodyGeometry, matrixToTransformSI, worldMatrix, type NativeBody } from "../src/feudal3dNative.ts";
import { checkInterferences, type InterferenceMesh } from "../src/feudal3dSolidKernel.ts";
import { evaluateNativeBody } from "../src/feudal3dSolidKernel.ts";
import type { AssemblySnapshot } from "../src/Feudal3dAssembly.tsx";

// Run: npx tsx scripts/build-hexapod.mts [absolute-output.f3d.json]
// Build a normal project file. No model-specific UI or automatic project replacement.
const output = process.argv[2] || "E:/my_data/feudal3d_projects/六足蜘蛛机器人 · 300mm楼梯版.f3d.json";
const kernel = await Module();
kernel.setup();
type V = [number, number, number];
type Loop = number[][];
const C = { shell: "#dce3e9", frame: "#344855", accent: "#d97a39", dark: "#202c36", metal: "#91a5b4", rubber: "#34423f", blue: "#397b9d", glass: "#367b99", pcb: "#21665a" };
const project: AssemblySnapshot = {
  format: "feudal3d-assembly-2", name: "六足蜘蛛机器人 · 300mm楼梯版", sourcePath: output,
  configuration: "默认", capturedAt: new Date().toISOString(), components: [], parts: {}, mates: [], motors: [], purchased: [], interferenceRules: [],
  warnings: [
    "髋/膝12只舵机已内置：大腿内宽72mm、上胫节内宽92mm；当前姿态通过零实体干涉检查，完整关节扫掠及实物孔位尚未验收。",
    "采购架构已更新：六足、18个幻尔总线舵机，其中HTD-45H偏航6只、HTD-85H髋/膝12只；舵机外形、安装孔距、输出轴高度和背轴尺寸仍是待实物复测的包络占位。",
    "用户确认每级垂直台阶约300毫米、踏面约250毫米且必须爬梯；300/250仿真仍在攻关，当前快照不是爬梯验收模型。",
    "用户已下单HTD-85H×12、HTD-45H×6和幻尔控制板；舵机动力从3S电池外接进入控制板端子，控制板总线口只按采购架构占位，板载电流上限待实测。",
    "打印件单件包围框校验不超过250mm。长胫节拆为上下两段，在胫节中点用无源刚性夹板拼接，不是活动关节。底盘与盖板分为前后两件。精确舵机孔位与2:1连杆必须等实物到货测量后再定稿。",
    "树莓派4B、YDLIDAR X3 Pro、USB相机和MPU6050按巡逻架构加入占位；USB线束、雷达安装孔、电池实际外形和控制板型号仍需到货复核。当前是静态设计装配，不是运动学或SLAM验收。",
  ],
};
const templates = new Map<string, { bodies: NativeBody[]; printed: boolean }>();
function circle(r: number, cx = 0, cy = 0, n = 32): Loop {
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
  project.parts[`feudal3d:hexapod-detail/${key}|默认`] = {nativeBodies:bodies};
}
function instance(key: string, id: string, at: V, yaw = 0, parentId = "") {
  if (!templates.has(key)) throw new Error(`Missing template ${key}`);
  project.components.push({id,name:id,parentId,path:`feudal3d:hexapod-detail/${key}`,configuration:"默认",assembly:false,fixed:id==="前底盘",hidden:false,suppressed:false,transformSI:pose(at,yaw)});
}
function orientedInstance(key: string, id: string, a: V, b: V, tangent: V, parentId: string) {
  const x = new THREE.Vector3(...b).sub(new THREE.Vector3(...a)).normalize();
  const y = new THREE.Vector3(...tangent).normalize(); const z = x.clone().cross(y).normalize();
  instance(key,id,a,0,parentId);
  project.components.at(-1)!.transformSI = matrixToTransformSI(new THREE.Matrix4().makeBasis(x,y,z).setPosition(...a));
}
// 零干涉装配：不再有任何 allowInterface/allowMatching 规则，
// 所有连接都用贴合面（零体积）或穿孔间隙表达，规则表保持为空。
const chassisHoles = [-77,77].flatMap(x=>[-68,0,68].map(y=>circle(1.7,x,y)));
define("半底盘",[plate("170×200镂空底板",[chamfer(200,170,25),chamfer(124,93,17),...chassisHoles],7,[0,0,-3.5],C.frame)]);
define("半舱壁",[plate("带线束窗口的舱壁",[chamfer(200,170,25),chamfer(190,160,22)],35,[0,0,0],C.shell)]);
define("半顶盖",[
  plate("可拆检修盖板",[chamfer(200,170,25),...[-65,-45,-25,-5,15,35,55].map(x=>chamfer(8,48,3,x,7)),...chassisHoles],5,[0,0,0],C.shell),
  ...[-77,77].flatMap(x=>[-68,0,68].map(y=>bolt([x,y,6]))),
]);
define("前侧装甲",[plate("前斜切防撞装甲",[chamfer(160,26,10),...[-48,0,48].map(x=>chamfer(23,5,2,x,0))],5,[0,0,0],C.accent,[1,0,0],[0,0,1],[0,-1,0])]);
define("纵向拼接板",[plate("前后底盘M4拼接桥",[chamfer(48,102,8),...[-15,15].flatMap(x=>[-36,36].map(y=>circle(2.2,x,y)))],8,[0,0,0],C.metal)]);
define("支柱",[tube("M4中空支柱",5,32,[0,0,0],C.metal,[0,0,1],2.2)],false);
group("机身总成",[0,0,0]);
for (const y of [-85,85]) {
  const prefix = y < 0 ? "前" : "后";
  instance("半底盘",`${prefix}底盘`,[0,y,223],0,"机身总成");
  instance("半舱壁",`${prefix}半舱壁`,[0,y,227],0,"机身总成");
  instance("半顶盖",`${prefix}检修顶盖`,[0,y,262],0,"机身总成");
  for (const x of [-77,77]) for(const dy of [-68,68]) instance("支柱",`${prefix}舱支柱${x}-${dy}`,[x,y+dy,244],0,"机身总成");
}
instance("前侧装甲","前端护杠",[0,-172,244],0,"机身总成");
for(const x of [-56,56])instance("纵向拼接板",`底盘拼接板${x}`,[x,0,211.5],0,"机身总成");

// Servo casing envelopes are procurement placeholders until the physical HTD
// units arrive. HTD-85H is used at hip/knee; HTD-45H at yaw.
define("HTD-85H总线舵机包络",[
  block("HTD-85H铝合金壳体（待实物复测）",[65,30,62],[0,0,0],C.dark,4),
  plate("HTD-85H安装耳占位（孔距待实测）",[chamfer(82,34,3),...[-30,30].flatMap(x=>[-10,10].map(y=>circle(1.7,x,y)))],4,[0,0,18],C.dark),
  // 内置舵机输出轴穿过外侧板通孔；保留轴包络以检查轴孔间隙。
  tube("HTD-85H输出轴占位",7,36,[0,0,46],C.metal,[0,0,1],0),
  block("HTD-85H总线插头",[13,7,8],[0,18,-14],C.accent,1),
],false);
define("HTD-45H总线舵机包络",[
  block("HTD-45H铝合金壳体（尺寸待实物复测）",[55,28,48],[0,0,0],C.dark,4),
  plate("HTD-45H安装耳占位（孔距待实测）",[chamfer(70,32,3),...[-25,25].flatMap(x=>[-9,9].map(y=>circle(1.7,x,y)))],4,[0,0,15],C.dark),
  // 输出轴 r7：穿过舵盘中心孔（r7.5）与髋桥中心孔（r8）。
  tube("HTD-45H输出轴占位",7,12,[0,0,28],C.metal,[0,0,1],0),
  block("HTD-45H总线插头",[13,7,8],[0,17,-12],C.accent,1),
],false);
// Legacy generic key is retained only for compatibility with old references.
define("总线舵机",[
  block("总线舵机通用包络（兼容占位）",[48,32,46],[0,0,0],C.dark,4),
  plate("通用安装耳占位",[chamfer(65,32,3),...[-28,28].flatMap(x=>[-10,10].map(y=>circle(1.7,x,y)))],4,[0,0,14],C.dark),
  tube("通用输出轴占位",13,5,[0,0,25],C.metal,[0,0,1],4),
  block("总线插头",[13,7,8],[0,19,-10],C.accent,1),
],false);
define("水平舵盘",[
  plate("带四孔的铝舵盘",[circle(20),circle(7.5),...[-12,12].map(x=>circle(1.7,x,0)),...[-12,12].map(y=>circle(1.7,0,y))],5,[0,0,0],C.accent),
  tube("舵盘中心压盖",7,3,[0,0,6],C.metal,[0,0,1],7.5),
]);
define("舱底舵机固定支架",[
  // 双板各分两根边轨（y ±16±1.25），中段让位给偏航舵机壳体（y ±14）；
  // 耳托板轨顶 z=208 与舵机安装耳底面贴合，腹板外移避开壳体（x ±27.5）与安装耳（x ±35）。
  ...[-16,16].map(y=>block("舱底连接翼边轨",[54,2.5,4],[-20,y,5],C.metal,1)),
  ...[-16,16].map(y=>block("偏航舵机耳托板边轨",[54,2.5,4],[-20,y,-6],C.metal,1)),
  block("舱体到舵耳连接腹板",[13,5,8],[-42,0,1],C.frame,1),
  // 螺栓避开偏航舵机壳体（x ±27.5）：分布在 x -40 / +35。
  ...[-40,35].flatMap(x=>[-10,10].map(y=>bolt([x,y,5]))),
]);
// All link geometry is in joint-local coordinates; X points from one joint to the next.
define("髋桥",[
  // 横梁放在舵机安装耳后方；两侧托轨绕开内置壳体，耳板位于大腿轴承盖外侧。
  plate("髋桥底板",[chamfer(36,32,4,7,0),circle(8,0,0)],6,[0,0,-3],C.accent),
  block("髋桥横梁",[10,112,6],[10,0,0],C.accent,1),
  ...[-53,53].map(y=>block("髋桥外侧托轨",[56,6,6],[43,y,0],C.accent,1)),
  ...[56,-51].map(y=>plate("髋关节双侧耳板",[chamfer(24,22,6,58,16.5),circle(7.5,60,16.5)],5,[0,y,0],C.frame,[1,0,0],[0,0,1],[0,-1,0])),
]);
const upperLen = 175;
const upperOutline: Loop = [[-20,-10],[-12,-24],[18,-24],[55,-17],[140,-14],[175,-22],[192,-11],[196,9],[180,23],[150,19],[45,23],[5,25],[-17,12]];
// 关节孔 r7.5：内置舵机输出轴 r7 穿板，保留径向间隙。
const upperHoles = [circle(7.5),circle(7.5,upperLen),[[28,-13],[77,-7],[51,11],[25,14]],[[90,-7],[148,-7],[148,8],[65,13]]];
define("大腿双侧连杆",[
  ...[-36,42].map(y=>plate("镂空大腿侧板",[upperOutline,...upperHoles],6,[0,y,0],C.shell,[1,0,0],[0,0,1],[0,-1,0])),
  // 撑块向两关节之间集中，避开内置舵机壳体与安装耳。
  ...[55,120].map(x=>block("大腿横向撑块",[12,72,20],[x,0,0],C.frame,2)),
  ...[0,175].flatMap(x=>[-43.5,43.5].map(y=>tube("关节轴承盖",12,3,[x,y,0],C.accent,[0,1,0],7.5))),
  ...[55,120].flatMap(x=>[-45,45].map(y=>bolt([x,y,0],[0,1,0]))),
]);
const lowerA = 151, lowerB = 151;
// 上/下胫节拼接面各留 2mm：上段截止 length-2，下段从 +2 起，拼接处零实体相交。
function lowerTemplate(name: string, length: number, distal = false) {
  const outline: Loop = distal
    ? [[2,-12],[11,-23],[35,-15],[length-10,-11],[length+7,-8],[length+10,7],[length-12,13],[31,19],[2,22],[2,12]]
    : [[-16,-9],[-10,-21],[11,-23],[35,-15],[length-2,-10],[length-2,11],[31,19],[0,22],[-15,11]];
  define(name,[
    // 拼接端裁剪后原关节孔随端面移除：上段只留膝孔 r7.5（俯仰轴穿过），下段只留足孔。
    ...(distal ? [-16,21] : [-46,51]).map(y=>plate("胫节镂空肋板",[outline,...(distal?[circle(3,length)]:[circle(7.5)]),[[28,-7],[length-20,-5],[length-20,5],[30,10]]],5,[0,y,0],C.frame,[1,0,0],[0,0,1],[0,-1,0])),
    ...(distal ? [15,length-12] : [55,length-12]).map(x=>block("胫节桥撑",[14,distal ? 28 : 92,15],[x,0,0],C.accent,2)),
    // 轴肩只在下段足端保留一颗：膝部由大腿轴承盖担当，中点若上下都留会两组件同位重叠。
    ...(distal ? [length].flatMap(x=>[-22,22].map(y=>tube("胫节轴肩",9,3,[x,y,0],C.metal,[0,1,0],3))) : []),
    // 足端连接座改双叉板（t ±(12.5..16.5)），踝座（t ±12）插中，零实体相交。
    ...(distal ? [-14.5,14.5].map(y=>block("足端连接叉板",[20,4,16],[length-8,y,4],C.accent,2)) : []),
  ]);
}
lowerTemplate("上胫节",lowerA);
lowerTemplate("下胫节",lowerB,true);
define("胫节接头",[
  // 上胫节外侧 ±51、下胫节外侧 ±21；阶梯夹板通过拼接端的4mm间隙连接。
  ...[56,-51].map(y=>plate("M4上段夹板",[rect(11,34,-7.5),circle(2.2,-10)],5,[0,y,0],C.accent,[1,0,0],[0,0,1],[0,-1,0])),
  ...[26,-21].map(y=>plate("M4下段夹板",[rect(11,34,7.5),circle(2.2,10)],5,[0,y,0],C.accent,[1,0,0],[0,0,1],[0,-1,0])),
  block("宽窄胫节过渡横梁",[4,112,34],[0,0,0],C.accent,0),
  ...[-10,10].flatMap(u=>[-13,13].flatMap(z=>(u<0 ? [-57,57] : [-27,27]).map(y=>bolt([u,y,z],[0,1,0])))),
]);
define("脚掌",[
  plate("可换TPU脚掌",[chamfer(54,42,12),circle(2.2,-12),circle(2.2,12)],12,[0,0,4],C.rubber),
  // 踝座顶 24：胫节末端下缘伸到 z≈27.7，留 3.7 间隙（叉板从两侧夹持踝座）。
  block("脚踝座",[28,24,12],[0,0,18],C.accent,4),
  ...[-15,-5,5,15].map(y=>block("防滑横向齿",[42,3,3],[0,y,3],C.dark,.7)),
  ...[-12,12].map(x=>bolt([x,0,17])),
]);
const legs = [
  {id:"左前",at:[-130,-118,235] as V,yaw:-2.55}, {id:"左中",at:[-132,0,235] as V,yaw:Math.PI}, {id:"左后",at:[-130,118,235] as V,yaw:2.55},
  {id:"右前",at:[130,-118,235] as V,yaw:-.59}, {id:"右中",at:[132,0,235] as V,yaw:0}, {id:"右后",at:[130,118,235] as V,yaw:.59},
];
for (const leg of legs) {
  group(`${leg.id}腿总成`,leg.at,leg.yaw);
  const u: V = [Math.cos(leg.yaw),Math.sin(leg.yaw),0], t: V = [-u[1],u[0],0];
  const p = (d:number,z:number): V => [leg.at[0]+u[0]*d,leg.at[1]+u[1]*d,z];
  const hip = p(60,249), knee = p(60+upperLen*Math.cos(.24),249+upperLen*Math.sin(.24));
  const drop = knee[2]-27, reach = Math.sqrt((lowerA+lowerB)**2-drop**2);
  const foot: V = [knee[0]+u[0]*reach,knee[1]+u[1]*reach,27];
  const mid: V = [(knee[0]+foot[0])/2,(knee[1]+foot[1])/2,(knee[2]+foot[2])/2];
  instance("HTD-45H总线舵机包络",`${leg.id}偏航舵机（HTD-45H）`,p(0,193),leg.yaw,`${leg.id}腿总成`);
  // Fixed dog-leg bracket ties the yaw servo mounting ears into the chassis underside.
  instance("舱底舵机固定支架",`${leg.id}舱底固定式偏航支架`,p(0,212),leg.yaw,"机身总成");
  instance("水平舵盘",`${leg.id}偏航舵盘`,p(0,221),leg.yaw,`${leg.id}腿总成`);
  // 髋桥底板（z−6..z）落在偏航舵盘顶（226）之上：z=232.5 → 底板 226.5..232.5，零实体相交。
  instance("髋桥",`${leg.id}髋桥`,p(0,232.5),leg.yaw,`${leg.id}腿总成`);
  // 12只俯仰舵机收进双侧板之间，轴线保持原关节位置；侧板内侧 ±36。
  for (const [label,at] of [["髋俯仰",hip],["膝俯仰",knee]] as const) {
    const servoAt: V = [...at];
    instance("HTD-85H总线舵机包络",`${leg.id}${label}舵机（HTD-85H）`,servoAt,0,`${leg.id}腿总成`);
    const basis = new THREE.Matrix4().makeBasis(new THREE.Vector3(...u),new THREE.Vector3(0,0,-1),new THREE.Vector3(...t)).setPosition(...servoAt);
    project.components.at(-1)!.transformSI = matrixToTransformSI(basis);
  }
  orientedInstance("大腿双侧连杆",`${leg.id}镂空大腿`,hip,knee,t,`${leg.id}腿总成`);
  orientedInstance("上胫节",`${leg.id}上胫节`,knee,mid,t,`${leg.id}腿总成`);
  orientedInstance("下胫节",`${leg.id}下胫节`,mid,foot,t,`${leg.id}腿总成`);
  // 夹板用胫节坐标系（x 沿 mid→foot），与上下胫节肋板同约定，侧板才能面贴肋板。
  orientedInstance("胫节接头",`${leg.id}中段刚性夹板`,mid,foot,t,`${leg.id}腿总成`);
  instance("脚掌",`${leg.id}TPU脚掌`,[foot[0],foot[1],0],leg.yaw,`${leg.id}腿总成`);
  const rise=knee[2]-hip[2], run=Math.hypot(knee[0]-hip[0],knee[1]-hip[1]);
  const wireKey=`${leg.id}线束`;
  // 线束沿髋桥外缘 y=-62 走线，避开内置舵机、托轨与侧板。
  define(wireKey,[cable("关节总线保护线束",[[40,-62,-42],[45,-62,-10],[65,-62,8],[100,-62,18+rise*.2],[60+run*.65,-62,rise*.65+23],[60+run-10,-62,rise+18],[60+run+8,-62,rise],[60+run+8,-62,rise-10]],2.2,C.dark),
    cable("总线识别线",[[67,-62,29],[100,-62,32+rise*.2],[60+run*.65,-62,rise*.65+23],[60+run-12,-62,rise+18]],.8,C.accent)],false);
  instance(wireKey,`${leg.id}关节总线线束`,p(0,249),leg.yaw,`${leg.id}腿总成`);
}

define("电池托盘",[plate("3S电池绑带托盘（尺寸待实测）",[chamfer(146,83,9),rect(17,74.5,-40,0),rect(17,73.5,40,0)],5,[0,0,0],C.frame)]);
define("3S电池包",[block("3S 11.1V 5000mAh电池包络（尺寸待实测）",[140,45,30],[0,0,15],C.dark,5),block("3S电池标签",[75,35,1],[0,0,30.8],C.accent,3)],false);
define("电池绑带",[plate("尼龙绑带",[rect(70,45),rect(66,41)],16,[0,0,0],C.frame,[0,1,0],[0,0,1],[1,0,0])],false);
// 托盘 x 收到 ±73（后检修顶盖螺栓头部最内 74.1）；绑带位开 17mm 长条槽（槽长盖过绑带 70 全宽）。
// 绑带 z=290.5：底带 268..272 落在盖顶（267）与电池底（272）之间，穿孔过槽。
instance("电池托盘","3S动力电池托盘（尺寸待实测）",[0,100,267]);
instance("3S电池包","3S 11.1V 5000mAh动力电池包",[0,100,272]);
for(const x of [-40,40])instance("电池绑带",`电池绑带${x}`,[x-8,100,290.5]);

define("树莓派4B",[
  block("树莓派4B PCB占位",[85,56,1.6],[0,0,1],C.pcb,2),
  block("树莓派散热器占位",[35,35,7],[0,0,6],C.metal,2),
  ...[-12,-6,0,6,12].map(x=>block("散热鳍片",[2,34,7],[x,0,13],C.frame,.4)),
  ...[-16,4,22].map(y=>block("树莓派USB/网口占位",[18,14,15],[36,y,10],C.metal,1)),
  block("树莓派40针GPIO占位",[53,5,7],[-7,-22,5],C.dark,1),
],false);
instance("树莓派4B","树莓派4B主控（85×56占位）",[0,-55,280]);

define("幻尔控制板",[
  block("幻尔总线控制板PCB占位",[110,70,3],[0,0,1.5],C.pcb,3),
  block("舵机动力螺丝端子占位",[24,12,8],[-35,28,7],C.accent,2),
  // 接口块收进 x ±31：双柱桅杆侧板内壁在 x ±32，板角不得穿墙。
  block("12路总线接口占位",[40,10,8],[10,30,7],C.accent,2),
],false);
// 舱内甲板窗洞层：检修盖板（z 262..267）之下、舱壁窗洞区内（窗洞 y ±5..±80，板 y 7..77）。
instance("幻尔控制板","幻尔总线舵机控制板（型号待确认）",[0,42,250]);
define("传感器桅杆",[
  plate("雷达/相机桅杆底板",[chamfer(110,75,8),...[-42,42].flatMap(x=>[-25,25].map(y=>circle(1.7,x,y)))],5,[0,0,0],C.accent),
  ...[-35,35].map(x=>plate("带走线孔的桅杆侧板",[chamfer(38,102,8,0,50),chamfer(16,60,5,0,52)],6,[x,0,0],C.frame,[0,1,0],[0,0,1],[1,0,0])),
  block("相机横梁",[82,26,8],[0,0,100],C.accent,3),
]);
define("USB相机",[
  block("USB相机外壳占位",[70,25,38],[0,0,0],C.shell,5),
  block("USB镜头占位",[24,3,24],[0,-14,0],C.glass,3),
],false);
define("YDLIDAR X3 Pro",[
  block("YDLIDAR X3 Pro雷达包络（安装孔待实测）",[70,70,50],[0,0,0],C.dark,8),
  block("雷达USB转接板占位",[45,25,5],[0,0,-28],C.pcb,2),
],false);
instance("传感器桅杆","中心雷达/相机双柱桅杆",[0,-6,270]);
// 雷达经 USB 转接板落在相机横梁顶面（374）上：转接板 374.5..379.5、包络体 380..430；
// 相机再落在雷达顶（430）上 430.5..468.5，整个桅杆栈无实体相交。
instance("YDLIDAR X3 Pro","YDLIDAR X3 Pro雷达（安装孔待实测）",[0,-6,405]);
instance("USB相机","前向USB AI相机（包络占位）",[0,-15,449.5]);
define("IMU",[block("IMU板",[25,25,2],[0,0,0],C.pcb),block("IMU芯片",[8,8,2],[0,0,2],C.dark)],false);
// IMU 挂在检修盖板下方、舱壁窗洞区内（窗洞从 y ±5 起，板 y 7.5..32.5 避开 5mm 实心边框）。
instance("IMU","机身中心IMU",[0,20,258.5]);
define("急停",[tube("急停底座",12,7,[0,0,0],C.metal),tube("红色急停帽",14,12,[0,0,8],"#b74438")],false);
instance("急停","尾部急停开关",[0,157,271]);

// Share the selected, dated purchasing list with the existing-project patcher.
const { loadHexapodProcurement, toPurchasedItems } = await import("./apply-hexapod-procurement.mjs");
project.purchased = toPurchasedItems(await loadHexapodProcurement());

// Evaluate each unique body and check actual printable-piece extents, not assembled leg length.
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
if (project.components.filter(c=>c.name.includes("HTD-85H")).length !== 12) throw new Error("HTD-85H count mismatch");
if (project.components.filter(c=>c.name.includes("HTD-45H")).length !== 6) throw new Error("HTD-45H count mismatch");
for (const required of ["3S 11.1V 5000mAh动力电池包", "树莓派4B主控（85×56占位）", "YDLIDAR X3 Pro雷达（安装孔待实测）", "幻尔总线舵机控制板（型号待确认）"]) {
  if (!project.components.some(c=>c.name === required)) throw new Error(`Missing required hardware component: ${required}`);
}
const servoComponents = project.components.filter(c=>/偏航舵机|髋俯仰舵机|膝俯仰舵机/.test(c.name));
if (servoComponents.length !== 18) throw new Error(`Servo count mismatch: ${servoComponents.length}`);
await fs.mkdir(path.dirname(output),{recursive:true});
try {
  const previous=await fs.readFile(output,"utf8");
  const backup=output.replace(/\.f3d\.json$/i,".before-detail.json.bak");
  try {await fs.writeFile(backup,previous,{flag:"wx"});} catch(e) {if((e as NodeJS.ErrnoException).code!=="EEXIST")throw e;}
} catch(e) {if((e as NodeJS.ErrnoException).code!=="ENOENT")throw e;}
await fs.writeFile(output,JSON.stringify(project));
// 零干涉断言：任何组件对存在正体积交集、或存在无法检查的实体，都视为生成失败。
// 全装配只允许贴合面（零体积）与穿孔间隙，不允许任何规则放行的包络互穿。
// 断言在写盘之后执行：失败即非零退出，但快照已落盘供 check-hexapod-interference 输出 bbox 定位。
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
console.log(JSON.stringify({output,components:project.components.length,uniqueParts:templates.size,uniqueBodies:bodyCount,maxPrintedMm:maxPrinted,assemblyMm:bounds.getSize(new THREE.Vector3()).toArray(),servoCount:18,servoBreakdown:{HTD85H:12,HTD45H:6},requiredHardware:['3S battery','Raspberry Pi 4B','YDLIDAR X3 Pro','Hiwonder bus controller'],purchased:project.purchased.length},null,2));
