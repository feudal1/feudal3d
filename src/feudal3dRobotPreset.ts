import type { AssemblyMotor } from "./feudal3dMotor";
import type { NativeBody } from "./feudal3dNative";
import type { AssemblySnapshot } from "./Feudal3dAssembly";

type PresetComponent = AssemblySnapshot["components"][number];

const IDENTITY_SI = [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1];

function transform(tx: number, ty: number, tz: number, rz = 0, rx = 0): number[] {
  const cz = Math.cos(rz), sz = Math.sin(rz);
  const cx = Math.cos(rx), sx = Math.sin(rx);
  // Column-major 3x4 transform used by the assembly format. Translation is meters.
  return [
    cz, sz * cx, sz * sx,
    -sz, cz * cx, cz * sx,
    0, -sx, cx,
    tx / 1000, ty / 1000, tz / 1000, 1,
  ];
}

function box(name: string, width: number, depth: number, height: number, color: string): NativeBody {
  return {
    type: "extrusion",
    name,
    origin: [-width / 2, -depth / 2, -height / 2],
    x: [1, 0, 0],
    y: [0, 1, 0],
    axis: [0, 0, 1],
    depth: height,
    loops: [[[0, 0], [width, 0], [width, depth], [0, depth]]],
    color,
  };
}

function cylinder(name: string, radius: number, height: number, color: string, sides = 24): NativeBody {
  const loop = Array.from({ length: sides }, (_, i) => {
    const a = (i / sides) * Math.PI * 2;
    return [Math.cos(a) * radius, Math.sin(a) * radius];
  });
  return {
    type: "extrusion",
    name,
    origin: [0, 0, -height / 2],
    x: [1, 0, 0],
    y: [0, 1, 0],
    axis: [0, 0, 1],
    depth: height,
    loops: [loop],
    color,
  };
}

function addPart(
  components: PresetComponent[],
  parts: Record<string, { nativeBodies: NativeBody[] }>,
  name: string,
  body: NativeBody,
  pose: number[],
  fixed = false,
): PresetComponent {
  const id = name;
  const path = `feudal3d:hexapod/${id}`;
  const component: PresetComponent = {
    id,
    parentId: "",
    name,
    path,
    configuration: "默认",
    assembly: false,
    suppressed: false,
    hidden: false,
    fixed,
    transformSI: pose,
  };
  components.push(component);
  parts[`${path}|默认`] = { nativeBodies: [body] };
  return component;
}

function addMotor(motors: AssemblyMotor[], component: PresetComponent, axis: "x" | "y" | "z", name: string) {
  motors.push({ id: `motor:${component.id}`, name, componentId: component.id, axis, angleDeg: 0, baseTransformSI: [...(component.transformSI ?? IDENTITY_SI)] });
}

