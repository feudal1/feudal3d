/** SolidWorks 视图定向。零件页 Y 朝上，装配页 Z 朝上。eye 是从目标指向相机的方向。 */

export type ViewAxis = "y" | "z";

export type StandardViewId = "front" | "back" | "left" | "right" | "top" | "bottom" | "iso" | "normal";

export type ViewPose = {
  id: Exclude<StandardViewId, "normal">;
  label: string;
  eye: [number, number, number];
  up: [number, number, number];
};

type Vec3 = [number, number, number];

const LABELS: Record<ViewPose["id"], string> = {
  front: "前视",
  back: "后视",
  left: "左视",
  right: "右视",
  top: "上视",
  bottom: "下视",
  iso: "等轴测",
};

/** 零件页：Y 朝上，前视从 +Z 看向原点，画面右为 +X、上为 +Y。上视画面上为 −Z，和上视基准面的草图纵轴一致。 */
const Y_UP: Record<ViewPose["id"], { eye: Vec3; up: Vec3 }> = {
  front: { eye: [0, 0, 1], up: [0, 1, 0] },
  back: { eye: [0, 0, -1], up: [0, 1, 0] },
  left: { eye: [-1, 0, 0], up: [0, 1, 0] },
  right: { eye: [1, 0, 0], up: [0, 1, 0] },
  top: { eye: [0, 1, 0], up: [0, 0, -1] },
  bottom: { eye: [0, -1, 0], up: [0, 0, 1] },
  iso: { eye: [1, 1, 1], up: [0, 1, 0] },
};

/** 装配页：Z 朝上。前视从 −Y 看过来，画面右为 +X、上为 +Z。 */
const Z_UP: Record<ViewPose["id"], { eye: Vec3; up: Vec3 }> = {
  front: { eye: [0, -1, 0], up: [0, 0, 1] },
  back: { eye: [0, 1, 0], up: [0, 0, 1] },
  left: { eye: [-1, 0, 0], up: [0, 0, 1] },
  right: { eye: [1, 0, 0], up: [0, 0, 1] },
  top: { eye: [0, 0, 1], up: [0, 1, 0] },
  bottom: { eye: [0, 0, -1], up: [0, -1, 0] },
  iso: { eye: [1, -1, 1], up: [0, 0, 1] },
};

function len(v: Vec3) {
  return Math.hypot(v[0], v[1], v[2]);
}

function norm(v: Vec3): Vec3 | null {
  const l = len(v);
  if (l < 1e-8) return null;
  return [v[0] / l, v[1] / l, v[2] / l];
}

function dot(a: Vec3, b: Vec3) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function reject(v: Vec3, axis: Vec3): Vec3 {
  const d = dot(v, axis);
  return [v[0] - axis[0] * d, v[1] - axis[1] * d, v[2] - axis[2] * d];
}

function poseOf(id: ViewPose["id"], src: { eye: Vec3; up: Vec3 }): ViewPose {
  const eye = norm(src.eye)!;
  const up = norm(reject(src.up, eye))!;
  return { id, label: LABELS[id], eye, up };
}

export function standardViewPose(id: ViewPose["id"], axis: ViewAxis): ViewPose {
  return poseOf(id, (axis === "z" ? Z_UP : Y_UP)[id]);
}

/** 正视于：相机停在法线外侧，upHint 投到平面上当画面上方。 */
export function viewPoseFromNormal(normal: Vec3, upHint: Vec3): { eye: Vec3; up: Vec3 } | null {
  const eye = norm(normal);
  if (!eye) return null;
  let up = norm(reject(upHint, eye));
  if (!up) {
    const alt: Vec3 = Math.abs(eye[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    up = norm(reject(alt, eye));
  }
  if (!up) return null;
  return { eye, up };
}
