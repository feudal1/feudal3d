// 螺丝盒（两格）→ Feudal3D 装配
// 每格净空 30(x) × 40(y) × 60(z)，壁厚 4、底厚 4，中间隔板 4。
// 外形 72 × 48 × 64。用法：npx tsx scripts/build-screw-box.mts <输出.f3d.json>
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import Module from "manifold-3d";
import type { NativeBody, NativeOperation } from "../src/feudal3dNative.ts";
import { evaluateNativeBody } from "../src/feudal3dSolidKernel.ts";

const Z: number[] = [0, 0, 1];
const r3 = (v: number) => +v.toFixed(3);

// —— 尺寸（mm）——
const CELL_X = 30;   // 每格净宽
const CELL_Y = 40;   // 每格净深
const CELL_Z = 60;   // 每格净高
const WALL = 4;      // 壁厚
const FLOOR = 4;     // 底厚
const WALLS = 2;     // 格数

const W = WALL * 2 + WALLS * CELL_X + (WALLS - 1) * WALL; // 72
const D = CELL_Y + WALL * 2; // 48
const H = CELL_Z + FLOOR;    // 64

function rectLoop(cx: number, cy: number, w: number, h: number): number[][] {
  const x0 = cx - w / 2, x1 = cx + w / 2, y0 = cy - h / 2, y1 = cy + h / 2;
  return [[r3(x0), r3(y0)], [r3(x1), r3(y0)], [r3(x1), r3(y1)], [r3(x0), r3(y1)]];
}
/** 世界尺寸 sx,sy,sz 的方盒切削/添加，中心给定。 */
function boxZ(id: string, name: string, cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, type: "addBox" | "cutBox" = "addBox"): NativeOperation {
  return {
    id, name, type,
    origin: [cx, cy, cz - sz / 2],
    axis: Z, depth: sz, diameter: 0, width: sx, height: sy,
  };
}

// 每格内腔：从底面顶(4)切到顶面以上(65)，避免与顶面共面
const ops: NativeOperation[] = [];
for (let i = 0; i < WALLS; i++) {
  const cx = WALL + CELL_X / 2 + i * (CELL_X + WALL); // 19 / 53
  ops.push(boxZ(`cell-${i + 1}`, `格${i + 1} 内腔`, cx, 0, FLOOR + (CELL_Z + 1) / 2, CELL_X, CELL_Y, CELL_Z + 1, "cutBox"));
}

const box: NativeBody = {
  type: "extrusion", name: "盒体", color: "#3d6ea5",
  origin: [0, 0, 0], x: [1, 0, 0], y: [0, 1, 0], axis: Z, depth: H,
  loops: [rectLoop(W / 2, 0, W, D)],
  operations: ops,
};

const kernel = await (Module as unknown as () => Promise<{ setup: () => void }>)();
kernel.setup();
const k = kernel as never;

const configuration = "默认";
const mesh = evaluateNativeBody(k, box);
console.log(`${box.name}  体积 ${mesh.volumeMm3.toFixed(1)} mm³  三角 ${mesh.indices.length / 3}`);
console.log(`外形 ${W}×${D}×${H}，每格净空 ${CELL_X}×${CELL_Y}×${CELL_Z}（验算体积 ${(W * D * H - WALLS * CELL_X * CELL_Y * CELL_Z).toFixed(0)} mm³）`);

const transformSI = [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1]; // 固定基准件，局部=世界
const path = `feudal3d:${box.name}`;
const snapshot = {
  format: "feudal3d-assembly-2",
  name: "螺丝盒",
  sourcePath: "feudal3d://local",
  configuration,
  capturedAt: new Date().toISOString(),
  components: [{
    id: "螺丝盒-1", parentId: "", name: box.name, path, configuration,
    assembly: false, suppressed: false, hidden: false, fixed: true, transformSI,
  }],
  mates: [],
  warnings: [],
  parts: { [`${path}|${configuration}`]: { nativeBodies: [{ ...box, evaluated: mesh }] } },
};

const out = process.argv[2] || "C:\\my_data\\feudal3d_projects\\螺丝盒.f3d.json";
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify(snapshot));
console.log(`已写入 ${out}`);
