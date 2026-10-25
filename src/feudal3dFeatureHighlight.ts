import * as THREE from "three";
import { bodyGeometry, inside, type NativeBody, type NativeOperation } from "./feudal3dNative";

/** 拉伸体里某一个草图轮廓的体积（外轮廓带上直接内孔，孔轮廓则填满该孔）。 */
export function loopHighlightGeometry(body: NativeBody, loopIndex: number): THREE.BufferGeometry | null {
  if (body.type !== "extrusion" || !(body.depth > 0)) return null;
  const loops = body.loops;
  const loop = loops[loopIndex];
  if (!loop || loop.length < 3) return null;
  const depthOf = (i: number) => loops.filter((other, j) => j !== i && inside(loops[i][0], other)).length;
  const d = depthOf(loopIndex);
  const chosen = [loop];
  loops.forEach((other, j) => {
    if (j !== loopIndex && depthOf(j) === d + 1 && inside(other[0], loop)) chosen.push(other);
  });
  return bodyGeometry({
    type: "extrusion",
    name: "部位",
    origin: body.origin,
    x: body.x,
    y: body.y,
    axis: body.axis,
    depth: body.depth,
    loops: chosen,
  });
}

/** 追加凸台/切除自己的工具体，坐标系与布尔求值一致。 */
export function operationHighlightGeometry(op: NativeOperation): THREE.BufferGeometry | null {
  const axis = new THREE.Vector3().fromArray(op.axis);
  if (axis.lengthSq() < 1e-12 || !(op.depth > 0)) return null;
  axis.normalize();
  const origin = op.origin;
  if (op.type.endsWith("Sketch") && op.profile?.loops.length) {
    const sprocket = op.sketchPrim?.kind === "sprocket" ? op.sketchPrim : undefined;
    if (sprocket) {
      return bodyGeometry({
        type: "sprocket",
        name: op.name,
        origin,
        x: op.profile.x,
        y: op.profile.y,
        axis: axis.toArray(),
        depth: op.depth,
        teeth: sprocket.teeth,
        chamfer: sprocket.chamfer,
        tipR: sprocket.r,
        cx: sprocket.cx,
        cy: sprocket.cy,
      });
    }
    return bodyGeometry({
      type: "extrusion",
      name: op.name,
      origin,
      x: op.profile.x,
      y: op.profile.y,
      axis: axis.toArray(),
      depth: op.depth,
      loops: op.profile.loops,
    });
  }
  if (op.type.endsWith("Revolve") && op.profile?.loops[0] && op.profile.loops[0].length >= 3) {
    return bodyGeometry({
      type: "revolve",
      name: op.name,
      origin,
      x: op.profile.x,
      axis: axis.toArray(),
      profile: op.profile.loops[0],
    });
  }
  const place = (g: THREE.BufferGeometry) => {
    const matrix = new THREE.Matrix4().makeRotationFromQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), axis));
    matrix.setPosition(new THREE.Vector3().fromArray(origin));
    g.applyMatrix4(matrix);
    return g;
  };
  if (op.type.endsWith("Cylinder") && op.diameter > 0) {
    const g = new THREE.CylinderGeometry(op.diameter / 2, op.diameter / 2, op.depth, 48);
    g.rotateX(Math.PI / 2);
    g.translate(0, 0, op.depth / 2);
    return place(g);
  }
  if (op.type.endsWith("Box") && op.width > 0 && op.height > 0) {
    const g = new THREE.BoxGeometry(op.width, op.height, op.depth);
    g.translate(0, 0, op.depth / 2);
    return place(g);
  }
  return null;
}

/** 特征树子行对应的高亮体积；没有可画的部位时返回 null。 */
export function partialFeatureGeometry(body: NativeBody | undefined, pick: { loopIndex?: number; opIndex?: number }): THREE.BufferGeometry | null {
  if (!body) return null;
  if (pick.loopIndex != null) return loopHighlightGeometry(body, pick.loopIndex);
  if (pick.opIndex != null) {
    const op = body.operations?.[pick.opIndex];
    return op ? operationHighlightGeometry(op) : null;
  }
  return null;
}