/** A printable six-legged platform sized for 300 mm stair treads. */
export function buildHexapodRobotSnapshot(): AssemblySnapshot {
  const components: PresetComponent[] = [];
  const parts: Record<string, { nativeBodies: NativeBody[] }> = {};
  const motors: AssemblyMotor[] = [];
  addPart(components, parts, "机身底盘", box("机身底盘", 210, 150, 34, "#334155"), transform(0, 0, 115), true);
  addPart(components, parts, "腹部防护板", box("腹部防护板", 178, 116, 10, "#1e293b"), transform(0, 0, 91));
  addPart(components, parts, "左侧结构梁", box("左侧结构梁", 178, 12, 16, "#475569"), transform(0, 69, 108));
  addPart(components, parts, "右侧结构梁", box("右侧结构梁", 178, 12, 16, "#475569"), transform(0, -69, 108));
  addPart(components, parts, "前端防撞梁", box("前端防撞梁", 176, 14, 18, "#64748b"), transform(0, -79, 108));
  addPart(components, parts, "上层电池舱", box("上层电池舱", 150, 112, 22, "#64748b"), transform(0, 0, 145));
  addPart(components, parts, "SLAM计算舱", box("SLAM计算舱", 92, 78, 30, "#0f766e"), transform(0, 0, 174));
  addPart(components, parts, "摄像头支架", box("摄像头支架", 34, 34, 62, "#f59e0b"), transform(0, 0, 218));
  addPart(components, parts, "深度摄像头", box("深度摄像头", 48, 30, 28, "#1e293b"), transform(0, -9, 257, 0, -0.12));
  addPart(components, parts, "摄像头镜头", cylinder("摄像头镜头", 10, 5, "#38bdf8"), transform(0, -27, 254, 0, Math.PI / 2 - 0.12));
  addPart(components, parts, "后置急停按钮", cylinder("后置急停按钮", 9, 12, "#dc2626"), transform(66, 45, 168));
  addPart(components, parts, "前置IMU安装板", box("前置IMU安装板", 70, 32, 5, "#94a3b8"), transform(0, -66, 139));

  const legs = [
    { label: "左前", angle: -Math.PI * 0.82, side: -1, fore: 1 },
    { label: "左中", angle: Math.PI, side: -1, fore: 0 },
    { label: "左后", angle: Math.PI * 0.82, side: -1, fore: -1 },
    { label: "右前", angle: -Math.PI * 0.18, side: 1, fore: 1 },
    { label: "右中", angle: 0, side: 1, fore: 0 },
    { label: "右后", angle: Math.PI * 0.18, side: 1, fore: -1 },
  ];

  legs.forEach((leg) => {
    const ux = Math.cos(leg.angle), uy = Math.sin(leg.angle);
    const px = -uy, py = ux;
    const coxaX = ux * 105, coxaY = uy * 75;
    const femurX = coxaX + ux * 38, femurY = coxaY + uy * 38;
    const kneeX = coxaX + ux * 100, kneeY = coxaY + uy * 100;
    const footX = coxaX + ux * 190, footY = coxaY + uy * 190;
    const servoCoxa = addPart(components, parts, `${leg.label}髋舵机`, box(`${leg.label}髋舵机`, 34, 28, 34, "#eab308"), transform(coxaX, coxaY, 92, leg.angle));
    addPart(components, parts, `${leg.label}髋轴`, cylinder(`${leg.label}髋轴`, 10, 38, "#f8fafc"), transform(coxaX, coxaY, 92, 0, Math.PI / 2));
    addMotor(motors, servoCoxa, "z", `${leg.label}髋关节`);
    const femur = addPart(components, parts, `${leg.label}大腿`, box(`${leg.label}大腿`, 88, 18, 18, "#2563eb"), transform(femurX, femurY, 72, leg.angle, leg.side * 0.12));
    addPart(components, parts, `${leg.label}膝舵机`, box(`${leg.label}膝舵机`, 30, 26, 30, "#eab308"), transform(kneeX, kneeY, 56, leg.angle));
    addPart(components, parts, `${leg.label}膝关节轴`, cylinder(`${leg.label}膝关节轴`, 13, 22, "#f8fafc"), transform(kneeX, kneeY, 56));
    addMotor(motors, femur, "y", `${leg.label}大腿摆动`);
    const tibia = addPart(components, parts, `${leg.label}小腿`, box(`${leg.label}小腿`, 112, 16, 16, "#1d4ed8"), transform(kneeX + ux * 54, kneeY + uy * 54, 12, leg.angle, leg.side * 0.32));
    addMotor(motors, tibia, "y", `${leg.label}膝关节`);
    addPart(components, parts, `${leg.label}脚垫`, box(`${leg.label}脚垫`, 42, 30, 12, "#0f172a"), transform(footX, footY, -22));
    addPart(components, parts, `${leg.label}脚底防滑片`, box(`${leg.label}脚底防滑片`, 34, 24, 4, "#475569"), transform(footX, footY, -30));
    // A small lateral brace makes the printed leg stiffer without exceeding 250 mm.
    addPart(components, parts, `${leg.label}侧撑`, box(`${leg.label}侧撑`, 54, 8, 8, "#60a5fa"), transform(kneeX + px * 12, kneeY + py * 12, 35 + leg.fore * 2, leg.angle));
  });

  return {
    format: "feudal3d-assembly-2",
    name: "六足蜘蛛机器人 · 300mm楼梯版",
    sourcePath: "feudal3d://hexapod-stair-300",
    configuration: "默认",
    capturedAt: new Date().toISOString(),
    components,
    mates: [],
    warnings: [
      "打印件最大单边尺寸 210 mm；每条腿分为大腿、小腿和脚垫，便于拆分打印。",
      "按 300 mm 台阶踏步预留 320 mm 以上抬腿行程；SLAM 训练需在真实舵机限位和载荷下标定。",
      "摄像头位于机身中心线，建议安装双目或 RGB-D 模组并保留 USB-C/网线走线孔。",
    ],
    motors,
    purchased: [
      { id: "servo-18", name: "金属齿舵机（髋/膝）", spec: "总线舵机，18 个", qty: "18", unit: "个", vendor: "", note: "建议总线舵机，额定扭矩按整机质量和台阶工况核算" },
      { id: "camera-rgbd", name: "RGB-D / 双目摄像头", spec: "SLAM 深度相机", qty: "1", unit: "个", vendor: "", note: "用于 SLAM 与台阶深度检测" },
      { id: "imu", name: "9轴 IMU", spec: "机身中轴安装", qty: "1", unit: "个", vendor: "", note: "安装在机身中轴附近" },
      { id: "controller", name: "Linux SBC + 电机控制器", spec: "ROS 2 / SLAM", qty: "1", unit: "套", vendor: "", note: "预留 ROS 2 / SLAM 计算空间" },
    ],
    parts,
  };
}

