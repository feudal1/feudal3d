// 螺丝盒（两格 + M4 螺钉锁紧盖）→ Feudal3D 装配 + 分件 STL
// 每格内腔 30(x) × 40(y) × 60(z)（四角立柱占用角部），壁厚 2、底厚 2，中间隔板 2。外形 66 × 44 × 62。
// 盖：71×49×2 盖板 + 3 裙边（壁2、外壁间隙0.5），孔位局部厚3，4×M4 90°沉头锁紧。
// 用法：npx tsx scripts/build-screw-box.mts <输出.f3d.json>
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import Module from "manifold-3d";
import type { NativeBody, NativeOperation } from "../src/feudal3dNative.ts";
import { evaluateNativeBody } from "../src/feudal3dSolidKernel.ts";

const X: number[] = [1, 0, 0];
const Z: number[] = [0, 0, 1];
const r3 = (v: number) => +v.toFixed(3);

// —— 尺寸（mm）——
const CELL_X = 30;   // 每格净宽
const CELL_Y = 40;   // 每格净深
const CELL_Z = 60;   // 每格净高
const WALL = 2;      // 壁厚
const FLOOR = 2;     // 底厚
const WALLS = 2;     // 格数

const W = WALL * 2 + WALLS * CELL_X + (WALLS - 1) * WALL; // 66
const D = CELL_Y + WALL * 2; // 44
const H = CELL_Z + FLOOR;    // 62

// 盖
const PLATE = 2;                    // 盖板厚
const SKIRT_GAP = 0.5;              // 裙边单边间隙
const SKIRT_H = 3;                  // 裙边深
const SKIRT_WALL = 2;               // 裙边壁厚
const PAD_D = 9;                    // 螺丝位背面局部加厚直径
const PAD_H = 1;                    // 螺丝位总厚3，沉头下保留1.15
const PAD_GAP = 0.2;                // 盒顶让位深度/单边间隙
const LID_W = W + (SKIRT_GAP + SKIRT_WALL) * 2; // 71
const LID_D = D + (SKIRT_GAP + SKIRT_WALL) * 2; // 49
const LID_CAV_W = W + SKIRT_GAP * 2;      // 67
const LID_CAV_D = D + SKIRT_GAP * 2;      // 45
const SCREW_D = 4;                        // M4
const HOLE_D = SCREW_D + 0.3;             // 过孔 4.3
const CSINK_D = SCREW_D * 2;              // 沉头 8
const TAP_D = 3.4;                        // 自攻底孔
const TAP_DEPTH = 11;                     // 底孔深
const POST_D = 9;                         // 立柱

// 立柱/螺丝孔位置：柱身与两壁各咬合 1mm；全高立柱占用储物格角部，免支撑打印
const POST_BIT = 1;
const POSTS: [number, number][] = [
  [WALL + POST_D / 2 - POST_BIT, CELL_Y / 2 - POST_D / 2 + POST_BIT],
  [WALL + POST_D / 2 - POST_BIT, -(CELL_Y / 2 - POST_D / 2 + POST_BIT)],
  [W - WALL - POST_D / 2 + POST_BIT, CELL_Y / 2 - POST_D / 2 + POST_BIT],
  [W - WALL - POST_D / 2 + POST_BIT, -(CELL_Y / 2 - POST_D / 2 + POST_BIT)],
];

function rectLoop(cx: number, cy: number, w: number, h: number): number[][] {
  const x0 = cx - w / 2, x1 = cx + w / 2, y0 = cy - h / 2, y1 = cy + h / 2;
  return [[r3(x0), r3(y0)], [r3(x1), r3(y0)], [r3(x1), r3(y1)], [r3(x0), r3(y1)]];
}
function cylOp(id: string, name: string, ox: number, oy: number, oz: number, axis: number[], depth: number, diameter: number, type: "addCylinder" | "cutCylinder" = "addCylinder"): NativeOperation {
  return { id, name, type, origin: [ox, oy, oz], axis, depth, diameter, width: 0, height: 0 };
}
function boxZ(id: string, name: string, cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, type: "addBox" | "cutBox" = "addBox"): NativeOperation {
  return { id, name, type, origin: [cx, cy, cz - sz / 2], axis: Z, depth: sz, diameter: 0, width: sx, height: sy };
}
function revCut(id: string, name: string, ox: number, oy: number, oz: number, axis: number[], radial: number[], loop: number[][]): NativeOperation {
  const y = [
    axis[1] * radial[2] - axis[2] * radial[1],
    axis[2] * radial[0] - axis[0] * radial[2],
    axis[0] * radial[1] - axis[1] * radial[0],
  ];
  return {
    id, name, type: "cutRevolve",
    origin: [ox, oy, oz], axis, depth: 1, diameter: 0, width: 0, height: 0,
    profile: { x: radial, y, loops: [loop] },
  };
}

