import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import * as THREE from "three";
import Module from "manifold-3d";
import type { Manifold, ManifoldToplevel, Mat4 } from "manifold-3d";
import type { NativeBody } from "../src/feudal3dNative.ts";
import { evaluateNativeBody } from "../src/feudal3dSolidKernel.ts";

const TABLE_T = 16.5;
// 山弯 Q34B 官方包络 155.3×103.9×65mm，宽/深各留约 1mm 放入间隙
const PAD_D = 105;
const PAD_BOTTOM_Z = 14;
const PAD_Y0 = 1;

const FRAME_Y0 = -4;
const FRAME_Y1 = 111;
const FOOT_T = 4;
const TOP_T = 4;
const RAIL_Z0 = PAD_BOTTOM_Z - TOP_T;
const STOP_T = 4;

const EDGE_Y = 80;
const CLAMP_GAP = 0.8;
const CLAMP_CHEEK_T = 4.5;
const CLAMP_LIP_T = 5.2;
const CLAMP_LIP_TOP = -TABLE_T - CLAMP_GAP;
const CLAMP_LIP_BOTTOM = CLAMP_LIP_TOP - CLAMP_LIP_T;
const CLAMP_LIP_Y0 = EDGE_Y - 34;

const kernel = await (Module as unknown as () => Promise<ManifoldToplevel>)();
kernel.setup();
const M = kernel.Manifold;

function box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): Manifold {
  const c = M.cube([x1 - x0, y1 - y0, z1 - z0]);
  const t = c.translate([x0, y0, z0]);
  c.delete();
  return t;
}
function cylAt(ox: number, oy: number, oz: number, axis: number[], depth: number, r: number, segs = 64): Manifold {
  const c = M.cylinder(depth, r, r, segs);
  const m = new THREE.Matrix4().makeRotationFromQuaternion(
    new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3().fromArray(axis).normalize()));
  m.setPosition(new THREE.Vector3(ox, oy, oz));
  const t = c.transform(m.elements as Mat4);
  c.delete();
  return t;
}
function unionAll(parts: Manifold[]): Manifold {
  let acc = parts[0];
  for (let i = 1; i < parts.length; i++) {
    const next = acc.add(parts[i]);
    acc.delete(); parts[i].delete();
    acc = next;
  }
  return acc;
}
function subtractAll(base: Manifold, tools: Manifold[]): Manifold {
  let acc = base;
  for (const t of tools) {
    const next = acc.subtract(t);
    acc.delete(); t.delete();
    acc = next;
  }
  return acc;
}
function meshOf(solid: Manifold): { positions: number[]; indices: number[]; volumeMm3: number } {
  const mesh = solid.getMesh();
  return {
    positions: Array.from(mesh.vertProperties),
    indices: Array.from(mesh.triVerts),
    volumeMm3: solid.volume(),
  };
}

// 中间窄台方案：整架 = 一根 40mm 宽（x±20）的纵梁，不要左右侧框。
// 台面做成槽钢截面（两侧 16mm 矮唇），手柄肚皮嵌槽防侧滚；肚子宽就骑两道唇成双轨也稳。
// 夹持座在桌边局部加宽到 x±40（夹距 80mm），抗整架侧翻。打印高度从 186 降到 80mm。
const PED_X = 20;
const CLAMP_X = 40;

// 唇顶内侧 45° 斜口切割盒：两条唇从平顶变 V 形 cradle，手柄圆肚皮被斜面往中间咬、防侧滚。
// 右唇斜面过线 (x16,z26)-(x20,z30) 即 z-x=10；左唇镜像 z+x=10。切割盒宽/y 都放大，只削唇顶。
function chamferCutBox(sgn: number): Manifold {
  const cut = M.cube([40, 82, 40]);
  const d = new THREE.Vector3(1, 0, sgn).normalize();    // 沿斜面线方向（与 n 正交）
  const n = new THREE.Vector3(-sgn, 0, 1).normalize();   // 指向要切除的半空间
  const m = new THREE.Matrix4().makeBasis(d, new THREE.Vector3(0, 1, 0), n);
  const p0 = new THREE.Vector3(sgn * 18, -1, 28).addScaledVector(d, -20);
  m.setPosition(p0);
  const t = cut.transform(m.elements as Mat4);
  cut.delete();
  return t;
}

