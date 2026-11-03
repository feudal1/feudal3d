/**
 * 异世界 f3d 项目生成器 —— 东方幻想建筑包（纯参数化，无 GLB）。
 *
 * 生成 <输出目录>\异世界.f3d.json（默认 C:\my_data\feudal3d_models —— 我的空间物品栏的读取目录）：
 *   - 每个零件 = nativeBodies（feudal3d 编辑器配方）+ mesh（量化 SourceMesh，我的空间物品栏单件取出用）
 *   - 我的空间物品栏读「该目录里 mtime 最新的 .f3d.json」的零件表（endfieldStore.loadF3dProject）
 *   - 场景单位标定：mm × (1/8) → unit，1 unit = 8cm，1.6m 角色 ≈ 20 unit ⇒ 按真实毫米画即可
 *   - 模型坐标 Z 朝上（sceneGeometryFromMmZUp 会转 Y 朝上、落地 y=0、XZ 居中）
 *
 * 网格烘焙只允许星形/凸 profile（cap 从质心扇三角）；拱门用「墩+梁+斜肩三角」五件凸分解。
 *
 * 运行：node scripts/otherworld-build.mjs [输出目录]
 */
import fs from "node:fs";
import path from "node:path";

// ---------- 基础向量 ----------
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

// ---------- 颜色（feudal3d 编辑器可见；我的空间里物品是单色材质） ----------
const C = {
  stone: "#9aa0a6", stoneDark: "#6f767d", wood: "#8a5a33", woodDark: "#5d3a1f",
  tile: "#3f4a5a", red: "#a63b2a", paper: "#e8dcc0", leaf: "#3e6b3a",
  leafDark: "#2f5230", trunk: "#6b4a2b",
};

// ---------- 网格烘焙 ----------
// frame = {o,u,v}，w = u×v（右手系），profile 为 (u,v) 平面逆时针闭合多边形，沿 +w 拉 depth。
function meshBuilder() {
  const pos = [];
  const idx = [];
  const vert = (p) => { pos.push(p[0], p[1], p[2]); return pos.length / 3 - 1; };
  const wOf = (f) => cross(f.u, f.v);
  const at = (f, u, v, t) => [
    f.o[0] + f.u[0] * u + f.v[0] * v + wOf(f)[0] * t,
    f.o[1] + f.u[1] * u + f.v[1] * v + wOf(f)[1] * t,
    f.o[2] + f.u[2] * u + f.v[2] * v + wOf(f)[2] * t,
  ];

  /** 棱柱。profile 须星形（质心可见）；apex=true 收尖（金字塔），topScale<1 收分（棱台）。 */
  function prism(frame, profile, depth, { topScale = 1, apex = false } = {}) {
    const n = profile.length;
    const c = profile.reduce((s, p) => [s[0] + p[0] / n, s[1] + p[1] / n], [0, 0]);
    const base = profile.map(([u, v]) => vert(at(frame, u, v, 0)));
    const cb = vert(at(frame, c[0], c[1], 0));
    for (let i = 0; i < n; i++) idx.push(cb, base[(i + 1) % n], base[i]); // 底盖朝 -w
    if (apex) {
      const tip = vert(at(frame, c[0], c[1], depth));
      for (let i = 0; i < n; i++) idx.push(base[i], base[(i + 1) % n], tip);
      return;
    }
    const top = profile.map(([u, v]) => vert(at(frame, c[0] + (u - c[0]) * topScale, c[1] + (v - c[1]) * topScale, depth)));
    const ct = vert(at(frame, c[0], c[1], depth));
    for (let i = 0; i < n; i++) idx.push(ct, top[i], top[(i + 1) % n]); // 顶盖朝 +w
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      idx.push(base[i], base[j], top[j]);
      idx.push(base[i], top[j], top[i]);
    }
  }

  /** 轴对齐盒：中心 + 尺寸 */
  function box(cx, cy, cz, sx, sy, sz) {
    prism({ o: [cx - sx / 2, cy - sy / 2, cz - sz / 2], u: [1, 0, 0], v: [0, 1, 0] },
      [[0, 0], [sx, 0], [sx, sy], [0, sy]], sz);
  }

  /** 正多边形柱/台/尖：圆心 cx,cy，z0..z1，半径 r，n 边 */
  function ngon(cx, cy, z0, z1, r, n, { topScale = 1, apex = false, rot = 0 } = {}) {
    const profile = [];
    for (let i = 0; i < n; i++) {
      const a = rot + (i / n) * Math.PI * 2;
      profile.push([Math.cos(a) * r, Math.sin(a) * r]);
    }
    prism({ o: [cx, cy, z0], u: [1, 0, 0], v: [0, 1, 0] }, profile, z1 - z0, { topScale, apex });
  }

  return { pos, idx, prism, box, ngon };
}

