// 装配干涉抽查：该留间隙的零件对，交集体积应接近 0。
import { readFileSync } from "node:fs";
import Module from "manifold-3d";

const file = process.argv[2] || "C:\\my_data\\feudal3d_projects\\机械水枪.f3d.json";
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
function solid(name: string) {
  const hit = cache.get(name);
  if (hit) return hit;
  const comp = snap.components.find((row) => row.name === name);
  if (!comp) throw new Error(`没有零件 ${name}`);
  const bodies = snap.parts[`feudal3d:${name}|默认`].nativeBodies;
  let acc: { volume: () => number; intersect: (o: unknown) => { volume: () => number; delete: () => void }; delete: () => void; add: (o: unknown) => unknown } | null = null;
  for (const body of bodies) {
    const ev = body.evaluated;
    if (!ev) throw new Error(`${name} 没有求值网格`);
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
  if (!acc) throw new Error(name);
  cache.set(name, acc);
  return acc;
}

const pairs: [string, string, number][] = [
  ["活塞", "泵体", 2],
  ["密封压片", "泵体", 2],
  ["喷嘴", "泵体", 2],
  ["阀盖", "泵体", 5],
  ["扳机", "握把", 5],
  ["扳机", "活塞", 5],
  ["握把", "泵体", 5],
  ["水箱盖", "泵体", 8],
  ["水箱", "水箱盖", 8],
  ["水箱", "握把", 5],
  ["水箱", "泵体", 5],
  ["出水胶垫", "泵体", 2],
  ["进水胶垫", "泵体", 2],
  ["阀盖密封垫", "泵体", 5],
  ["水箱密封垫", "水箱盖", 5],
  ["塞密封垫", "水箱盖", 5],
  ["枢轴销", "握把", 2],
  ["枢轴销", "扳机", 2],
  ["活塞销", "扳机", 2],
  ["活塞销", "活塞", 2],
  ["加水塞", "水箱盖", 5],
  ["橡皮筋", "活塞", 5],
  ["橡皮筋", "握把", 5],
  ["活塞胶碗", "泵体", 300],
];

let bad = 0;
for (const [a, b, limit] of pairs) {
  const inter = solid(a).intersect(solid(b)) as { volume: () => number; delete: () => void; boundingBox: () => { min: number[]; max: number[] } };
  const v = inter.volume();
  if (v > 1) {
    const box = inter.boundingBox();
    console.log(`    范围 x ${box.min[0].toFixed(1)}..${box.max[0].toFixed(1)}  y ${box.min[1].toFixed(1)}..${box.max[1].toFixed(1)}  z ${box.min[2].toFixed(1)}..${box.max[2].toFixed(1)}`);
  }
  inter.delete();
  const flag = v > limit ? "撞" : "可";
  if (v > limit) bad++;
  console.log(`${flag}  ${a} × ${b}  ${v.toFixed(2)} mm³  （上限 ${limit}）`);
}
console.log(bad ? `干涉 ${bad} 处` : "抽查通过");
for (const name of ["泵体", "活塞", "握把", "扳机", "水箱", "水箱盖", "阀盖"]) {
  const parts = (solid(name) as unknown as { decompose: () => { volume: () => number; boundingBox: () => { min: number[]; max: number[] }; delete: () => void }[] }).decompose();
  console.log(`${name} 连通块 ${parts.length}`);
  for (const part of parts) {
    const box = part.boundingBox();
    console.log(`  ${part.volume().toFixed(0)} mm³  x ${box.min[0].toFixed(1)}..${box.max[0].toFixed(1)} y ${box.min[1].toFixed(1)}..${box.max[1].toFixed(1)} z ${box.min[2].toFixed(1)}..${box.max[2].toFixed(1)}`);
    part.delete();
  }
}
process.exit(bad ? 1 : 0);