// 前端雪橇形斜切（y-z 面内顺梁长）：主斜线 (y60,z24) 更陡更深降到 (y104,z1) 彻底割到底，
// 末端双折勾：第一折 y104..108 缓起到 z4，第二折 y108..111 陡起到 z10——
// 折两节的勾抱住手柄端面底沿，上面全部删干净不挡。
function frontTaperCut(): Manifold {
  // 主斜面：割掉斜线以上，斜线 (y60,z24)→(y104,z1)，降23/44
  const tang = new THREE.Vector3(0, 44, -23).normalize();
  const nrml = new THREE.Vector3(0, 23, 44).normalize();
  const cut = M.cube([90, 90, 90]);
  const m = new THREE.Matrix4().makeBasis(tang, new THREE.Vector3(1, 0, 0), nrml);
  const p0 = new THREE.Vector3(-45, 60, 24).addScaledVector(tang, -25);
  m.setPosition(p0);
  const half = cut.transform(m.elements as Mat4);
  cut.delete();
  const band = box(-45, 59.9, -25, 45, 104.1, 60);
  const main = half.intersect(band);
  half.delete(); band.delete();
  // 末端双折勾：第一折 (y104,z1)→(y108,z4) 缓，第二折 (y108,z4)→(y111,z10) 陡
  // 割掉折线以上的材料。第一段法向朝上即可，两段用两个半空间相并后对 y104..111 带取交
  const tang2 = new THREE.Vector3(0, 4, 3).normalize();
  const nrml2 = new THREE.Vector3(0, -3, 4).normalize();
  const cut2 = M.cube([70, 90, 70]);
  const m2 = new THREE.Matrix4().makeBasis(tang2, new THREE.Vector3(1, 0, 0), nrml2);
  const p2 = new THREE.Vector3(-45, 104, 1).addScaledVector(tang2, -20);
  m2.setPosition(p2);
  const half2 = cut2.transform(m2.elements as Mat4);
  cut2.delete();
  const band2a = box(-45, 104, -25, 45, 108.1, 60);
  const hook1 = half2.intersect(band2a);
  half2.delete(); band2a.delete();
  const tang3 = new THREE.Vector3(0, 3, 6).normalize();
  const nrml3 = new THREE.Vector3(0, -6, 3).normalize();
  const cut3 = M.cube([70, 90, 70]);
  const m3 = new THREE.Matrix4().makeBasis(tang3, new THREE.Vector3(1, 0, 0), nrml3);
  const p3 = new THREE.Vector3(-45, 108, 4).addScaledVector(tang3, -20);
  m3.setPosition(p3);
  const half3 = cut3.transform(m3.elements as Mat4);
  cut3.delete();
  const band3 = box(-45, 108, -25, 45, FRAME_Y1 + 1, 60);
  const hook2 = half3.intersect(band3);
  half3.delete(); band3.delete();
  return unionAll([main, hook1, hook2]);
}

// 侧面斜切（省料+外观，跟承托无关）：梁体 z0..14 侧条的上外侧沿长度方向整条削成斜坡面。
// 右侧平面 x+z=26（外立面 x20 处 z6 以上开削，斜升到 x13 处 z13）；左侧镜像 -x+z=26。
// 唇根以下全是斜坡，槽唇 z14 以上不受影响。
function sideBevelWedge(sgn: number): Manifold {
  const boxLen = 40;
  const cut = M.cube([boxLen, 120, boxLen]);
  const tang = new THREE.Vector3(1, 0, -sgn).normalize();  // 斜面线在 x-z 面内的切向
  const nrml = new THREE.Vector3(sgn, 0, 1).normalize();   // 斜面法向，指向被削半空间
  const m = new THREE.Matrix4().makeBasis(tang, new THREE.Vector3(0, 1, 0), nrml);
  const p0 = new THREE.Vector3(sgn * 20, -6, 6).addScaledVector(tang, -boxLen / 2);
  m.setPosition(p0);
  const half = cut.transform(m.elements as Mat4);
  cut.delete();
  const band = box(sgn > 0 ? 13 : -20, FRAME_Y0, 0, sgn > 0 ? 20 : -13, FRAME_Y1, 14);
  const w = half.intersect(band);
  half.delete(); band.delete();
  return w;
}