// 每零件整体缠绕检查（与引擎同思路：符号体积为负则整体翻转）
function fixWinding(pos, idx) {
  let vol = 0;
  for (let i = 0; i < idx.length; i += 3) {
    const p = [pos[idx[i]], pos[idx[i + 1]], pos[idx[i + 2]]];
    vol += (p[0][0] * (p[1][1] * p[2][2] - p[2][1] * p[1][2])
      - p[0][1] * (p[1][0] * p[2][2] - p[2][0] * p[1][2])
      + p[0][2] * (p[1][0] * p[2][1] - p[2][0] * p[1][1])) / 6;
  }
  if (vol < 0) for (let i = 0; i < idx.length; i += 3) { const t = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = t; }
}

// ---------- nativeBodies（编辑器配方；同一 frame 约定） ----------
let opSeq = 0;
function extrusion(name, color, frame, profile, depth) {
  return {
    type: "extrusion", name, color,
    origin: frame.o, x: frame.u, y: frame.v, axis: cross(frame.u, frame.v),
    depth, loops: [profile.map((p) => [p[0], p[1]])],
  };
}
/** 带洞拉伸（外环 + 洞环，引擎按嵌套深度自动识别） */
function extrusionWithHole(name, color, frame, outer, holes, depth) {
  return {
    type: "extrusion", name, color,
    origin: frame.o, x: frame.u, y: frame.v, axis: cross(frame.u, frame.v),
    depth, loops: [outer, ...holes],
  };
}
function coneRevolve(name, color, cx, cy, z0, r, z1) {
  return {
    type: "revolve", name, color,
    origin: [cx, cy, z0], x: [1, 0, 0], axis: [0, 0, 1],
    profile: [[0, 0], [r, 0], [0, z1 - z0]], segments: 24,
  };
}
function cutBoxOp(name, frame, u0, v0, w0, du, dv, depth) {
  const w = cross(frame.u, frame.v);
  return {
    id: `op${opSeq++}`, name, type: "cutBox",
    origin: [frame.o[0] + frame.u[0] * u0 + frame.v[0] * v0 + w[0] * w0,
      frame.o[1] + frame.u[1] * u0 + frame.v[1] * v0 + w[1] * w0,
      frame.o[2] + frame.u[2] * u0 + frame.v[2] * v0 + w[2] * w0],
    axis: w, depth, diameter: 0, width: du, height: dv,
  };
}

// ---------- 常用立面/足迹 frame ----------
const XY = (ox = 0, oy = 0, oz = 0) => ({ o: [ox, oy, oz], u: [1, 0, 0], v: [0, 1, 0] }); // 沿 +Z 拉
const XZ = (ox = 0, oy = 0, oz = 0) => ({ o: [ox, oy, oz], u: [1, 0, 0], v: [0, 0, 1] }); // w=-Y，沿 -Y 拉

