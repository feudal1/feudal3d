// 纯打印水枪装配干涉抽查：该留间隙的零件对，交集体积应接近 0。
// 倒扣/压配是"故意的过盈"（枞树卡销、导套卡脊、卡柱倒扣、胶碗唇边），给宽松上限。
import { readFileSync } from "node:fs";
import Module from "manifold-3d";

const file = process.argv[2] || "examples/water-pistol-print/water-pistol-print.f3d.json";
const snap = JSON.parse(readFileSync(file, "utf8")) as {
  components: { name: string; transformSI: number[] }[];
  parts: Record<string, { nativeBodies: { evaluated?: { positions: number[]; indices: number[] } }[] }>;
};

function bake(pos: number[], t: number[]) {
  const out = new Float32Array(pos.length);
  for (let i = 0; i < pos.length; i += 3) {
    const x = pos[i], y = pos[i + 1], z = pos[i + 2];
    out[i] = t[0] * x + t[3] * y + t[6] * z + t[9] * 1000;
    out[i + 1] = t[1] * x + t[4] * y + t[7] * z + t[10] * 1000;
    out[i + 2] = t[2] * x + t[5] * y + t[8] * z + t[11] * 1000;
  }
  return out;
}

const kernel = await (Module as unknown as () => Promise<{ setup: () => void; Mesh: new (o: object) => { merge: () => void }; Manifold: new (m: object) => { volume: () => number; intersect: (o: unknown) => { volume: () => number; delete: () => void }; delete: () => void; add: (o: unknown) => unknown } }>)();
kernel.setup();

