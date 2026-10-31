import fs from "node:fs/promises";
import path from "node:path";
import Module from "manifold-3d";
import { evaluateNativeBody } from "../src/feudal3dSolidKernel.ts";
import type { NativeBody, NativeOperation } from "../src/feudal3dNative.ts";

const source = "E:/code/code/ts-assistant/models/四旋翼/四旋翼.f3d.json";
const output = "E:/code/code/ts-assistant/models/四旋翼/四旋翼-5寸SLAM布局.f3d.json";
const diagonal = 220;
const motorOffset = diagonal / (2 * Math.sqrt(2));
const propScale = 127 / 76.2;
const kernel = await Module();
kernel.setup();

const project = JSON.parse(await fs.readFile(source, "utf8"));
project.name = "四旋翼-5寸SLAM布局";
project.sourcePath = output;
project.capturedAt = Date.now();
project.warnings = [
  "5寸碳纤维X机架为布局概念，220mm电机对角距、3mm中心板/5mm机臂均待所选机架实物核对。",
  "2207电机、5寸桨、30.5mm飞塔与电池均为几何占位；飞塔按功能与性价比选型：优先确认ArduPilot/MAVLink兼容、UART数量、气压计/电流检测等实用功能，MCU无需追高；电调目标为6S约55-60A四合一，最终按电机桨叶测试表确认，不是采购清单。",
  "树莓派4板卡按85×56mm示意。双目相机按50×24mm、36mm基线示意，均为安装占位；相机硬件同步、标定参数、UVC格式与算法兼容性待选型确认。",
  "飞控改为通用30.5mm多功能飞控布局位，替代AET专用托架/飞控；保留独立MAVLink数传。选型需确认飞控固件支持MAVLink及SLAM定位输入/控制链路，并留够串口。飞塔仍需焊接电池输入与4路电机线。SLAM视频链路规划为双目相机→树莓派4→地面电脑。",
  "此布局替代3寸/无SLAM旧方案用于评估；请勿按旧采购表采购动力件。",
];
project.purchased = [];

function circle(r: number, count = 32) {
  return Array.from({ length: count }, (_, i) => {
    const a = (i / count) * Math.PI * 2;
    return [r * Math.cos(a), r * Math.sin(a)];
  });
}
function op(
  id: string,
  type: NativeOperation["type"],
  origin: number[],
  diameter: number,
  depth: number,
  profile?: NativeOperation["profile"],
  axis = [0, 0, 1],
): NativeOperation {
  return { id, name: id, type, origin, axis, depth, diameter, width: 0, height: 0, profile };
}
function evaluate(body: NativeBody) {
  body.evaluated = evaluateNativeBody(kernel, body);
  return body;
}

function carbonFrame(): NativeBody {
  const body: NativeBody = {
    type: "extrusion",
    name: "220mm碳纤维X机架布局占位",
    color: "#273943",
    origin: [0, 0, 0], x: [1, 0, 0], y: [0, 1, 0], axis: [0, 0, 1], depth: 3,
    loops: [[[-30, -30], [30, -30], [30, 30], [-30, 30]]],
    operations: [],
  };
  const operations = body.operations!;
  const halfWidth = 6;
  const radialStart = 22;
  const radialEnd = motorOffset + 15;
  const centers: number[][] = [];
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
    const cx = sx * motorOffset;
    const cy = sy * motorOffset;
    centers.push([cx, cy]);
    const length = Math.hypot(cx, cy);
    const ux = cx / length, uy = cy / length;
    const px = -uy * halfWidth, py = ux * halfWidth;
    const point = (s: number, sign: number) => [ux * s + px * sign, uy * s + py * sign];
    operations.push({
      id: `碳纤维机臂-${sx}-${sy}`, name: `碳纤维机臂-${sx}-${sy}`, type: "addSketch",
      origin: [0, 0, -1], axis: [0, 0, 1], depth: 5, diameter: 0, width: 0, height: 0,
      profile: { x: [1, 0, 0], y: [0, 1, 0], loops: [[point(radialStart, -1), point(radialEnd, -1), point(radialEnd, 1), point(radialStart, 1)]] },
    });
    operations.push(op(`电机座-${sx}-${sy}`, "addCylinder", [cx, cy, -1], 30, 5));
  }
  for (const [i, [cx, cy]] of centers.entries()) {
    operations.push(op(`2207轴孔-${i + 1}`, "cutCylinder", [cx, cy, -1.1], 8, 5.2));
    for (const dx of [-8, 8]) for (const dy of [-8, 8]) {
      operations.push(op(`2207-M3-${i + 1}-${dx}-${dy}`, "cutCylinder", [cx + dx, cy + dy, -1.1], 3.2, 5.2));
    }
  }
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
    operations.push(op(`ESC-M3-${sx}-${sy}`, "cutCylinder", [sx * 15.25, sy * 15.25, -0.1], 3.2, 3.2));
  }
  return evaluate(body);
}

