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

const FRAME_T = 12;
const INNER_W = 162;
const INNER_X = INNER_W / 2;
const OUTER_X = INNER_X + FRAME_T;
const FRAME_Y0 = -4;
const FRAME_Y1 = 111;
const FOOT_T = 4;
const TOP_T = 4;
const RAIL_Z0 = PAD_BOTTOM_Z - TOP_T;
const POST_W = 12;
const STOP_T = 4;
const STOP_H = 6;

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

function buildFrame(): Manifold {
  const adds: Manifold[] = [];
  for (const side of [-1, 1]) {
    const x0 = side < 0 ? -OUTER_X : INNER_X;
    const x1 = side < 0 ? -INNER_X : OUTER_X;
    adds.push(box(x0, FRAME_Y0, 0, x1, FRAME_Y1, FOOT_T));
    adds.push(box(x0, FRAME_Y0, RAIL_Z0, x1, FRAME_Y1, PAD_BOTTOM_Z));
    for (const [y0, y1] of [[FRAME_Y0, 8], [25, 39], [60, 74], [FRAME_Y1 - POST_W, FRAME_Y1]] as const)
      adds.push(box(x0, y0, FOOT_T, x1, y1, RAIL_Z0));
    adds.push(box(x0, EDGE_Y, CLAMP_LIP_BOTTOM, x1, EDGE_Y + CLAMP_CHEEK_T, FOOT_T));
    adds.push(box(x0, CLAMP_LIP_Y0, CLAMP_LIP_BOTTOM, x1, EDGE_Y + CLAMP_CHEEK_T, CLAMP_LIP_TOP));
  }
  // 小槽钢思路：中段一块宽托板（y25..85）承住握把区——全手柄只有两只握把能够到
  // 支撑面(z14)，托板盖住握把前后跨度即可，其余部位底下悬空也无所谓；
  // 两端各一条细托条防翘头。前后不做高墙，只留矮端墙挡滑，省料不满包。
  adds.push(box(-OUTER_X, 25, RAIL_Z0 + 1, OUTER_X, 85, PAD_BOTTOM_Z));
  // 端头细托条一直长到端头挡块底下，把中间挡块接进主体（不然挡块悬空成分离体）
  adds.push(box(-OUTER_X, FRAME_Y0, RAIL_Z0 + 1, OUTER_X, 9, PAD_BOTTOM_Z));
  adds.push(box(-OUTER_X, 99, RAIL_Z0 + 1, OUTER_X, FRAME_Y1, PAD_BOTTOM_Z));
  for (const x of [-45, 0, 45]) adds.push(box(x - 3, 25, FOOT_T, x + 3, 85, RAIL_Z0 + 1));
  for (const y of [8, 40, 72, 100]) adds.push(box(-OUTER_X, y - 3, 0, OUTER_X, y + 3, FOOT_T));
  // 矮挡块只留中间一段（x±40）：手柄居中放，端面中部必然是实体，滑动时中间被兜住即可，
  // 两端不做挡墙省料不挡手。靠人侧（下坡）18mm、靠桌侧 12mm，只兜手柄底沿。
  const BLOCK_X = 40;
  adds.push(box(-BLOCK_X, FRAME_Y1 - STOP_T, RAIL_Z0, BLOCK_X, FRAME_Y1, PAD_BOTTOM_Z + 18));
  adds.push(box(-BLOCK_X, FRAME_Y0, RAIL_Z0, BLOCK_X, FRAME_Y0 + STOP_T, PAD_BOTTOM_Z + 12));

  const cuts: Manifold[] = [];
  for (const x of [-89, 89]) for (const y of [60, 74]) {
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
  parts.push(box(-60, 18, 8, 60, 90, 34));                       // 主身板
  parts.push(box(-68, 80, 18, 68, 102, 42));                     // 肩键/扳机横梁（前侧高肩）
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
  const placed = local.translate([0, PAD_Y0 + (PAD_D - 103.9) / 2, PAD_BOTTOM_Z]);
  local.delete();
  return placed;
}

const frameSolid = buildFrame();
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

const meshes = new Map<string, { positions: number[]; indices: number[]; volumeMm3: number }>();
for (const [name, solid] of [
  ["手柄一体桌边低架", frameSolid],
  ["手柄参照Q34B", padRefSolid],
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
];
const colors: Record<string, { color: string; opacity?: number }> = {
  手柄一体桌边低架: { color: "#3d6ea5" },
  手柄参照Q34B: { color: "#8fbf6f", opacity: 0.34 },
  "桌板参照16.5": { color: "#b8b8b8", opacity: 0.24 },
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
  notes: `按键盘桌边低架缩短缩小，但左右侧框由中段宽托板、底撑和中间矮挡块连成一体，打印不分离。适配山弯 Q34B 手柄（官方包络 155.3×103.9×65mm）；手柄底面抬高 14mm，小槽钢式：中段宽托板承握把 + 前后中间矮挡块（18/12mm）兜底沿，前倾 10° 以上的桌子滑不出去；前 79mm 在桌面上、后 26mm 悬出 16.5mm 桌边，C 形钩槽带 0.8mm 总间隙。外廓约 186×115×42.5mm，打印体积约 ${(frameMesh.volumeMm3 / 1000).toFixed(1)}cm³。`,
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

const note = `Q34B 手柄桌边低架（一体打印版）打印与安装

设计口径：
- 适配山弯 Q34B 手柄（官方包络 155.3×103.9×65mm），四周留约 1~3mm 放入间隙；左右内侧净宽 162mm。
- 小槽钢式：中段一块 60mm 宽整宽托板承住两只握把（全手柄只有握把能够到支撑面），两端细托条防翘头；前后只在中间留矮挡块（x±40mm，靠人侧高 18mm、靠桌侧 12mm）兜住手柄底沿，两端通透不挡手——桌面前倾 10°+ 手柄往人这边滑，底沿被矮墙兜住骑不上去，也不满包挡手。
- 桌边按 y=80mm：手柄前 79mm 在桌面上，后 26mm 悬出桌边。
- C 形钩槽按 16.5mm 桌板厚 + 0.8mm 总间隙设计，防止按压/取放时后翻或外滑。
- 左右侧框已由中段宽托板、底撑和中间矮挡块连成一体，只打印 1 件，不再分左右。

打印：
- 手柄一体桌边低架-打印1件.stl 已按侧框宽面躺平方向摆正；横向连接条在这个方向会变成竖墙。
- 打印高度约 186mm，先确认打印空间 Z 向至少 190mm。
- 建议 PETG/ASA/PLA+，0.4 喷嘴，4 圈墙、30% 以上填充，底边加 6~8mm brim 防高细件倾倒。
- 打印体积约 110cm³（薄板切片后基本是实墙），估计 PETG 110~140g、6 小时上下。

五金：
- 左右底唇各 2 个 M4 顶丝位，共 4 套 M4×16 顶丝/手拧螺丝 + M4 螺母。
- 螺母压进底唇六角袋，顶丝向上顶桌底；顶丝端建议垫橡胶片/热熔胶垫保护桌板。
- 孔位按使用方向竖直设计；躺平打印后如有少量垂料，用 4mm 钻头轻轻清理即可。

安装：
1. 把 C 形钩槽从桌边外侧滑到 16.5mm 桌板上，确认底唇进入桌底。
2. 装入 4 套 M4 螺母和顶丝，均匀拧紧。
3. 手柄从上方放入，会自然滑靠到靠人侧矮墙；拿的时候向上提即可。中段托板两侧的大镂空可以走充电线。
`;
writeFileSync(join(printDir, "打印说明.txt"), note, "utf8");
console.log(`STL ${printDir}\\手柄一体桌边低架-打印1件.stl + 打印说明.txt`);