const cache = new Map<string, { volume: () => number; intersect: (o: unknown) => { volume: () => number; delete: () => void }; delete: () => void }>();
function solid(pathName: string, compName?: string) {
  const key = `${pathName}|${compName ?? pathName}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const comp = snap.components.find((row) => row.name === (compName ?? pathName));
  if (!comp) throw new Error(`没有零件 ${compName ?? pathName}`);
  const bodies = snap.parts[`feudal3d:${pathName}|默认`].nativeBodies;
  let acc: { volume: () => number; intersect: (o: unknown) => { volume: () => number; delete: () => void }; delete: () => void; add: (o: unknown) => unknown } | null = null;
  for (const body of bodies) {
    const ev = body.evaluated;
    if (!ev) throw new Error(`${pathName} 没有求值网格`);
    const mesh = new kernel.Mesh({ numProp: 3, vertProperties: bake(ev.positions, comp.transformSI), triVerts: new Uint32Array(ev.indices) });
    mesh.merge();
    const man = new kernel.Manifold(mesh);
    if (!acc) acc = man;
    else {
      const next = acc.add(man) as typeof acc;
      acc.delete();
      man.delete();
      acc = next;
    }
  }
  if (!acc) throw new Error(pathName);
  cache.set(key, acc);
  return acc;
}

// [partPathA, componentNameA, partPathB, componentNameB, 上限mm³]
const pairs: [string, string, string, string, number][] = [
  ["活塞", "活塞", "泵体", "泵体", 2],
  ["密封压片", "密封压片", "泵体", "泵体", 2],
  ["密封压片", "密封压片", "活塞", "活塞", 80],
  ["喷嘴", "喷嘴", "泵体", "泵体", 2],
  ["阀盖", "阀盖", "泵体", "泵体", 5],
  ["扳机", "扳机", "握把", "握把", 5],
  ["扳机", "扳机", "活塞", "活塞", 5],
  ["握把", "握把", "泵体", "泵体", 5],
  ["水箱盖", "水箱盖", "泵体", "泵体", 8],
  ["水箱", "水箱", "水箱盖", "水箱盖", 8],
  ["水箱", "水箱", "握把", "握把", 5],
  ["水箱", "水箱", "泵体", "泵体", 5],
  ["出水胶垫", "出水胶垫", "泵体", "泵体", 2],
  ["进水胶垫", "进水胶垫", "泵体", "泵体", 2],
  ["阀盖密封垫", "阀盖密封垫", "泵体", "泵体", 5],
  ["水箱密封垫", "水箱密封垫", "水箱盖", "水箱盖", 5],
  ["塞密封垫", "塞密封垫", "水箱盖", "水箱盖", 5],
  ["枢轴销", "枢轴销", "握把", "握把", 2],
  ["枢轴销", "枢轴销", "扳机", "扳机", 2],
  ["活塞销", "活塞销", "扳机", "扳机", 2],
  ["活塞销", "活塞销", "活塞", "活塞", 2],
  ["加水塞", "加水塞", "水箱盖", "水箱盖", 5],
  ["缸尾导套", "缸尾导套", "泵体", "泵体", 80],
  ["缸尾导套", "缸尾导套", "活塞", "活塞", 2],
  ["回位弹簧A", "回位弹簧A", "缸尾导套", "缸尾导套", 2],
  ["回位弹簧B", "回位弹簧B", "缸尾导套", "缸尾导套", 2],
  ["回位弹簧A", "回位弹簧A", "活塞", "活塞", 2],
  ["回位弹簧B", "回位弹簧B", "活塞", "活塞", 2],
  ["回位弹簧A", "回位弹簧A", "握把", "握把", 2],
  ["回位弹簧B", "回位弹簧B", "握把", "握把", 2],
  ["回位弹簧A", "回位弹簧A", "扳机", "扳机", 2],
  ["回位弹簧B", "回位弹簧B", "扳机", "扳机", 2],
  ["回位弹簧A", "回位弹簧A", "泵体", "泵体", 2],
  ["回位弹簧B", "回位弹簧B", "泵体", "泵体", 2],
  ["回位弹簧A", "回位弹簧A", "活塞销", "活塞销", 2],
  ["回位弹簧B", "回位弹簧B", "活塞销", "活塞销", 2],
  ["阀盖卡簧A", "阀盖卡簧A", "泵体", "泵体", 3],
  ["阀盖卡簧B", "阀盖卡簧B", "泵体", "泵体", 3],
  ["阀盖卡簧A", "阀盖卡簧A", "阀盖", "阀盖", 3],
  ["阀盖卡簧B", "阀盖卡簧B", "阀盖", "阀盖", 3],
  ["短卡销", "短卡销1", "握把", "握把", 80],
  ["短卡销", "短卡销2", "握把", "握把", 80],
  ["短卡销", "短卡销1", "泵体", "泵体", 80],
  ["短卡销", "短卡销2", "泵体", "泵体", 80],
  ["长卡销", "长卡销1", "水箱盖", "水箱盖", 80],
  ["长卡销", "长卡销2", "水箱盖", "水箱盖", 80],
  ["长卡销", "长卡销3", "水箱盖", "水箱盖", 80],
  ["长卡销", "长卡销4", "水箱盖", "水箱盖", 80],
  ["长卡销", "长卡销1", "泵体", "泵体", 80],
  ["长卡销", "长卡销2", "泵体", "泵体", 80],
  ["长卡销", "长卡销3", "水箱", "水箱", 80],
  ["长卡销", "长卡销4", "水箱", "水箱", 80],
  ["活塞胶碗", "活塞胶碗", "泵体", "泵体", 300],
  ["活塞胶碗", "活塞胶碗", "活塞", "活塞", 30],
  ["活塞胶碗", "活塞胶碗", "密封压片", "密封压片", 10],
  ["加水塞", "加水塞", "握把", "握把", 5],
];

let bad = 0;
for (const [pa, ca, pb, cb, limit] of pairs) {
  const inter = solid(pa, ca).intersect(solid(pb, cb)) as { volume: () => number; delete: () => void; boundingBox: () => { min: number[]; max: number[] } };
  const v = inter.volume();
  if (v > 1) {
    const box = inter.boundingBox();
    console.log(`    范围 x ${box.min[0].toFixed(1)}..${box.max[0].toFixed(1)}  y ${box.min[1].toFixed(1)}..${box.max[1].toFixed(1)}  z ${box.min[2].toFixed(1)}..${box.max[2].toFixed(1)}`);
  }
  inter.delete();
  const flag = v > limit ? "撞" : "可";
  if (v > limit) bad++;
  console.log(`${flag}  ${ca} × ${cb}  ${v.toFixed(2)} mm³  （上限 ${limit}）`);
}
console.log(bad ? `干涉 ${bad} 处` : "抽查通过");
for (const name of ["泵体", "活塞", "握把", "扳机", "水箱", "水箱盖", "阀盖", "缸尾导套", "回位弹簧A", "回位弹簧B", "阀盖卡簧A"]) {
  const parts = (solid(name) as unknown as { decompose: () => { volume: () => number; boundingBox: () => { min: number[]; max: number[] }; delete: () => void }[] }).decompose();
  console.log(`${name} 连通块 ${parts.length}`);
  for (const part of parts) {
    const box = part.boundingBox();
    console.log(`  ${part.volume().toFixed(0)} mm³  x ${box.min[0].toFixed(1)}..${box.max[0].toFixed(1)} y ${box.min[1].toFixed(1)}..${box.max[1].toFixed(1)} z ${box.min[2].toFixed(1)}..${box.max[2].toFixed(1)}`);
    part.delete();
  }
}
process.exit(bad ? 1 : 0);