function boxPart(name: string, width: number, height: number, depth: number, color: string, holes: number[][] = []): NativeBody {
  const body: NativeBody = {
    type: "extrusion", name, color, origin: [0, 0, 0], x: [1, 0, 0], y: [0, 1, 0], axis: [0, 0, 1], depth,
    loops: [[[-width / 2, -height / 2], [width / 2, -height / 2], [width / 2, height / 2], [-width / 2, height / 2]]],
    operations: [],
  };
  for (const [i, [x, y]] of holes.entries()) body.operations!.push(op(`安装孔-${i + 1}`, "cutCylinder", [x, y, -0.1], 2.8, depth + 0.2));
  return evaluate(body);
}

const parts = project.parts as Record<string, { nativeBodies: NativeBody[] }>;
parts["feudal3d:机架|默认"].nativeBodies = [carbonFrame()];

const motor: NativeBody = {
  type: "extrusion", name: "2207电机外形与16mm安装孔占位", color: "#46515a",
  origin: [0, 0, 0], x: [1, 0, 0], y: [0, 1, 0], axis: [0, 0, 1], depth: 18, loops: [circle(14)],
  operations: [op("5mm桨轴", "addCylinder", [0, 0, 18], 5, 7)],
};
for (const x of [-8, 8]) for (const y of [-8, 8]) motor.operations!.push(op(`M3安装孔-${x}-${y}`, "cutCylinder", [x, y, -0.1], 3.2, 3.2));
parts["feudal3d:电机|默认"].nativeBodies = [evaluate(motor)];

for (const key of ["feudal3d:螺旋桨CW|默认", "feudal3d:螺旋桨CCW|默认"]) {
  const body = structuredClone(parts[key].nativeBodies[0]);
  body.name = body.name.replace("3寸", "5寸");
  body.loops = body.loops.map((loop) => loop.map(([x, y]) => [x * propScale, y * propScale]));
  body.operations = (body.operations ?? []).filter((feature) => !feature.id.startsWith("T座通孔"));
  for (const feature of body.operations ?? []) {
    if (feature.type.endsWith("Sketch") && feature.profile) {
      feature.profile.loops = feature.profile.loops.map((loop) => loop.map(([x, y]) => [x * propScale, y * propScale]));
    }
    if (feature.id === "桨轴孔1.7") {
      feature.id = "5mm桨轴孔";
      feature.name = "5mm桨轴孔";
      feature.diameter = 5.2;
    }
  }
  parts[key].nativeBodies = [evaluate(body)];
}

parts["feudal3d:电池|默认"].nativeBodies = [boxPart("大容量电池外形占位（型号未定）", 82, 40, 36, "#d6a94e")];
parts["feudal3d:四合一电调|默认"].nativeBodies = [boxPart(
  "30.5mm安装规格四合一电调（6S 60A目标占位，规格待实物确认）",
  36, 36, 4, "#303c45",
  [[-15.25, -15.25], [15.25, -15.25], [-15.25, 15.25], [15.25, 15.25]],
)];
parts["feudal3d:多功能飞控|默认"] = { nativeBodies: [boxPart(
  "30.5mm多功能飞控包络（固件/接口按性价比选型）",
  30.5, 30.5, 1.6, "#276c75",
  [[-15.25, -15.25], [15.25, -15.25], [-15.25, 15.25], [15.25, 15.25]],
)] };
parts["feudal3d:树莓派4|默认"] = { nativeBodies: [boxPart(
  "Raspberry Pi 4 Model B板卡外形占位",
  85, 56, 1.6, "#2f855a",
  [[-29, -24.5], [29, -24.5], [-29, 24.5], [29, 24.5]],
)] };
const camera: NativeBody = {
  type: "extrusion", name: "同步双目USB相机占位（规格待选）", color: "#424b52",
  origin: [0, 0, 0], x: [1, 0, 0], y: [0, 1, 0], axis: [0, 0, 1], depth: 2,
  loops: [[[-10, -24], [10, -24], [10, 24], [-10, 24]]],
  operations: [
    op("左镜头外壳", "addCylinder", [10, -18, 1], 9, 8, undefined, [1, 0, 0]),
    op("右镜头外壳", "addCylinder", [10, 18, 1], 9, 8, undefined, [1, 0, 0]),
  ],
};
parts["feudal3d:同步双目USB相机占位|默认"] = { nativeBodies: [evaluate(camera)] };