function buildPart(def) {
  const m = meshBuilder();
  const bodies = [];
  const api = {
    mesh: m, bodies, XY, XZ, C,
    box: m.box, ngon: m.ngon,
    prism: m.prism,
    extrusion: (name, color, frame, profile, depth) => bodies.push(extrusion(name, color, frame, profile, depth)),
    extrusionWithHole: (name, color, frame, outer, holes, depth) => bodies.push(extrusionWithHole(name, color, frame, outer, holes, depth)),
    cone: (name, color, cx, cy, z0, r, z1) => {
      bodies.push(coneRevolve(name, color, cx, cy, z0, r, z1));
      m.ngon(cx, cy, z0, z1, r, 16, { apex: true });
    },
    cutBoxOp,
  };
  def.build(api);
  fixWinding(m.pos, m.idx);
  const min = [Infinity, Infinity, Infinity];
  for (let i = 0; i < m.pos.length; i += 3) for (let k = 0; k < 3; k++) min[k] = Math.min(min[k], m.pos[i + k]);
  return {
    nativeBodies: bodies,
    mesh: { qMm: 1, minMm: min.map((v) => Math.round(v * 100) / 100), pos: m.pos.map((v, i) => Math.round(v - min[i % 3])), idx: m.idx },
    tris: m.idx.length / 3,
  };
}

