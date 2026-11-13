// STEP → Feudal3D 装配工程（.f3d.json）：occt 网格化后每个实体烘成 importedBody 零件，
// 整机按 STEP 层级一个叶子件一个组件，可直接在装配页查看/移动/编辑（网格保形体，非参数化）。
// 用法: npx tsx scripts/step-to-f3d.mts <输入.step> [输出.f3d.json] [--push http://127.0.0.1:8787]
//   不给输出路径时写到 C:\my_data\feudal3d_projects\<文件名>.f3d.json
//   --push 时 POST /api/feudal3d-assembly-open，让正在看的 Feudal3D 窗口直接打开这个工程
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import occtimportjs from "occt-import-js";

const TRIANGULATION = {
  linearUnit: "millimeter",
  linearDeflectionType: "bounding_box_ratio",
  linearDeflection: 0.001,
  angularDeflection: 0.3,
} as const;

const IDENTITY_SI = [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1];

type StepNode = { name: string; meshes: number[]; children: StepNode[] };

const args = process.argv.slice(2);
const pushAt = args.findIndex((a) => a === "--push");
const pushOrigin = pushAt >= 0 ? args[pushAt + 1] || "http://127.0.0.1:8787" : "";
const positional = args.filter((_, i) => pushAt < 0 || (i !== pushAt && i !== pushAt + 1));
const input = positional[0];
if (!input) {
  console.error("用法: npx tsx scripts/step-to-f3d.mts <输入.step> [输出.f3d.json] [--push origin]");
  process.exit(1);
}
const inAbs = resolve(input);
const stem = basename(inAbs).replace(/\.(step|stp)$/i, "");
const outAbs = positional[1]
  ? resolve(positional[1])
  : `C:\\my_data\\feudal3d_projects\\${stem}.f3d.json`;

const wasmDir = resolve(dirname(fileURLToPath(import.meta.url)), "../node_modules/occt-import-js/dist");
const occt = await (occtimportjs as unknown as (o: { locateFile: (f: string) => string }) => Promise<{
  ReadStepFile: (buf: Uint8Array, params: unknown) => {
    success: boolean;
    root: StepNode;
    meshes: {
      name: string;
      color?: [number, number, number] | null;
      attributes: { position: { array: ArrayLike<number> } };
      index: { array: ArrayLike<number> };
    }[];
  };
}>)({ locateFile: (f) => `${wasmDir}/${f}` });

const started = Date.now();
const parsed = occt.ReadStepFile(new Uint8Array(readFileSync(inAbs)), TRIANGULATION);
if (!parsed.success) throw new Error("STEP 解析失败：文件为空、损坏或不是 STEP 格式");

// 收叶子件：带网格的节点 = 一个 Feudal3D 零件/组件（网格顶点已是世界 mm 坐标，transform 给单位阵）
const leaves: { name: string; path: string[]; meshIndices: number[] }[] = [];
const walk = (node: StepNode, trail: string[]) => {
  const name = String(node.name || "").trim();
  const next = name ? [...trail, name] : trail;
  if (node.meshes?.length) leaves.push({ name, path: next, meshIndices: node.meshes });
  for (const child of node.children ?? []) walk(child, next);
};
walk(parsed.root, []);
if (!leaves.length) throw new Error("STEP 里没有实体网格");

const usedIds = new Map<string, number>();
const unique = (raw: string) => {
  const base = (raw || "零件").replace(/[\\/:*?"<>|]/g, "_").slice(0, 60);
  const n = (usedIds.get(base) ?? 0) + 1;
  usedIds.set(base, n);
  return n === 1 ? base : `${base}#${n}`;
};

const hexColor = (rgb: [number, number, number] | null | undefined) =>
  rgb ? `#${rgb.map((v) => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, "0")).join("")}` : undefined;

const components: {
  id: string; parentId: string; name: string; path: string; configuration: string;
  assembly: boolean; suppressed: boolean; hidden: boolean; fixed: boolean; transformSI: number[];
}[] = [];
const parts: Record<string, { nativeBodies: unknown[] }> = {};
let triangles = 0;

leaves.forEach((leaf, i) => {
  const label = unique(leaf.name || leaf.path[leaf.path.length - 1] || `零件${i + 1}`);
  const path = `feudal3d:step-import/${stem}/${label}`;
  components.push({
    id: label, parentId: "", name: label, path,
    configuration: "默认", assembly: false, suppressed: false, hidden: false,
    fixed: components.length === 0, transformSI: IDENTITY_SI.slice(),
  });
  const nativeBodies = leaf.meshIndices.map((mi, bi) => {
    const mesh = parsed.meshes[mi];
    const positions = Array.from(mesh.attributes.position.array, (v) => Math.round(v * 1e4) / 1e4);
    const indices = Array.from(mesh.index.array);
    triangles += indices.length / 3;
    const color = hexColor(mesh.color ?? null);
    return {
      type: "importedBody",
      name: String(mesh.name || "").trim() || `实体${bi + 1}`,
      positions,
      indices,
      scale: [1, 1, 1],
      ...(color ? { color } : {}),
    };
  });
  parts[`${path}|默认`] = { nativeBodies };
});

const snapshot = {
  format: "feudal3d-assembly-2",
  name: stem,
  sourcePath: outAbs,
  configuration: "默认",
  capturedAt: new Date().toISOString(),
  components,
  mates: [],
  warnings: [`STEP 导入 ${leaves.length} 个零件（保形网格体，非参数化）`],
  motors: [],
  purchased: [],
  parts,
};

mkdirSync(dirname(outAbs), { recursive: true });
writeFileSync(outAbs, JSON.stringify(snapshot));
console.log(`工程 ${outAbs}`);
console.log(`零件 ${leaves.length} · 三角形 ${Math.round(triangles).toLocaleString()} · 解析 ${Date.now() - started} ms`);

if (pushOrigin) {
  const res = await fetch(`${pushOrigin.replace(/\/$/, "")}/api/feudal3d-assembly-open`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ path: outAbs, snapshot }),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`assembly-open HTTP ${res.status}: ${text.slice(0, 200)}`);
  console.log(`已推送到 Feudal3D：${text.slice(0, 160)}`);
}
