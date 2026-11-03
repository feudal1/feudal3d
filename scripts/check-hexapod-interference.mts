// 六足快照离线干涉检查：与浏览器同一套内核（组件级 union + 实体求交），
// 按快照 interferenceRules 分类输出 未声明/已声明/无法检查 三张清单。
// 用法：tsx scripts/check-hexapod-interference.mts [快照路径]
// 退出码：未声明干涉或无法检查非零时为 1。
import { readFileSync } from "node:fs";
import * as THREE from "three";
import Module from "manifold-3d";
import type { ManifoldToplevel } from "manifold-3d";
import { checkInterferences, type InterferenceMesh } from "../src/feudal3dSolidKernel.ts";
import { worldMatrix } from "../src/feudal3dNative.ts";

type Evaluated = { positions: number[]; indices: number[] };
type NativeBodyRow = { operations?: unknown[]; evaluated?: Evaluated };
type ComponentRow = { id: string; name: string; parentId?: string; path: string; configuration: string; assembly?: boolean; hidden?: boolean; suppressed?: boolean; transformSI: number[] };
type RuleRow = { componentA: string; componentB: string; reason: string; source?: string };
type Snapshot = {
  name?: string;
  components: ComponentRow[];
  parts: Record<string, { nativeBodies?: NativeBodyRow[]; sheet?: unknown; mesh?: unknown; bodyMeshes?: unknown[] }>;
  interferenceRules?: RuleRow[];
};

const file = process.argv[2] || "examples/hexapod/hexapod-300mm.f3d.json";
const snap = JSON.parse(readFileSync(file, "utf8")) as Snapshot;

const kernel = await (Module as unknown as () => Promise<ManifoldToplevel>)();
kernel.setup();

const componentById = new Map(snap.components.map(c => [c.id, c]));
// 与浏览器一致：transformSI 是世界位姿（syncExistingSceneTransforms 用 parentWorld⁻¹×world 反推 local），
// 因此组件网格直接用自身 worldMatrix；父链只用于判断 suppressed。
function activeChain(component: ComponentRow): { active: boolean; world: THREE.Matrix4 } {
  let current: ComponentRow | undefined = component;
  const seen = new Set<string>();
  while (current) {
    if (current.suppressed || seen.has(current.id)) return { active: false, world: new THREE.Matrix4() };
    seen.add(current.id);
    current = current.parentId ? componentById.get(current.parentId) : undefined;
  }
  return { active: true, world: worldMatrix(component.transformSI) };
}

const meshes: InterferenceMesh[] = [];
const skipped: { componentId: string; componentName: string; bodyIndex: number; reason: string }[] = [];
let bodyCount = 0;
for (const component of snap.components) {
  if (component.assembly) continue;
  const { active, world } = activeChain(component);
  if (!active) continue;
  const row = snap.parts[`${component.path}|${component.configuration}`];
  const bodies = row?.nativeBodies;
  if (!bodies?.length) {
    skipped.push({ componentId: component.id, componentName: component.name, bodyIndex: -1, reason: "零件没有原生实体 body" });
    continue;
  }
  bodies.forEach((body, bodyIndex) => {
    const evaluated: Evaluated | undefined = body.evaluated;
    if (!evaluated) {
      skipped.push({ componentId: component.id, componentName: component.name, bodyIndex, reason: (body.operations?.length ?? 0) > 0 ? "实体有追加特征但没有最终求值网格" : "实体没有求值网格" });
      return;
    }
    bodyCount++;
    meshes.push({ componentId: component.id, componentName: component.name, bodyIndex, positions: evaluated.positions, indices: evaluated.indices, matrix: world.elements.slice(), source: "native" });
  });
}

const result = checkInterferences(kernel, meshes);
const rules = snap.interferenceRules ?? [];
const ruleFor = (a: string, b: string) => rules.find(rule => (rule.componentA === a && rule.componentB === b) || (rule.componentA === b && rule.componentB === a));
const nameOf = (id: string) => componentById.get(id)?.name ?? id;
const matchedRules = new Set<RuleRow>();
const confirmed = result.pairs.filter(pair => !ruleFor(pair.componentA, pair.componentB)).sort((p, q) => q.volumeMm3 - p.volumeMm3);
const allowed = result.pairs.flatMap(pair => {
  const rule = ruleFor(pair.componentA, pair.componentB);
  if (!rule) return [];
  matchedRules.add(rule);
  return [{ ...pair, rule }];
}).sort((p, q) => q.volumeMm3 - p.volumeMm3);