const positions = new Map<string, [number, number, number]>();
for (const component of project.components) {
  const transform = component.transformSI as number[];
  if (component.path === "feudal3d:电机") {
    const sx = Math.sign(transform[9]);
    const sy = Math.sign(transform[10]);
    positions.set(component.id, [sx * motorOffset / 1000, sy * motorOffset / 1000, 0.003]);
  } else if (component.path === "feudal3d:螺旋桨CW" || component.path === "feudal3d:螺旋桨CCW") {
    const sx = Math.sign(transform[9]);
    const sy = Math.sign(transform[10]);
    positions.set(component.id, [sx * motorOffset / 1000, sy * motorOffset / 1000, 0.022]);
  } else if (component.path === "feudal3d:电池") {
    positions.set(component.id, [-0.02, 0, -0.039]);
  } else if (component.path === "feudal3d:四合一电调") {
    positions.set(component.id, [0, 0, -0.007]);
  } else if (component.path === "feudal3d:20mm软安装柱") {
    positions.set(component.id, [0, 0, -0.003]);
  } else if (component.path === "feudal3d:AET-H743-BASIC飞控") {
    component.id = "多功能飞控-1";
    component.name = "多功能飞控-1";
    component.path = "feudal3d:多功能飞控";
    positions.set(component.id, [0, 0, 0.006]);
  } else if (component.path === "feudal3d:AET+70 GPS模块") {
    positions.set(component.id, [-0.028, 0, 0.026]);
  } else if (component.path === "feudal3d:MAVLink机载数传") {
    positions.set(component.id, [-0.026, -0.032, 0.019]);
  } else if (component.path === "feudal3d:TFmini-S雷达") {
    component.suppressed = true;
    component.hidden = true;
  }
}
for (const component of project.components) {
  const at = positions.get(component.id);
  if (at) component.transformSI.splice(9, 3, ...at);
}
const obsoletePaths = new Set([
  "feudal3d:TFmini-S雷达",
  "feudal3d:电池防滑垫",
  "feudal3d:电池绑带",
  "feudal3d:20mm软安装柱",
  "feudal3d:AET飞控托架",
]);
project.components = project.components.filter((component: { path: string }) => !obsoletePaths.has(component.path));
delete parts["feudal3d:TFmini-S雷达|默认"];
delete parts["feudal3d:电池防滑垫|默认"];
delete parts["feudal3d:电池绑带|默认"];
delete parts["feudal3d:20mm软安装柱|默认"];
delete parts["feudal3d:AET飞控托架|默认"];
delete parts["feudal3d:AET-H743-BASIC飞控|默认"];
project.components.push(
  { id: "树莓派4-1", parentId: "", name: "树莓派4-1", path: "feudal3d:树莓派4", configuration: "默认", assembly: false, suppressed: false, hidden: false, fixed: false, transformSI: [1, 0, 0, 0, 1, 0, 0, 0, 1, -0.025, 0, 0.021, 1] },
  { id: "同步双目USB相机-1", parentId: "", name: "同步双目USB相机-1", path: "feudal3d:同步双目USB相机占位", configuration: "默认", assembly: false, suppressed: false, hidden: false, fixed: false, transformSI: [1, 0, 0, 0, 1, 0, 0, 0, 1, 0.04, 0, 0.006, 1] },
);

await fs.writeFile(output, JSON.stringify(project));
const motorComponents = project.components.filter((component: { path: string }) => component.path === "feudal3d:电机");
const a = motorComponents.find((component: { id: string }) => component.id === "电机-1")!.transformSI;
const b = motorComponents.find((component: { id: string }) => component.id === "电机-3")!.transformSI;
const measuredDiagonal = Math.hypot((a[9] - b[9]) * 1000, (a[10] - b[10]) * 1000);
const propPositions = parts["feudal3d:螺旋桨CW|默认"].nativeBodies[0].evaluated!.positions;
let propRadius = 0;
for (let i = 0; i < propPositions.length; i += 3) propRadius = Math.max(propRadius, Math.hypot(propPositions[i], propPositions[i + 1]));
if (Math.abs(measuredDiagonal - diagonal) > 1e-6 || Math.abs(propRadius * 2 - 127) > 1) {
  throw new Error(`尺寸校验失败：motor diagonal=${measuredDiagonal} mm, prop=${propRadius * 2} mm`);
}
console.log(`Wrote ${output}`);
console.log(`Verified ${measuredDiagonal.toFixed(1)} mm motor diagonal; ${Math.round(propRadius * 2)} mm prop diameter; components ${project.components.length}; parts ${Object.keys(parts).length}`);