function buildFrame(withTaper = true): Manifold {
  const adds: Manifold[] = [];
  // 窄台梁：底脚 z0..4 通长 + 台面 z11..14 通长，几段竖肋连接（中间留镂空省料）
  adds.push(box(-PED_X, FRAME_Y0, 0, PED_X, FRAME_Y1, FOOT_T));
  adds.push(box(-PED_X, FRAME_Y0, RAIL_Z0 + 1, PED_X, FRAME_Y1, PAD_BOTTOM_Z));
  for (const [y0, y1] of [[FRAME_Y0, 18], [36, 58], [76, 96], [100, FRAME_Y1]] as const)
    adds.push(box(-PED_X, y0, FOOT_T, PED_X, y1, RAIL_Z0 + 1));
  // 槽钢唇边：x 两侧 4mm 厚矮墙，顶到 z30（台面上 16mm）；只铺 y0..80 中段，躲开肩键横梁
  const LIP_T = 4;
  const LIP_TOP = PAD_BOTTOM_Z + 16;
  for (const s of [-1, 1]) {
    const x0 = s < 0 ? -PED_X : PED_X - LIP_T;
    const x1 = s < 0 ? -PED_X + LIP_T : PED_X;
    adds.push(box(x0, 0, PAD_BOTTOM_Z, x1, 80, LIP_TOP));
  }
  // 端头挡块随窄台宽（x±20）：只做低位小坎，顶面比手柄身底沿（唇顶 z30）高 6/4mm，
  // 兜手柄端面底沿即可，不再起高墙——放取不用垂直提到很高，视觉也不挡
  adds.push(box(-PED_X, FRAME_Y1 - STOP_T, RAIL_Z0, PED_X, FRAME_Y1, PAD_BOTTOM_Z + 22));
  adds.push(box(-PED_X, FRAME_Y0, RAIL_Z0, PED_X, FRAME_Y0 + STOP_T, PAD_BOTTOM_Z + 20));
  // 夹持座加宽到 x±40（夹距 80）：C 形钩槽咬桌边，抗整架侧滚
  adds.push(box(-CLAMP_X, EDGE_Y, CLAMP_LIP_BOTTOM, CLAMP_X, EDGE_Y + CLAMP_CHEEK_T, FOOT_T));
  adds.push(box(-CLAMP_X, CLAMP_LIP_Y0, CLAMP_LIP_BOTTOM, CLAMP_X, EDGE_Y + CLAMP_CHEEK_T, CLAMP_LIP_TOP));

  const cuts: Manifold[] = [];
  for (const sgn of [1, -1]) cuts.push(chamferCutBox(sgn));
  if (withTaper) cuts.push(frontTaperCut());   // 前端雪橇形斜切
  // 中段大镂空：手柄只骑两条唇边，台面中心永远不接触手柄，x±13 从底脚到台面整层切穿。
  // 留 y42..56 一根横梁连接两侧（端头挡块段和夹持颊板段本身也是横梁），抗扭防筷子腿。
  cuts.push(box(-13, 20, -0.1, 13, 42, PAD_BOTTOM_Z + 0.1));
  cuts.push(box(-13, 56, -0.1, 13, 78, PAD_BOTTOM_Z + 0.1));
  for (const x of [-32, 32]) for (const y of [60, 74]) {
    cuts.push(cylAt(x, y, CLAMP_LIP_BOTTOM - 0.1, [0, 0, 1], CLAMP_LIP_T + 0.8, 2.2));
    cuts.push(cylAt(x, y, CLAMP_LIP_BOTTOM - 0.1, [0, 0, 1], 3.7, 4.3, 6));
  }
  return subtractAll(unionAll(adds), cuts);
}