// 对未声明干涉复算交集包围盒，便于定位到生成器里的具体几何。
function bake(positions: number[], world: THREE.Matrix4) {
  const t = world.elements;
  const out = new Float32Array(positions.length);
  for (let i = 0; i < positions.length; i += 3) {
    const x = positions[i]!, y = positions[i + 1]!, z = positions[i + 2]!;
    out[i] = t[0]! * x + t[4]! * y + t[8]! * z + t[12]!;
    out[i + 1] = t[1]! * x + t[5]! * y + t[9]! * z + t[13]!;
    out[i + 2] = t[2]! * x + t[6]! * y + t[10]! * z + t[14]!;
  }
  return out;
}
function solidOf(componentId: string) {
  const { world } = activeChain(componentById.get(componentId)!);
  const bodies = snap.parts[`${componentById.get(componentId)!.path}|${componentById.get(componentId)!.configuration}`]?.nativeBodies ?? [];
  let acc: { volume: () => number; intersect: (o: unknown) => { volume: () => number; boundingBox: () => { min: number[]; max: number[] }; delete: () => void }; delete: () => void; add: (o: unknown) => unknown } | null = null;
  for (const body of bodies) {
    const evaluated = body.evaluated;
    if (!evaluated) continue;
    const mesh = new kernel.Mesh({ numProp: 3, vertProperties: bake(evaluated.positions, world), triVerts: new Uint32Array(evaluated.indices) });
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
  return acc;
}
console.log(`六足干涉离线检查：${file}${snap.name ? `（${snap.name}）` : ""}`);
console.log(`组件 ${snap.components.length} · 活跃实体组件 ${new Set(meshes.map(m => m.componentId)).size} · body ${bodyCount} · 规则 ${rules.length}`);
if (result.uncheckable.length || skipped.length) {
  console.log(`—— 无法检查 ${result.uncheckable.length + skipped.length} 项 ——`);
  for (const item of skipped) console.log(`  ${item.componentName} body${item.bodyIndex}：${item.reason}`);
  for (const item of result.uncheckable) console.log(`  ${nameOf(item.componentId)} body${item.bodyIndex}：${item.reason}`);
}
console.log(`—— 未声明干涉 ${confirmed.length} 对 ——`);
for (const pair of confirmed) {
  console.log(`  ${pair.volumeMm3.toFixed(2)} mm³  ${nameOf(pair.componentA)} × ${nameOf(pair.componentB)}  [${pair.componentA} × ${pair.componentB}]`);
  const a = solidOf(pair.componentA), b = solidOf(pair.componentB);
  if (a && b) {
    const overlap = a.intersect(b);
    const box = overlap.boundingBox();
    console.log(`      范围 x ${box.min[0]!.toFixed(1)}..${box.max[0]!.toFixed(1)}  y ${box.min[1]!.toFixed(1)}..${box.max[1]!.toFixed(1)}  z ${box.min[2]!.toFixed(1)}..${box.max[2]!.toFixed(1)}`);
    overlap.delete();
    b.delete();
  }
  a?.delete();
}
console.log(`—— 已声明接口 ${allowed.length} 对 ——`);
for (const pair of allowed) console.log(`  ${pair.volumeMm3.toFixed(2)} mm³  ${nameOf(pair.componentA)} × ${nameOf(pair.componentB)}  （${pair.rule.reason}）`);
const unmatched = rules.filter(rule => !matchedRules.has(rule));
if (unmatched.length) {
  console.log(`—— 未命中的规则 ${unmatched.length} 条（无实际干涉）——`);
  for (const rule of unmatched) console.log(`  ${nameOf(rule.componentA)} × ${nameOf(rule.componentB)}  （${rule.reason}）`);
}
const ok = !confirmed.length && !allowed.length && !result.uncheckable.length && !skipped.length;
console.log(ok ? `抽查通过：未声明 0、已声明 0、无法检查 0（全装配零实体干涉）` : `结论：未声明 ${confirmed.length} 对、已声明 ${allowed.length} 对（规则放行也算干涉）、无法检查 ${result.uncheckable.length + skipped.length} 项`);
process.exit(ok ? 0 : 1);
