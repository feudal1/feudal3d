// 机器人打印件导出：项目里的每个打印件单独一个 3MF。外购/参考件不导出。
// 用法：npx tsx scripts/export-robot-3mf.mts <项目.f3d.json> [输出目录] [额外跳过名,逗号分隔] [--only=只导出的零件名,逗号分隔]
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import Module from "manifold-3d";
import type { NativeBody } from "../src/feudal3dNative.ts";
import { evaluateNativeBody } from "../src/feudal3dSolidKernel.ts";
import { build3mf, fileStem3mf } from "../src/feudal3d3mf.ts";

const project = process.argv[2] || "E:/code/code/ts-assistant/models/简易机器人/简易机器人.f3d.json";
const outDir = process.argv[3] || join(dirname(project), "打印件");
const extraSkip = (process.argv[4] || "").split(",").map((s) => s.trim()).filter(Boolean);
const onlyArg = process.argv.find((arg) => arg.startsWith("--only="));
const only = new Set((onlyArg?.slice("--only=".length) || "").split(",").map((s) => s.trim()).filter(Boolean));
/** 名字即外购/占位件的跳过规则 */
const skipRe = /包络|占位|舵机|树莓派|电池包|绑带|相机|雷达|LIDAR|IMU|控制板|支柱|线束|急停|面包板|夹紧螺丝|前挡螺丝|ESP32|MG90S/i;
const skip = new Set(["MG90S", "面包板", "ESP32", "夹紧螺丝", "前挡螺丝", ...extraSkip]);

const snap = JSON.parse(readFileSync(project, "utf8")) as {
  parts: Record<string, { nativeBodies: NativeBody[] }>;
};

const kernel = await (Module as unknown as () => Promise<{ setup: () => void }>)();
kernel.setup();

mkdirSync(outDir, { recursive: true });
const names = Object.keys(snap.parts)
  .map((key) => key.replace(/^feudal3d:/, "").replace(/\|默认$/, ""))
  .filter((name) => !skip.has(name) && !skipRe.test(name))
  .filter((name) => only.size === 0 || only.has(name) || only.has(name.split("/").pop() ?? name))
  .sort((a, b) => a.localeCompare(b, "zh"));

for (const name of names) {
  const bodies = snap.parts[`feudal3d:${name}|默认`]?.nativeBodies ?? [];
  const meshes = bodies.map((body) => {
    const mesh = evaluateNativeBody(kernel as never, body);
    console.log(`${name}  体积 ${mesh.volumeMm3.toFixed(1)} mm³  三角 ${mesh.indices.length / 3}`);
    return {
      name: body.name || name,
      vertices: Float32Array.from(mesh.positions),
      triangles: Uint32Array.from(mesh.indices),
    };
  });
  const file = join(outDir, `${fileStem3mf(name)}.3mf`);
  writeFileSync(file, build3mf(meshes));
  console.log(`写入 ${file}`);
}
console.log(`共 ${names.length} 个打印件`);