// ---------- 十件建筑（真实毫米，Z 朝上） ----------
const DEFS = [
  {
    name: "城门", build: (t) => {
      const W = 12000, D = 3600, wallH = 6500, z0 = 500;
      const half = W / 2, jam = 1900, trapTop = 1250, apex = 4400;
      t.extrusion("基座", C.stoneDark, XY(-half - 200, -D / 2 - 200, 0), [[0, 0], [W + 400, 0], [W + 400, D + 400], [0, D + 400]], z0);
      // 门墙：X-Z 立面外环 + 梯形门洞环（编辑器真开洞），沿 -Y 穿透
      t.extrusionWithHole("门墙", C.stone, XZ(-half, D / 2, 0),
        [[0, z0], [W, z0], [W, wallH], [0, wallH]],
        [[jam - 0, z0], [W - jam, z0], [W - jam - (jam - trapTop), apex], [jam + (jam - trapTop), apex]],
        D);
      // 烘焙：五件凸分解（左墩/右墩/顶梁/两斜肩三角），同一立面 frame
      const wf = XZ(-half, D / 2, 0);
      const p = (u, v) => [u, v];
      t.prism(wf, [p(0, z0), p(jam, z0), p(jam, wallH), p(0, wallH)], D);
      t.prism(wf, [p(W - jam, z0), p(W, z0), p(W, wallH), p(W - jam, wallH)], D);
      t.prism(wf, [p(jam, apex), p(W - jam, apex), p(W - jam, wallH), p(jam, wallH)], D);
      t.prism(wf, [p(trapTop, apex), p(jam, apex), p(jam, z0)], D);
      t.prism(wf, [p(W - jam, apex), p(W - trapTop, apex), p(W - jam, z0)], D);
      // 城楼 + 枋 + 屋顶
      t.extrusion("城楼墙", C.woodDark, XY(-3300, -1600, wallH), [[0, 0], [6600, 0], [6600, 3200], [0, 3200]], 2300);
      t.box(0, 0, wallH + 1150, 6900, 3500, 180);
      t.extrusion("城楼顶", C.tile, XZ(-3900, D / 2 + 500, 0),
        [[0, wallH + 2150], [7800, wallH + 2150], [7800, wallH + 2300], [3900, wallH + 4050], [0, wallH + 2300]], D + 1000);
      // 女墙垛口 + 朱红门扇（贴在洞口前）
      for (const i of [-2, -1, 1, 2]) t.box(i * 2300, -D / 2 + 150, wallH + 100, 900, 260, 900);
      t.box(-950, -D / 2 - 40, (apex + z0) / 2, 900, 80, apex - z0);
      t.box(950, -D / 2 - 40, (apex + z0) / 2, 900, 80, apex - z0);
      t.box(0, -D / 2 - 90, apex + 250, 2600, 90, 700); // 门匾
    },
  },
  {
    name: "望塔", build: (t) => {
      let z = 0;
      for (const [w, h] of [[4400, 5200], [3600, 4300], [2800, 3600]]) {
        t.box(0, 0, z, w, w, h);
        t.box(0, 0, z + h, w + 500, w + 500, 400);
        t.box(0, -w / 2 - 20, z + h * 0.55, 700, 60, 1000);
        t.box(w / 2 + 20, 0, z + h * 0.55, 60, 700, 1000);
        z += h + 400;
      }
      t.ngon(0, 0, z, z + 500, 2600, 8);
      t.cone("塔顶", C.tile, 0, 0, z + 500, 2200, 3400);
      t.box(0, 0, z + 3950, 140, 140, 900);
      t.ngon(0, 0, z + 4850, z + 5050, 320, 8);
      t.box(0, 0, z + 5250, 90, 90, 700);
    },
  },
  {
    name: "围墙段", build: (t) => {
      const L = 4200, wallH = 3000;
      t.box(0, 0, 0, L + 300, 1100, 500);
      t.box(0, 0, 500, L, 700, wallH - 500);
      t.box(0, 0, wallH, L + 200, 900, 250);
      for (const i of [-1, 0, 1]) t.box(i * 1400, 0, wallH + 250, 800, 760, 700);
    },
  },
  {
    name: "民居", build: (t) => {
      const W = 5600, D = 4600, wallH = 3200;
      t.box(0, 0, 0, W + 400, D + 400, 300);
      t.extrusion("墙体", C.paper, XY(-W / 2, -D / 2, 300), [[0, 0], [W, 0], [W, D], [0, D]], wallH - 300);
      t.box(0, -D / 2 - 40, 1400, 1500, 100, 2200); // 暗色门板
      t.box(-W / 2 + 950, -D / 2 - 40, 2100, 900, 80, 800);
      t.box(W / 2 - 950, -D / 2 - 40, 2100, 900, 80, 800);
      t.box(-W / 2 - 30, D / 4, 2100, 80, 900, 800);
      t.extrusion("屋顶", C.tile, XZ(-W / 2 - 500, D / 2 + 500, 0),
        [[0, wallH - 150], [W + 1000, wallH - 150], [W + 1000, wallH + 100], [W / 2 + 500, wallH + 2000], [0, wallH + 100]], D + 1000);
      t.box(0, 0, wallH + 2010, 300, D + 1100, 220);
    },
  },
  {
    name: "石灯笼", build: (t) => {
      t.box(0, 0, 0, 900, 900, 220);
      t.box(0, 0, 220, 560, 560, 300);
      t.ngon(0, 0, 520, 940, 150, 6);
      t.ngon(0, 0, 940, 1320, 300, 6);
      t.cone("灯顶", C.stoneDark, 0, 0, 1320, 460, 240);
      t.ngon(0, 0, 1560, 1640, 110, 8);
    },
  },
  {
    name: "拱桥", build: (t) => {
      // 阶梯箱体拱剪影 + 两端桥台 + 栏杆望柱
      const w = 2400;
      const steps = [[-3200, 1100], [-1600, 1650], [0, 1950], [1600, 1650], [3200, 1100]];
      for (const [x, zc] of steps) t.box(x, 0, zc, 1750, w, 700);
      t.box(-4100, 0, 300, 900, w + 200, 900);
      t.box(4100, 0, 300, 900, w + 200, 900);
      for (const [x, zc] of steps) for (const s of [-1, 1]) t.box(x, s * (w / 2 - 90), zc + 560, 200, 140, 500);
      for (const s of [-1, 1]) {
        t.box(-1600, s * (w / 2 - 90), 2050, 2900, 120, 260);
        t.box(1600, s * (w / 2 - 90), 2050, 2900, 120, 260);
      }
    },
  },
  {
    name: "劲松", build: (t) => {
      t.ngon(0, 0, 0, 2800, 360, 8, { topScale: 0.7 });
      t.cone("松层一", C.leafDark, 0, 0, 2100, 2700, 2100);
      t.cone("松层二", C.leaf, 0, 0, 3900, 2050, 1900);
      t.cone("松层三", C.leafDark, 0, 0, 5500, 1450, 1700);
      t.cone("松尖", C.leaf, 0, 0, 7000, 800, 1600);
    },
  },
  {
    name: "水井", build: (t) => {
      t.ngon(0, 0, 0, 750, 720, 8);
      t.ngon(0, 0, 750, 800, 590, 8);
      t.box(-600, 0, 800, 160, 160, 1150);
      t.box(600, 0, 800, 160, 160, 1150);
      t.extrusion("井亭顶", C.tile, XZ(-950, 850, 0),
        [[0, 1700], [1900, 1700], [1900, 1850], [950, 2450], [0, 1850]], -1700);
      t.box(0, 0, 1250, 1150, 120, 120);
    },
  },
  {
    name: "凉亭", build: (t) => {
      t.box(0, 0, 0, 4200, 4200, 400);
      for (const sx of [-1, 1]) for (const sy of [-1, 1]) t.box(sx * 1650, sy * 1650, 400, 260, 260, 2300);
      t.box(0, 0, 2700, 3900, 260, 220);
      t.box(0, 0, 2700, 260, 3900, 220);
      t.box(0, 0, 400, 1500, 1500, 120);
      t.box(0, 0, 520, 1100, 1100, 140);
      t.cone("亭顶", C.tile, 0, 0, 2920, 2900, 1500);
      t.box(0, 0, 4420, 110, 110, 500);
      t.ngon(0, 0, 4920, 5000, 160, 8);
    },
  },
  {
    name: "景石", build: (t) => {
      const jag = (r0, n, seed) => {
        const pts = [];
        let s = seed;
        for (let i = 0; i < n; i++) {
          s = (s * 1103515245 + 12345) % 2147483648;
          const k = 0.72 + (s / 2147483648) * 0.55;
          const a = (i / n) * Math.PI * 2;
          pts.push([Math.cos(a) * r0 * k, Math.sin(a) * r0 * k * 0.82]);
        }
        return pts;
      };
      t.prism(XY(-1400, -1000, 0), jag(1600, 9, 7), 1250, { topScale: 0.42 });
      t.prism(XY(900, 500, 0), jag(750, 8, 42), 700, { topScale: 0.5 });
    },
  },
];