function sphereAt(x: number, y: number, z: number, r: number): Manifold {
  const s = M.sphere(r, 32);
  const t = s.translate([x, y, z]);
  s.delete();
  return t;
}

// Q34B 外形参照：主身板 + 肩键横梁 + 两只下垂外张的握把（圆柱+两端球头胶囊）+ 双摇杆。
// 在手柄局部坐标建（底面 z=0、宽方向 x 居中、纵深 y 0..103.9），最后平移到槽位。
function buildPadRef(): Manifold {
  const parts: Manifold[] = [];
  parts.push(box(-60, 18, 20, 60, 90, 34));                      // 主身板（上部宽体）
  parts.push(box(-13, 25, 8, 13, 85, 20));                       // 中腹凸起（嵌进窄台槽内的部分）
  parts.push(box(-68, 80, 24, 68, 102, 42));                     // 肩键/扳机横梁（底部抬高躲开槽唇）
  for (const s of [-1, 1]) {                                     // 左右握把（胶囊）
    const ax = s * 44, ay = 76, az = 24;                         // 上端（接主身板）
    const bx = s * 62, by = 40, bz = 14;                         // 下端（外张下垂）
    const axis: [number, number, number] = [bx - ax, by - ay, bz - az];
    const len = Math.hypot(...axis);
    parts.push(cylAt(ax, ay, az, axis, len, 13.5));
    parts.push(sphereAt(ax, ay, az, 13.5));
    parts.push(sphereAt(bx, by, bz, 13.5));
  }
  for (const [sx, sy] of [[-34, 52], [34, 64]] as const) {       // 双摇杆
    parts.push(cylAt(sx, sy, 34, [0, 0, 1], 12, 7.5));
    parts.push(sphereAt(sx, sy, 47, 9));
  }
  const local = unionAll(parts);
  // 窄台承托姿态：宽体底面（局部 z20）骑在两条槽唇顶（z30）上成双轨，中腹悬在槽里，握把垂在窄台两侧
  const placed = local.translate([0, PAD_Y0 + (PAD_D - 103.9) / 2, PAD_BOTTOM_Z - 4]);
  local.delete();
  return placed;
}

const frameSolid = buildFrame(true);
// 前端斜切切痕参照 = 无斜切的架体 − 有斜切的架体，正是被削掉的材料
const taperRefSolid = (() => {
  const noTaper = buildFrame(false);
  const withTaper = buildFrame(true);
  const w = noTaper.subtract(withTaper);
  noTaper.delete(); withTaper.delete();
  return w;
})();
// 斜口切痕参照：唇原矩形（x±16..20, y0..80, z26..30）与斜切半空间的交集，正是被削掉的三角棱柱
function chamferWedgeRef(): Manifold {
  const parts: Manifold[] = [];
  for (const sgn of [1, -1]) {
    const rect = box(sgn > 0 ? 16 : -20, 0, 26, sgn > 0 ? 20 : -16, 80, 30);
    const cutBox = chamferCutBox(sgn);
    const w = rect.intersect(cutBox);
    rect.delete(); cutBox.delete();
    parts.push(w);
  }
  return unionAll(parts);
}
const chamferRefSolid = chamferWedgeRef();
const padRefSolid = buildPadRef();
const tableRefSolid = box(-130, -100, -TABLE_T, 130, EDGE_Y, 0);

for (const [label, ref] of [["桌板", tableRefSolid], ["手柄", padRefSolid]] as const) {
  const hit = frameSolid.intersect(ref);
  const v = hit.volume();
  hit.delete();
  if (v > 0.01) throw new Error(`一体架与${label}参照件干涉 ${v.toFixed(2)}mm³`);
}
const framePieces = frameSolid.decompose().length;
if (framePieces !== 1) throw new Error(`一体架没有连成单一实体，decompose=${framePieces}`);
console.log("干涉检查：一体架×桌板/手柄 均为 0；连通体数量 1");

