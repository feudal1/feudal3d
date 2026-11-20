// 求腿连杆每个实体在零件局部坐标系的Z包围盒，检查是否悬空（min z 应一致到底边）。
import { readFileSync } from "node:fs";
import Module from "manifold-3d";
import type { NativeBody } from "../src/feudal3dNative.ts";
import { evaluateNativeBody } from "../src/feudal3dSolidKernel.ts";

const project = process.argv[2] || "E:/code/feudal3d/examples/quadruped/quadruped.f3d.json";
const partFilter = process.argv[3] || "胫节连杆,大腿双侧连杆";
const snap = JSON.parse(readFileSync(project, "utf8")) as {
  parts: Record<string, { nativeBodies: NativeBody[] }>;
};

const kernel = await (Module as unknown as () => Promise<{ setup: () => void }>)();
kernel.setup();

for (const key of Object.keys(snap.parts)) {
  const name = key.replace(/^feudal3d:/, "").replace(/\|默认$/, "");
  if (!partFilter.split(",").some((f) => name.includes(f))) continue;
  console.log(`\n=== ${name} ===`);
  for (const body of snap.parts[key].nativeBodies ?? []) {
    const mesh = evaluateNativeBody(kernel as never, body);
    let minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9, minZ = 1e9, maxZ = -1e9;
    const p = mesh.positions;
    for (let i = 0; i < p.length; i += 3) {
      minX = Math.min(minX, p[i]); maxX = Math.max(maxX, p[i]);
      minY = Math.min(minY, p[i + 1]); maxY = Math.max(maxY, p[i + 1]);
      minZ = Math.min(minZ, p[i + 2]); maxZ = Math.max(maxZ, p[i + 2]);
    }
    console.log(`${body.name}  x[${minX.toFixed(1)},${maxX.toFixed(1)}] y[${minY.toFixed(1)},${maxY.toFixed(1)}] z[${minZ.toFixed(1)},${maxZ.toFixed(1)}]`);
  }
}