// ---------- 组装项目 ----------
const outDir = process.argv[2] || "C:\\my_data\\feudal3d_models";
const parts = {};
const components = [];
let cursorX = 0;
let totalTris = 0;
for (const def of DEFS) {
  const part = buildPart(def);
  parts[`feudal3d:${def.name}|默认`] = part;
  components.push({
    id: `${def.name}-1`, parentId: "", name: `${def.name}-1`, path: `feudal3d:${def.name}`,
    configuration: "默认", assembly: false, suppressed: false, hidden: false, fixed: components.length === 0,
    transformSI: [1, 0, 0, 0, 1, 0, 0, 0, 1, cursorX, 0, 0],
  });
  totalTris += part.tris;
  console.log(`${def.name}  三角 ${part.tris.toLocaleString()}  配方体 ${part.nativeBodies.length}`);
  cursorX += 16000;
}

const project = {
  format: "feudal3d-assembly-2",
  name: "异世界",
  sourcePath: "feudal3d://local",
  configuration: "默认",
  capturedAt: new Date().toISOString(),
  components,
  parts,
  mates: [],
  motors: [],
  purchased: [],
  warnings: [],
};

fs.mkdirSync(outDir, { recursive: true });
const outFile = path.join(outDir, "异世界.f3d.json");
fs.writeFileSync(outFile, JSON.stringify(project));
const kb = fs.statSync(outFile).size / 1024;
console.log(`\n✓ ${outFile}`);
console.log(`零件 ${Object.keys(parts).length} 件，合计三角 ${totalTris.toLocaleString()}，文件 ${kb.toFixed(0)} KB（原 GLB 338MB 的 ${(kb / 1024 / 1024 * 100).toFixed(2)}%）`);