// 斜切候选参照（只画不切，用户指着选，选完才动刀）：y-z 平面内顺梁长的斜削楔形。
// 楔形 = y-z 截面三角形 (y0,0)-(y1,0)-(y1,zRise) 沿 x±20 拉伸的三角棱柱，直接写顶点构造。
function taperPrismMesh(y0: number, y1: number, zRise: number) {
  const xs = [-20, 20];
  const positions: number[] = [];
  for (const x of xs) positions.push(x, y0, 0, x, y1, 0, x, y1, zRise);
  // 顶点序：0,1,2 = x-20 侧三角形；3,4,5 = x+20 侧
  const indices = [
    0, 2, 1, 3, 4, 5,       // 两端三角面
    0, 1, 4, 0, 4, 3,       // 底面 z0
    1, 2, 5, 1, 5, 4,       // 立面 y1
    0, 3, 5, 0, 5, 2,       // 斜面
  ];
  const volumeMm3 = 0.5 * (y1 - y0) * zRise * 40;
  return { positions, indices, volumeMm3 };
}
const meshes = new Map<string, { positions: number[]; indices: number[]; volumeMm3: number }>();
for (const [name, solid] of [
  ["手柄一体桌边低架", frameSolid],
  ["手柄参照Q34B", padRefSolid],
  ["斜口切痕参照", chamferRefSolid],
  ["前端斜切切痕参照", taperRefSolid],
  ["桌板参照16.5", tableRefSolid],
] as const) {
  const mesh = meshOf(solid);
  meshes.set(name, mesh);
  console.log(`${name}  体积 ${mesh.volumeMm3.toFixed(1)} mm³  三角 ${mesh.indices.length / 3}`);
  solid.delete();
}

const configuration = "默认";
const tId = [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1];
const components = [
  { id: "手柄一体桌边低架-1", parentId: "", name: "手柄一体桌边低架（打印 1 件）", path: "feudal3d:手柄一体桌边低架", configuration, assembly: false, suppressed: false, hidden: false, fixed: true, transformSI: tId },
  { id: "手柄参照-1", parentId: "", name: "手柄参照Q34B（不打印）", path: "feudal3d:手柄参照Q34B", configuration, assembly: false, suppressed: false, hidden: false, fixed: true, transformSI: tId },
  { id: "桌板参照-1", parentId: "", name: "桌板参照16.5（不打印）", path: "feudal3d:桌板参照16.5", configuration, assembly: false, suppressed: false, hidden: false, fixed: true, transformSI: tId },
  { id: "斜口切痕参照-1", parentId: "", name: "斜口切痕参照（不打印·被削掉的两条三角棱柱）", path: "feudal3d:斜口切痕参照", configuration, assembly: false, suppressed: false, hidden: false, fixed: true, transformSI: tId },
  { id: "前端斜切切痕参照-1", parentId: "", name: "前端斜切切痕参照（不打印·前端顶边被削掉的材料）", path: "feudal3d:前端斜切切痕参照", configuration, assembly: false, suppressed: false, hidden: false, fixed: true, transformSI: tId },
];
const colors: Record<string, { color: string; opacity?: number }> = {
  手柄一体桌边低架: { color: "#3d6ea5" },
  手柄参照Q34B: { color: "#8fbf6f", opacity: 0.34 },
  "桌板参照16.5": { color: "#b8b8b8", opacity: 0.24 },
  "斜口切痕参照": { color: "#e6550d", opacity: 0.75 },
  "前端斜切切痕参照": { color: "#f2a33c", opacity: 0.6 },
};
const parts: Record<string, { nativeBodies: NativeBody[] }> = {};
for (const [name, rc] of Object.entries(colors)) {
  const mesh = meshes.get(name)!;
  const body: NativeBody = { type: "importedBody", name, color: rc.color, opacity: rc.opacity, positions: mesh.positions, indices: mesh.indices, scale: [1, 1, 1] };
  const evaluated = evaluateNativeBody(kernel, body);
  parts[`feudal3d:${name}|默认`] = { nativeBodies: [{ ...body, evaluated }] };
}
const frameMesh = meshes.get("手柄一体桌边低架")!;
const snapshot = {
  format: "feudal3d-assembly-2",
  name: "手柄桌边低架·Q34B·一体打印",
  sourcePath: "feudal3d://local",
  configuration,
  capturedAt: new Date().toISOString(),
  components,
  mates: [],
  warnings: [],
  parts,
  notes: `按键盘桌边低架缩短缩小，但左右侧框由窄台纵梁、槽唇和端头挡块连成一体，打印不分离。适配山弯 Q34B 手柄（官方包络 155.3×103.9×65mm）；中间窄台（40mm 宽槽钢截面纵梁）：手柄肚皮被 V 形斜口唇咬住自动对中，握把悬空两侧，前后端头低位挡坎（高出底沿 6/4mm）兜端面底部，前倾 10° 以上的桌子滑不出去；夹持座加宽到 80mm 夹距抗侧翻；前 79mm 在桌面上、后 26mm 悬出 16.5mm 桌边，C 形钩槽带 0.8mm 总间隙。外廓约 80×115×62.5mm，打印体积约 ${(frameMesh.volumeMm3 / 1000).toFixed(1)}cm³。`,
};

