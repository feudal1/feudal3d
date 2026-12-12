// 四分丝瓜切丝器干涉抽查：该留间隙的零件对，交集体积应接近 0；
// 并核对推料器推到底（+78 mm）时不撞机架/压刀盖/刀片。几何以快照里的求值网格为准。
// 用法：npx tsx scripts/check-luffa-shredder.mts [模型.f3d.json]
import { readFileSync } from "node:fs";
import Module from "manifold-3d";

const file = process.argv[2] || "examples/luffa-shredder/luffa-shredder.f3d.json";
type Man = { volume: () => number; intersect: (o: unknown) => Man; delete: () => void; add: (o: unknown) => Man };
const snap = JSON.parse(readFileSync(file, "utf8")) as {
  components: { id: string; name: string; transformSI: number[] }[];
  parts: Record<string, { nativeBodies: { evaluated?: { positions: number[]; indices: number[] } }[] }>;
};

const kernel = await (Module as unknown as () => Promise<{ setup: () => void; Mesh: new (o: object) => { merge: () => void }; Manifold: new (m: object) => Man }>)();
kernel.setup();

/** 世界矩阵（mm）；extra 是额外的 X 位移（mm），用来挪推料器 */
function bake(pos: number[], t: number[], extraX = 0) {
  const out = new Float32Array(pos.length);
  for (let i = 0; i < pos.length; i += 3) {
    const x = pos[i], y = pos[i + 1], z = pos[i + 2];
    out[i] = t[0] * x + t[3] * y + t[6] * z + t[9] * 1000 + extraX;
    out[i + 1] = t[1] * x + t[4] * y + t[7] * z + t[10] * 1000;
    out[i + 2] = t[2] * x + t[5] * y + t[8] * z + t[11] * 1000;
  }
  return out;
}

function solid(name: string, extraX = 0): Man {
  const comp = snap.components.find((row) => row.name === name);
  if (!comp) throw new Error(`没有零件 ${name}`);
  const bodies = snap.parts[`feudal3d:${name}|默认`].nativeBodies;
  let acc: Man | null = null;
  for (const body of bodies) {
    const ev = body.evaluated;
    if (!ev) throw new Error(`${name} 没有求值网格`);
    const mesh = new kernel.Mesh({ numProp: 3, vertProperties: bake(ev.positions, comp.transformSI, extraX), triVerts: new Uint32Array(ev.indices) });
    mesh.merge();
    const man = new kernel.Manifold(mesh);
    if (!acc) acc = man;
    else { const next = acc.add(man); acc.delete(); man.delete(); acc = next; }
  }
  if (!acc) throw new Error(name);
  return acc;
}

const tray = solid("机架");
const pusher0 = solid("推料器");
const pusher1 = solid("推料器", 78);
const bar = solid("压刀盖");
const blades = solid("刀片");
const luffa = solid("丝瓜试样");

const pairs: [string, Man, Man, number][] = [
  ["推料器(装入) × 机架", pusher0, tray, 0.01],
  ["推料器(推到底) × 机架", pusher1, tray, 0.01],
  ["推料器(推到底) × 压刀盖", pusher1, bar, 0.01],
  ["推料器(推到底) × 刀片", pusher1, blades, 0.01],
  ["压刀盖 × 机架", bar, tray, 0.01],
  ["刀片 × 机架", blades, tray, 0.01],
  ["刀片 × 压刀盖", blades, bar, 0.01],
  ["丝瓜试样 × 机架", luffa, tray, 0.01],
  ["丝瓜试样 × 推料器", luffa, pusher0, 0.01],
  ["丝瓜试样 × 压刀盖", luffa, bar, 0.01],
  ["丝瓜试样 × 刀片", luffa, blades, 0.01],
];

let bad = 0;
for (const [label, a, b, limit] of pairs) {
  const inter = a.intersect(b);
  const v = inter.volume();
  inter.delete();
  if (v > limit) bad++;
  console.log(`${v > limit ? "撞" : "可"}  ${label}  ${v.toFixed(4)} mm³  （上限 ${limit}）`);
}
for (const [name, m] of [["机架", tray], ["压刀盖", bar], ["推料器", pusher0], ["刀片组", blades], ["丝瓜试样", luffa]] as const) {
  const parts = (m as unknown as { decompose: () => Man[] }).decompose();
  console.log(`${name} 连通块 ${parts.length}`);
  parts.forEach((p) => p.delete());
}
console.log(bad ? `干涉 ${bad} 处` : "抽查通过");
process.exit(bad ? 1 : 0);