// ========== 盒体 ==========
// 每格内腔：从底面顶(2)切到顶面以上(63)，避免与顶面共面
const boxOps: NativeOperation[] = [];
for (let i = 0; i < WALLS; i++) {
  const cx = WALL + CELL_X / 2 + i * (CELL_X + WALL); // 17 / 49
  boxOps.push(boxZ(`cell-${i + 1}`, `格${i + 1} 内腔`, cx, 0, FLOOR + (CELL_Z + 1) / 2, CELL_X, CELL_Y, CELL_Z + 1, "cutBox"));
}
// 四角全高立柱 + 自攻底孔 + 盖子局部加厚的让位槽
POSTS.forEach(([px, py], i) => {
  boxOps.push(cylOp(`post-${i + 1}`, `角柱${i + 1}`, px, py, 0, Z, H, POST_D));
  boxOps.push(cylOp(`tap-${i + 1}`, `自攻底孔${i + 1}`, px, py, H - PAD_H - PAD_GAP - TAP_DEPTH, Z, TAP_DEPTH + PAD_H + PAD_GAP + 0.5, TAP_D, "cutCylinder"));
  boxOps.push(cylOp(`pad-seat-${i + 1}`, `盖子加厚让位${i + 1}`, px, py, H - PAD_H - PAD_GAP, Z, PAD_H + PAD_GAP + 0.5, PAD_D + PAD_GAP * 2, "cutCylinder"));
});

const boxBody: NativeBody = {
  type: "extrusion", name: "盒体", color: "#3d6ea5",
  origin: [0, 0, 0], x: X, y: [0, 1, 0], axis: Z, depth: H,
  loops: [rectLoop(W / 2, 0, W, D)],
  operations: boxOps,
};

// ========== 盖子（盖板 z 0..2，裙边 -3..0，孔位加厚 -1..0）==========
// 盖板底面 z=0 落在盒顶；裙边切除余量放在底端，避免削薄盖板。
const lidOps: NativeOperation[] = [
  boxZ("skirt", "止口裙边", W / 2, 0, -SKIRT_H / 2, LID_W, LID_D, SKIRT_H),
  boxZ("skirt-cav", "裙边内腔", W / 2, 0, -(SKIRT_H + 0.5) / 2, LID_CAV_W, LID_CAV_D, SKIRT_H + 0.5, "cutBox"),
];
for (const [px, py] of POSTS) {
  lidOps.push(cylOp(`pad-${px}-${py}`, "螺丝位局部加厚", px, py, -PAD_H, Z, PAD_H + 0.1, PAD_D));
  lidOps.push(cylOp(`clr-${px}-${py}`, "M4 过孔", px, py, -SKIRT_H, Z, SKIRT_H + PLATE + 2, HOLE_D, "cutCylinder"));
  // 完整90°锥体穿过轴心和顶面，避免环形工具与过孔不同分段留下内圈棱片。
  lidOps.push(revCut(`csink-${px}-${py}`, "M4 90°沉头 Ø8", px, py, 0, Z, X, [
    [0, PLATE - CSINK_D / 2], [CSINK_D / 2 + 0.5, PLATE + 0.5], [0, PLATE + 0.5],
  ]));
}

const lidBody: NativeBody = {
  type: "extrusion", name: "盖子", color: "#8fb3d9",
  origin: [0, 0, 0], x: X, y: [0, 1, 0], axis: Z, depth: PLATE,
  loops: [rectLoop(W / 2, 0, LID_W, LID_D)],
  operations: lidOps,
};

const kernel = await (Module as unknown as () => Promise<{ setup: () => void }>)();
kernel.setup();
const k = kernel as never;