const out = process.argv[2] || "E:\\my_data\\feudal3d_projects\\手柄桌边低架-Q34B-一体打印.f3d.json";
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify(snapshot));
console.log(`已写出 ${out}`);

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

const printDir = join(dirname(out), "手柄桌边低架-打印");
mkdirSync(printDir, { recursive: true });
const flatSideMap = (x: number, y: number, z: number): [number, number, number] => [y, z, x];
writeBinarySTL(join(printDir, "手柄一体桌边低架-打印1件.stl"), dropToBed(frameMesh.positions, flatSideMap), frameMesh.indices);

const note = `Q34B 手柄桌边低架（一体打印·中间窄台版）打印与安装

设计口径：
- 适配山弯 Q34B 手柄（官方包络 155.3×103.9×65mm）。
- 中间窄台：整架是一根 40mm 宽（x±20）的纵梁，没有左右侧框。台面做成槽钢截面——两侧各 4mm 厚矮唇，唇顶内侧割 45° 斜口成 V 形托：手柄圆肚皮被两面斜坡往中间咬、自动对中防侧滚，比平顶点接触稳得多；两只握把悬空垂在窄台两侧。
- 前后端头挡块随窄台宽，只做低位小坎：顶面只比手柄身底沿高 6mm（靠人侧/下坡）和 4mm（靠桌侧），兜住端面底沿防滑出，不起高墙、不挡视线，放取也不用提很高。
- 夹持座在桌边局部加宽到 x±40（夹距 80mm）：C 形钩槽按 16.5mm 桌板厚 + 0.8mm 总间隙，4 套 M4 顶丝咬住桌板，抗整架侧翻。
- 手柄中段在桌面上、尾部悬出桌边，充电线可以从窄台两侧走。

打印：
- STL 已按躺平方向摆正，打印高度只有约 80mm，床面占地约 115×63mm，普通机器随便打。
- 建议 PETG/ASA/PLA+，0.4 喷嘴，4 圈墙、30% 以上填充。体积约 70cm³（中段大镂空 + 唇顶斜口 + 雪橇形斜面），估 PETG 70~85g、3 小时内。
- 窄台竖肋之间的镂空在躺平方向是竖墙开孔，正常桥接即可，一般不用支撑。

五金：
- 4 套 M4×16 顶丝/手拧螺丝 + M4 螺母。螺母压进底唇六角袋，顶丝向上顶桌底；顶丝端建议垫橡胶片/热熔胶垫保护桌板。
- 孔位按使用方向竖直设计；躺平打印后如有少量垂料，用 4mm 钻头轻轻清理即可。

安装：
1. 把 C 形钩槽从桌边外侧滑到 16.5mm 桌板上，确认底唇进入桌底。
2. 装入 4 套 M4 螺母和顶丝，均匀拧紧——夹距 80mm，拧紧后架子不会左右晃。
3. 手柄对准窄台从上方放下去，肚皮骑在槽唇上、握把垂在两侧；会自然滑靠到靠人侧挡块。拿的时候向上提即可。
`
writeFileSync(join(printDir, "打印说明.txt"), note, "utf8");
console.log(`STL ${printDir}\\手柄一体桌边低架-打印1件.stl + 打印说明.txt`);