const configuration = "默认";
function evalPart(body: NativeBody) {
  const mesh = evaluateNativeBody(k, body);
  console.log(`${body.name}  体积 ${mesh.volumeMm3.toFixed(1)} mm³  三角 ${mesh.indices.length / 3}`);
  return mesh;
}
const boxMesh = evalPart(boxBody);
const lidMesh = evalPart(lidBody);
console.log(`盒 ${W}×${D}×${H}，每格内腔 ${CELL_X}×${CELL_Y}×${CELL_Z}（角柱占用角部）；盖 ${LID_W}×${LID_D}（裙边内腔 ${LID_CAV_W}×${LID_CAV_D}），螺丝位 x=${POSTS.map((p) => p[0]).join("/")} y=±${POSTS[0][1]}`);

const tId = [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1];
const tLid = [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, H / 1000, 1]; // 盖子抬到盒顶
const components = [
  { id: "盒体-1", parentId: "", name: "盒体", path: "feudal3d:盒体", configuration, assembly: false, suppressed: false, hidden: false, fixed: true, transformSI: tId },
  { id: "盖子-1", parentId: "", name: "盖子", path: "feudal3d:盖子", configuration, assembly: false, suppressed: false, hidden: false, fixed: false, transformSI: tLid },
];
const snapshot = {
  format: "feudal3d-assembly-2",
  name: "螺丝盒",
  sourcePath: "feudal3d://local",
  configuration,
  capturedAt: new Date().toISOString(),
  components,
  mates: [],
  warnings: [],
  parts: {
    "feudal3d:盒体|默认": { nativeBodies: [{ ...boxBody, evaluated: boxMesh }] },
    "feudal3d:盖子|默认": { nativeBodies: [{ ...lidBody, evaluated: lidMesh }] },
  },
};

// 服务端 /api/feudal3d-assembly-open 认 E:\my_data（persistAssemblyOpen 对已存在文件不覆盖），
// 所以默认写 E:\my_data，保持和页面打开的是同一份文件
const out = process.argv[2] || "E:\\my_data\\feudal3d_projects\\螺丝盒.f3d.json";
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify(snapshot));
console.log(`已写入 ${out}`);

// ========== 分件 STL（打印方向已摆正，底面贴床）==========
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
  const header = "feudal3d screw box";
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

const printDir = join(dirname(out), "螺丝盒-打印");
mkdirSync(printDir, { recursive: true });
// 盒体：开口朝上原样打印（四角立柱全高，免支撑）
writeBinarySTL(join(printDir, "盒体.stl"), dropToBed(boxMesh.positions), boxMesh.indices);
// 盖子：绕 X 轴翻 180°，盖板顶面（外观面）贴床，裙边朝上，免支撑
const lidMap = (x: number, y: number, z: number): [number, number, number] => [x, -y, PLATE - z];
writeBinarySTL(join(printDir, "盖子.stl"), dropToBed(lidMesh.positions, lidMap), lidMesh.indices);

const note = `螺丝盒（两格）打印与装配
外形 66×44×62，每格内腔 30×40×60（壁 2、底 2、隔板 2；四角全高立柱占用角部）。
盖 71×49，盖板厚 2、裙边深 3/壁厚 2（与外壁单边间隙 0.5）。
四个螺丝位背面 Ø9 局部加厚 1，总厚 3；盒顶对应让位深 1.2，单边间隙 0.2。
M4 过孔 Ø4.3，90°沉头口 Ø8、深 1.85，锥面下剩余厚度 1.15。
省料：壁薄，建议 0.4 喷嘴打 3 圈外壁，填充 15% 足够。

打印摆放（STL 已摆正，底面在 Z=0，均免支撑）：
- 盒体：开口朝上，原样打。
- 盖子：盖板顶面贴床（外观面朝下更光），裙边朝上。

外购/自备：
- M4×12、90°沉头、头径不超过 Ø8 的自攻螺丝 ×4。底孔 Ø3.4、从让位槽底深 11，拧到紧就停。
- 沉头按头径 Ø8 建模；购买时核对头径和角度，较大的螺丝头不能保证齐平。

装配：盖子套上盒顶（裙边间隙 0.5，稍紧属正常，可以用砂纸略打磨裙边内口），四角拧入 M4。
`;
writeFileSync(join(printDir, "打印说明.txt"), note, "utf8");
console.log(`STL ${printDir}\\盒体.stl / 盖子.stl + 打印说明.txt`);
