import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";
import Feudal3dOverflowMenu from "./feudal3dOverflowMenu";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import Feudal3dViewOrientation, { FEUDAL3D_OPEN_VIEWS } from "./Feudal3dViewOrientation";
import { standardViewPose, viewPoseFromNormal, type StandardViewId } from "./feudal3dViews";
import { TrackballControls } from "@react-three/drei";
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { swBridgeRequest } from "./swMcpClient";
import type { ReverseCut, ReverseFeature, ReverseReport } from "./feudal3dReverse";
import type { Feudal3dLoadSpec } from "./feudal3dEngine";
import { bodyGeometry, copyNativeBody, decodeMesh, inside, kindName, matrixToTransformSI, reconstructBody, worldMatrix, type NativeBody, type NativeOperation, type SourceMesh } from "./feudal3dNative";
import { feudal3dBodyTexture } from "./feudal3dTextures";
import { Feudal3dSolidClient } from "./feudal3dSolidClient";
import { Feudal3dOutlineClient, type AssemblyOutlineResult } from "./feudal3dOutlineClient";
import { displayFacesOf, prepareCadDisplay, type CadSurface } from "./feudal3dFaces";
import { refFacesOf, worldRefSurface } from "./feudal3dReferenceMeasure";
import { FEUDAL3D_REFERENCE_OPEN_EVENT, feudal3dReferenceState, onFeudal3dReferenceState } from "./feudal3dReference";
import { buildSheetGeometry, sheetSpecToSheetPart, type Feudal3dSheetSpec } from "./feudal3dSheet";
import { matchesSheetFeature, type SheetHistoryFeature } from "./feudal3dSheetFeatures";
import { loopHighlightGeometry, operationHighlightGeometry, partialFeatureGeometry } from "./feudal3dFeatureHighlight";
import { appendFeudal3dLog, copyFeudal3dText, feudal3dPartNameOf } from "./feudal3dLog";
import { abortOpenPerf, activeOpenPerfId, beginOpenPerf, cancelOpenPerf, finishOpenPerf, markOpenPerf } from "./feudal3dOpenPerf";
import { getElectronApi } from "./electronApi";
import { getChatProxyDefaultOrigin, isCapacitorNative } from "./chatProxyUrl";
import { fetchFeudal3dProjectSize, formatProjectReadOnlyMessage, getFeudal3dProjectFilePath, noteFeudal3dFileStat, notePublishedProject, projectDocReadOnly, projectPathKey, projectReadOnlyNote, publishOpenFeudal3dProject, readFeudal3dProjectText, resolveOpenedFeudal3dProjectPath, revealFeudal3dProjectFolder, savePastedFeudal3dProject, setFeudal3dProjectFilePath, writeOpenFeudal3dProject } from "./feudal3dProjectFile";
import type { InterferenceCheckResult, InterferenceMesh, TravelRangeResult } from "./feudal3dSolidKernel";
import Feudal3dPurchasedPanel, { normalizePurchased, type PurchasedItem } from "./Feudal3dPurchasedPanel";
import { partsFromAssembly, saveFeudal3dOpenSession, type Feudal3dLiveWindow, type Feudal3dOpenSession } from "./feudal3dOpenSession";
import { onDocChanged } from "./docBus";
import Feudal3dRecentProjectsDialog from "./Feudal3dRecentProjectsDialog";
import Feudal3dRegionScreenshot from "./Feudal3dRegionScreenshot";
import SectionCut, { sectionClipsPoint, type SectionPlaneDef } from "./feudal3dSectionCut";
import { openRefSitePopup } from "./Feudal3dReferencePanel";
import { registerScreenshotRegionPicker } from "./feudal3dScreenshotPicker";
import { feudal3dPartWindowUrl, getInstanceId, openAnotherFeudal3dWindow } from "./instanceScope";
import { sharedClipboardOverflowItems, sharedDevinChatOverflowItem, sharedMeasureOverflowItem, sharedPurchasedOverflowItem, sharedRecentOverflowItem, sharedRefSitesOverflowItem, sharedLazyBrowserOverflowItem, sharedRevealFolderOverflowItem, sharedShotOverflowItem, sharedSketchTo3dOverflowItem, sharedViewOverflowItems, sharedWindowOverflowItems } from "./feudal3dSharedMenu";
import {cardStyle,hintChipStyle,miniBtnStyle,miniDangerBtnStyle,miniPrimaryBtnStyle,msgStyle,treeItemNameStyle,treeItemSelectedStyle,treeItemStyle,treeItemTypeStyle,treeListStyle,treePanelStyle,treeTabBtnStyle,treeTabRowStyle} from "./feudal3dPanelStyles";
import { claimFeudal3dGamepad, FEUDAL3D_GAMEPAD_HINT, Feudal3dGamepadCrosshair, Feudal3dGamepadMenuOverlay, Feudal3dGamepadRadialOverlay, feudal3dAimClient, feudal3dAimNdc, feudal3dGamepadTyping, handleFeudal3dGamepadMenu, readFeudal3dGamepad, registerFeudal3dGamepadBack, registerFeudal3dGamepadMenu, stepFeudal3dPointer, type Feudal3dGamepadMenuAction } from "./feudal3dGamepad";
import { assemblyAxisProbe, hingeAxisMoves, hingePinAxis, rigidDeltaMoves, solvePlanarHinges, type AssemblyAxisChannel } from "./feudal3dHinge";
import { applyMotorAngle, defaultMotorAxis, motorAxisVector, motorChainDepth, type AssemblyMotor, type MotorAxis } from "./feudal3dMotor";
import { aabbSizeMm, buildStl, download3mf, downloadStl, fileStem3mf, formatAabbMm, meshFromGeometry, type Mesh3mf } from "./feudal3d3mf";
import { parseStepFile } from "./stepLoader";
import type { StepNodeData, StepParseResult } from "./stepParseTypes";

type Component = { id: string; parentId: string; name: string; path: string; configuration: string; assembly: boolean; suppressed: boolean; hidden: boolean; fixed: boolean; transformSI?: number[] };
type MoveChannel = "tx" | "ty" | "tz" | "rx" | "ry" | "rz";
type Direction = MoveChannel;
type MateEntity = { componentId: string; type: string; parametersSI?: number[]; surfaceParametersSI?: number[]; parametersFrame?: "world" | "local"; persistentReference?: string; reportedType?: number; referenceUnavailable?: boolean; surfaceType?: number; bodyIndex?: number; faceId?: number };
type Mate = { id: string; scope: string; name: string; type: string; alignment: string; suppressed: boolean; dimensionSI?: number; entities: MateEntity[] };
type MateFacePick = { componentId: string; bodyIndex: number; faceId: number; kind: CadSurface["kind"]; parametersSI: number[]; radiusMm?: number };
type PartRow = { bodies?: number; mesh?: SourceMesh; bodyMeshes?:SourceMesh[]; nativeBodies?:NativeBody[]; sheet?: Feudal3dSheetSpec; cylinders?: { axisM: number[]; centerM: number[]; rMm: number; lenMm: number }[] };
export type AssemblySnapshot = {
  format: "feudal3d-assembly-2";
  name: string; sourcePath: string; configuration: string; capturedAt: string;
  /** 只读：对应打印件已加工/实物已按此版装配，禁止写回磁盘与改装配（电机仿真、测量仍可用） */
  readOnly?: boolean;
  readOnlyNote?: string;
  components: Component[]; mates: Mate[]; warnings: string[];
  /** 电机：零件绑在一个旋转变量（度）上 */
  motors?: AssemblyMotor[];
  /** 位姿快照：按 componentId 存 transformSI，开启即恢复那批件的位姿 */
  snapshots?: { id: string; name: string; poses: Record<string, number[]> }[];
  /** 外购件清单：不进三维模型，随项目文件保存 */
  purchased?: PurchasedItem[];
  /** 可审计的装配接口重叠规则；未声明的体积相交仍视为干涉 */
  interferenceRules?: { componentA: string; componentB: string; reason: string; source?: string }[];
  parts: Record<string, PartRow>;
};
export type Feudal3dPartHandoff = { name: string; features: Feudal3dLoadSpec[]; nativeBodies?:NativeBody[]; sheet?:Feudal3dSheetSpec; partKey?:string; sourcePath?:string; capturedAt?:string };

function validate(value: unknown): AssemblySnapshot {
  const s = value as AssemblySnapshot;
  if (s?.format !== "feudal3d-assembly-2" || typeof s.parts !== "object" || !Array.isArray(s.components) || !Array.isArray(s.mates)) throw new Error("不是 Feudal3D 项目文件（v2）");
  const ids = new Set(s.components.map(c => c.id));
  if (ids.size !== s.components.length || s.components.some(c => c.parentId && !ids.has(c.parentId))) throw new Error("装配层级不完整或组件编号重复");
  for (const c of s.components) {
    const seen = new Set<string>(); let next: Component | undefined = c;
    while (next) { if (seen.has(next.id)) throw new Error("装配层级存在循环"); seen.add(next.id); next = s.components.find(x => x.id === next!.parentId); }
  }
  return { ...normalizeCoincidentPlaneFrames(s), purchased: normalizePurchased(s.purchased) };
}

const IDENTITY_SI = [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1];

function emptySnapshot(): AssemblySnapshot {
  return { format: "feudal3d-assembly-2", name: "未命名项目", sourcePath: "feudal3d://local", configuration: "默认", capturedAt: new Date().toISOString(), components: [], mates: [], warnings: [], motors: [], purchased: [], parts: {} };
}

function downloadJson(filename: string, data: unknown) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: "application/json" }));
  const a = document.createElement("a"); a.href = url; a.download = filename; a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function uniqueComponentId(name: string, components: Component[]): string {
  const stem = name.replace(/-\d+$/, "") || "零件";
  let n = 1; const ids = new Set(components.map(c => c.id));
  while (ids.has(`${stem}-${n}`)) n++;
  return `${stem}-${n}`;
}

function uniqueOrdinaryPath(name: string, parts: Record<string, PartRow>, configuration = "默认"): string {
  const stem = name.replace(/[\\/:*?"<>|]+/g, "-").trim() || "零件";
  let path = `feudal3d:${stem}`, n = 2;
  while (parts[`${path}|${configuration}`]) path = `feudal3d:${stem}-${n++}`;
  return path;
}

type DistanceMesh = { vertices: number[][]; triangles: [number, number, number][]; edges: [number, number][]; triangleBounds: [number, number, number, number, number, number][]; edgeBounds: [number, number, number, number, number, number][] };

function distanceMeshOf(meshes: THREE.Mesh[]): DistanceMesh {
  const vertices: number[][] = [], triangles: [number, number, number][] = [], edges: [number, number][] = [];
  const vertexIds = new Map<string, number>(), edgeIds = new Set<string>(), point = new THREE.Vector3();
  const getVertex = (mesh: THREE.Mesh, index: number) => {
    point.fromBufferAttribute(mesh.geometry.getAttribute("position"), index).applyMatrix4(mesh.matrixWorld);
    const x = point.x, y = point.y, z = point.z, key = `${Math.round(x * 1000)},${Math.round(y * 1000)},${Math.round(z * 1000)}`;
    let id = vertexIds.get(key);
    if (id == null) { id = vertices.length; vertexIds.set(key, id); vertices.push([x, y, z]); }
    return id;
  };
  for (const mesh of meshes) {
    const position = mesh.geometry.getAttribute("position"), index = mesh.geometry.index;
    const count = index ? index.count : position.count;
    for (let i = 0; i + 2 < count; i += 3) {
      const a = getVertex(mesh, index ? index.getX(i) : i), b = getVertex(mesh, index ? index.getX(i + 1) : i + 1), c = getVertex(mesh, index ? index.getX(i + 2) : i + 2);
      triangles.push([a, b, c]);
      for (const [u, v] of [[a, b], [b, c], [c, a]] as [number, number][]) {
        const lo = Math.min(u, v), hi = Math.max(u, v), key = `${lo}:${hi}`;
        if (!edgeIds.has(key)) { edgeIds.add(key); edges.push([lo, hi]); }
      }
    }
  }
  const bounds = (ids: number[]) => {
    let minX = Infinity, minY = Infinity, minZ = Infinity, maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    for (const id of ids) { const v = vertices[id]; minX = Math.min(minX, v[0]); minY = Math.min(minY, v[1]); minZ = Math.min(minZ, v[2]); maxX = Math.max(maxX, v[0]); maxY = Math.max(maxY, v[1]); maxZ = Math.max(maxZ, v[2]); }
    return [minX, minY, minZ, maxX, maxY, maxZ] as [number, number, number, number, number, number];
  };
  return { vertices, triangles, edges, triangleBounds: triangles.map(t => bounds(t)), edgeBounds: edges.map(e => bounds(e)) };
}

function nearestMeshDistanceMm(a: DistanceMesh, b: DistanceMesh): number {
  let best = Infinity;
  const pointBoxDistanceSq = (p: number[], box: number[]) => {
    const dx = Math.max(box[0] - p[0], 0, p[0] - box[3]), dy = Math.max(box[1] - p[1], 0, p[1] - box[4]), dz = Math.max(box[2] - p[2], 0, p[2] - box[5]);
    return dx * dx + dy * dy + dz * dz;
  };
  const boxDistanceSq = (a: number[], b: number[]) => {
    const dx = Math.max(a[0] - b[3], b[0] - a[3], 0), dy = Math.max(a[1] - b[4], b[1] - a[4], 0), dz = Math.max(a[2] - b[5], b[2] - a[5], 0);
    return dx * dx + dy * dy + dz * dz;
  };
  const pointTriangle = (p: number[], a: number[], b: number[], c: number[]) => {
    const abx = b[0] - a[0], aby = b[1] - a[1], abz = b[2] - a[2], acx = c[0] - a[0], acy = c[1] - a[1], acz = c[2] - a[2];
    const apx = p[0] - a[0], apy = p[1] - a[1], apz = p[2] - a[2];
    const d1 = abx * apx + aby * apy + abz * apz, d2 = acx * apx + acy * apy + acz * apz;
    let qx: number, qy: number, qz: number;
    if (d1 <= 0 && d2 <= 0) { qx = a[0]; qy = a[1]; qz = a[2]; }
    else {
      const bpx = p[0] - b[0], bpy = p[1] - b[1], bpz = p[2] - b[2], d3 = abx * bpx + aby * bpy + abz * bpz, d4 = acx * bpx + acy * bpy + acz * bpz;
      if (d3 >= 0 && d4 <= d3) { qx = b[0]; qy = b[1]; qz = b[2]; }
      else {
        const vc = d1 * d4 - d3 * d2;
        if (vc <= 0 && d1 >= 0 && d3 <= 0) { const v = d1 / (d1 - d3); qx = a[0] + v * abx; qy = a[1] + v * aby; qz = a[2] + v * abz; }
        else {
          const cpx = p[0] - c[0], cpy = p[1] - c[1], cpz = p[2] - c[2], d5 = abx * cpx + aby * cpy + abz * cpz, d6 = acx * cpx + acy * cpy + acz * cpz;
          if (d6 >= 0 && d5 <= d6) { qx = c[0]; qy = c[1]; qz = c[2]; }
          else {
            const vb = d5 * d2 - d1 * d6;
            if (vb <= 0 && d2 >= 0 && d6 <= 0) { const w = d2 / (d2 - d6); qx = a[0] + w * acx; qy = a[1] + w * acy; qz = a[2] + w * acz; }
            else {
              const va = d3 * d6 - d5 * d4;
              if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) { const w = (d4 - d3) / (d4 - d3 + d5 - d6); qx = b[0] + w * (c[0] - b[0]); qy = b[1] + w * (c[1] - b[1]); qz = b[2] + w * (c[2] - b[2]); }
              else { const denom = 1 / (va + vb + vc), v = vb * denom, w = vc * denom; qx = a[0] + abx * v + acx * w; qy = a[1] + aby * v + acy * w; qz = a[2] + abz * v + acz * w; }
            }
          }
        }
      }
    }
    const dx = p[0] - qx, dy = p[1] - qy, dz = p[2] - qz;
    return { d2: dx * dx + dy * dy + dz * dz, x: qx, y: qy, z: qz };
  };
  for (const [points, tris, boxes, reverse] of [[a.vertices, b.triangles, b.triangleBounds, false], [b.vertices, a.triangles, a.triangleBounds, true]] as const) {
    for (const p of points) for (let i = 0; i < tris.length; i++) {
      if (pointBoxDistanceSq(p, boxes[i]) >= best) continue;
      const t = tris[i], q = pointTriangle(p, reverse ? a.vertices[t[0]] : b.vertices[t[0]], reverse ? a.vertices[t[1]] : b.vertices[t[1]], reverse ? a.vertices[t[2]] : b.vertices[t[2]]);
      if (q.d2 < best) best = q.d2;
    }
  }
  const segmentDistanceSq = (p1: number[], q1: number[], p2: number[], q2: number[]) => {
    const d1 = [q1[0] - p1[0], q1[1] - p1[1], q1[2] - p1[2]], d2 = [q2[0] - p2[0], q2[1] - p2[1], q2[2] - p2[2]], r = [p1[0] - p2[0], p1[1] - p2[1], p1[2] - p2[2]];
    const a1 = d1[0] ** 2 + d1[1] ** 2 + d1[2] ** 2, e = d2[0] ** 2 + d2[1] ** 2 + d2[2] ** 2, f = d2[0] * r[0] + d2[1] * r[1] + d2[2] * r[2];
    let s = 0, t = 0;
    if (a1 <= 1e-12 && e <= 1e-12) return r[0] ** 2 + r[1] ** 2 + r[2] ** 2;
    if (a1 <= 1e-12) t = Math.max(0, Math.min(1, f / e));
    else {
      const c = d1[0] * r[0] + d1[1] * r[1] + d1[2] * r[2];
      if (e <= 1e-12) s = Math.max(0, Math.min(1, -c / a1));
      else { const b1 = d1[0] * d2[0] + d1[1] * d2[1] + d1[2] * d2[2], denom = a1 * e - b1 * b1; s = denom ? Math.max(0, Math.min(1, (b1 * f - c * e) / denom)) : 0; t = (b1 * s + f) / e; if (t < 0) { t = 0; s = Math.max(0, Math.min(1, -c / a1)); } else if (t > 1) { t = 1; s = Math.max(0, Math.min(1, (b1 - c) / a1)); } }
    }
    const dx = r[0] + d1[0] * s - d2[0] * t, dy = r[1] + d1[1] * s - d2[1] * t, dz = r[2] + d1[2] * s - d2[2] * t;
    return dx * dx + dy * dy + dz * dz;
  };
  for (let i = 0; i < a.edges.length; i++) for (let j = 0; j < b.edges.length; j++) {
    if (boxDistanceSq(a.edgeBounds[i], b.edgeBounds[j]) >= best) continue;
    const e1 = a.edges[i], e2 = b.edges[j], d2 = segmentDistanceSq(a.vertices[e1[0]], a.vertices[e1[1]], b.vertices[e2[0]], b.vertices[e2[1]]);
    if (d2 < best) best = d2;
  }
  return Math.sqrt(best);
}

function addOrdinaryComponent(s: AssemblySnapshot, name: string, nativeBodies: NativeBody[]): { snapshot: AssemblySnapshot; component: Component } {
  const configuration = "默认";
  const path = uniqueOrdinaryPath(name, s.parts, configuration);
  const id = uniqueComponentId(name, s.components);
  const component: Component = { id, parentId: "", name: id, path, configuration, assembly: false, suppressed: false, hidden: false, fixed: s.components.length === 0, transformSI: IDENTITY_SI.slice() };
  return { snapshot: { ...s, name: s.name || "未命名项目", parts: { ...s.parts, [`${path}|${configuration}`]: { nativeBodies: nativeBodies.map(copyNativeBody) } }, components: [...s.components, component] }, component };
}

/**
 * 把 STEP 解析结果按层级插进装配：中间节点成子装配，带网格的叶子成零件
 * （importedBody 保形网格，含颜色）。occt 网格化时位置已烘成世界坐标（毫米），
 * 所以全部组件都用单位变换，相对位置与源文件一致。
 */
function addStepComponents(s: AssemblySnapshot, result: StepParseResult, fileName: string): { snapshot: AssemblySnapshot; topId: string; partCount: number; meshCount: number } {
  const fileStem = fileName.replace(/\.(step|stp)$/i, "").trim() || "STEP 零件";
  const parts = { ...s.parts };
  const components = s.components.slice();
  let partCount = 0, meshCount = 0, topId = "";
  const pushComponent = (name: string, parentId: string, assembly: boolean, path: string): Component => {
    const id = uniqueComponentId(name, components);
    const component: Component = { id, parentId, name: id, path, configuration: "默认", assembly, suppressed: false, hidden: false, fixed: components.length === 0, transformSI: IDENTITY_SI.slice() };
    components.push(component);
    return component;
  };
  const addPart = (node: StepNodeData, parentId: string, fallback: string): Component | null => {
    const bodies: NativeBody[] = [];
    node.meshIndices.forEach((meshIndex, i) => {
      const mesh = result.meshes[meshIndex];
      if (!mesh || mesh.positions.length < 9 || mesh.indices.length < 3) return;
      meshCount++;
      const body: NativeBody = { type: "importedBody", name: mesh.name || `实体 ${i + 1}`, positions: Array.from(mesh.positions), indices: Array.from(mesh.indices), scale: [1, 1, 1] };
      if (mesh.color) body.color = `#${new THREE.Color(mesh.color[0], mesh.color[1], mesh.color[2]).getHexString()}`;
      bodies.push(body);
    });
    if (!bodies.length) return null;
    partCount++;
    const path = uniqueOrdinaryPath(node.name || fallback, parts);
    parts[`${path}|默认`] = { nativeBodies: bodies };
    return pushComponent(node.name || fallback, parentId, false, path);
  };
  const addAssembly = (name: string, parentId: string): Component => {
    const id = uniqueComponentId(name, components);
    const component: Component = { id, parentId, name: id, path: `feudal3d:assembly:${id}`, configuration: "默认", assembly: true, suppressed: false, hidden: false, fixed: components.length === 0, transformSI: IDENTITY_SI.slice() };
    components.push(component);
    return component;
  };
  const addNode = (node: StepNodeData, parentId: string): void => {
    const hasMeshes = node.meshIndices.length > 0;
    if (!hasMeshes && !node.children.length) return;
    if (hasMeshes && !node.children.length) { addPart(node, parentId, fileStem); return; }
    const assembly = addAssembly(node.name || fileStem, parentId);
    if (hasMeshes) addPart(node, assembly.id, node.name || fileStem);
    for (const child of node.children) addNode(child, assembly.id);
  };
  const root = result.root;
  if (!root.children.length && root.meshIndices.length) {
    // 单实体文件：直接挂一个零件，不再套一层子装配
    topId = addPart(root, "", fileStem)?.id ?? "";
  } else {
    const assembly = addAssembly(root.name || fileStem, "");
    topId = assembly.id;
    if (root.meshIndices.length) addPart(root, assembly.id, fileStem);
    for (const child of root.children) addNode(child, assembly.id);
  }
  if (!partCount) throw new Error("文件里没有可导入的实体网格");
  return { snapshot: { ...s, parts, components }, topId, partCount, meshCount };
}

function addOrdinaryInstance(s: AssemblySnapshot, source: Component): { snapshot: AssemblySnapshot; component: Component } {
  const stem = source.name.replace(/-\d+$/, "") || source.name;
  const id = uniqueComponentId(stem, s.components);
  const transformSI = (source.transformSI ?? IDENTITY_SI).slice();
  transformSI[9] = (Number(transformSI[9]) || 0) + 0.05;
  const component: Component = { ...source, id, name: id, parentId: "", fixed: false, suppressed: false, hidden: false, transformSI };
  return { snapshot: { ...s, components: [...s.components, component] }, component };
}

function buildPartArray(s: AssemblySnapshot, componentIds: string[], axis: "x" | "y" | "z", spacingMm: number, count: number, name: string): { snapshot: AssemblySnapshot; assembly: Component } {
  const selected = s.components.filter(c => componentIds.includes(c.id) && !c.assembly);
  if (!selected.length) throw new Error("请至少选择一个零件");
  const components = s.components.slice();
  const assemblyId = uniqueComponentId(name, components);
  const assembly: Component = { id: assemblyId, parentId: "", name: assemblyId, path: `feudal3d:assembly:${assemblyId}`, configuration: "默认", assembly: true, suppressed: false, hidden: false, fixed: true, transformSI: IDENTITY_SI.slice() };
  components.push(assembly);
  const byId = new Map(s.components.map(c => [c.id, c]));
  const worldOf = (c: Component, seen = new Set<string>()): THREE.Matrix4 => {
    if (seen.has(c.id)) throw new Error("装配层级存在循环");
    const nextSeen = new Set(seen); nextSeen.add(c.id);
    const local = worldMatrix(c.transformSI);
    const parent = c.parentId ? byId.get(c.parentId) : undefined;
    return parent ? worldOf(parent, nextSeen).multiply(local) : local;
  };
  const offsets = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] }[axis];
  const movedIds = new Set(selected.map(c => c.id));
  const nextComponents = components.map(c => movedIds.has(c.id) ? { ...c, parentId: assemblyId, fixed: false, transformSI: matrixToTransformSI(worldOf(c)) } : c);
  for (let instance = 1; instance < count; instance++) {
    for (const source of selected) {
      const world = worldOf(source);
      world.elements[12] += offsets[0] * spacingMm * instance;
      world.elements[13] += offsets[1] * spacingMm * instance;
      world.elements[14] += offsets[2] * spacingMm * instance;
      const id = uniqueComponentId(source.name.replace(/-\d+$/, "") || source.name, nextComponents);
      nextComponents.push({ ...source, id, name: id, parentId: assemblyId, fixed: false, transformSI: matrixToTransformSI(world) });
    }
  }
  const mates = s.mates.map(m => m.entities.length > 0 && m.entities.every(e => movedIds.has(e.componentId)) ? { ...m, scope: assemblyId } : m);
  return { snapshot: { ...s, components: nextComponents, mates }, assembly };
}

function mateTypeLabel(type: string): string {
  return MATE_TYPE_OPTIONS.find(o => o.type === type)?.label
    ?? (type === "feudal3dHINGE" ? "铰链" : type === "feudal3dSLIDER" ? "滑轨" : type === "feudal3dRATIO" ? "速比"
      : type === "feudal3dSLOT" ? "销槽" : type === "feudal3dGENEVA" ? "槽轮" : type === "feudal3dUJOINT" ? "万向节" : type.replace(/^swMate/, ""));
}

const MATE_TYPE_OPTIONS: { label: string; type: string; aliases: string[] }[] = [
  { label: "重合", type: "swMateCOINCIDENT", aliases: ["coinc", "coincident"] },
  { label: "居中", type: "feudal3dCENTER", aliases: ["center", "centering"] },
  { label: "同心", type: "swMateCONCENTRIC", aliases: ["conc", "concentric"] },
  { label: "相切", type: "swMateTANGENT", aliases: ["tang", "tangent"] },
  { label: "平行", type: "swMatePARALLEL", aliases: ["para", "parallel"] },
  { label: "垂直", type: "swMatePERPENDICULAR", aliases: ["perp", "perpendicular"] },
  { label: "距离", type: "swMateDISTANCE", aliases: ["dist", "distance"] },
];

/** 零件归到父装配；装配体就是自己。空编号是项目根。 */
function owningAssemblyId(s: AssemblySnapshot, componentId: string): string {
  if (!componentId) return "";
  const c = s.components.find(x => x.id === componentId);
  if (!c || !c.assembly) return c?.parentId || "";
  return c.id;
}

/** 只取这一层装配自己的配合。子装配内部的配合 scope 是更深处的装配 id，不算进来。 */
export function matesOfAssembly(s: AssemblySnapshot, componentId = ""): Mate[] {
  const assemblyId = owningAssemblyId(s, componentId);
  return s.mates.filter(m => (m.scope || "") === assemblyId);
}

function uniqueMateName(label: string, mates: Mate[]): string {
  const names = new Set(mates.map(m => m.name));
  let n = 1;
  while (names.has(`${label}${n}`)) n++;
  return `${label}${n}`;
}

function mateEntityFromFace(pick: MateFacePick): MateEntity {
  return {
    componentId: pick.componentId,
    type: "face",
    reportedType: 2,
    surfaceType: pick.kind === "plane" ? 4001 : pick.kind === "cylinder" ? 4002 : undefined,
    parametersSI: pick.parametersSI,
    parametersFrame: "world",
    bodyIndex: pick.bodyIndex,
    faceId: pick.faceId,
  };
}

function planeFromParams(p: number[]): { origin: THREE.Vector3; normal: THREE.Vector3 } {
  if (p.length < 6) throw new Error("平面参数不完整");
  const origin = new THREE.Vector3(p[0] * 1000, p[1] * 1000, p[2] * 1000);
  const normal = new THREE.Vector3(p[3], p[4], p[5]);
  if (normal.lengthSq() < 1e-12) throw new Error("平面法向无效");
  return { origin, normal: normal.normalize() };
}

function isStoredPlane(e: MateEntity): boolean {
  const p = e.parametersSI;
  if (!p || p.length < 6) return false;
  if (e.surfaceType != null && e.surfaceType !== 4001) return false;
  // 从 SW 读入的重合配合里，直线/点的 EntityParams 也是 8 个数。ReferenceType 3 才是平面；
  // 把直线方向当成法向后，移动和新建配合都会报「方向无法同时满足」。
  if (e.surfaceType !== 4001 && e.reportedType != null && e.reportedType !== 3) return false;
  return p[3] * p[3] + p[4] * p[4] + p[5] * p[5] > 1e-12;
}

/** 平面参数是世界坐标（米）。零件刚体移动后，面上的点与法向一起变。 */
function transformPlaneParams(p: number[], delta: THREE.Matrix4): number[] {
  const origin = new THREE.Vector3(p[0] * 1000, p[1] * 1000, p[2] * 1000).applyMatrix4(delta);
  const normal = new THREE.Vector3(p[3], p[4], p[5]).transformDirection(delta);
  if (normal.lengthSq() < 1e-16) return p.slice();
  normal.normalize();
  const next = p.slice();
  next[0] = origin.x / 1000;
  next[1] = origin.y / 1000;
  next[2] = origin.z / 1000;
  next[3] = normal.x;
  next[4] = normal.y;
  next[5] = normal.z;
  return next;
}

function planeParamsDiffer(a: number[], b: number[]): boolean {
  if (a.length !== b.length) return true;
  for (let i = 0; i < a.length; i++) if (Math.abs(a[i] - b[i]) > 1e-12) return true;
  return false;
}

const PLANE_FRAME_TOL_MM = 5;

function componentWorldMatrix(s: AssemblySnapshot, id: string): THREE.Matrix4 | null {
  const c = s.components.find(x => x.id === id);
  return c?.transformSI ? worldMatrix(c.transformSI) : null;
}

export type MateFocusPoint = { componentId: string; position: [number, number, number] };

/**
 * 配合在模型里的位置（毫米，装配世界坐标）。
 * 平面、轴线、相切都取参数里的那个点；还在子装配坐标系里的点先变到世界。没有参数时落到零件原点。
 */
export function mateFocusPoints(s: AssemblySnapshot, mate: Mate): MateFocusPoint[] {
  const out: MateFocusPoint[] = [];
  for (const e of mate.entities) {
    const p = mateEntityPointMm(s, mate, e);
    if (!p) continue;
    out.push({ componentId: e.componentId, position: [p.x, p.y, p.z] });
  }
  return out;
}

function mateEntityPointMm(s: AssemblySnapshot, mate: Mate, e: MateEntity): THREE.Vector3 | null {
  const params = e.parametersSI;
  // A missing, component-less type-0 reference can retain a zero-valued parameter point.
  // Without a resolved object, do not treat that unknown point as the assembly origin.
  if (e.referenceUnavailable && !e.componentId && e.reportedType === 0 && params && params.length >= 3 &&
      Math.hypot(params[0], params[1], params[2]) < 1e-9) return null;
  if (params && params.length >= 3 && params.slice(0, 3).every(n => Number.isFinite(n))) {
    const point = new THREE.Vector3(params[0] * 1000, params[1] * 1000, params[2] * 1000);
    if (e.parametersFrame === "local" && e.componentId) {
      const compM = componentWorldMatrix(s, e.componentId);
      if (compM) point.applyMatrix4(compM);
      return point;
    }
    if (e.parametersFrame !== "world" && mate.scope) {
      const scopeM = componentWorldMatrix(s, mate.scope);
      if (scopeM) point.applyMatrix4(scopeM);
    }
    return point;
  }
  if (!e.componentId) return null;
  const comp = s.components.find(c => c.id === e.componentId);
  if (!comp?.transformSI) return null;
  return new THREE.Vector3().setFromMatrixPosition(worldMatrix(comp.transformSI));
}

/**
 * 子装配里的配合平面写在该装配坐标系，点选面是世界坐标。
 * 先把还在子装配系里的平面换成世界系，再和点选面一起求解。
 */
export function normalizeCoincidentPlaneFrames(s: AssemblySnapshot): AssemblySnapshot {
  let changed = false;
  const mates = s.mates.map(m => {
    let entitiesChanged = false;
    const entities = m.entities.map(e => {
      const next = liftMatePlaneEntity(s, m, e);
      if (next !== e) entitiesChanged = true;
      return next;
    });
    if (!entitiesChanged) return m;
    changed = true;
    return { ...m, entities };
  });
  return changed ? { ...s, mates } : s;
}

function liftMatePlaneEntity(s: AssemblySnapshot, mate: Mate, e: MateEntity): MateEntity {
  const p = e.parametersSI;
  if (!p || e.parametersFrame === "world" || !isStoredPlane(e)) return e;
  const scopeM = mate.scope ? componentWorldMatrix(s, mate.scope) : null;
  const surf = e.surfaceParametersSI;
  const compM = e.componentId ? componentWorldMatrix(s, e.componentId) : null;
  if (surf && surf.length >= 6 && compM) {
    const worldP = new THREE.Vector3(surf[3] * 1000, surf[4] * 1000, surf[5] * 1000).applyMatrix4(compM);
    const worldN = new THREE.Vector3(surf[0], surf[1], surf[2]).transformDirection(compM);
    const matches = (params: number[]) => {
      const origin = new THREE.Vector3(params[0] * 1000, params[1] * 1000, params[2] * 1000);
      const normal = new THREE.Vector3(params[3], params[4], params[5]);
      return origin.distanceTo(worldP) <= PLANE_FRAME_TOL_MM && Math.abs(normal.normalize().dot(worldN)) > 0.99;
    };
    if (matches(p)) return { ...e, parametersFrame: "world" };
    if (scopeM) {
      const lifted = transformPlaneParams(p, scopeM);
      if (matches(lifted)) return { ...e, parametersSI: lifted, parametersFrame: "world" };
    }
    return e;
  }
  if (!e.faceId && e.reportedType === 3 && scopeM && mate.scope) {
    return { ...e, parametersSI: transformPlaneParams(p, scopeM), parametersFrame: "world" };
  }
  return { ...e, parametersFrame: "world" };
}

function ancestorsOf(s: AssemblySnapshot, id: string): Component[] {
  const byId = new Map(s.components.map(c => [c.id, c]));
  const chain: Component[] = [];
  const seen = new Set<string>();
  let cur = byId.get(id);
  while (cur) {
    if (seen.has(cur.id)) throw new Error("装配层级存在循环");
    seen.add(cur.id);
    chain.push(cur);
    cur = cur.parentId ? byId.get(cur.parentId) : undefined;
  }
  return chain;
}

/** 移动刚体：选中的本身就是装配体时整组移动这一级（嵌套子装配也只动它，不上溯）；选中零件在子装配内时，移动项目根下的那级子装配；本身已是顶层则移动自身 */
export function assemblyMoveTarget(s: AssemblySnapshot, id: string): string {
  const chain = ancestorsOf(s, id);
  if (!chain.length) throw new Error("组件不存在");
  if (chain[0].assembly) return chain[0].id;
  return chain[chain.length - 1].id;
}

/** 相对另一侧，应作为刚体移动的节点：两边公共祖先之下、靠近根的那一支（子装配则整组移动） */
export function rigidMoveRoot(s: AssemblySnapshot, id: string, otherId: string): string {
  const chain = ancestorsOf(s, id);
  if (!chain.length) throw new Error("配合零件不存在");
  const other = new Set(ancestorsOf(s, otherId).map(c => c.id));
  const unique = chain.filter(c => !other.has(c.id));
  if (!unique.length) throw new Error("不能把零件配合到自己的上级装配");
  return unique[unique.length - 1].id;
}

/** 这次配合之前就贴在浮动侧上的浮动刚体一起带走。固定的、以及这次要贴上去的那一侧，留下。 */
function carriedWith(s: AssemblySnapshot, id: string, exceptMateId?: string, stayRoot?: string): Set<string> {
  const group = new Set<string>([id]);
  for (let grew = true; grew;) {
    grew = false;
    for (const mate of s.mates) {
      if (exceptMateId && mate.id === exceptMateId) continue;
      if (mate.suppressed || mate.type !== "swMateCOINCIDENT") continue;
      const faces = planeMateEntities(mate);
      if (!faces) continue;
      let rootA: string;
      let rootB: string;
      try {
        rootA = rigidMoveRoot(s, faces[0].componentId, faces[1].componentId);
        rootB = rigidMoveRoot(s, faces[1].componentId, faces[0].componentId);
      } catch { continue; }
      if (rootA === rootB) continue;
      const pull = group.has(rootA) ? rootB : group.has(rootB) ? rootA : "";
      if (!pull || group.has(pull) || pull === stayRoot) continue;
      if (ancestorsOf(s, pull).some(c => c.fixed)) continue;
      group.add(pull);
      grew = true;
    }
  }
  return group;
}

export function applyWorldDelta(s: AssemblySnapshot, id: string, delta: THREE.Matrix4, alsoIds?: readonly string[]): AssemblySnapshot {
  s = normalizeCoincidentPlaneFrames(s);
  const descendants = new Set<string>();
  for (const rootId of [id, ...(alsoIds ?? [])]) {
    descendants.add(rootId);
    for (let grew = true; grew;) {
      grew = false;
      for (const c of s.components) if (c.parentId && descendants.has(c.parentId) && !descendants.has(c.id)) { descendants.add(c.id); grew = true; }
    }
  }
  const components = s.components.map(c => {
    if (!descendants.has(c.id)) return c;
    // transformSI 一律存世界位姿（与 SW 读取一致）；显示时再对父件求局部矩阵
    return { ...c, transformSI: matrixToTransformSI(delta.clone().multiply(worldMatrix(c.transformSI))) };
  });
  let mates = s.mates;
  let matesChanged = false;
  const nextMates = s.mates.map(m => {
    let changed = false;
    const entities = m.entities.map(e => {
      if (!e.componentId || !descendants.has(e.componentId) || !isStoredPlane(e)) return e;
      // 子装配内部的平面还在该装配的局部坐标里。整组刚体移动不改变这个局部关系，不能再乘一次世界变换。
      if (m.scope && e.parametersFrame !== "world" && (e.componentId === m.scope || e.componentId.startsWith(m.scope + "/"))) return e;
      const parametersSI = transformPlaneParams(e.parametersSI!, delta);
      if (!planeParamsDiffer(parametersSI, e.parametersSI!)) return e;
      changed = true;
      return { ...e, parametersSI };
    });
    if (!changed) return m;
    matesChanged = true;
    return { ...m, entities };
  });
  if (matesChanged) mates = nextMates;
  return { ...s, components, mates };
}

function coincidentDelta(from: { origin: THREE.Vector3; normal: THREE.Vector3 }, to: { origin: THREE.Vector3; normal: THREE.Vector3 }): THREE.Matrix4 {
  const fromN = from.normal.clone().normalize();
  const toN = to.normal.clone().normalize();
  const targetN = toN.clone().negate();
  const q = new THREE.Quaternion().setFromUnitVectors(fromN, targetN);
  const rot = new THREE.Matrix4()
    .makeTranslation(from.origin.x, from.origin.y, from.origin.z)
    .multiply(new THREE.Matrix4().makeRotationFromQuaternion(q))
    .multiply(new THREE.Matrix4().makeTranslation(-from.origin.x, -from.origin.y, -from.origin.z));
  const n = fromN.clone().applyQuaternion(q).normalize();
  const dist = n.dot(from.origin.clone().sub(to.origin));
  return new THREE.Matrix4().makeTranslation(-n.x * dist, -n.y * dist, -n.z * dist).multiply(rot);
}

/**
 * 固定只钉在所属装配里。要移动的那一级自己标成固定，这一侧才不能动；
 * 它的上级也已固定时，整组同样不能相对更上一级挪动。
 * 子件被固定不把上级子装配钉死：祖先链上更深处的 fixed 不参与这次判定。
 * 上一级本身固定时，子零件全部跟着标成固定是对的，求解看的是要移动的那一级，不会把子件的固定再当成另一条钉。
 */
function rigidRootGrounded(s: AssemblySnapshot, partId: string, otherId: string): boolean {
  const rootId = rigidMoveRoot(s, partId, otherId);
  return ancestorsOf(s, rootId).some(c => c.fixed);
}

function movableOf(s: AssemblySnapshot, aId: string, bId: string): string {
  const aRoot = rigidMoveRoot(s, aId, bId);
  const bRoot = rigidMoveRoot(s, bId, aId);
  if (!s.components.some(c => c.id === aRoot) || !s.components.some(c => c.id === bRoot)) throw new Error("配合零件不存在");
  const aFixed = rigidRootGrounded(s, aId, bId);
  const bFixed = rigidRootGrounded(s, bId, aId);
  if (aFixed && bFixed) throw new Error("两个装配体都已固定，无法移动");
  if (aFixed) return bRoot;
  if (bFixed) return aRoot;
  return bRoot;
}

/** 本应移动的那一级装配已固定时，只移动没固定的另一侧。子装配内部的固定不算。两边都浮动时，先动默认侧，转不动再换另一侧。 */
function candidateMoveRoots(s: AssemblySnapshot, aId: string, bId: string): string[] {
  const preferred = movableOf(s, aId, bId);
  const sides = [
    { id: rigidMoveRoot(s, aId, bId), fixed: rigidRootGrounded(s, aId, bId) },
    { id: rigidMoveRoot(s, bId, aId), fixed: rigidRootGrounded(s, bId, aId) },
  ];
  const out: string[] = [];
  const add = (id: string, fixed: boolean) => {
    if (fixed || out.includes(id)) return;
    out.push(id);
  };
  add(preferred, false);
  for (const side of sides) add(side.id, side.fixed);
  if (!out.length) throw new Error("两个装配体都已固定，无法移动");
  return out;
}

function solveCoincidentFaces(s: AssemblySnapshot, faces: [MateFacePick, MateFacePick], moveId: string): AssemblySnapshot {
  const movingIsFirst = ancestorsOf(s, faces[0].componentId).some(c => c.id === moveId);
  const moving = movingIsFirst ? faces[0] : faces[1];
  const stationary = moving === faces[0] ? faces[1] : faces[0];
  if (moving.kind !== "plane" || stationary.kind !== "plane") throw new Error("重合配合需要两个平面");
  const requested = coincidentDelta(planeFromParams(moving.parametersSI), planeFromParams(stationary.parametersSI));
  // 已经贴在浮动侧上的浮动件跟着走。这次要贴上去的那一侧、以及固定件，留下。
  const stayRoot = rigidMoveRoot(s, stationary.componentId, moving.componentId);
  const carried = [...carriedWith(s, moveId, s.mates.at(-1)?.id, stayRoot)].filter(rootId => rootId !== moveId);
  return applyWorldDelta(s, moveId, lockCoincidentDelta(s, moveId, requested, carried), carried);
}

function centerMateDelta(moving: [MateFacePick, MateFacePick], stationary: [MateFacePick, MateFacePick]): THREE.Matrix4 {
  const movingPlanes = moving.map(f => planeFromParams(f.parametersSI)) as [{ origin: THREE.Vector3; normal: THREE.Vector3 }, { origin: THREE.Vector3; normal: THREE.Vector3 }];
  const stationaryPlanes = stationary.map(f => planeFromParams(f.parametersSI)) as [{ origin: THREE.Vector3; normal: THREE.Vector3 }, { origin: THREE.Vector3; normal: THREE.Vector3 }];
  const isParallel = (a: THREE.Vector3, b: THREE.Vector3) => Math.abs(a.dot(b)) >= 0.98;
  if (!isParallel(movingPlanes[0].normal, movingPlanes[1].normal)) throw new Error("居中配合：同一零件上的两个面必须平行");
  if (!isParallel(stationaryPlanes[0].normal, stationaryPlanes[1].normal)) throw new Error("居中配合：另一零件上的两个面必须平行");
  if (!isParallel(movingPlanes[0].normal, stationaryPlanes[0].normal)) throw new Error("居中配合：两组面必须相互平行");
  const sourceNormal = movingPlanes[0].normal.clone();
  if (sourceNormal.dot(movingPlanes[1].normal) < 0) sourceNormal.negate();
  const targetNormal = stationaryPlanes[0].normal.clone();
  const otherNormal = stationaryPlanes[1].normal.clone();
  if (targetNormal.dot(otherNormal) < 0) otherNormal.negate();
  targetNormal.add(otherNormal);
  targetNormal.normalize();
  if (sourceNormal.dot(targetNormal) < 0) sourceNormal.negate();
  const rotation = new THREE.Quaternion().setFromUnitVectors(sourceNormal, targetNormal);
  const sourceMidpoint = movingPlanes[0].origin.clone().add(movingPlanes[1].origin).multiplyScalar(0.5);
  const stationaryMidpoint = stationaryPlanes[0].origin.clone().add(stationaryPlanes[1].origin).multiplyScalar(0.5);
  const rotateAboutSource = new THREE.Matrix4().makeTranslation(sourceMidpoint.x, sourceMidpoint.y, sourceMidpoint.z)
    .multiply(new THREE.Matrix4().makeRotationFromQuaternion(rotation))
    .multiply(new THREE.Matrix4().makeTranslation(-sourceMidpoint.x, -sourceMidpoint.y, -sourceMidpoint.z));
  const rotatedMidpoint = sourceMidpoint.clone().applyMatrix4(rotateAboutSource);
  const shift = targetNormal.clone().multiplyScalar(targetNormal.dot(stationaryMidpoint.sub(rotatedMidpoint)));
  return new THREE.Matrix4().makeTranslation(shift.x, shift.y, shift.z).multiply(rotateAboutSource);
}

function centerMateGroupRoot(s: AssemblySnapshot, pair: [MateFacePick, MateFacePick]): string | null {
  if (pair[0].componentId === pair[1].componentId) return pair[0].componentId;
  const a = s.components.find(c => c.id === pair[0].componentId);
  const b = s.components.find(c => c.id === pair[1].componentId);
  if (!a || !b || !a.parentId || a.parentId !== b.parentId) return null;
  const parent = s.components.find(c => c.id === a.parentId);
  return parent?.assembly ? parent.id : null;
}

function solveCenterFaces(s: AssemblySnapshot, faces: [MateFacePick, MateFacePick, MateFacePick, MateFacePick], moveId: string): AssemblySnapshot {
  const firstGroupMoves = ancestorsOf(s, faces[0].componentId).some(c => c.id === moveId);
  const moving = (firstGroupMoves ? faces.slice(0, 2) : faces.slice(2, 4)) as [MateFacePick, MateFacePick];
  const stationary = (firstGroupMoves ? faces.slice(2, 4) : faces.slice(0, 2)) as [MateFacePick, MateFacePick];
  const requested = centerMateDelta(moving, stationary);
  const stayRoot = centerMateGroupRoot(s, stationary) ?? rigidMoveRoot(s, stationary[0].componentId, moving[0].componentId);
  const carried = [...carriedWith(s, moveId, s.mates.at(-1)?.id, stayRoot)].filter(rootId => rootId !== moveId);
  return applyWorldDelta(s, moveId, lockCoincidentDelta(s, moveId, requested, carried), carried);
}

/** 新建配合；重合且带两个平面时，把未固定装配体作为整体贴到固定面（对齐法向并沿法向贴合） */
export function addMateBetween(s: AssemblySnapshot, aId: string, bId: string, type: string, dimensionSI?: number, faces?: MateFacePick[]): { snapshot: AssemblySnapshot; mate: Mate; movedId?: string } {
  s = normalizeCoincidentPlaneFrames(s);
  const a = s.components.find(c => c.id === aId);
  const b = s.components.find(c => c.id === bId);
  if (!a || !b) throw new Error("配合零件不存在");
  if (a.id === b.id) throw new Error("不能把零件配合到自己");
  const opt = MATE_TYPE_OPTIONS.find(o => o.type === type) ?? MATE_TYPE_OPTIONS[0];
  if ((a.assembly || b.assembly) && opt.type !== "feudal3dCENTER") throw new Error("请选择零件，不要选子装配");
  const name = uniqueMateName(opt.label, s.mates);
  const scope = a.parentId && a.parentId === b.parentId ? a.parentId : "";
  const mate: Mate = {
    id: `${scope}/@mate/${name}`,
    scope,
    name,
    type: opt.type,
    alignment: opt.type === "swMateCOINCIDENT" && faces ? "swMateAlignANTI_ALIGNED" : "swMateAlignALIGNED",
    suppressed: false,
    ...(dimensionSI != null && Number.isFinite(dimensionSI) ? { dimensionSI } : {}),
    entities: faces
      ? faces.map(mateEntityFromFace)
      : [
          { componentId: a.id, type: "reference" },
          { componentId: b.id, type: "reference" },
        ],
  };
  let snapshot: AssemblySnapshot = { ...s, mates: [...s.mates, mate] };
  let movedId: string | undefined;
  if (opt.type === "swMateCOINCIDENT" && faces?.length === 2) {
    const coincidentFaces = faces as [MateFacePick, MateFacePick];
    const roots = candidateMoveRoots(snapshot, coincidentFaces[0].componentId, coincidentFaces[1].componentId);
    movedId = roots[0];
    // 默认反向（面对面）。要动的一侧已固定就改动另一侧；两边都浮动时，这一侧转不平再换另一侧。
    const alignments = ["swMateAlignANTI_ALIGNED", "swMateAlignALIGNED"] as const;
    let solved: AssemblySnapshot | undefined;
    let directionError: unknown;
    let otherError: unknown;
    const closer = (prev: unknown, next: unknown) => {
      const miss = (e: unknown) => {
        const text = String(e);
        const m = text.match(/偏 ([0-9.]+)°/);
        if (!m) return 180;
        const shown = Number(m[1]);
        return text.includes("翻到反面") ? 180 - shown : shown;
      };
      return prev == null || miss(next) < miss(prev) ? next : prev;
    };
    for (const alignment of alignments) {
      const attempt = { ...s, mates: [...s.mates, { ...mate, alignment }] };
      for (const root of roots) {
        try {
          solved = solveCoincidentFaces(attempt, coincidentFaces, root);
          movedId = root;
          mate.alignment = alignment;
          break;
        } catch (e) {
          if (String(e).includes("方向")) directionError = closer(directionError, e);
          else otherError = e;
        }
      }
      if (solved) break;
    }
    if (!solved) throw otherError ?? directionError;
    snapshot = solved;
  } else if (opt.type === "feudal3dCENTER" && faces?.length === 4) {
    if (faces[0].kind !== "plane" || faces[1].kind !== "plane" || faces[2].kind !== "plane" || faces[3].kind !== "plane") throw new Error("居中配合只能选择平面");
    const firstRoot = centerMateGroupRoot(snapshot, [faces[0], faces[1]]);
    const secondRoot = centerMateGroupRoot(snapshot, [faces[2], faces[3]]);
    if (!firstRoot || !secondRoot || firstRoot === secondRoot) throw new Error("居中配合：每组两个面要属于同一个零件或子装配体，且两组要能分别移动");
    const roots = candidateMoveRoots(snapshot, firstRoot, secondRoot);
    movedId = roots[0];
    let solved: AssemblySnapshot | undefined;
    let lastError: unknown;
    for (const root of roots) {
      try { solved = solveCenterFaces(snapshot, faces as [MateFacePick, MateFacePick, MateFacePick, MateFacePick], root); movedId = root; break; }
      catch (e) { lastError = e; }
    }
    if (!solved) throw lastError ?? new Error("无法求解居中配合");
    snapshot = solved;
  }
  const stored = snapshot.mates.find(m => m.id === mate.id) ?? mate;
  return { snapshot, mate: stored, movedId };
}

function alignmentIsAnti(alignment: string) {
  return alignment.includes("ANTI");
}

function planeMateEntities(mate: Mate): [MateEntity, MateEntity] | null {
  if (mate.type !== "swMateCOINCIDENT") return null;
  const planes = mate.entities.filter(isStoredPlane);
  if (planes.length < 2) return null;
  // 导入时丢了零件的那一侧没有组件，只剩一个悬空参考。它钉不住刚体，不能拦后续配合。
  if (!planes[0].componentId || !planes[1].componentId) return null;
  return [planes[0], planes[1]];
}

function componentMovedBy(s: AssemblySnapshot, moveId: string, componentId: string, alsoIds?: readonly string[]): boolean {
  if (!componentId) return false;
  const chain = ancestorsOf(s, componentId);
  return chain.some(c => c.id === moveId || (alsoIds?.includes(c.id) ?? false));
}

type PlaneLock = {
  normal: THREE.Vector3; origin: THREE.Vector3; movingOrigin: THREE.Vector3;
  movingNormal: THREE.Vector3; targetNormal: THREE.Vector3;
  movingComponentId: string; stayComponentId: string;
  movingFaceId?: number; stayFaceId?: number;
  movingBodyIndex?: number; stayBodyIndex?: number;
  mateName?: string;
};

function coincidentPlaneLocks(s: AssemblySnapshot, moveId: string, alsoIds?: readonly string[]): PlaneLock[] {
  const locks: PlaneLock[] = [];
  for (const mate of s.mates) {
    if (mate.suppressed) continue;
    if (mate.type === "feudal3dCENTER") {
      const planes = mate.entities.filter(isStoredPlane);
      if (planes.length < 4 || !planes[0].componentId || !planes[2].componentId) continue;
      const firstMoves = componentMovedBy(s, moveId, planes[0].componentId, alsoIds);
      const secondMoves = componentMovedBy(s, moveId, planes[2].componentId, alsoIds);
      if (firstMoves === secondMoves) continue;
      const movingFaces = firstMoves ? planes.slice(0, 2) : planes.slice(2, 4);
      const stationaryFaces = firstMoves ? planes.slice(2, 4) : planes.slice(0, 2);
      try {
        const averagePlane = (pair: MateEntity[]) => {
          const a = planeFromParams(pair[0].parametersSI!);
          const b = planeFromParams(pair[1].parametersSI!);
          if (Math.abs(a.normal.dot(b.normal)) < 0.98) return null;
          if (a.normal.dot(b.normal) < 0) b.normal.negate();
          return { origin: a.origin.add(b.origin).multiplyScalar(0.5), normal: a.normal.add(b.normal).normalize() };
        };
        const moving = averagePlane(movingFaces);
        const stationary = averagePlane(stationaryFaces);
        if (!moving || !stationary || Math.abs(moving.normal.dot(stationary.normal)) < 0.98) continue;
        const targetNormal = stationary.normal.clone();
        if (moving.normal.dot(targetNormal) < 0) targetNormal.negate();
        locks.push({
          normal: stationary.normal, origin: stationary.origin, movingOrigin: moving.origin,
          movingNormal: moving.normal, targetNormal,
          movingComponentId: movingFaces[0].componentId, stayComponentId: stationaryFaces[0].componentId,
          movingFaceId: movingFaces[0].faceId, stayFaceId: stationaryFaces[0].faceId,
          movingBodyIndex: movingFaces[0].bodyIndex, stayBodyIndex: stationaryFaces[0].bodyIndex,
          mateName: mate.name,
        });
      } catch { /* 坏掉的居中面参数不参与约束 */ }
      continue;
    }
    if (mate.type !== "swMateCOINCIDENT") continue;
    const faces = planeMateEntities(mate);
    if (!faces) continue;
    const aMoves = componentMovedBy(s, moveId, faces[0].componentId, alsoIds);
    const bMoves = componentMovedBy(s, moveId, faces[1].componentId, alsoIds);
    if (aMoves === bMoves) continue;
    const moving = aMoves ? faces[0] : faces[1];
    const stationary = aMoves ? faces[1] : faces[0];
    try {
      const stay = planeFromParams(stationary.parametersSI!);
      const mov = planeFromParams(moving.parametersSI!);
      const targetNormal = stay.normal.clone();
      // 未指定朝向的导入配合保持当前的同向/反向关系。
      const anti = alignmentIsAnti(mate.alignment) ||
        (!mate.alignment.includes("ALIGNED") && mov.normal.dot(stay.normal) < 0);
      if (anti) targetNormal.negate();
      locks.push({
        normal: stay.normal, origin: stay.origin, movingOrigin: mov.origin, movingNormal: mov.normal, targetNormal,
        movingComponentId: moving.componentId, stayComponentId: stationary.componentId,
        movingFaceId: moving.faceId, stayFaceId: stationary.faceId,
        movingBodyIndex: moving.bodyIndex, stayBodyIndex: stationary.bodyIndex,
        mateName: mate.name,
      });
    } catch { /* 坏掉的平面参数不参与约束 */ }
  }
  return locks;
}

export function coincidentPlaneLockCount(s: AssemblySnapshot, moveId: string): number {
  return coincidentPlaneLocks(s, moveId).length;
}

/** 网格平面法向有零点几度的偏差；超过这个弦长就视为方向真的冲突。 */
const COINCIDENT_DIRECTION_TOL = 0.02;
/** 自建配合的面来自网格，圆角三角可能被并进平面，夹角会差几度。这个范围内仍贴合。 */
const COINCIDENT_FIT_TOL = 0.15;

/** 与参考法向的夹角足够小：绕法向转一圈，偏差摆动仍不超过方向公差。 */
function sameCoincidentDirection(a: THREE.Vector3, b: THREE.Vector3): boolean {
  const perp = Math.sqrt(Math.max(0, 1 - THREE.MathUtils.clamp(a.dot(b), -1, 1) ** 2));
  return perp <= COINCIDENT_DIRECTION_TOL / 2;
}

function sharedNormal(normals: THREE.Vector3[]): THREE.Vector3 | null {
  if (!normals.length) return null;
  const ref = normals[0];
  const acc = new THREE.Vector3();
  for (const n of normals) {
    if (!sameCoincidentDirection(ref, n)) return null;
    acc.addScaledVector(n, n.dot(ref) >= 0 ? 1 : -1);
  }
  if (acc.lengthSq() < 1e-16) return null;
  return acc.normalize();
}

/** 把 fromA→toA，并绕 toA 把 fromB 的垂直分量转到 toB。两边几乎平行时返回 null。 */
function rotationAligning(fromA: THREE.Vector3, fromB: THREE.Vector3, toA: THREE.Vector3, toB: THREE.Vector3): THREE.Quaternion | null {
  const align = new THREE.Quaternion().setFromUnitVectors(fromA, toA);
  const strip = (v: THREE.Vector3, axis: THREE.Vector3) => v.clone().addScaledVector(axis, -axis.dot(v));
  const pb = strip(fromB.clone().applyQuaternion(align), toA);
  const pt = strip(toB, toA);
  if (pb.lengthSq() < 1e-16 || pt.lengthSq() < 1e-16) return null;
  pb.normalize();
  pt.normalize();
  const angle = Math.atan2(pb.clone().cross(pt).dot(toA), THREE.MathUtils.clamp(pb.dot(pt), -1, 1));
  return new THREE.Quaternion().setFromAxisAngle(toA, angle).multiply(align);
}

/** 绕 axis 的扭转分量（swing-twist）。无法向分量时为单位四元数。 */
function twistAbout(q: THREE.Quaternion, axis: THREE.Vector3): THREE.Quaternion {
  const n = axis.clone().normalize();
  const dot = q.x * n.x + q.y * n.y + q.z * n.z;
  const twist = new THREE.Quaternion(n.x * dot, n.y * dot, n.z * dot, q.w);
  if (twist.lengthSq() < 1e-12) return new THREE.Quaternion();
  return twist.normalize();
}

/** 先把 moving→target，再只保留绕贴合面法向的扭转。 */
function alignedTwist(delta: THREE.Matrix4, from: THREE.Vector3, to: THREE.Vector3, axis: THREE.Vector3): THREE.Quaternion {
  const align = new THREE.Quaternion().setFromUnitVectors(from, to);
  const q = new THREE.Quaternion();
  delta.decompose(new THREE.Vector3(), q, new THREE.Vector3());
  return twistAbout(q.multiply(align.clone().invert()), axis).multiply(align);
}

/** 绕同一法向的转动是允许的，只比较相对该轴的倾角。 */
function lockDirectionFits(l: PlaneLock, q: THREE.Quaternion, axis: THREE.Vector3 | null): boolean {
  const actual = l.movingNormal.clone().applyQuaternion(q);
  if (!axis) return actual.distanceTo(l.targetNormal) <= COINCIDENT_FIT_TOL;
  if (axis.dot(actual) * axis.dot(l.targetNormal) <= 0) return false;
  const perp = (v: THREE.Vector3) => Math.sqrt(Math.max(0, 1 - THREE.MathUtils.clamp(axis.dot(v), -1, 1) ** 2));
  return Math.abs(perp(actual) - perp(l.targetNormal)) <= COINCIDENT_FIT_TOL;
}

function coincidentDirectionsFit(locks: PlaneLock[], q: THREE.Quaternion, axis: THREE.Vector3 | null): boolean {
  return locks.every(l => lockDirectionFits(l, q, axis));
}

function componentLabel(s: AssemblySnapshot, id: string): string {
  return s.components.find(c => c.id === id)?.name || id;
}

function vecText(v: THREE.Vector3): string {
  const n = (x: number) => String(Math.round(x * 10) / 10);
  return `${n(v.x)},${n(v.y)},${n(v.z)}`;
}

function faceMark(faceId: number | undefined, bodyIndex: number | undefined): string {
  return faceId == null ? "" : `${bodyIndex != null && bodyIndex !== 0 ? `体${bodyIndex}` : ""}面#${faceId} `;
}

function facePlaneText(name: string, faceId: number | undefined, bodyIndex: number | undefined, origin: THREE.Vector3, normal: THREE.Vector3): string {
  return `${name} ${faceMark(faceId, bodyIndex)}@(${vecText(origin)})mm 法向(${vecText(normal)})`;
}

function angleDeg(a: THREE.Vector3, b: THREE.Vector3): number {
  const d = THREE.MathUtils.clamp(a.dot(b) / Math.max(1e-12, a.length() * b.length()), -1, 1);
  return Math.acos(d) * 180 / Math.PI;
}

function degText(d: number): string {
  return `${Math.round(d * 10) / 10}°`;
}

function lockKey(l: PlaneLock): string {
  return [l.movingComponentId, l.stayComponentId, l.movingFaceId ?? "", l.stayFaceId ?? "", l.mateName ?? ""].join("\0");
}

/** 冲突提示写明面号、坐标、当前夹角、求解后还偏多少，以及已经把姿态定住的其它配合。 */
function coincidentConflictError(
  s: AssemblySnapshot,
  locks: PlaneLock[],
  kind: "方向" | "间距",
  detail?: { q?: THREE.Quaternion | null; rest?: PlaneLock[]; gapsMm?: number[] },
): Error {
  const seen = new Set<string>();
  const pairs: string[] = [];
  locks.forEach((l, index) => {
    const key = lockKey(l);
    if (seen.has(key)) return;
    seen.add(key);
    const moving = facePlaneText(componentLabel(s, l.movingComponentId), l.movingFaceId, l.movingBodyIndex, l.movingOrigin, l.movingNormal);
    const stay = facePlaneText(componentLabel(s, l.stayComponentId), l.stayFaceId, l.stayBodyIndex, l.origin, l.normal);
    const mate = l.mateName ? `配合「${l.mateName}」` : "";
    let why = "";
    if (kind === "方向") {
      const now = angleDeg(l.movingNormal, l.normal);
      const anti = l.targetNormal.dot(l.normal) < 0;
      why = `，当前夹角 ${degText(now)}，要求${anti ? "反向约 180°" : "同向约 0°"}`;
      if (detail?.q) {
        const actual = l.movingNormal.clone().applyQuaternion(detail.q);
        const off = angleDeg(actual, l.targetNormal);
        why += off > 90 ? `，求解后法向翻到反面（偏 ${degText(Math.min(off, 180 - off))}）` : `，求解后仍偏 ${degText(off)}`;
      }
    } else if (detail?.gapsMm && index < detail.gapsMm.length) {
      const gap = detail.gapsMm[index];
      why = `，沿法向还差 ${Math.round(Math.abs(gap) * 100) / 100} mm`;
    }
    pairs.push(`${mate}${moving} 与 ${stay}${why}`);
  });
  const who = pairs.length ? `（${pairs.join("；")}）` : "";
  const restSeen = new Set<string>();
  const held: string[] = [];
  for (const l of detail?.rest ?? []) {
    const key = lockKey(l);
    if (seen.has(key) || restSeen.has(key)) continue;
    restSeen.add(key);
    const mate = l.mateName ? `「${l.mateName}」` : "";
    const moving = `${componentLabel(s, l.movingComponentId)} ${faceMark(l.movingFaceId, l.movingBodyIndex)}法向(${vecText(l.movingNormal)})`;
    const stay = `${componentLabel(s, l.stayComponentId)} ${faceMark(l.stayFaceId, l.stayBodyIndex)}法向(${vecText(l.normal)})`;
    held.push(`${mate}${moving} 与 ${stay}`);
  }
  const heldText = held.length
    ? `。已贴合、把姿态定住的配合：${held.slice(0, 3).join("；")}${held.length > 3 ? ` 等 ${held.length} 条` : ""}`
    : kind === "方向" && !detail?.q ? "。这些面互相不平行，找不到一个旋转能同时贴上" : "";
  return new Error(`重合配合冲突：所选平面${kind}无法同时满足${who}${heldText}`);
}

/** T 最接近 tUser，且 T·n_i = rhs_i。平行法向会丢掉多余行。 */
function closestTranslation(tUser: THREE.Vector3, rows: { n: THREE.Vector3; rhs: number }[]): THREE.Vector3 {
  const k = rows.length;
  if (!k) return tUser.clone();
  const M = rows.map(row => {
    const line = rows.map(other => row.n.dot(other.n));
    line.push(row.rhs - row.n.dot(tUser));
    return line;
  });
  const where = new Array<number>(k).fill(-1);
  let row = 0;
  for (let col = 0; col < k && row < k; col++) {
    let piv = row;
    for (let i = row + 1; i < k; i++) if (Math.abs(M[i][col]) > Math.abs(M[piv][col])) piv = i;
    if (Math.abs(M[piv][col]) < 1e-10) continue;
    const tmp = M[row]; M[row] = M[piv]; M[piv] = tmp;
    where[col] = row;
    const div = M[row][col];
    for (let j = col; j <= k; j++) M[row][j] /= div;
    for (let i = 0; i < k; i++) if (i !== row) {
      const f = M[i][col];
      for (let j = col; j <= k; j++) M[i][j] -= f * M[row][j];
    }
    row++;
  }
  const T = tUser.clone();
  for (let col = 0; col < k; col++) if (where[col] !== -1) T.addScaledVector(rows[col].n, M[where[col]][k]);
  return T;
}

/**
 * 把刚体增量投到重合配合允许的运动上：贴合面不能沿法向分开，也不能翻倾斜；
 * 可以在面上滑动，法向互相平行时还可以绕法向转动。已分开的面会在这次移动里贴回去。
 */
export function lockCoincidentDelta(s: AssemblySnapshot, moveId: string, delta: THREE.Matrix4, alsoIds?: readonly string[]): THREE.Matrix4 {
  s = normalizeCoincidentPlaneFrames(s);
  const locks = coincidentPlaneLocks(s, moveId, alsoIds);
  if (!locks.length) return delta;
  const axis = sharedNormal(locks.map(l => l.normal));
  const p0 = locks[0].movingOrigin.clone();
  const q = new THREE.Quaternion();
  if (axis) {
    // 先修正现有法向，再保留用户绕贴合面法向的旋转。零点几度的网格偏差仍算同一条法向。
    q.copy(alignedTwist(delta, locks[0].movingNormal, locks[0].targetNormal, axis));
  } else {
    // 用夹角最大的一对定旋转，避免先拿两条几乎平行的面把姿态算飞。
    let bestQ: THREE.Quaternion | null = null;
    let bestScore = 0;
    for (let i = 0; i < locks.length; i++) {
      for (let j = i + 1; j < locks.length; j++) {
        const opening = (a: THREE.Vector3, b: THREE.Vector3) => Math.sqrt(Math.max(0, 1 - a.dot(b) ** 2));
        const score = Math.min(
          opening(locks[i].movingNormal, locks[j].movingNormal),
          opening(locks[i].targetNormal, locks[j].targetNormal),
        );
        if (score <= bestScore) continue;
        const qij = rotationAligning(locks[i].movingNormal, locks[j].movingNormal, locks[i].targetNormal, locks[j].targetNormal);
        if (!qij) continue;
        bestScore = score;
        bestQ = qij;
      }
    }
    if (!bestQ || !coincidentDirectionsFit(locks, bestQ, null)) {
      const bad = bestQ ? locks.filter(l => !lockDirectionFits(l, bestQ, null)) : locks;
      const rest = bestQ ? locks.filter(l => lockDirectionFits(l, bestQ, null)) : [];
      throw coincidentConflictError(s, bad.length ? bad : locks, "方向", { q: bestQ, rest });
    }
    q.copy(bestQ);
  }
  if (!coincidentDirectionsFit(locks, q, axis)) {
    const bad = locks.filter(l => !lockDirectionFits(l, q, axis));
    const rest = locks.filter(l => lockDirectionFits(l, q, axis));
    throw coincidentConflictError(s, bad.length ? bad : locks, "方向", { q, rest });
  }
  const rotation = new THREE.Matrix4().makeRotationFromQuaternion(q);
  const tUser = p0.clone().applyMatrix4(delta).sub(p0.clone().applyMatrix4(rotation));
  const rows = locks.map(l => ({ n: l.normal, rhs: l.normal.dot(l.origin.clone().sub(l.movingOrigin.clone().applyMatrix4(rotation))) }));
  const translation = closestTranslation(tUser, rows);
  const gapsMm = rows.map(row => row.n.dot(translation) - row.rhs);
  const badGap = locks.filter((_, i) => Math.abs(gapsMm[i]) > 1e-4);
  if (badGap.length) {
    throw coincidentConflictError(s, badGap, "间距", { gapsMm: gapsMm.filter(g => Math.abs(g) > 1e-4) });
  }
  return rotation.setPosition(translation);
}

/** 绕贴合面内一根轴转 180°。枢轴必须在接触点上，不能用固定面原点，否则零件会沿面被甩到对面。 */
function flipOntoOtherSide(pivot: THREE.Vector3, normal: THREE.Vector3): THREE.Matrix4 {
  const n = normal.clone().normalize();
  const axis = new THREE.Vector3(1, 0, 0).cross(n);
  if (axis.lengthSq() < 1e-10) axis.set(0, 1, 0).cross(n);
  axis.normalize();
  const q = new THREE.Quaternion().setFromAxisAngle(axis, Math.PI);
  return new THREE.Matrix4()
    .makeTranslation(pivot.x, pivot.y, pivot.z)
    .multiply(new THREE.Matrix4().makeRotationFromQuaternion(q))
    .multiply(new THREE.Matrix4().makeTranslation(-pivot.x, -pivot.y, -pivot.z));
}

export function mateCanReverse(mate: Mate) {
  return planeMateEntities(mate) != null;
}

function matePlaneNormalDot(s: AssemblySnapshot, mateId: string): number | null {
  const mate = s.mates.find(m => m.id === mateId);
  const faces = mate ? planeMateEntities(mate) : null;
  if (!faces) return null;
  try {
    return planeFromParams(faces[0].parametersSI!).normal.dot(planeFromParams(faces[1].parametersSI!).normal);
  } catch { return null; }
}

/** 翻转之后法向关系必须和同向 / 反向标记一致，不能被其它配合的修正翻回去。 */
function alignmentMatchesPlanes(s: AssemblySnapshot, mateId: string): boolean {
  const mate = s.mates.find(m => m.id === mateId);
  const dot = mate ? matePlaneNormalDot(s, mateId) : null;
  if (!mate || dot == null) return false;
  return alignmentIsAnti(mate.alignment) ? dot < -0.5 : dot > 0.5;
}

/** 平面配合反向：未固定的一侧绕接触点翻到贴合面另一侧，对齐在同向 / 反向之间切换 */
export function reverseMate(s: AssemblySnapshot, mateId: string): { snapshot: AssemblySnapshot; mate: Mate; movedId: string } {
  s = normalizeCoincidentPlaneFrames(s);
  const mate = s.mates.find(m => m.id === mateId);
  if (!mate) throw new Error("配合不存在");
  const faces = planeMateEntities(mate);
  if (!faces) throw new Error("这条配合没有两个平面，不能反向");
  const moveId = movableOf(s, faces[0].componentId, faces[1].componentId);
  const movingIsFirst = ancestorsOf(s, faces[0].componentId).some(c => c.id === moveId);
  const stationary = movingIsFirst ? faces[1] : faces[0];
  const moving = movingIsFirst ? faces[0] : faces[1];
  const stayPlane = planeFromParams(stationary.parametersSI!);
  const movingPlane = planeFromParams(moving.parametersSI!);
  const pivot = movingPlane.origin.clone().addScaledVector(stayPlane.normal, stayPlane.normal.dot(stayPlane.origin.clone().sub(movingPlane.origin)));
  const next: Mate = { ...mate, alignment: alignmentIsAnti(mate.alignment) ? "swMateAlignALIGNED" : "swMateAlignANTI_ALIGNED" };
  const updated = { ...s, mates: s.mates.map(m => m.id === mate.id ? next : m) };
  // 先直接翻到另一侧。若把翻转交给重合锁，锁会把它当成「禁止的倾斜」丢掉，零件就不动。
  const flipped = applyWorldDelta(updated, moveId, flipOntoOtherSide(pivot, stayPlane.normal));
  let snapshot = flipped;
  try {
    const repair = lockCoincidentDelta(flipped, moveId, new THREE.Matrix4());
    const repaired = applyWorldDelta(flipped, moveId, repair);
    if (alignmentMatchesPlanes(repaired, mate.id)) snapshot = repaired;
  } catch { /* 其它配合修不回去时，仍保留这一侧的翻转 */ }
  if (!alignmentMatchesPlanes(snapshot, mate.id)) throw new Error("反向后两个平面的法向没有翻到另一侧");
  const stored = snapshot.mates.find(m => m.id === next.id) ?? next;
  return { snapshot, mate: stored, movedId: moveId };
}

/** 删除一条配合记录；零件当前位置保持不变（可用还原上一步撤消） */
export function removeMate(s: AssemblySnapshot, mateId: string): { snapshot: AssemblySnapshot; mate: Mate } {
  const mate = s.mates.find(m => m.id === mateId);
  if (!mate) throw new Error("配合不存在");
  return { snapshot: { ...s, mates: s.mates.filter(m => m.id !== mateId) }, mate };
}

/** 删除组件（子装配连整棵子树）与引用它的配合；再无实例引用的零件数据一并清除 */
export function removeComponentTree(s: AssemblySnapshot, id: string): { snapshot: AssemblySnapshot; removedIds: string[]; orphanPartKeys: string[]; removedMates: number } {
  const doomed = new Set<string>([id]);
  for (let grew = true; grew;) {
    grew = false;
    for (const c of s.components) if (c.parentId && doomed.has(c.parentId) && !doomed.has(c.id)) { doomed.add(c.id); grew = true; }
  }
  const gone = (cid: string) => doomed.has(cid) || [...doomed].some(d => cid.startsWith(d + "/"));
  const components = s.components.filter(c => !doomed.has(c.id));
  const mates = s.mates.filter(m => !gone(m.scope) && !m.entities.some(e => gone(e.componentId)));
  const usedKeys = new Set(components.map(docKeyOf));
  const orphanPartKeys = new Set<string>();
  for (const c of s.components) if (doomed.has(c.id) && !c.assembly) { const k = docKeyOf(c); if (!usedKeys.has(k)) orphanPartKeys.add(k); }
  const parts = Object.fromEntries(Object.entries(s.parts).filter(([k]) => !orphanPartKeys.has(k)));
  return { snapshot: { ...s, components, mates, parts }, removedIds: [...doomed], orphanPartKeys: [...orphanPartKeys], removedMates: s.mates.length - mates.length };
}

/** 组件或零件数据是否发生了增删改（位姿、配合、固定等不算）——这类变化必须整体重建场景才能反映出来 */
export function sceneStructureChanged(prev: AssemblySnapshot | null, next: AssemblySnapshot): boolean {
  if (!prev) return true;
  if (prev.components.length !== next.components.length) return true;
  const prevIds = new Set(prev.components.map(c => c.id));
  for (const c of next.components) if (!prevIds.has(c.id)) return true;
  const nextKeys = Object.keys(next.parts);
  if (Object.keys(prev.parts).length !== nextKeys.length) return true;
  for (const k of nextKeys) if (prev.parts[k] !== next.parts[k]) return true;
  return false;
}

function database(): Promise<IDBDatabase> { return new Promise((resolve, reject) => { const r = indexedDB.open("feudal3d-assembly", 1); r.onupgradeneeded = () => r.result.createObjectStore("models"); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); }); }

function isAssemblySnapshot(v: unknown): v is AssemblySnapshot {
  return !!v && typeof v === "object" && (v as AssemblySnapshot).format === "feudal3d-assembly-2";
}

function readAllModels(db: IDBDatabase): Promise<{ key: IDBValidKey; value: unknown }[]> {
  return new Promise((resolve, reject) => {
    const out: { key: IDBValidKey; value: unknown }[] = [];
    const req = db.transaction("models", "readonly").objectStore("models").openCursor();
    req.onsuccess = () => {
      const cursor = req.result;
      if (cursor) { out.push({ key: cursor.key, value: cursor.value }); cursor.continue(); }
      else resolve(out);
    };
    req.onerror = () => reject(req.error);
  });
}

function writeModels(db: IDBDatabase, rows: { key: IDBValidKey; value: unknown }[], deletes: IDBValidKey[] = []): Promise<void> {
  return new Promise((resolve, reject) => {
    const t = db.transaction("models", "readwrite");
    const store = t.objectStore("models");
    for (const row of rows) store.put(row.value, row.key);
    for (const key of deletes) store.delete(key);
    t.oncomplete = () => resolve();
    t.onerror = () => reject(t.error);
  });
}

const REGISTRY_KEEP = 5;

async function pruneRegistries(db: IDBDatabase): Promise<void> {
  const rows = await readAllModels(db);
  const regs = rows.flatMap((row) => {
    if (typeof row.key !== "string" || !row.key.startsWith("registry:")) return [];
    const savedAt = (row.value as { savedAt?: number } | null)?.savedAt;
    return [{ key: row.key, savedAt: typeof savedAt === "number" ? savedAt : 0 }];
  });
  regs.sort((a, b) => b.savedAt - a.savedAt);
  const drop = regs.slice(REGISTRY_KEEP);
  if (!drop.length) return;
  const deletes: IDBValidKey[] = [];
  for (const r of drop) {
    deletes.push(r.key);
    deletes.push(`current:${r.key.slice("registry:".length)}`);
  }
  await writeModels(db, [], deletes);
}

/** 每个窗口一个快照槽。没有本窗口的槽时保持空白，不拿别的窗口正在用的项目。 */
export async function save(s: AssemblySnapshot) {
  const db = await database();
  const id = getInstanceId();
  try {
    await writeModels(db, [
      { key: `current:${id}`, value: s },
      { key: `registry:${id}`, value: { savedAt: Date.now(), name: s.name ?? "" } },
    ]);
    await pruneRegistries(db);
  } finally { db.close(); }
}

async function clearCurrentSnapshot() {
  const db = await database();
  try {
    await writeModels(db, [], [`current:${getInstanceId()}`]);
  } finally { db.close(); }
}

export async function restore(): Promise<AssemblySnapshot | null> {
  const db = await database();
  const id = getInstanceId();
  try {
    const rows = await readAllModels(db);
    const byKey = new Map(rows.map((row) => [String(row.key), row.value]));
    const own = byKey.get(`current:${id}`);
    if (isAssemblySnapshot(own)) return validate(own);
    return null;
  } finally { db.close(); }
}

/** 已记住的 .f3d.json 才是当前项目；浏览器经 chat-proxy 读同一份文件。读不到时才退回 IndexedDB。 */
export async function loadFromRememberedDisk(): Promise<AssemblySnapshot | null> {
  const p = getFeudal3dProjectFilePath();
  if (!p) return null;
  try {
    const text = await readFeudal3dProjectText(p);
    await noteFeudal3dFileStat(p);
    return validate(JSON.parse(text));
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    // 仅在明确找不到文件时清路径；代理暂时连不上不要误清
    if (/HTTP 404|ENOENT|不存在|not found/i.test(msg)) {
      try { setFeudal3dProjectFilePath(""); } catch { /* ignore */ }
    }
    throw new Error(`打不开 ${p}：${msg}`);
  }
}

export async function loadCurrentProject(): Promise<AssemblySnapshot | null> {
  const disk = await loadFromRememberedDisk();
  if (disk) {
    await save(disk);
    return disk;
  }
  return restore();
}

/** transformSI（米，3x4 按列 + 平移）→ mm 三维矩阵 */
function siToMatrix(transformSI: number[] | undefined): THREE.Matrix4 {
  return worldMatrix(transformSI);
}

type FittedPart = {
  nativeBodies?:NativeBody[];
  sheet?:Feudal3dSheetSpec;
  features: ReverseFeature[];
  cuts: ReverseCut[];
  report: ReverseReport | null;
  error?: string;
};

/** 特征树点中的部位。子行带 loop/op/cut/钣金下标，只高亮那一块；不带则高亮整件 */
type FeaturePick = {
  bodyIndex?: number;
  featureIndex?: number;
  loopIndex?: number;
  opIndex?: number;
  cutIndex?: number;
  sheetHistoryIndex?: number;
  sheetMark?: "flange" | "holes";
};
type FeatureFocus = FeaturePick & { componentId: string };

/** 装配树「展」按钮下挂的零件特征摘要（点击行在 3D 里高亮该部位） */
const featureRowStyle = { fontSize: 11, color: "#334155", lineHeight: 1.5, whiteSpace: "normal" } as const;
const featureSubStyle = { fontSize: 10.5, color: "#64748b", lineHeight: 1.5, whiteSpace: "normal", paddingLeft: 10 } as const;
const featureCopyBtnStyle = { width: 16, padding: 0, border: "none", background: "transparent", color: "#2563eb", fontSize: 11, lineHeight: "16px", cursor: "pointer" } as const;

function FeatureCopyButton({ name, size, onCopied }: { name: string; size?: () => [number, number, number] | null; onCopied: (message: string) => void }) {
  const [done, setDone] = useState(false);
  return <button
    type="button"
    aria-label={`复制 ${name} 的名称和包围框`}
    title="复制名称和包围框"
    style={{ ...featureCopyBtnStyle, ...(done ? { color: "#166534" } : {}) }}
    onClick={e => {
      e.stopPropagation();
      const box = size?.() ?? null;
      const payload = box ? `${name}\n包围框 ${formatAabbMm(box)}` : name;
      void copyFeudal3dText(payload).then(ok => {
        onCopied(ok ? `已复制：${name}` : "复制失败");
        if (!ok) return;
        setDone(true);
        window.setTimeout(() => setDone(false), 1200);
      });
    }}
  >{done ? "✓" : "复"}</button>;
}
const featMm = (v: number) => Number(v.toFixed(1)).toString();
const featurePickKeys = ["bodyIndex", "featureIndex", "loopIndex", "opIndex", "cutIndex", "sheetHistoryIndex", "sheetMark"] as const;
const sameFeaturePick = (a: FeaturePick | null, b: FeaturePick) => !!a && featurePickKeys.every(k => a[k] === b[k]);
const isPartialFeaturePick = (p: FeaturePick | null | undefined) =>
  !!p && (p.loopIndex !== undefined || p.opIndex !== undefined || p.cutIndex !== undefined || p.sheetHistoryIndex !== undefined || p.sheetMark !== undefined);

/** 草图轮廓一行字：内嵌判孔，近圆报直径，否则报宽高（与零件特征树同口径） */
function sketchLoopLabel(loops: number[][][], j: number): string {
  const loop = loops[j];
  const hole = loops.filter((other, k) => k !== j && inside(loop[0], other)).length % 2 === 1;
  const xs = loop.map(p => p[0]), ys = loop.map(p => p[1]);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2;
  const radii = loop.map(p => Math.hypot(p[0] - cx, p[1] - cy));
  const r = radii.reduce((a, b) => a + b, 0) / radii.length;
  const circle = loop.length >= 12 && Math.max(...radii) - Math.min(...radii) < Math.max(.004, r * .001);
  const shape = circle ? `圆 Ø${featMm(r * 2)}` : `${featMm(Math.max(...xs) - Math.min(...xs))}×${featMm(Math.max(...ys) - Math.min(...ys))}`;
  return `${hole ? "孔轮廓" : "外轮廓"} ${j + 1}（${shape} mm）`;
}

function operationDimText(op: NativeOperation): string {
  const prim = op.sketchPrim;
  if (prim?.kind === "circle") return `Ø${featMm(prim.r * 2)} mm`;
  if (prim?.kind === "rect") return `${featMm(prim.w)}×${featMm(prim.h)} mm`;
  if (prim?.kind === "tube") return `${featMm(prim.w)}×${featMm(prim.h)} 壁厚 ${featMm(prim.wall)}`;
  if (prim?.kind === "hex") return `R${featMm(prim.r)} mm`;
  if (prim?.kind === "sprocket") return `${prim.teeth} 齿`;
  if (op.diameter > 0) return `Ø${featMm(op.diameter)} mm`;
  if (op.width > 0 || op.height > 0) return `${featMm(op.width)}×${featMm(op.height)} mm`;
  if (op.profile) return `${op.profile.loops.length} 个轮廓`;
  return "";
}

function bodyTypeText(body: NativeBody): string {
  switch (body.type) {
    case "extrusion": return `拉伸 · 深 ${featMm(body.depth)} mm`;
    case "revolve": return `旋转 · ${body.profile.length} 点轮廓 · ${body.segments ?? 96} 段`;
    case "sprocket": return `链轮 · ${body.teeth} 齿 · 深 ${featMm(body.depth)} mm`;
    default: return "保形导入";
  }
}

/** 零件坐标里的轴对齐包围框。展开的特征行用它标出 X Y Z，不把拉伸深度当成厚度。 */
function evaluatedSizeMm(positions: number[] | undefined): [number, number, number] | null {
  if (!positions || positions.length < 3) return null;
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < positions.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      const v = positions[i + k];
      if (v < min[k]) min[k] = v;
      if (v > max[k]) max[k] = v;
    }
  }
  if (!min.every(Number.isFinite)) return null;
  return [max[0] - min[0], max[1] - min[1], max[2] - min[2]];
}

function geometrySizeMm(geometry: THREE.BufferGeometry | null): [number, number, number] | null {
  if (!geometry) return null;
  try { return aabbSizeMm(geometry); }
  finally { geometry.dispose(); }
}

function cylinderExtentMm(axis: number[], diameter: number, depth: number): [number, number, number] | null {
  const a = new THREE.Vector3().fromArray(axis);
  if (a.lengthSq() < 1e-12 || !(diameter > 0) || !(depth > 0)) return null;
  a.normalize();
  const r = diameter / 2;
  const size: [number, number, number] = [0, 0, 0];
  for (let k = 0; k < 3; k++) {
    const along = a.getComponent(k) * depth;
    const radial = r * Math.sqrt(Math.max(0, 1 - a.getComponent(k) ** 2));
    size[k] = Math.abs(along) + radial * 2;
  }
  return size;
}

/** 拟合结果 → 特征树行。点父行高亮整件；点子行只高亮该轮廓、凸台/切除或钣金区域 */
function partFeatureRows(fitted: FittedPart, activePick: FeatureFocus | null, onPick: (pick: FeaturePick) => void, onCopied: (message: string) => void): React.ReactNode {
  if (fitted.error) return <div style={featureRowStyle}>读取失败：{fitted.error}</div>;
  const rows: React.ReactNode[] = [];
  /** 行可点：选中行蓝底，未选中行悬停手型；title 提示再点取消。左边的「复制名称」把名称和包围框放进剪贴板。 */
  const row = (key: string, sub: boolean, pick: FeaturePick, text: React.ReactNode, copyName: string, copySize?: () => [number, number, number] | null) => {
    const on = sameFeaturePick(activePick, pick);
    return <div key={key} style={{ display: "grid", gridTemplateColumns: "16px minmax(0, 1fr)", columnGap: 4 }}>
      <FeatureCopyButton name={copyName} size={copySize} onCopied={onCopied} />
      <div
        title="点击在 3D 里高亮该部位；再点一次取消"
        onClick={e => { e.stopPropagation(); onPick(pick); }}
        style={{ ...(sub ? featureSubStyle : featureRowStyle), minWidth: 0, cursor: "pointer", borderLeft: "2px solid #dbe3ee", padding: sub ? "0 4px 0 14px" : "0 4px 0 6px", ...(on ? { background: "#dbeafe", color: "#1d4ed8", fontWeight: 600 } : {}) }}
      >{text}</div>
    </div>;
  };
  const s = fitted.sheet;
  if (s) {
    rows.push(row("sheet", false, {}, <>钣金 · 厚 {featMm(s.thickness)} mm</>, "钣金"));
    (s.history ?? []).forEach((f, i) => {
      const detail = f.type === "fillet" && f.radius ? `R${featMm(f.radius)}` : f.type === "cut" && f.diameter ? `Ø${featMm(f.diameter)} mm` : f.type === "linearPattern" && f.pattern ? `${f.pattern.count} 个 × ${featMm(f.pattern.spacing)} mm` : "";
      const name = f.name || kindNameText(f.type);
      rows.push(row(`sh${i}`, true, { sheetHistoryIndex: i }, <>└ {name}{detail ? ` · ${detail}` : ""}{f.suppressed ? "（已压缩）" : ""}</>, name));
    });
    if (s.flanges.length) rows.push(row("flange", true, { sheetMark: "flange" }, <>└ 折弯 {s.flanges.length} 处</>, "折弯"));
    if (s.holes?.length) rows.push(row("holes", true, { sheetMark: "holes" }, <>└ 底面孔 {s.holes.length} 个</>, "底面孔"));
  }
  (fitted.nativeBodies ?? []).forEach((body, i) => {
    const size = evaluatedSizeMm(body.evaluated?.positions);
    const bodyName = body.name?.trim() || `实体 ${i + 1}`;
    const bodyOn = sameFeaturePick(activePick, { bodyIndex: i });
    rows.push(row(`b${i}`, false, { bodyIndex: i }, <>
      <span style={{ display: "block" }}>{i + 1}. {bodyName} · {bodyTypeText(body)}</span>
      {bodyOn && size ? <span style={{ display: "block", fontSize: 10.5, fontWeight: 500, lineHeight: 1.35 }}>包围框 {formatAabbMm(size)}</span> : null}
    </>, bodyName, () => size));
    if (body.type === "extrusion") body.loops.forEach((_, j) => {
      const label = sketchLoopLabel(body.loops, j);
      rows.push(row(`b${i}l${j}`, true, { bodyIndex: i, loopIndex: j }, <>└ 草图 · {label}{(body.suppressedLoops ?? []).includes(j) ? "（已填回）" : ""}</>, `草图 · ${label}`, () => geometrySizeMm(loopHighlightGeometry(body, j))));
    });
    (body.operations ?? []).forEach((op, j) => {
      const dim = operationDimText(op);
      const name = op.name || kindName[op.type];
      rows.push(row(`b${i}o${j}`, true, { bodyIndex: i, opIndex: j }, <>└ {j + 1}. {name}{dim ? ` · ${dim}` : ""} · 深 {featMm(op.depth)} mm</>, name, () => geometrySizeMm(operationHighlightGeometry(op))));
    });
  });
  fitted.features.forEach((f, i) => {
    const text = f.type === "box"
      ? `盒特征 ${f.name} · ${featMm(f.max[0] - f.min[0])}×${featMm(f.max[1] - f.min[1])}×${featMm(f.max[2] - f.min[2])} mm`
      : `圆柱 ${f.name} · Ø${featMm(f.dia)} mm · 长 ${featMm(f.depth)} mm`;
    const size = f.type === "box"
      ? () => [f.max[0] - f.min[0], f.max[1] - f.min[1], f.max[2] - f.min[2]] as [number, number, number]
      : () => cylinderExtentMm(f.n, f.dia, f.depth);
    rows.push(row(`f${i}`, false, { featureIndex: i }, text, f.name, size));
  });
  fitted.cuts.forEach((c, i) => rows.push(row(`c${i}`, true, { cutIndex: i }, `└ 孔位 ${c.name} · Ø${featMm(c.dia)} mm`, c.name, () => cylinderExtentMm(c.n, c.dia, c.depth))));
  if (!rows.length) return <div style={featureRowStyle}>无特征数据（零件可能还在重建，稍后再点「展」）</div>;
  return rows;
}

function kindNameText(type: SheetHistoryFeature["type"]): string {
  return type === "baseFlange" ? "基体法兰" : type === "edgeFlange" ? "边线法兰" : type === "cut" ? "切除" : type === "fillet" ? "圆角" : "线性阵列";
}

const bodyMat = new THREE.MeshStandardMaterial({ color: "#b9c6d4", roughness: 0.55, metalness: 0.15, side:THREE.DoubleSide });
const edgeMat = new THREE.LineBasicMaterial({ color: "#39404a" });
const cutMat = new THREE.MeshStandardMaterial({ color: "#e25822", transparent: true, opacity: 0.5, roughness: 0.4 });

function cadMesh(geometry: THREE.BufferGeometry, material: THREE.Material, tint?: string, noEdges = false): THREE.Mesh {
  const mat = tint ? (material as THREE.MeshStandardMaterial).clone() : material;
  if (tint) (mat as THREE.MeshStandardMaterial).color.set("#ffffff");
  const mesh = new THREE.Mesh(prepareCadDisplay(geometry), mat);
  const geo = mesh.geometry;
  if (!geo.getAttribute("color")) {
    const colors = new Float32Array(geo.getAttribute("position").count * 3);
    const c = new THREE.Color(tint ?? "#b9c6d4");
    for (let i = 0; i < colors.length; i += 3) { colors[i] = c.r; colors[i + 1] = c.g; colors[i + 2] = c.b; }
    geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  }
  (mesh.material as THREE.MeshStandardMaterial).vertexColors = true;
  if (!noEdges) {
    const lines = new THREE.LineSegments(new THREE.EdgesGeometry(geo, 24), edgeMat);
    lines.raycast = () => {};
    mesh.add(lines);
  }
  return mesh;
}

/** 圆柱面按参考窗口的光滑分组上色；配合平面仍走共面分组。 */
function paintRefFace(mesh: THREE.Mesh, faceId: number, css: string) {
  const attr = mesh.geometry.getAttribute("color") as THREE.BufferAttribute | undefined;
  if (!attr || mesh.geometry.getIndex()) return;
  const grouped = refFacesOf(mesh.geometry);
  const c = new THREE.Color(css);
  for (let t = 0; t < grouped.triFace.length; t++) {
    if (grouped.triFace[t] !== faceId) continue;
    for (let v = 0; v < 3; v++) attr.setXYZ(t * 3 + v, c.r, c.g, c.b);
  }
  attr.needsUpdate = true;
}

function refFaceOutline(mesh: THREE.Mesh, faceId: number, css: string): THREE.LineSegments | null {
  const face = refFacesOf(mesh.geometry).faces.get(faceId);
  if (!face?.tris.length) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(face.tris.slice(), 3));
  const lines = new THREE.LineSegments(new THREE.EdgesGeometry(geo, 28), new THREE.LineBasicMaterial({ color: css, depthTest: false, transparent: true }));
  geo.dispose();
  lines.userData.isMateFaceOutline = true;
  lines.raycast = () => {};
  lines.renderOrder = 5;
  return lines;
}

function paintMeshFaces(mesh: THREE.Mesh, faces: number[], css: string) {
  const attr = mesh.geometry.getAttribute("color") as THREE.BufferAttribute | undefined;
  const grouped = displayFacesOf(mesh.geometry);
  if (!attr) return;
  const c = new THREE.Color(css);
  for (const faceId of faces) {
    const tris = grouped.faceTris.get(faceId);
    if (!tris) continue;
    for (const t of tris) for (let v = 0; v < 3; v++) {
      const i = t * 3 + v;
      attr.setXYZ(i, c.r, c.g, c.b);
    }
  }
  attr.needsUpdate = true;
}

function clearMateFaceOutlines(mesh: THREE.Mesh) {
  for (const child of [...mesh.children]) {
    if (!child.userData.isMateFaceOutline) continue;
    mesh.remove(child);
    const line = child as THREE.LineSegments;
    line.geometry.dispose();
    (line.material as THREE.Material).dispose();
  }
}

/** 面轮廓不参与深度测试，两个贴在一起的配合面都能看见。 */
function mateFaceOutline(mesh: THREE.Mesh, faceId: number, css: string): THREE.LineSegments | null {
  const grouped = displayFacesOf(mesh.geometry);
  const tris = grouped.faceTris.get(faceId);
  const pos = mesh.geometry.getAttribute("position");
  if (!tris?.length || !pos) return null;
  const positions = new Float32Array(tris.length * 9);
  const v = new THREE.Vector3();
  let n = 0;
  for (const t of tris) for (let k = 0; k < 3; k++) {
    v.fromBufferAttribute(pos, t * 3 + k);
    positions[n++] = v.x; positions[n++] = v.y; positions[n++] = v.z;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  const lines = new THREE.LineSegments(new THREE.EdgesGeometry(geo, 1), new THREE.LineBasicMaterial({ color: css, depthTest: false, transparent: true }));
  geo.dispose();
  lines.userData.isMateFaceOutline = true;
  lines.raycast = () => {};
  lines.renderOrder = 5;
  return lines;
}

function resetMeshColors(mesh: THREE.Mesh) {
  const attr = mesh.geometry.getAttribute("color") as THREE.BufferAttribute | undefined;
  if (!attr) return;
  for (let i = 0; i < attr.count; i++) attr.setXYZ(i, 0.725, 0.776, 0.831);
  attr.needsUpdate = true;
}

function worldFaceParams(mesh: THREE.Mesh, faceId: number, kind: CadSurface["kind"]): number[] {
  const grouped = displayFacesOf(mesh.geometry);
  const tris = grouped.faceTris.get(faceId);
  const pos = mesh.geometry.getAttribute("position");
  if (!tris?.length || !pos) return [];
  mesh.updateWorldMatrix(true, false);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const nAcc = new THREE.Vector3(), pAcc = new THREE.Vector3();
  for (const t of tris) {
    a.fromBufferAttribute(pos, t * 3).applyMatrix4(mesh.matrixWorld);
    b.fromBufferAttribute(pos, t * 3 + 1).applyMatrix4(mesh.matrixWorld);
    c.fromBufferAttribute(pos, t * 3 + 2).applyMatrix4(mesh.matrixWorld);
    nAcc.add(b.clone().sub(a).cross(c.clone().sub(a)));
    pAcc.add(a).add(b).add(c);
  }
  const n = nAcc.normalize();
  const origin = pAcc.multiplyScalar(1 / (tris.length * 3));
  if (kind === "cylinder") {
    const local = grouped.surfaces.get(faceId);
    if (local?.kind === "cylinder") {
      const axis = new THREE.Vector3(...local.axis).transformDirection(mesh.matrixWorld).normalize();
      const center = new THREE.Vector3(...local.origin).applyMatrix4(mesh.matrixWorld);
      return [...center.toArray().map(v => v / 1000), ...axis.toArray()];
    }
  }
  return [...origin.toArray().map(v => v / 1000), ...n.toArray()];
}

function hitMeshOf(obj: THREE.Object3D | undefined): THREE.Mesh | null {
  let o: THREE.Object3D | undefined = obj;
  while (o && !(o as THREE.Mesh).isMesh) o = o.parent ?? undefined;
  return o && (o as THREE.Mesh).isMesh ? o as THREE.Mesh : null;
}

function planeGapMm(a: MateFacePick, b: MateFacePick): number | null {
  if (a.parametersSI.length < 6 || b.parametersSI.length < 6) return null;
  const n1 = new THREE.Vector3(a.parametersSI[3], a.parametersSI[4], a.parametersSI[5]);
  const n2 = new THREE.Vector3(b.parametersSI[3], b.parametersSI[4], b.parametersSI[5]);
  if (n1.lengthSq() < 1e-8 || n2.lengthSq() < 1e-8) return null;
  n1.normalize();
  n2.normalize();
  if (Math.abs(Math.abs(n1.dot(n2)) - 1) > 0.02) return null;
  const p1 = new THREE.Vector3(a.parametersSI[0], a.parametersSI[1], a.parametersSI[2]);
  const p2 = new THREE.Vector3(b.parametersSI[0], b.parametersSI[1], b.parametersSI[2]);
  return Math.abs(p2.clone().sub(p1).dot(n1)) * 1000;
}

type MeasureLine = { componentId: string; bodyIndex: number; key: string; a: [number, number, number]; b: [number, number, number]; slot?: number };
type MeasureItem = { kind: "face"; face: MateFacePick } | { kind: "line"; line: MeasureLine };

function lineKeyOf(a: number[], b: number[]) {
  const p = (v: number[]) => `${Math.round(v[0] * 10)},${Math.round(v[1] * 10)},${Math.round(v[2] * 10)}`;
  const ka = p(a), kb = p(b);
  return ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`;
}

function featureLinesOf(mesh: THREE.Mesh) {
  const child = mesh.children.find(c => (c as THREE.LineSegments).isLineSegments && !c.userData.isMateFaceOutline) as THREE.LineSegments | undefined;
  if (!child) return [] as { a: THREE.Vector3; b: THREE.Vector3 }[];
  const pos = child.geometry.getAttribute("position");
  if (!pos) return [];
  child.updateWorldMatrix(true, false);
  const raw: { a: THREE.Vector3; b: THREE.Vector3 }[] = [];
  const pa = new THREE.Vector3(), pb = new THREE.Vector3();
  for (let i = 0; i + 1 < pos.count; i += 2) {
    pa.fromBufferAttribute(pos, i).applyMatrix4(child.matrixWorld);
    pb.fromBufferAttribute(pos, i + 1).applyMatrix4(child.matrixWorld);
    if (pa.distanceToSquared(pb) < 1e-6) continue;
    raw.push({ a: pa.clone(), b: pb.clone() });
  }
  const used = new Array(raw.length).fill(false);
  const out: { a: THREE.Vector3; b: THREE.Vector3 }[] = [];
  const close = (p: THREE.Vector3, q: THREE.Vector3) => p.distanceToSquared(q) < 0.04;
  for (let i = 0; i < raw.length; i++) {
    if (used[i]) continue;
    used[i] = true;
    let a = raw[i].a.clone(), b = raw[i].b.clone();
    let grew = true;
    while (grew) {
      grew = false;
      const dir = b.clone().sub(a);
      if (dir.lengthSq() < 1e-8) break;
      dir.normalize();
      for (let j = 0; j < raw.length; j++) {
        if (used[j]) continue;
        const sd = raw[j].b.clone().sub(raw[j].a);
        if (sd.lengthSq() < 1e-8) { used[j] = true; continue; }
        sd.normalize();
        if (Math.abs(dir.dot(sd)) < 0.999) continue;
        if (!close(raw[j].a, a) && !close(raw[j].b, a) && !close(raw[j].a, b) && !close(raw[j].b, b)) continue;
        const pts = [a, b, raw[j].a, raw[j].b];
        let min = pts[0], max = pts[0], best = -1;
        for (const p of pts) for (const q of pts) {
          const d = p.distanceToSquared(q);
          if (d > best) { best = d; min = p; max = q; }
        }
        a = min.clone();
        b = max.clone();
        used[j] = true;
        grew = true;
      }
    }
    out.push({ a, b });
  }
  return out;
}

function screenPoint(camera: THREE.Camera, rect: DOMRect, p: THREE.Vector3) {
  const v = p.clone().project(camera);
  if (v.z < -1 || v.z > 1) return null;
  return { x: (v.x * 0.5 + 0.5) * rect.width + rect.left, y: (-v.y * 0.5 + 0.5) * rect.height + rect.top };
}

function screenSegDist(px: number, py: number, ax: number, ay: number, bx: number, by: number) {
  const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
  const t = l2 < 1e-6 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2));
  return Math.hypot(px - (ax + dx * t), py - (ay + dy * t));
}

function nearestFeatureLine(mesh: THREE.Mesh, camera: THREE.Camera, rect: DOMRect, x: number, y: number, slop: number): MeasureLine | null {
  let best: { a: THREE.Vector3; b: THREE.Vector3 } | null = null;
  let bestD = slop;
  for (const seg of featureLinesOf(mesh)) {
    const sa = screenPoint(camera, rect, seg.a), sb = screenPoint(camera, rect, seg.b);
    if (!sa || !sb) continue;
    const d = screenSegDist(x, y, sa.x, sa.y, sb.x, sb.y);
    if (d < bestD) { bestD = d; best = seg; }
  }
  if (!best) return null;
  const a: [number, number, number] = [best.a.x, best.a.y, best.a.z];
  const b: [number, number, number] = [best.b.x, best.b.y, best.b.z];
  return { componentId: String(mesh.userData.componentId || ""), bodyIndex: Number(mesh.userData.bodyIndex ?? 0), key: lineKeyOf(a, b), a, b };
}

function segmentGapMm(a0: number[], a1: number[], b0: number[], b1: number[]) {
  const d1 = [a1[0] - a0[0], a1[1] - a0[1], a1[2] - a0[2]], d2 = [b1[0] - b0[0], b1[1] - b0[1], b1[2] - b0[2]], r = [a0[0] - b0[0], a0[1] - b0[1], a0[2] - b0[2]];
  const aa = d1[0] ** 2 + d1[1] ** 2 + d1[2] ** 2, ee = d2[0] ** 2 + d2[1] ** 2 + d2[2] ** 2, f = d2[0] * r[0] + d2[1] * r[1] + d2[2] * r[2];
  let s = 0, t = 0;
  if (aa <= 1e-12 && ee <= 1e-12) return Math.hypot(r[0], r[1], r[2]);
  if (aa <= 1e-12) t = Math.max(0, Math.min(1, f / ee));
  else {
    const c = d1[0] * r[0] + d1[1] * r[1] + d1[2] * r[2];
    if (ee <= 1e-12) s = Math.max(0, Math.min(1, -c / aa));
    else {
      const bb = d1[0] * d2[0] + d1[1] * d2[1] + d1[2] * d2[2], denom = aa * ee - bb * bb;
      s = denom ? Math.max(0, Math.min(1, (bb * f - c * ee) / denom)) : 0;
      t = (bb * s + f) / ee;
      if (t < 0) { t = 0; s = Math.max(0, Math.min(1, -c / aa)); }
      else if (t > 1) { t = 1; s = Math.max(0, Math.min(1, (bb - c) / aa)); }
    }
  }
  return Math.hypot(r[0] + d1[0] * s - d2[0] * t, r[1] + d1[1] * s - d2[1] * t, r[2] + d1[2] * s - d2[2] * t);
}

function planeLineMm(face: MateFacePick, line: MeasureLine): { mm: number; crossed: boolean } | null {
  if (face.kind !== "plane" || face.parametersSI.length < 6) return null;
  const n = new THREE.Vector3(face.parametersSI[3], face.parametersSI[4], face.parametersSI[5]);
  if (n.lengthSq() < 1e-8) return null;
  n.normalize();
  const o = new THREE.Vector3(face.parametersSI[0] * 1000, face.parametersSI[1] * 1000, face.parametersSI[2] * 1000);
  const a = new THREE.Vector3(...line.a), b = new THREE.Vector3(...line.b);
  const da = a.clone().sub(o).dot(n), db = b.clone().sub(o).dot(n);
  const parallel = Math.abs(b.clone().sub(a).normalize().dot(n)) < 0.02;
  if (parallel) return { mm: Math.abs(da), crossed: false };
  if (da * db <= 0) return { mm: 0, crossed: true };
  return { mm: Math.min(Math.abs(da), Math.abs(db)), crossed: false };
}

/** 点中的三角若属于圆柱面，按参考窗口同一套分组取出整段圆柱（半径为毫米）。 */
function cylinderMeasureFace(mesh: THREE.Mesh, faceIndex: number): MateFacePick | null {
  const componentId = String(mesh.userData.componentId || "");
  if (!componentId) return null;
  const faces = refFacesOf(mesh.geometry);
  if (faceIndex < 0 || faceIndex >= faces.triFace.length) return null;
  const faceId = faces.triFace[faceIndex];
  const face = faces.faces.get(faceId);
  if (!face || face.surface.kind !== "cylinder") return null;
  mesh.updateWorldMatrix(true, false);
  const world = worldRefSurface(mesh, face.surface);
  if (world.kind !== "cylinder" || !(world.radius > 0)) return null;
  return {
    componentId,
    bodyIndex: Number(mesh.userData.bodyIndex ?? 0),
    faceId,
    kind: "cylinder",
    radiusMm: world.radius,
    parametersSI: [...world.origin.toArray().map(v => v / 1000), ...world.axis.toArray()],
  };
}

function faceCylinderMm(face: MateFacePick): { origin: THREE.Vector3; axis: THREE.Vector3; radius: number } | null {
  if (face.kind !== "cylinder" || !(face.radiusMm && face.radiusMm > 0) || face.parametersSI.length < 6) return null;
  const axis = new THREE.Vector3(face.parametersSI[3], face.parametersSI[4], face.parametersSI[5]);
  if (axis.lengthSq() < 1e-8) return null;
  return {
    origin: new THREE.Vector3(face.parametersSI[0] * 1000, face.parametersSI[1] * 1000, face.parametersSI[2] * 1000),
    axis: axis.normalize(),
    radius: face.radiusMm,
  };
}

function facePlaneMm(face: MateFacePick): { origin: THREE.Vector3; normal: THREE.Vector3 } | null {
  if (face.kind !== "plane" || face.parametersSI.length < 6) return null;
  const normal = new THREE.Vector3(face.parametersSI[3], face.parametersSI[4], face.parametersSI[5]);
  if (normal.lengthSq() < 1e-8) return null;
  return { origin: new THREE.Vector3(face.parametersSI[0] * 1000, face.parametersSI[1] * 1000, face.parametersSI[2] * 1000), normal: normal.normalize() };
}

function axisGapMm(a: { origin: THREE.Vector3; axis: THREE.Vector3 }, b: { origin: THREE.Vector3; axis: THREE.Vector3 }) {
  const r = b.origin.clone().sub(a.origin);
  const n = a.axis.clone().cross(b.axis);
  const nn = n.lengthSq();
  if (nn < 1e-8) return a.origin.clone().addScaledVector(a.axis, r.dot(a.axis)).distanceTo(b.origin);
  const t = r.clone().cross(b.axis).dot(n) / nn;
  const s = r.clone().cross(a.axis).dot(n) / nn;
  return a.origin.clone().addScaledVector(a.axis, t).distanceTo(b.origin.clone().addScaledVector(b.axis, s));
}

function measurePairText(first: MeasureItem, second: MeasureItem) {
  if (first.kind === "face" && second.kind === "face") {
    const cylA = faceCylinderMm(first.face);
    const cylB = faceCylinderMm(second.face);
    if (cylA && cylB) return `中心距 ${axisGapMm(cylA, cylB).toFixed(2)} mm`;
    const cyl = cylA ?? cylB;
    const plane = cylA ? facePlaneMm(second.face) : cylB ? facePlaneMm(first.face) : null;
    if (cyl && plane) {
      if (Math.abs(cyl.axis.dot(plane.normal)) >= 0.02) return "轴与面不平行，量不了";
      return `轴面距 ${Math.abs(cyl.origin.clone().sub(plane.origin).dot(plane.normal)).toFixed(2)} mm`;
    }
    if (first.face.kind !== "plane" || second.face.kind !== "plane") return "这类曲面量不了，请点平面或圆柱面";
    const gap = planeGapMm(first.face, second.face);
    return gap == null ? "两个面不平行，量不了垂直距离" : `面距 ${gap.toFixed(2)} mm`;
  }
  if (first.kind === "line" && second.kind === "line") return `线距 ${segmentGapMm(first.line.a, first.line.b, second.line.a, second.line.b).toFixed(2)} mm`;
  const face = first.kind === "face" ? first.face : second.kind === "face" ? second.face : null;
  const line = first.kind === "line" ? first.line : second.kind === "line" ? second.line : null;
  if (!face || !line) return "请点一个平面和一条边线";
  const gap = planeLineMm(face, line);
  if (!gap) return "这个面不是平面，请改点平面或边线";
  return gap.crossed ? "边线穿过平面，距离 0 mm" : `面线距 ${gap.mm.toFixed(2)} mm`;
}

/** 这个零件自己在隐藏集合里，或被某个更近的隐藏祖先带着一起藏了。返回该隐藏项的 id。 */
function hiddenAncestor(id: string, hidden: Set<string>): string | null {
  if (hidden.has(id)) return id;
  let best: string | null = null;
  for (const h of hidden) {
    if (id.startsWith(h + "/") && (!best || h.length > best.length)) best = h;
  }
  return best;
}

/** 这个零件自己或某个上级被设成了透明时，返回真正记在 ghost 集合里的那个 id。 */
function ghostAncestor(id: string, ghost: Set<string>): string | null {
  if (ghost.has(id)) return id;
  let best: string | null = null;
  for (const g of ghost) {
    if (id.startsWith(g + "/") && (!best || g.length > best.length)) best = g;
  }
  return best;
}

/** 沿场景父级找透明来源。子零件的编号不一定带上级前缀，但网格挂在上级节点下面。 */
function ghostCause(obj: THREE.Object3D, ghost: Set<string>): string | null {
  let current: THREE.Object3D | null = obj;
  while (current) {
    const id = current.userData.componentId as string | undefined;
    if (id) {
      const cause = ghostAncestor(id, ghost);
      if (cause) return cause;
    }
    current = current.parent;
  }
  return null;
}

function pickableMesh(obj: THREE.Object3D): obj is THREE.Mesh {
  const mesh = obj as THREE.Mesh;
  if (!mesh.isMesh || mesh.userData.isCut || !mesh.userData.componentId) return false;
  for (let node: THREE.Object3D | null = mesh; node; node = node.parent) {
    if (!node.visible) return false;
  }
  return true;
}

function facePickFromHit(e: { object: THREE.Object3D; faceIndex?: number }): MateFacePick | null {
  const mesh = hitMeshOf(e.object);
  if (!mesh || e.faceIndex == null) return null;
  const componentId = String(mesh.userData.componentId || e.object.userData.componentId || "");
  if (!componentId) return null;
  const grouped = displayFacesOf(mesh.geometry);
  const faceId = grouped.triFace[e.faceIndex];
  if (faceId === undefined) return null;
  const surface = grouped.surfaces.get(faceId);
  const kind = surface?.kind ?? "curved";
  return { componentId, bodyIndex: Number(mesh.userData.bodyIndex ?? 0), faceId, kind, parametersSI: worldFaceParams(mesh, faceId, kind) };
}

const MATE_FACE_COLORS = ["#f59e0b", "#0284c7"];

function meshesOfComponent(root: THREE.Object3D, componentId: string): THREE.Mesh[] {
  const meshes: THREE.Mesh[] = [];
  root.traverse(n => {
    const mesh = n as THREE.Mesh;
    if (!mesh.isMesh || mesh.userData.isCut) return;
    if (mesh.userData.componentId !== componentId) return;
    meshes.push(mesh);
  });
  return meshes;
}

function faceStillOnMesh(mesh: THREE.Mesh, faceId: number): boolean {
  const grouped = displayFacesOf(mesh.geometry);
  return grouped.faceTris.has(faceId);
}

/** 把配合记录上的平面对到当前网格的面。优先用点选时记下的 faceId，否则按世界平面重合匹配。 */
function highlightFacesForMate(root: THREE.Object3D, mate: Mate): MateFacePick[] {
  const picks: MateFacePick[] = [];
  for (const e of mate.entities) {
    if (!e.componentId) continue;
    const meshes = meshesOfComponent(root, e.componentId);
    const byId = e.faceId != null
      ? meshes.find(m => Number(m.userData.bodyIndex ?? 0) === (e.bodyIndex ?? 0) && faceStillOnMesh(m, e.faceId!))
        ?? meshes.find(m => faceStillOnMesh(m, e.faceId!))
      : undefined;
    if (byId && e.faceId != null) {
      const grouped = displayFacesOf(byId.geometry);
      const kind = grouped.surfaces.get(e.faceId)?.kind ?? "plane";
      picks.push({ componentId: e.componentId, bodyIndex: Number(byId.userData.bodyIndex ?? 0), faceId: e.faceId, kind, parametersSI: e.parametersSI ?? [] });
      continue;
    }
    if (!isStoredPlane(e)) continue;
    let plane: { origin: THREE.Vector3; normal: THREE.Vector3 };
    try { plane = planeFromParams(e.parametersSI!); } catch { continue; }
    let best: { mesh: THREE.Mesh; faceId: number; score: number } | null = null;
    for (const mesh of meshes) {
      const grouped = displayFacesOf(mesh.geometry);
      mesh.updateWorldMatrix(true, false);
      for (const [faceId, surface] of grouped.surfaces) {
        if (surface.kind !== "plane") continue;
        const params = worldFaceParams(mesh, faceId, "plane");
        if (params.length < 6) continue;
        let face: { origin: THREE.Vector3; normal: THREE.Vector3 };
        try { face = planeFromParams(params); } catch { continue; }
        if (Math.abs(face.normal.dot(plane.normal)) < 0.98) continue;
        const dist = Math.abs(face.normal.dot(face.origin.clone().sub(plane.origin)));
        if (dist > 1.5) continue;
        const score = dist + face.origin.distanceTo(plane.origin) * 0.01;
        if (!best || score < best.score) best = { mesh, faceId, score };
      }
    }
    if (best) picks.push({ componentId: e.componentId, bodyIndex: Number(best.mesh.userData.bodyIndex ?? 0), faceId: best.faceId, kind: "plane", parametersSI: e.parametersSI! });
  }
  return picks;
}

/** 同一零件的多个实例共用几何；上色前拆出自己的颜色缓冲，避免高亮串到别的实例。 */
function ensureMeshColorOwner(mesh: THREE.Mesh) {
  if (mesh.geometry.userData.colorOwner === mesh.uuid) return;
  const cloned = mesh.geometry.clone();
  cloned.userData = { ...mesh.geometry.userData, colorOwner: mesh.uuid };
  mesh.geometry = cloned;
}

/** feudal3d 特征 → 三维实体（盒 = BoxGeometry，圆柱 = CylinderGeometry；孔 = 半透明红标记） */
type PartBuildTiming = { geometryMs: number; surfaceMs: number };

function buildPartGroup(fitted: FittedPart, timing?: PartBuildTiming): THREE.Group {
  const g = new THREE.Group();
  g.userData.isPartInstance = true;
  if(fitted.sheet){g.add(cadMesh(buildSheetGeometry(sheetSpecToSheetPart(fitted.sheet)).geometry, bodyMat));return g;}
  if(fitted.nativeBodies){
    // 先收集几何。并集棱线不再在主线程同步算（519 个实体要十几秒），
    // 这里先用每个分体自己的棱线把零件画出来；后台 worker 算完再换上并集轮廓。
    const geos:(THREE.BufferGeometry|undefined)[]=[];
    fitted.nativeBodies.forEach((body,bodyIndex)=>{
      try{
        const started = performance.now();
        const geo = bodyGeometry(body);
        if (timing) timing.geometryMs += performance.now() - started;
        geos[bodyIndex]=geo;
      }catch(e){console.warn("零件实体绘制失败",body.name,e);}
    });
    const surfaceStarted = performance.now();
    fitted.nativeBodies.forEach((body,bodyIndex)=>{
      try{
        const geo=geos[bodyIndex];if(!geo)return;
        // body.opacity < 1 时按半透明壳画，看内部机构（泵体/水箱这类）
        const seeThrough=typeof body.opacity === "number" && body.opacity < 1;
        const textured = body.type === "importedBody" && !!body.texture && !!body.uvs?.length;
        const vertexColored = !textured && body.type === "importedBody" && !!body.colors?.length;
        const mat = textured
          ? new THREE.MeshStandardMaterial({ map: feudal3dBodyTexture(body.texture!), roughness: 0.7, metalness: 0.05, side: THREE.DoubleSide })
          : seeThrough
          ? new THREE.MeshStandardMaterial({ color: "#b9c6d4", roughness: 0.55, metalness: 0.15, side: THREE.DoubleSide, transparent: true, opacity: Math.max(0.05, body.opacity!), depthWrite: false })
          : bodyMat;
        const mesh=cadMesh(geo,mat,textured||vertexColored?"#ffffff":body.color,seeThrough);
        mesh.userData.bodyIndex=bodyIndex;g.add(mesh);
      }catch(e){console.warn("零件实体绘制失败",body.name,e);}
    });
    if (timing) timing.surfaceMs += performance.now() - surfaceStarted;
    return g;
  }
  for (const f of fitted.features) {
    let mesh: THREE.Mesh;
    if (f.type === "box") {
      const size = new THREE.Vector3(f.max[0] - f.min[0], f.max[1] - f.min[1], f.max[2] - f.min[2]);
      if (size.x < 0.05 || size.y < 0.05 || size.z < 0.05) continue;
      mesh = cadMesh(new THREE.BoxGeometry(size.x, size.y, size.z), bodyMat);
      mesh.position.set((f.max[0] + f.min[0]) / 2, (f.max[1] + f.min[1]) / 2, (f.max[2] + f.min[2]) / 2);
    } else {
      if (f.depth < 0.05 || f.dia < 0.1) continue;
      mesh = cadMesh(new THREE.CylinderGeometry(f.dia / 2, f.dia / 2, f.depth, 24), bodyMat);
      const n = new THREE.Vector3(f.n[0], f.n[1], f.n[2]).normalize();
      mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), n);
      mesh.position.set(f.o[0] + n.x * f.depth / 2, f.o[1] + n.y * f.depth / 2, f.o[2] + n.z * f.depth / 2);
    }
    mesh.userData.featureIndex = fitted.features.indexOf(f);
    g.add(mesh);
  }
  for (const cut of fitted.cuts) {
    if (cut.depth < 0.05 || cut.dia < 0.1) continue;
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(cut.dia / 2, cut.dia / 2, cut.depth, 20), cutMat);
    const n = new THREE.Vector3(cut.n[0], cut.n[1], cut.n[2]).normalize();
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), n);
    mesh.position.set(cut.o[0] + n.x * cut.depth / 2, cut.o[1] + n.y * cut.depth / 2, cut.o[2] + n.z * cut.depth / 2);
    mesh.userData.isCut = true;
    mesh.userData.cutIndex = fitted.cuts.indexOf(cut);
    g.add(mesh);
  }
  return g;
}

/** 后台并集棱线算完：把该零件各实例的分体棱线换成并集轮廓（共面接缝消失）。 */
function applyOutlineToInstances(nodeOf: Map<string, THREE.Object3D>, snapshot: AssemblySnapshot, key: string, result: AssemblyOutlineResult) {
  if (!result.segments || result.segments.length < 6 || !result.merged.length) return;
  const merged = new Set(result.merged);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(result.segments, 3));
  for (const comp of snapshot.components) {
    if (comp.assembly || comp.suppressed || docKeyOf(comp) !== key) continue;
    const node = nodeOf.get(comp.id);
    if (!node) continue;
    let host: THREE.Mesh | null = null;
    for (const child of node.children) {
      if (!child.userData.isPartInstance) continue;
      child.traverse((object) => {
        const mesh = object as THREE.Mesh;
        if (!mesh.isMesh || !merged.has(Number(mesh.userData.bodyIndex))) return;
        for (const line of [...mesh.children]) {
          if ((line as THREE.LineSegments).isLineSegments && !line.userData.isMateFaceOutline) mesh.remove(line);
        }
        if (!host) host = mesh;
      });
      break;
    }
    if (!host) continue;
    const lines = new THREE.LineSegments(geometry, edgeMat);
    lines.raycast = () => {};
    (host as THREE.Mesh).add(lines);
  }
}

/** 装配视图默认正交投影（与建模页一致）；active 变 false 时还原 R3F 默认透视相机 */
function OrthoCamera({ active }: { active: boolean }) {
  const set = useThree(s => s.set);
  const fallback = useRef<THREE.PerspectiveCamera>(useThree(s => s.camera as THREE.PerspectiveCamera));
  const ortho = useRef<THREE.OrthographicCamera>();
  if (!ortho.current) ortho.current = new THREE.OrthographicCamera(-1, 1, 1, -1, -1e5, 1e5);
  useEffect(() => {
    if (!active) return;
    set({ camera: ortho.current! });
    return () => { set({ camera: fallback.current }); };
  }, [active, set]);
  return null;
}

/** 装配视图影棚渲染：渐变深色背景 + PMREM 环境反射，关掉时还原浅色 CAD 底 */
function AssemblyStudioLook({ on }: { on: boolean }) {
  const gl = useThree(s => s.gl);
  const scene = useThree(s => s.scene);
  useEffect(() => {
    if (!on) return;
    const c = document.createElement("canvas");
    c.width = 16;
    c.height = 256;
    const g = c.getContext("2d")!;
    const grad = g.createLinearGradient(0, 0, 0, 256);
    grad.addColorStop(0, "#232833");
    grad.addColorStop(0.55, "#14171d");
    grad.addColorStop(1, "#0a0c10");
    g.fillStyle = grad;
    g.fillRect(0, 0, 16, 256);
    const bg = new THREE.CanvasTexture(c);
    bg.colorSpace = THREE.SRGBColorSpace;
    const pmrem = new THREE.PMREMGenerator(gl);
    const env = pmrem.fromScene(new RoomEnvironment(), 0.04);
    pmrem.dispose();
    const prev = scene.background;
    scene.background = bg;
    scene.environment = env.texture;
    return () => {
      scene.background = prev;
      scene.environment = null;
      bg.dispose();
      env.dispose();
    };
  }, [on, gl, scene]);
  return null;
}

type MoveGesture = {
  id: string;
  root: THREE.Group;
  node: THREE.Object3D;
  parentWorld: THREE.Matrix4;
  startWorld: THREE.Matrix4;
  startPos: THREE.Vector3;
  startQuat: THREE.Quaternion;
  startScale: THREE.Vector3;
  /** 相对手势开始时世界位姿的刚体增量：currentWorld = delta * startWorld */
  delta: THREE.Matrix4;
  pivot0: THREE.Vector3;
  pointers: Map<number, { x: number; y: number }>;
  translateOnDrag: boolean;
  twistStart: number;
  mode: "pending" | "rotate" | "translate";
  downX: number;
  downY: number;
  lastX: number;
  lastY: number;
  translateBase: THREE.Matrix4;
  panStart: THREE.Vector3 | null;
  plane: THREE.Plane;
  /** 这次拖动里已经提示过「法向被重合挡住」 */
  blockedNotified: boolean;
  /** 上一帧仍满足重合的增量；方向冲突时退回这里，避免零件穿出贴合面 */
  accepted: THREE.Matrix4;
};

const GHOST_OPACITY = 0.28;

function assembly3mfMeshes(root: THREE.Object3D, names: Map<string, string>): Mesh3mf[] {
  root.updateWorldMatrix(true, true);
  const out: Mesh3mf[] = [];
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || mesh.userData.isCut) return;
    let node: THREE.Object3D | null = mesh;
    while (node) {
      if (!node.visible) return;
      node = node.parent;
    }
    const id = String(mesh.userData.componentId || "");
    const base = names.get(id) || id || "零件";
    const body = mesh.userData.bodyIndex;
    const name = typeof body === "number" ? `${base} ${Number(body) + 1}` : base;
    const item = meshFromGeometry(name, mesh.geometry, mesh.matrixWorld, false);
    if (item) out.push(item);
  });
  return out;
}

function componentGhosted(obj: THREE.Object3D, ghost: Set<string>): boolean {
  let current: THREE.Object3D | null = obj;
  while (current) {
    const id = current.userData.componentId as string | undefined;
    if (id && ghost.has(id)) return true;
    current = current.parent;
  }
  return false;
}

/** 实例材质是克隆的，可以单独改透明度；共用的边线材质只在第一次透明时拆出自己的副本。 */
function applyComponentGhost(mesh: THREE.Mesh, on: boolean) {
  const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
  for (const material of materials) {
    if (!("opacity" in material)) continue;
    const data = material.userData;
    if (data.ghostBaseOpacity === undefined) {
      data.ghostBaseOpacity = material.opacity;
      data.ghostBaseTransparent = material.transparent;
      data.ghostBaseDepthWrite = material.depthWrite;
    }
    const opacity = on ? Math.min(GHOST_OPACITY, Number(data.ghostBaseOpacity)) : Number(data.ghostBaseOpacity);
    const transparent = on ? true : Boolean(data.ghostBaseTransparent);
    const depthWrite = on ? false : Boolean(data.ghostBaseDepthWrite);
    if (material.opacity !== opacity || material.transparent !== transparent || material.depthWrite !== depthWrite) {
      material.opacity = opacity;
      material.transparent = transparent;
      material.depthWrite = depthWrite;
      material.needsUpdate = true;
    }
  }
  mesh.renderOrder = on ? 2 : 0;
  for (const child of mesh.children) {
    if (!(child instanceof THREE.LineSegments) || child.userData.isMateFaceOutline) continue;
    let line = child.material as THREE.LineBasicMaterial;
    if (!on && !line.userData.ghostOwned) continue;
    if (!line.userData.ghostOwned) {
      line = line.clone();
      line.userData.ghostOwned = true;
      line.userData.ghostBaseOpacity = line.opacity;
      line.userData.ghostBaseTransparent = line.transparent;
      child.material = line;
    }
    const opacity = on ? 0.55 : Number(line.userData.ghostBaseOpacity ?? 1);
    const transparent = on ? true : Boolean(line.userData.ghostBaseTransparent);
    if (line.opacity !== opacity || line.transparent !== transparent) {
      line.opacity = opacity;
      line.transparent = transparent;
      line.depthWrite = !on;
      line.needsUpdate = true;
    }
  }
}

/** 钣金子特征：只把对应区域/孔壁/圆角的顶点涂成蓝色。 */
function paintSheetFeature(mesh: THREE.Mesh, sheet: Feudal3dSheetSpec, pick: FeaturePick): boolean {
  const region = mesh.geometry.getAttribute("sheetRegion");
  const color = mesh.geometry.getAttribute("color") as THREE.BufferAttribute | undefined;
  if (!region || !color) return false;
  const feature = pick.sheetHistoryIndex != null ? sheet.history?.[pick.sheetHistoryIndex] : undefined;
  if (pick.sheetHistoryIndex != null && !feature) return false;
  const hole = mesh.geometry.getAttribute("sheetHole");
  const rounded = mesh.geometry.getAttribute("sheetRounded");
  const tint = new THREE.Color("#1d4ed8");
  let hit = 0;
  for (let i = 0; i < color.count; i++) {
    const r = region.getX(i);
    const h = hole?.getX(i) ?? -1;
    const rd = rounded?.getX(i) ?? -1;
    const on = feature
      ? matchesSheetFeature(feature, r, h, rd)
      : pick.sheetMark === "flange" ? r > 0
        : pick.sheetMark === "holes" ? h >= 0 && r === 0
          : false;
    if (!on) continue;
    color.setXYZ(i, tint.r, tint.g, tint.b);
    hit++;
  }
  color.needsUpdate = true;
  return hit > 0;
}

function featureOverlayMaterial() {
  return new THREE.MeshBasicMaterial({
    color: "#2563eb",
    transparent: true,
    opacity: 0.72,
    depthTest: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
}

function View({ root, fit, selected, hidden, ghost, isolated, componentNames, facePicks, pickFaces, pickLines, lineMarks, moveMode, moveTargetId, moveLockedIds, canMove, constrainDelta, onMoveCommit, onMoveBlocked, onSelect, onHiddenChange, onGhostChange, onPickFace, focusKey, focusPoints, onCameraOrientation, align, featureFocus, featureSource }: { root: THREE.Group | null; fit: number; selected: string[]; hidden: Set<string>; ghost: Set<string>; isolated:string|null; componentNames: { id: string; name: string }[]; facePicks?: (MateFacePick & { slot?: number })[]; pickFaces?: boolean; pickLines?: boolean; lineMarks?: MeasureLine[]; moveMode?: boolean; moveTargetId?: string; moveLockedIds?: Set<string>; canMove?: (id: string) => boolean; constrainDelta?: (id: string, delta: THREE.Matrix4) => THREE.Matrix4 | null; onMoveCommit?: (id: string, delta: THREE.Matrix4) => Promise<boolean> | boolean | void; onMoveBlocked?: () => void; onSelect: (id: string, additive?: boolean) => void; onHiddenChange?: (id: string, hidden: boolean) => void; onGhostChange?: (id: string, on: boolean) => void; onPickFace?: (face: MateFacePick | null, componentId: string, line?: MeasureLine | null, faceIndex?: number, object?: THREE.Object3D) => void; focusKey?: string; focusPoints?: MateFocusPoint[]; onCameraOrientation?: (q: THREE.Quaternion) => void; align?: AssemblyViewAlign | null; featureFocus?: FeatureFocus | null; featureSource?: FittedPart | null }) {
  const { camera, size, gl, scene } = useThree();
  const orbit = useRef<any>(null);
  const gestureRef = useRef<MoveGesture | null>(null);
  const endGestureRef = useRef<(abandon?: boolean) => void>(() => {});
  const moveModeRef = useRef(!!moveMode);
  moveModeRef.current = !!moveMode;
  const moveTargetRef = useRef(moveTargetId ?? "");
  moveTargetRef.current = moveTargetId ?? "";
  const canMoveRef = useRef(canMove);
  canMoveRef.current = canMove;
  const onMoveCommitRef = useRef(onMoveCommit);
  onMoveCommitRef.current = onMoveCommit;
  const constrainRef = useRef(constrainDelta);
  constrainRef.current = constrainDelta;
  const onMoveBlockedRef = useRef(onMoveBlocked);
  onMoveBlockedRef.current = onMoveBlocked;
  const cameraRef = useRef(camera);
  cameraRef.current = camera;
  const componentNamesRef = useRef(componentNames);
  componentNamesRef.current = componentNames;
  useEffect(() => registerScreenshotRegionPicker(gl.domElement, rect => {
    const bounds = gl.domElement.getBoundingClientRect();
    const left = Math.max(rect.x, bounds.left), top = Math.max(rect.y, bounds.top);
    const right = Math.min(rect.x + rect.width, bounds.right), bottom = Math.min(rect.y + rect.height, bounds.bottom);
    if (right <= left || bottom <= top) return [];
    scene.updateMatrixWorld(true);
    camera.updateMatrixWorld(true);
    const raycaster = new THREE.Raycaster();
    const nameById = new Map(componentNamesRef.current.map(c => [c.id, c.name]));
    const found = new Set<string>();
    const columns = Math.min(7, Math.max(1, Math.ceil((right - left) / 20)));
    const rows = Math.min(5, Math.max(1, Math.ceil((bottom - top) / 20)));
    for (let row = 0; row < rows; row++) for (let col = 0; col < columns; col++) {
      const x = left + (col + 0.5) * (right - left) / columns;
      const y = top + (row + 0.5) * (bottom - top) / rows;
      raycaster.setFromCamera(new THREE.Vector2(((x - bounds.left) / bounds.width) * 2 - 1, -(((y - bounds.top) / bounds.height) * 2 - 1)), camera);
      const hit = raycaster.intersectObjects(scene.children, true).find(item => {
        if (sectionClipsPoint(item.point)) return false;
        const mesh = item.object as THREE.Mesh;
        return mesh.isMesh && !mesh.userData.isCut && nameById.has(String(mesh.userData.componentId ?? ""));
      });
      if (hit) found.add(nameById.get(String(hit.object.userData.componentId))!);
    }
    return [...found];
  }), [camera, gl, scene]);
  const onCameraOrientationRef = useRef(onCameraOrientation);
  onCameraOrientationRef.current = onCameraOrientation;
  useEffect(() => { onCameraOrientationRef.current?.(camera.quaternion.clone()); }, [camera]);
  const rootRef = useRef(root);
  rootRef.current = root;
  // 精确移动由零件面板的全局 XYZ 步进按钮完成；画布手势只控制视角。
  useEffect(() => {
    const el = gl.domElement;
    if (!moveMode) {
      el.style.cursor = "";
      return;
    }
    el.style.cursor = moveTargetRef.current ? "grab" : "default";
    const controls = orbit.current;
    const prevNoRotate = controls ? !!controls.noRotate : false;
    if (controls) controls.noRotate = true;
    const raycaster = new THREE.Raycaster();
    const ndc = new THREE.Vector2();
    const hit = new THREE.Vector3();
    function clientNdc(x: number, y: number) {
      const rect = el.getBoundingClientRect();
      ndc.set(((x - rect.left) / rect.width) * 2 - 1, -((y - rect.top) / rect.height) * 2 + 1);
    }
    function rayPoint(x: number, y: number, plane: THREE.Plane): THREE.Vector3 | null {
      clientNdc(x, y);
      raycaster.setFromCamera(ndc, cameraRef.current);
      return raycaster.ray.intersectPlane(plane, hit) ? hit.clone() : null;
    }
    function centroid(g: MoveGesture): { x: number; y: number } | null {
      if (!g.pointers.size) return null;
      let x = 0, y = 0;
      for (const p of g.pointers.values()) { x += p.x; y += p.y; }
      return { x: x / g.pointers.size, y: y / g.pointers.size };
    }
    function pointerAngle(g: MoveGesture): number {
      const points = [...g.pointers.values()];
      if (points.length < 2) return g.twistStart;
      return Math.atan2(points[1].y - points[0].y, points[1].x - points[0].x);
    }
    function applyPose(g: MoveGesture) {
      const constrain = constrainRef.current;
      if (constrain) {
        const requested = g.delta.clone();
        const locked = constrain(g.id, g.delta);
        if (!locked) {
          g.delta.copy(g.accepted);
        } else {
          if (locked !== g.delta) g.delta.copy(locked);
          g.accepted.copy(g.delta);
          if (!g.blockedNotified && requested.elements.some((v, i) => Math.abs(v - g.delta.elements[i]) > 1e-6)) {
            g.blockedNotified = true;
            onMoveBlockedRef.current?.();
          }
        }
      }
      const local = g.parentWorld.clone().invert().multiply(g.delta.clone().multiply(g.startWorld));
      local.decompose(g.node.position, g.node.quaternion, g.node.scale);
      g.node.updateMatrix();
    }
    function pivotNow(g: MoveGesture) {
      return g.pivot0.clone().applyMatrix4(g.delta);
    }
    function screenBasis() {
      const cam = cameraRef.current;
      const view = cam.getWorldDirection(new THREE.Vector3());
      const right = new THREE.Vector3().crossVectors(view, cam.up);
      if (right.lengthSq() < 1e-8) right.set(1, 0, 0);
      right.normalize();
      const up = new THREE.Vector3().crossVectors(right, view).normalize();
      return { right, up };
    }
    function rotateBy(g: MoveGesture, dx: number, dy: number) {
      if (!dx && !dy) return;
      const pivot = pivotNow(g);
      const { right, up } = screenBasis();
      const span = Math.max(1, Math.min(el.clientWidth, el.clientHeight));
      const q = new THREE.Quaternion().setFromAxisAngle(up, -dx / span * Math.PI).multiply(new THREE.Quaternion().setFromAxisAngle(right, -dy / span * Math.PI));
      const R = new THREE.Matrix4().makeTranslation(pivot.x, pivot.y, pivot.z).multiply(new THREE.Matrix4().makeRotationFromQuaternion(q)).multiply(new THREE.Matrix4().makeTranslation(-pivot.x, -pivot.y, -pivot.z));
      g.delta.premultiply(R);
      applyPose(g);
    }
    function beginTranslate(g: MoveGesture) {
      g.mode = "translate";
      g.translateBase.copy(g.delta);
      g.twistStart = pointerAngle(g);
      const pivot = pivotNow(g);
      g.plane.setFromNormalAndCoplanarPoint(cameraRef.current.getWorldDirection(new THREE.Vector3()), pivot);
      const c = centroid(g);
      g.panStart = (c && rayPoint(c.x, c.y, g.plane)) || pivot.clone();
    }
    function updateTranslate(g: MoveGesture) {
      const c = centroid(g);
      if (!c || !g.panStart) return;
      const p = rayPoint(c.x, c.y, g.plane);
      if (!p) return;
      const d = p.sub(g.panStart);
      const translation = new THREE.Matrix4().makeTranslation(d.x, d.y, d.z);
      if (g.pointers.size >= 2) {
        let angle = pointerAngle(g) - g.twistStart;
        if (angle > Math.PI) angle -= Math.PI * 2;
        if (angle < -Math.PI) angle += Math.PI * 2;
        const viewAxis = cameraRef.current.getWorldDirection(new THREE.Vector3()).normalize();
        const pivot = g.pivot0.clone().applyMatrix4(g.translateBase);
        const rotation = new THREE.Matrix4().makeTranslation(pivot.x, pivot.y, pivot.z)
          .multiply(new THREE.Matrix4().makeRotationAxis(viewAxis, angle))
          .multiply(new THREE.Matrix4().makeTranslation(-pivot.x, -pivot.y, -pivot.z));
        g.delta.copy(translation.multiply(rotation).multiply(g.translateBase));
      } else {
        g.delta.copy(translation.multiply(g.translateBase));
      }
      applyPose(g);
    }
    function wantTranslate(g: MoveGesture) {
      return g.pointers.size >= 2 || g.translateOnDrag;
    }
    function restore(g: MoveGesture) {
      g.node.position.copy(g.startPos);
      g.node.quaternion.copy(g.startQuat);
      g.node.scale.copy(g.startScale);
      g.node.updateMatrix();
    }
    function end(abandon = false) {
      const g = gestureRef.current;
      if (!g) return;
      gestureRef.current = null;
      el.style.cursor = moveModeRef.current ? (moveTargetRef.current ? "grab" : "default") : "";
      if (abandon || rootRef.current !== g.root) return;
      const pos = new THREE.Vector3();
      const quat = new THREE.Quaternion();
      g.delta.decompose(pos, quat, new THREE.Vector3());
      const angle = 2 * Math.acos(Math.min(1, Math.abs(quat.w)));
      if (pos.lengthSq() <= 1e-8 && angle < 1e-5) { restore(g); return; }
      const done = onMoveCommitRef.current ? onMoveCommitRef.current(g.id, g.delta.clone()) : true;
      const expected = new THREE.Vector3();
      const expectedQ = new THREE.Quaternion();
      g.parentWorld.clone().invert().multiply(g.delta.clone().multiply(g.startWorld)).decompose(expected, expectedQ, new THREE.Vector3());
      void Promise.resolve(done).then(ok => {
        if (ok === false && g.node.position.distanceTo(expected) < 1e-4 && Math.abs(g.node.quaternion.dot(expectedQ)) > 1 - 1e-5) restore(g);
      });
    }
    endGestureRef.current = end;
    function armRotate(g: MoveGesture) {
      g.mode = "rotate";
      g.lastX = g.downX;
      g.lastY = g.downY;
    }
    function onDown(e: PointerEvent) {
      if (e.button !== 0) return;
      const existing = gestureRef.current;
      if (existing) {
        existing.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (existing.pointers.size >= 2) beginTranslate(existing);
        return;
      }
      const targetId = moveTargetRef.current;
      if (!targetId || !canMoveRef.current?.(targetId)) return;
      const sceneRoot = rootRef.current;
      const node = sceneRoot?.getObjectByName(targetId);
      if (!sceneRoot || !node?.parent) return;
      node.parent.updateWorldMatrix(true, false);
      node.updateWorldMatrix(true, false);
      const box = new THREE.Box3().setFromObject(node);
      const pivot = box.isEmpty() ? node.getWorldPosition(new THREE.Vector3()) : box.getCenter(new THREE.Vector3());
      const g: MoveGesture = {
        id: targetId,
        root: sceneRoot,
        node,
        parentWorld: node.parent.matrixWorld.clone(),
        startWorld: node.matrixWorld.clone(),
        startPos: node.position.clone(),
        startQuat: node.quaternion.clone(),
        startScale: node.scale.clone(),
        delta: new THREE.Matrix4(),
        pivot0: pivot,
        pointers: new Map([[e.pointerId, { x: e.clientX, y: e.clientY }]]),
        translateOnDrag: e.pointerType !== "mouse" || !e.shiftKey,
        twistStart: 0,
        mode: "pending",
        downX: e.clientX,
        downY: e.clientY,
        lastX: e.clientX,
        lastY: e.clientY,
        translateBase: new THREE.Matrix4(),
        panStart: null,
        plane: new THREE.Plane(),
        blockedNotified: false,
        accepted: new THREE.Matrix4(),
      };
      gestureRef.current = g;
      el.style.cursor = "grabbing";
    }
    function onMove(e: PointerEvent) {
      const g = gestureRef.current;
      if (!g?.pointers.has(e.pointerId)) return;
      g.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (g.mode === "pending") {
        const p = centroid(g);
        if (!p) return;
        if ((p.x - g.downX) ** 2 + (p.y - g.downY) ** 2 < 36) return;
        if (wantTranslate(g)) { beginTranslate(g); updateTranslate(g); return; }
        armRotate(g);
      }
      if (wantTranslate(g)) {
        if (g.mode !== "translate") beginTranslate(g);
        updateTranslate(g);
        return;
      }
      if (g.mode === "translate") {
        g.mode = "rotate";
        const p = centroid(g);
        if (p) { g.lastX = p.x; g.lastY = p.y; }
        return;
      }
      if (g.mode !== "rotate") return;
      const p = centroid(g);
      if (!p) return;
      rotateBy(g, p.x - g.lastX, p.y - g.lastY);
      g.lastX = p.x;
      g.lastY = p.y;
    }
    function onUp(e: PointerEvent) {
      const g = gestureRef.current;
      if (!g?.pointers.has(e.pointerId)) return;
      g.pointers.delete(e.pointerId);
      if (!g.pointers.size) { end(); return; }
      if (g.pointers.size >= 2) beginTranslate(g);
      else if (g.mode === "translate") {
        g.mode = "rotate";
        const p = centroid(g);
        if (p) { g.lastX = p.x; g.lastY = p.y; }
      }
    }
    el.addEventListener("pointerdown", onDown);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    return () => {
      end();
      endGestureRef.current = () => {};
      el.style.cursor = "";
      el.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      if (controls) controls.noRotate = prevNoRotate;
    };
  }, [moveMode, gl]);
  useEffect(() => {
    if (!moveMode) return;
    if (!gestureRef.current) gl.domElement.style.cursor = moveTargetId ? "grab" : "default";
  }, [moveMode, moveTargetId, gl]);
  // 换了移动目标或场景重建：收尾。重建后节点已作废，放弃提交
  useEffect(() => {
    endGestureRef.current(rootRef.current !== (gestureRef.current?.root ?? rootRef.current));
  }, [moveTargetId, root]);
  useEffect(() => {
    window.__feudal3dR3f = { renderOnce: () => gl.render(scene, camera), view: () => ({ camera, controls: orbit.current ?? null, scene, root: rootRef.current }) };
    return () => { if (window.__feudal3dR3f) delete window.__feudal3dR3f; };
  }, [gl, scene, camera]);
  const placed = useRef(false);
  const fitSeen = useRef(fit);
  const isoSeen = useRef(isolated);
  const camSeen = useRef(camera);
  const lookKept = useRef(new THREE.Vector3(-1, 1, -0.7).normalize());
  useEffect(() => {
    if (!root) return;
    root.updateMatrixWorld(true);
    const box = new THREE.Box3();
    root.traverse(o=>{if(o instanceof THREE.Mesh&&(!isolated||o.userData.componentId===isolated||o.userData.componentId?.startsWith(isolated+"/")))box.expandByObject(o);});
    if(box.isEmpty())return;
    const center = box.getCenter(new THREE.Vector3()); const radius = Math.max(box.getSize(new THREE.Vector3()).length() / 2, 0.01);
    const oc = camera as THREE.OrthographicCamera;
    const cam = camera as THREE.PerspectiveCamera;
    const userFit = fitSeen.current !== fit;
    const isoChanged = isoSeen.current !== isolated;
    const camSwapped = camSeen.current !== camera;
    fitSeen.current = fit;
    isoSeen.current = isolated;
    camSeen.current = camera;
    // 只有第一次、点「适应窗口」、隔离或切换投影才重摆相机；零件移动导致的场景重建不改视角
    const place = !placed.current || userFit || isoChanged || camSwapped;
    const look = (placed.current ? lookKept.current : new THREE.Vector3(-1, 1, -0.7)).clone().normalize();
    if (oc.isOrthographicCamera) {
      oc.left = -size.width / 2; oc.right = size.width / 2; oc.top = size.height / 2; oc.bottom = -size.height / 2;
      if (!place) { oc.updateProjectionMatrix(); return; }
      oc.zoom = Math.min(size.width, size.height) / (radius * 2 * 1.12);
      const dist = radius * 4;
      oc.near = -dist * 2; oc.far = dist * 2;
      oc.position.copy(center).addScaledVector(look, -dist);
      // 只在真正摆相机时收回 Z-up，避免拖视角时被场景重建拧回去卡住。上视/下视视线沿 Z，不把 up 收成和视线平行。
      oc.up.copy(assemblyFitUp(look, oc.up));
      oc.lookAt(center); oc.updateProjectionMatrix(); orbit.current?.target.copy(center); orbit.current?.update();
      lookKept.current.copy(oc.getWorldDirection(new THREE.Vector3()));
      placed.current = true;
      return;
    }
    cam.aspect = size.width / size.height;
    if (!place) { cam.updateProjectionMatrix(); return; }
    const half = Math.min(cam.fov * Math.PI / 360, Math.atan(Math.tan(cam.fov * Math.PI / 360) * cam.aspect));
    cam.position.copy(center).addScaledVector(look, -(radius / Math.sin(half) * 1.12));
    cam.near = radius / 10000; cam.far = radius * 1000; cam.up.copy(assemblyFitUp(look, cam.up)); cam.updateProjectionMatrix(); cam.lookAt(center); orbit.current?.target.copy(center); orbit.current?.update();
    lookKept.current.copy(cam.getWorldDirection(new THREE.Vector3()));
    placed.current = true;
  }, [root, camera, size.width, size.height, fit,isolated]);
  const alignSeen = useRef(0);
  const alignAnim = useRef<{
    start: number;
    dur: number;
    fromQuat: THREE.Quaternion;
    toQuat: THREE.Quaternion;
    fromTarget: THREE.Vector3;
    toTarget: THREE.Vector3;
    dist: number;
  } | null>(null);
  useEffect(() => {
    if (!align || align.seq === alignSeen.current) return;
    alignSeen.current = align.seq;
    const fromTarget = orbit.current?.target?.clone() ?? new THREE.Vector3();
    const toTarget = align.target ? new THREE.Vector3(...align.target) : fromTarget.clone();
    const dist = Math.max(camera.position.distanceTo(fromTarget), 1);
    const eye = new THREE.Vector3(...align.eye).normalize();
    const up = new THREE.Vector3(...align.up);
    up.sub(eye.clone().multiplyScalar(up.dot(eye)));
    if (up.lengthSq() < 1e-10) return;
    up.normalize();
    const dummy = new THREE.PerspectiveCamera(); // 相机 lookAt 才和画面朝向一致
    dummy.position.copy(toTarget).addScaledVector(eye, dist);
    dummy.up.copy(up);
    dummy.lookAt(toTarget);
    alignAnim.current = {
      start: performance.now(),
      dur: 280,
      fromQuat: camera.quaternion.clone(),
      toQuat: dummy.quaternion.clone(),
      fromTarget,
      toTarget,
      dist,
    };
  }, [align, camera]);
  // 优先级 -2：比 TrackballControls 的 update（-1）更早，摆好位置后由控件 lookAt 吃掉
  useFrame(() => {
    const anim = alignAnim.current;
    if (!anim) return;
    const k = Math.min(1, (performance.now() - anim.start) / anim.dur);
    const e = k * k * (3 - 2 * k);
    const q = anim.fromQuat.clone().slerp(anim.toQuat, e);
    const eye = new THREE.Vector3(0, 0, 1).applyQuaternion(q).normalize();
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(q).normalize();
    const target = anim.fromTarget.clone().lerp(anim.toTarget, e);
    camera.up.copy(up);
    camera.position.copy(target).addScaledVector(eye, anim.dist);
    if (orbit.current?.target) orbit.current.target.copy(target);
    if (k >= 1) {
      lookKept.current.copy(eye).negate();
      alignAnim.current = null;
    }
  }, -2);
  const focusSeen = useRef("");
  useEffect(() => {
    // 只把注视点平移到配合上，缩放和远近裁剪保持整机那一套，避免稍远的零件被切掉。
    if (!focusKey) { focusSeen.current = ""; return; }
    if (focusSeen.current === focusKey || !focusPoints?.length || !orbit.current) return;
    focusSeen.current = focusKey;
    const center = new THREE.Vector3();
    for (const p of focusPoints) center.add(new THREE.Vector3(p.position[0], p.position[1], p.position[2]));
    center.multiplyScalar(1 / focusPoints.length);
    const delta = center.sub(orbit.current.target);
    camera.position.add(delta);
    orbit.current.target.add(delta);
    orbit.current.update();
  }, [focusKey, focusPoints, camera]);
  useEffect(() => {
    if (!root) return;
    root.traverse(n => {
      if (n.userData.componentId === undefined) return;
      const id = n.userData.componentId as string;
      const inIsolatedBranch = !!isolated && (id === isolated || id.startsWith(isolated + "/"));
      let visible = !isolated || inIsolatedBranch;
      // Isolating a component should reveal it even if it or one of its ancestors
      // was hidden in the full assembly view.
      if (!inIsolatedBranch) {
        for (const h of hidden) if (id === h || id.startsWith(h + "/")) { visible = false; break; }
      }
      const hitSel = (cid: string) => selected.some(s => cid === s || cid.startsWith(s + "/"));
      let active = hitSel(id);
      if (!active) {
        let p: THREE.Object3D | null = n.parent;
        while (p) {
          const pid = p.userData.componentId as string | undefined;
          if (pid && hitSel(pid)) { active = true; break; }
          p = p.parent;
        }
      }
      const mesh = n as THREE.Mesh;
      if ((mesh as any).isMesh) {
        mesh.visible = visible;
        applyComponentGhost(mesh, componentGhosted(n, ghost));
        clearMateFaceOutlines(mesh);
        const mine = (facePicks ?? []).filter(p => p.componentId === id && p.bodyIndex === Number(mesh.userData.bodyIndex ?? 0));
        if (mine.length) {
          ensureMeshColorOwner(mesh);
          resetMeshColors(mesh);
          for (const p of mine) {
            const color = MATE_FACE_COLORS[p.slot ?? (facePicks ?? []).indexOf(p)] ?? MATE_FACE_COLORS[0];
            if (p.kind === "cylinder") {
              paintRefFace(mesh, p.faceId, color);
              const outline = refFaceOutline(mesh, p.faceId, color);
              if (outline) mesh.add(outline);
            } else {
              paintMeshFaces(mesh, [p.faceId], color);
              const outline = mateFaceOutline(mesh, p.faceId, color);
              if (outline) mesh.add(outline);
            }
          }
        } else if (featureFocus && featureFocus.componentId === id && !pickFaces && (featureFocus.sheetHistoryIndex !== undefined || featureFocus.sheetMark) && mesh.geometry.getAttribute("sheetRegion") && featureSource?.sheet) {
          ensureMeshColorOwner(mesh);
          resetMeshColors(mesh);
          paintSheetFeature(mesh, featureSource.sheet, featureFocus);
        } else if (mesh.geometry.userData.colorOwner === mesh.uuid) resetMeshColors(mesh);
        // 父行：整件蓝色发光。子行只涂对应区域或另挂体积，避免整件一起亮，也不跟零件选中的橙色叠在一起
        const partial = !!featureFocus && featureFocus.componentId === id && isPartialFeaturePick(featureFocus);
        const cutHit = !!featureFocus && partial && featureFocus.cutIndex !== undefined && mesh.userData.cutIndex === featureFocus.cutIndex && !pickFaces && !mine.length;
        const ffHit = !!featureFocus && featureFocus.componentId === id && !pickFaces && !mine.length && !partial && (
          featureFocus.bodyIndex !== undefined ? Number(mesh.userData.bodyIndex ?? 0) === featureFocus.bodyIndex
            : featureFocus.featureIndex !== undefined ? mesh.userData.featureIndex === featureFocus.featureIndex
              : true
        );
        const moveLocked = !!moveMode && !mesh.userData.isCut && !!moveLockedIds?.has(id);
        const moveMovable = !!moveMode && !mesh.userData.isCut && !moveLocked;
        for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
          if ("emissive" in material) {
            const glow = active && !mine.length && !pickFaces && !ffHit && !cutHit && !partial;
            (material as THREE.MeshStandardMaterial).emissive.set(ffHit || cutHit ? "#1d4ed8" : glow ? "#bd6400" : moveLocked ? "#475569" : moveMovable ? "#0d9488" : "#000000");
            (material as THREE.MeshStandardMaterial).emissiveIntensity = ffHit || cutHit ? .85 : glow ? .5 : moveLocked ? .45 : moveMovable ? .3 : 0;
          }
        }
      }
    });
  }, [root, selected, hidden, ghost, isolated, facePicks, pickFaces, featureFocus, featureSource, moveMode, moveLockedIds]);
  useEffect(() => {
    if (!root) return;
    const focus = featureFocus;
    const body = focus && focus.bodyIndex != null ? featureSource?.nativeBodies?.[focus.bodyIndex] : undefined;
    let geo: THREE.BufferGeometry | null = null;
    if (focus && (focus.loopIndex != null || focus.opIndex != null)) {
      try { geo = partialFeatureGeometry(body, focus); }
      catch (e) { console.warn("部位高亮几何失败", e); }
    }
    const overlays: THREE.Mesh[] = [];
    if (geo && focus && focus.bodyIndex != null) {
      root.traverse(n => {
        const mesh = n as THREE.Mesh;
        if (!mesh.isMesh || mesh.userData.isCut || mesh.userData.isFeatureFocus) return;
        if (mesh.userData.componentId !== focus.componentId) return;
        if (Number(mesh.userData.bodyIndex ?? -1) !== focus.bodyIndex) return;
        const overlay = new THREE.Mesh(geo!, featureOverlayMaterial());
        overlay.userData.isFeatureFocus = true;
        overlay.raycast = () => {};
        overlay.renderOrder = 3;
        const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geo!, 25), new THREE.LineBasicMaterial({ color: "#1e3a8a", transparent: true, depthTest: true, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }));
        edges.raycast = () => {};
        edges.userData.isFeatureFocus = true;
        overlay.add(edges);
        mesh.add(overlay);
        overlays.push(overlay);
      });
    }
    return () => {
      for (const overlay of overlays) {
        overlay.parent?.remove(overlay);
        overlay.traverse(obj => {
          const item = obj as THREE.Mesh;
          if (obj !== overlay) item.geometry?.dispose();
          const mat = item.material;
          if (mat && !Array.isArray(mat)) mat.dispose();
        });
      }
      geo?.dispose();
    };
  }, [root, featureFocus, featureSource]);
  const markers = useMemo(() => {
    if (!focusPoints?.length) return null;
    const group = new THREE.Group();
    group.name = "mate-focus";
    focusPoints.forEach((p, i) => {
      const color = MATE_FACE_COLORS[i] ?? "#94a3b8";
      const marker = new THREE.Mesh(
        new THREE.SphereGeometry(8, 16, 12),
        new THREE.MeshBasicMaterial({ color, depthTest: true, transparent: true, opacity: 0.95 }),
      );
      marker.position.set(p.position[0], p.position[1], p.position[2]);
      marker.renderOrder = 2;
      marker.raycast = () => {};
      group.add(marker);
    });
    return group;
  }, [focusPoints]);
  useEffect(() => () => {
    markers?.traverse(n => {
      const mesh = n as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
    });
  }, [markers]);
  const [suppressRotate, setSuppressRotate] = useState(false);
  /** Ctrl/⌘ 按住期间彻底关轨迹球旋转：即便按下事件先被它拿到，也不会边转边平移 */
  const [navHeld, setNavHeld] = useState(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Control" || e.key === "Meta") setNavHeld(e.type === "keydown"); };
    const onBlur = () => setNavHeld(false);
    window.addEventListener("keydown", onKey);
    window.addEventListener("keyup", onKey);
    window.addEventListener("blur", onBlur);
    return () => { window.removeEventListener("keydown", onKey); window.removeEventListener("keyup", onKey); window.removeEventListener("blur", onBlur); };
  }, []);
  const pickLinesRef = useRef(!!pickLines);
  pickLinesRef.current = !!pickLines;
  const pickFacesRef = useRef(!!pickFaces);
  pickFacesRef.current = !!pickFaces;
  const onPickFaceRef = useRef(onPickFace);
  onPickFaceRef.current = onPickFace;
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;
  const hiddenRef = useRef(hidden);
  hiddenRef.current = hidden;
  const onHiddenChangeRef = useRef(onHiddenChange);
  onHiddenChangeRef.current = onHiddenChange;
  const ghostRef = useRef(ghost);
  ghostRef.current = ghost;
  const onGhostChangeRef = useRef(onGhostChange);
  onGhostChangeRef.current = onGhostChange;
  useEffect(() => {
    const el = gl.domElement;
    const raycaster = new THREE.Raycaster();
    const ndc = new THREE.Vector2();
    let pointer: { x: number; y: number } | null = null;
    let capsDown = false;
    const onMove = (e: PointerEvent) => { pointer = { x: e.clientX, y: e.clientY }; };
    const onLeave = () => { pointer = null; };
    const onCaps = (e: KeyboardEvent) => {
      if (e.code === "CapsLock") capsDown = e.type === "keydown";
    };
    const onBlur = () => { capsDown = false; };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Tab" || e.ctrlKey || e.metaKey || e.altKey || e.repeat || moveModeRef.current) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)) return;
      if (!pointer) return;
      const rect = el.getBoundingClientRect();
      if (!rect.width || !rect.height || pointer.x < rect.left || pointer.x > rect.right || pointer.y < rect.top || pointer.y > rect.bottom) return;
      const top = document.elementFromPoint(pointer.x, pointer.y);
      if (!top || (top !== el && !el.contains(top))) return;
      e.preventDefault();
      const model = rootRef.current;
      if (!model) return;
      ndc.set(((pointer.x - rect.left) / rect.width) * 2 - 1, -((pointer.y - rect.top) / rect.height) * 2 + 1);
      raycaster.setFromCamera(ndc, camera);
      const makeGhost = !e.shiftKey && capsDown;
      for (const hit of raycaster.intersectObject(model, true)) {
        // 交点落在剖面剖除侧时视为未击中（裁剪只是视觉隐藏，几何仍在射线里）
        if (sectionClipsPoint(hit.point)) continue;
        const mesh = hit.object as THREE.Mesh;
        if (!mesh.isMesh || mesh.userData.isCut || !mesh.userData.componentId) continue;
        let blocked = false;
        for (let node: THREE.Object3D | null = mesh.parent; node; node = node.parent) {
          if (!node.visible) { blocked = true; break; }
        }
        if (blocked) continue;
        const id = String(mesh.userData.componentId);
        const cause = hiddenAncestor(id, hiddenRef.current);
        const ghostId = ghostCause(mesh, ghostRef.current);
        if (e.shiftKey) {
          // 最前面是透明零件时先还原成实体；否则仍按原处把隐藏零件显示回来
          if (ghostId && mesh.visible && !cause) {
            onGhostChangeRef.current?.(ghostId, false);
            return;
          }
          if (!cause) return;
          onHiddenChangeRef.current?.(cause, false);
          return;
        }
        if (makeGhost) {
          // 已经透明的壳不挡住，继续透明里面还能看见的零件
          if (cause || !mesh.visible || ghostId) continue;
          onGhostChangeRef.current?.(id, true);
          return;
        }
        // 已隐藏的零件不挡 Tab，继续找壳里面还能看见的零件
        if (cause || !mesh.visible) continue;
        onHiddenChangeRef.current?.(id, true);
        return;
      }
    };
    el.addEventListener("pointermove", onMove);
    el.addEventListener("pointerleave", onLeave);
    window.addEventListener("keydown", onKey);
    window.addEventListener("keydown", onCaps);
    window.addEventListener("keyup", onCaps);
    window.addEventListener("blur", onBlur);
    return () => {
      el.removeEventListener("pointermove", onMove);
      el.removeEventListener("pointerleave", onLeave);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("keydown", onCaps);
      window.removeEventListener("keyup", onCaps);
      window.removeEventListener("blur", onBlur);
    };
  }, [gl, camera, scene]);
  useEffect(() => {
    const el = gl.domElement;
    const raycaster = new THREE.Raycaster();
    const ndc = new THREE.Vector2();
    let press: { id: number; x: number; y: number; coarse: boolean; dragged: boolean; hit: { object: THREE.Object3D; faceIndex?: number; line: MeasureLine | null } | null } | null = null;
    function pick(x: number, y: number, coarse: boolean) {
      const rect = el.getBoundingClientRect();
      const target = rootRef.current ?? scene;
      const offsets = coarse ? [[0, 0], [14, 0], [-14, 0], [0, 14], [0, -14]] : [[0, 0]];
      let fallback: { object: THREE.Object3D; faceIndex?: number; line: MeasureLine | null } | null = null;
      for (const [ox, oy] of offsets) {
        const sx = x + ox, sy = y + oy;
        ndc.set(((sx - rect.left) / rect.width) * 2 - 1, -((sy - rect.top) / rect.height) * 2 + 1);
        raycaster.setFromCamera(ndc, camera);
        const hit = raycaster.intersectObject(target, true).find(item => !sectionClipsPoint(item.point) && pickableMesh(item.object));
        if (!hit) continue;
        const mesh = hit.object as THREE.Mesh;
        const line = pickLinesRef.current ? nearestFeatureLine(mesh, camera, rect, sx, sy, 1e9) : null;
        const found = { object: hit.object, faceIndex: hit.faceIndex ?? undefined, line };
        if (ox === 0 && oy === 0) return found;
        fallback ??= found;
      }
      return fallback;
    }
    function releaseRotate() {
      const controls = orbit.current;
      if (controls?._movePrev && controls?._moveCurr) controls._movePrev.copy(controls._moveCurr);
      if (controls) controls.noRotate = !!moveModeRef.current;
      setSuppressRotate(false);
    }
    let nav: { mode: "pan" | "zoom"; x: number; y: number } | null = null;
    function onNavDown(e: PointerEvent) {
      if (moveModeRef.current || e.button !== 0 || e.pointerType === "touch") return;
      const pan = e.ctrlKey || e.metaKey;
      const zoom = e.shiftKey && !pan;
      if (!pan && !zoom) return;
      // 装配用的轨迹球把鼠标键当成按键编号，改 mouseButtons 不会换成缩放/平移，所以这次按下不交给它
      e.stopImmediatePropagation();
      const coarse = e.pointerType === "pen";
      press = { id: e.pointerId, x: e.clientX, y: e.clientY, coarse, dragged: false, hit: pick(e.clientX, e.clientY, coarse) };
      nav = { mode: zoom ? "zoom" : "pan", x: e.clientX, y: e.clientY };
      el.style.cursor = zoom ? "ns-resize" : "move";
    }
    function onNavMove(e: PointerEvent) {
      if (!nav || !press || press.id !== e.pointerId) return;
      const controls = orbit.current as { target?: THREE.Vector3; update?: () => void; minDistance?: number; maxDistance?: number; panSpeed?: number } | null;
      const target = controls?.target;
      if (!target) return;
      const slop = press.coarse ? 18 : 6;
      if (Math.hypot(e.clientX - press.x, e.clientY - press.y) <= slop) return;
      press.dragged = true;
      const dx = e.clientX - nav.x;
      const dy = e.clientY - nav.y;
      nav.x = e.clientX;
      nav.y = e.clientY;
      if (!dx && !dy) return;
      if (nav.mode === "zoom") {
        const factor = Math.exp((dy / 48) * Math.log(1.12));
        if ((camera as THREE.OrthographicCamera).isOrthographicCamera) {
          const ortho = camera as THREE.OrthographicCamera;
          ortho.zoom = THREE.MathUtils.clamp(ortho.zoom / factor, 1e-4, 1e6);
          ortho.updateProjectionMatrix();
        } else {
          const offset = camera.position.clone().sub(target);
          const len = offset.length() || 1;
          const next = THREE.MathUtils.clamp(len * factor, controls.minDistance ?? 0, controls.maxDistance ?? Infinity);
          camera.position.copy(target).add(offset.multiplyScalar(next / len));
        }
      } else {
        const eye = camera.position.clone().sub(target);
        const w = el.clientWidth || 1;
        const h = el.clientHeight || 1;
        let mx = dx / w;
        let my = dy / h;
        if ((camera as THREE.OrthographicCamera).isOrthographicCamera) {
          const ortho = camera as THREE.OrthographicCamera;
          mx *= (ortho.right - ortho.left) / (ortho.zoom || 1);
          my *= (ortho.top - ortho.bottom) / (ortho.zoom || 1);
        } else {
          const span = eye.length() * (controls.panSpeed ?? 0.3);
          mx *= span;
          my *= span;
        }
        const shift = new THREE.Vector3().copy(eye).cross(camera.up);
        if (shift.lengthSq() > 1e-12) shift.setLength(mx);
        else shift.set(0, 0, 0);
        shift.add(camera.up.clone().setLength(my));
        camera.position.add(shift);
        target.add(shift);
      }
      controls.update?.();
    }
    function onNavUp() {
      nav = null;
      if (moveModeRef.current) return;
      if (el.style.cursor === "ns-resize" || el.style.cursor === "move") el.style.cursor = "";
    }
    function onDown(e: PointerEvent) {
      if (e.pointerType !== "touch" && e.pointerType !== "pen" && e.button !== 0) return;
      const coarse = e.pointerType === "touch" || e.pointerType === "pen";
      if (coarse && orbit.current && !moveModeRef.current) {
        orbit.current.noRotate = true;
        setSuppressRotate(true);
      } else if (!coarse) {
        // 触屏/笔的 pointerup 丢失会把 suppressRotate 卡成 true、Ctrl 的 keyup 丢失会把 navHeld 卡住，
        // 之后鼠标也转不动。新的鼠标按下以事件自带修饰键为准顺手复位，避免旧残留永久锁死旋转
        if (!e.ctrlKey && !e.metaKey) setNavHeld(false);
        if (!moveModeRef.current && orbit.current?.noRotate) orbit.current.noRotate = false;
        setSuppressRotate(false);
      }
      press = { id: e.pointerId, x: e.clientX, y: e.clientY, coarse, dragged: false, hit: pick(e.clientX, e.clientY, coarse) };
    }
    function onMove(e: PointerEvent) {
      if (!press || press.id !== e.pointerId || !press.coarse || press.dragged) return;
      if (Math.hypot(e.clientX - press.x, e.clientY - press.y) <= 18) return;
      press.dragged = true;
      press.hit = null;
      releaseRotate();
    }
    function onUp(e: PointerEvent) {
      const start = press;
      if (!start || start.id !== e.pointerId) return;
      press = null;
      if (start.coarse) releaseRotate();
      if (e.type === "pointercancel") return;
      const slop = start.coarse ? 18 : 6;
      const dist = Math.hypot(e.clientX - start.x, e.clientY - start.y);
      // 空白处轻点：未命中任何模型 → 取消选中（多选/单选/隔离一起清），实体菜单随之收起
      // 移动 / 配合 / 测量模式下不当作"取消"，保持原有行为
      if (!start.hit && dist <= slop) {
        if (!moveModeRef.current && !pickFacesRef.current) onSelectRef.current("", e.ctrlKey || e.metaKey);
        return;
      }
      if (!start.hit || dist > slop) return;
      const componentId = String(start.hit.object.userData.componentId || "");
      if (pickFacesRef.current) onPickFaceRef.current?.(facePickFromHit(start.hit), componentId, start.hit.line, start.hit.faceIndex, start.hit.object);
      else if (!moveModeRef.current || componentId) onSelectRef.current(componentId, e.ctrlKey || e.metaKey);
    }
    el.addEventListener("pointerdown", onNavDown, true);
    el.addEventListener("pointerdown", onDown);
    el.addEventListener("pointermove", onMove);
    window.addEventListener("pointermove", onNavMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    window.addEventListener("pointerup", onNavUp);
    window.addEventListener("pointercancel", onNavUp);
    return () => {
      el.removeEventListener("pointerdown", onNavDown, true);
      el.removeEventListener("pointerdown", onDown);
      el.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointermove", onNavMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      window.removeEventListener("pointerup", onNavUp);
      window.removeEventListener("pointercancel", onNavUp);
    };
  }, [gl, camera, scene]);
  const lineKey = (lineMarks ?? []).map(line => `${line.key}:${line.a.join()}:${line.b.join()}`).join(";");
  const lineGroup = useMemo(() => {
    const group = new THREE.Group();
    group.name = "measure-lines";
    (lineMarks ?? []).forEach((line, i) => {
      const geo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(...line.a), new THREE.Vector3(...line.b)]);
      const mat = new THREE.LineBasicMaterial({ color: MATE_FACE_COLORS[line.slot ?? i] ?? "#f59e0b", depthTest: false });
      const obj = new THREE.Line(geo, mat);
      obj.renderOrder = 8;
      obj.raycast = () => {};
      group.add(obj);
    });
    return group;
  }, [lineKey]);
  useEffect(() => () => {
    lineGroup.traverse(n => {
      const line = n as THREE.Line;
      if (!line.isLine) return;
      line.geometry.dispose();
      (line.material as THREE.Material).dispose();
    });
  }, [lineGroup]);
  if (!root) return null;
  return <>{markers ? <primitive object={markers} /> : null}<primitive object={lineGroup} /><primitive object={root} /><TrackballControls ref={orbit} makeDefault rotateSpeed={1.35} staticMoving noRotate={!!moveMode || suppressRotate || navHeld} onChange={() => onCameraOrientationRef.current?.(camera.quaternion.clone())} /></>;
}

type OrbitPad = {
  target: THREE.Vector3;
  update?: () => void;
  noRotate?: boolean;
};

type AssemblyViewAlign = {
  seq: number;
  eye: [number, number, number];
  up: [number, number, number];
  target?: [number, number, number];
};

/** 适应窗口重摆相机时：平视保持 Z 朝上；上视/下视视线几乎沿 Z，沿用当前画面上方向，避免 up 和视线平行。 */
function assemblyFitUp(look: THREE.Vector3, currentUp: THREE.Vector3) {
  if (Math.abs(look.z) > 0.98) {
    const up = currentUp.clone();
    if (up.lengthSq() < 1e-8 || Math.abs(up.normalize().dot(look)) > 0.98) return new THREE.Vector3(0, 1, 0);
    return up;
  }
  return new THREE.Vector3(0, 0, 1);
}

/** 装配手柄：绕目标做轨迹球旋转（无极角卡死） */
function trackballLook(camera: THREE.Camera, target: THREE.Vector3, dx: number, dy: number) {
  if (!dx && !dy) return;
  const eye = new THREE.Vector3().subVectors(camera.position, target);
  let up = camera.up.clone().normalize();
  up.sub(eye.clone().multiplyScalar(up.dot(eye)));
  if (up.lengthSq() < 1e-10) {
    up = Math.abs(eye.z) < 0.99 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(1, 0, 0);
    up.sub(eye.clone().multiplyScalar(up.dot(eye)));
  }
  up.normalize();
  const right = new THREE.Vector3().crossVectors(up, eye);
  if (right.lengthSq() < 1e-10) return;
  right.normalize();
  const qYaw = new THREE.Quaternion().setFromAxisAngle(up, -dx);
  eye.applyQuaternion(qYaw);
  camera.up.applyQuaternion(qYaw);
  right.crossVectors(camera.up, eye);
  if (right.lengthSq() < 1e-10) {
    camera.position.copy(target).add(eye);
    camera.lookAt(target);
    return;
  }
  right.normalize();
  const qPitch = new THREE.Quaternion().setFromAxisAngle(right, -dy);
  eye.applyQuaternion(qPitch);
  camera.up.applyQuaternion(qPitch);
  camera.position.copy(target).add(eye);
  camera.lookAt(target);
}

/** 装配视图的手柄：左摇杆绕目标旋转，右摇杆平移，LB/RB 缩放。 */
/** 电机仿真驱动：挂在 Canvas 里每帧调用 tick，tick 内部只写场景节点不写快照 */
function MotorSimRunner({ tickRef }: { tickRef: { current: (dt: number) => void } }) {
  useFrame((_, dt) => tickRef.current(dt));
  return null;
}

function AssemblyGamepad({ moveMode, pickFaces, pickLines, onFit, onTogglePersp, onCancel, onHint, onSelect, onPickFace }: {
  moveMode: boolean;
  pickFaces: boolean;
  pickLines?: boolean;
  onFit: () => void;
  onTogglePersp: () => void;
  onCancel: () => void;
  onHint: (text: string) => void;
  onSelect: (id: string) => void;
  onPickFace?: (face: MateFacePick | null, componentId: string, line?: MeasureLine | null, faceIndex?: number, object?: THREE.Object3D) => void;
}) {
  const { camera, scene, gl, controls, size } = useThree();
  const propsRef = useRef({ moveMode, pickFaces, pickLines, onFit, onTogglePersp, onCancel, onHint, onSelect, onPickFace });
  propsRef.current = { moveMode, pickFaces, pickLines, onFit, onTogglePersp, onCancel, onHint, onSelect, onPickFace };
  const raycaster = useRef(new THREE.Raycaster());
  const seen = useRef(false);
  useEffect(() => claimFeudal3dGamepad("assembly"), []);
  useFrame((_, rawDt) => {
    const dt = Math.min(0.05, rawDt);
    if (feudal3dGamepadTyping()) return;
    const pad = readFeudal3dGamepad();
    if (!pad.connected) {
      seen.current = false;
      stepFeudal3dPointer(pad, 0);
      return;
    }
    const props = propsRef.current;
    if (!seen.current) {
      seen.current = true;
      props.onHint(FEUDAL3D_GAMEPAD_HINT);
    }
    if (handleFeudal3dGamepadMenu(pad)) return;
    const pointer = stepFeudal3dPointer(pad, dt);
    if (pointer.toggled) props.onHint(pointer.on ? "指针模式：右摇杆移动准星，A 选零件，B 或 X 退出" : "已退出指针模式");
    const orbit = controls as OrbitPad | null;
    if (orbit && dt) {
      const panX = (pointer.on ? 0 : pad.panX) || (props.moveMode ? pad.lookX : 0);
      const panY = (pointer.on ? 0 : pad.panY) || (props.moveMode ? pad.lookY : 0);
      if (!props.moveMode && (pad.lookX || pad.lookY)) {
        trackballLook(camera, orbit.target, pad.lookX * dt * 1.55, -pad.lookY * dt * 1.55);
        orbit.update?.();
      }
      if (panX || panY) {
        const span = Math.max(120, size.height) * 0.62 * dt;
        const view = camera.getWorldDirection(new THREE.Vector3());
        const right = new THREE.Vector3().crossVectors(view, camera.up);
        if (right.lengthSq() > 1e-10) right.normalize();
        else right.set(1, 0, 0);
        const up = new THREE.Vector3().crossVectors(right, view).normalize();
        // TrackballControls.pan 用屏幕像素量级；这里沿用原 span
        const offset = right.multiplyScalar(-panX * span * 0.02).add(up.multiplyScalar(panY * span * 0.02));
        camera.position.add(offset);
        orbit.target.add(offset);
        orbit.update?.();
      }
      if (pad.zoom) {
        const eye = new THREE.Vector3().subVectors(camera.position, orbit.target);
        const scale = Math.exp(-pad.zoom * dt * 1.35);
        eye.multiplyScalar(scale);
        camera.position.copy(orbit.target).add(eye);
        orbit.update?.();
      }
    }
    if (pad.fit) props.onFit();
    if (pad.toggleProjection) props.onTogglePersp();
    if (pad.cancel && !pointer.cancelConsumed) props.onCancel();
    if (!pad.confirm) return;
    const aim = feudal3dAimNdc();
    raycaster.current.setFromCamera(new THREE.Vector2(aim.x, aim.y), camera);
    const hit = raycaster.current.intersectObjects(scene.children, true).find(item => !sectionClipsPoint(item.point) && pickableMesh(item.object));
    if (!hit) return;
    const mesh = hit.object as THREE.Mesh;
    const componentId = String(mesh.userData.componentId || "");
    const rect = gl.domElement.getBoundingClientRect();
    const aimPx = feudal3dAimClient(rect);
    const line = props.pickLines ? nearestFeatureLine(mesh, camera, rect, aimPx.clientX, aimPx.clientY, 1e9) : null;
    if (props.pickFaces) props.onPickFace?.(facePickFromHit({ object: hit.object, faceIndex: hit.faceIndex ?? undefined }), componentId, line, hit.faceIndex ?? undefined, hit.object);
    else if (componentId) props.onSelect(componentId);
  });
  return null;
}

function DirectionSphere({ orientation, selected, locked, onSelect }: { orientation: THREE.Quaternion; selected: Direction; locked?: ReadonlySet<Direction>; onSelect: (direction: Direction) => void }) {
  const size = 124, center = size / 2, radius = 43, button = 32;
  const inverse = orientation.clone().invert();
  const directions: { id: Direction; vector: THREE.Vector3; label: string }[] = [
    { id: "tx", vector: new THREE.Vector3(1, 0, 0), label: "移X" }, { id: "ty", vector: new THREE.Vector3(0, 1, 0), label: "移Y" },
    { id: "tz", vector: new THREE.Vector3(0, 0, 1), label: "移Z" }, { id: "rx", vector: new THREE.Vector3(-1, 0, 0), label: "转X" },
    { id: "ry", vector: new THREE.Vector3(0, -1, 0), label: "转Y" }, { id: "rz", vector: new THREE.Vector3(0, 0, -1), label: "转Z" },
  ];
  const circles = [[0, 1], [0, 2], [1, 2]] as const;
  const paths = circles.map(([a, b]) => {
    const points: string[] = [];
    for (let i = 0; i <= 64; i++) {
      const t = i / 64 * Math.PI * 2;
      const v = new THREE.Vector3().setComponent(a, Math.cos(t)).setComponent(b, Math.sin(t)).applyQuaternion(inverse);
      points.push(`${i ? "L" : "M"}${(center + v.x * radius).toFixed(1)},${(center - v.y * radius).toFixed(1)}`);
    }
    return points.join(" ");
  });
  return <div aria-label="随视角旋转的 XYZ 方向球" style={{ position: "relative", width: size, height: size, margin: "2px auto 5px", borderRadius: "50%", border: "1px solid #94a3b8", background: "radial-gradient(circle at 35% 28%, #fff 0%, #eaf0f7 53%, #cad5e2 100%)", boxShadow: "inset -7px -8px 18px #64748b22, inset 5px 5px 12px #ffffffcc", touchAction: "none" }}>
    <svg viewBox={`0 0 ${size} ${size}`} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", pointerEvents: "none" }}>
      {paths.map((d, i) => <path key={i} d={d} fill="none" stroke="#94a3b8" strokeWidth="1" strokeDasharray={i === 0 ? "none" : "3 2"} opacity="0.68" />)}
    </svg>
    {directions.map(({ id, vector, label }) => {
      const view = vector.applyQuaternion(inverse);
      const front = view.z < 0;
      const headOn = Math.hypot(view.x, view.y) < 0.2;
      const separate = headOn ? (front ? -button * 0.35 : button * 0.35) : 0;
      const left = center + view.x * radius + separate - button / 2;
      const top = center - view.y * radius + separate - button / 2;
      const disabled = !!locked?.has(id);
      const active = selected === id && !disabled;
      return <button key={id} type="button" aria-label={disabled ? `${label} 方向已锁住` : `${label} 方向`} title={disabled ? `${label} 已被约束锁住` : `${label} 方向`} disabled={disabled} onClick={() => onSelect(id)} style={{ position: "absolute", left, top, zIndex: front ? 3 : 1, width: button, height: button, borderRadius: "50%", padding: 0, fontSize: 10, fontWeight: 700, color: disabled ? "#94a3b8" : active ? "white" : front ? "#1e293b" : "#475569", border: disabled ? "1px solid #cbd5e1" : active ? "2px solid #1d4ed8" : "1px solid #94a3b8", background: disabled ? "#e2e8f0" : active ? "#2563eb" : front ? "#ffffffee" : "#dbe3edbb", opacity: disabled ? 0.55 : front ? 1 : 0.72, boxShadow: disabled ? "none" : front ? "0 2px 5px #33415544" : "none", cursor: disabled ? "not-allowed" : "pointer", transform: "translateZ(0)" }}>{label}</button>;
    })}
  </div>;
}

function ContinuousAxisSlider({ axis, unit, maxRate, disabled, onStep, onCommit }: { axis: string; unit: string; maxRate: number; disabled?: boolean; onStep: (amount: number) => THREE.Matrix4 | null; onCommit: (delta: THREE.Matrix4) => void }) {
  const gesture = useRef<{ value: number; lastAt: number; delta: THREE.Matrix4 } | null>(null);
  const [value, setValue] = useState(0);
  const frame = useRef(0);
  const currentRate = Math.round(maxRate * value * value * 10) / 10;
  useEffect(() => () => cancelAnimationFrame(frame.current), []);
  function animate(now: number) {
    const g = gesture.current;
    if (!g) return;
    const dt = Math.min(0.05, Math.max(0, (now - g.lastAt) / 1000));
    g.lastAt = now;
    const amount = Math.sign(g.value) * g.value * g.value * maxRate * dt;
    if (Math.abs(amount) > 0.00001) {
      const step = onStep(amount);
      if (step) g.delta.premultiply(step);
    }
    frame.current = requestAnimationFrame(animate);
  }
  function start(e: ReactPointerEvent<HTMLDivElement>) {
    e.stopPropagation();
    if (disabled) return;
    if (!gesture.current) {
      gesture.current = { value, lastAt: performance.now(), delta: new THREE.Matrix4() };
      frame.current = requestAnimationFrame(animate);
    }
  }
  function finish(e: ReactPointerEvent<HTMLDivElement>) {
    e.stopPropagation();
    const g = gesture.current;
    if (!g) return;
    gesture.current = null; cancelAnimationFrame(frame.current);
    if (!g.delta.equals(new THREE.Matrix4())) onCommit(g.delta);
    setValue(0);
  }
  return <div
    style={{ display: "flex", alignItems: "center", gap: 6, width: "100%", touchAction: "pan-y" }}
    onPointerDown={start}
    onPointerUp={finish}
    onLostPointerCapture={finish}
    onPointerCancel={finish}
  >
    <span style={{ width: 16, fontSize: 11, textAlign: "center" }}>−</span>
    <input type="range" min="-1" max="1" step="0.01" value={value} disabled={disabled} aria-label={`${axis}速度`} onChange={e => { const next = Number(e.target.value) || 0; setValue(next); if (gesture.current) { gesture.current.value = next; gesture.current.lastAt = performance.now(); } }} style={{ flex: 1, minWidth: 80, height: 32, touchAction: "pan-y" }} />
    <span style={{ width: 16, fontSize: 11, textAlign: "center" }}>+</span>
    <span style={{ width: 48, fontSize: 10, textAlign: "right", color: currentRate > 0 ? "#2563eb" : "#64748b" }}>{currentRate}{unit}/s</span>
  </div>;
}

const compactBtn = { ...miniBtnStyle, padding: "2px 7px", fontSize: 11, borderRadius: 6 };
const compactPrimaryBtn = { ...miniPrimaryBtnStyle, padding: "2px 7px", fontSize: 11, borderRadius: 6 };
const panelTagStyle: React.CSSProperties = { flexShrink: 0, padding: "1px 6px", borderRadius: 4, background: "#1e293b", color: "#fff", fontSize: 10, fontWeight: 700, lineHeight: "16px", letterSpacing: 1 };
const compactDangerBtn = { ...miniDangerBtnStyle, padding: "2px 7px", fontSize: 11, borderRadius: 6 };

const docKeyOf = (c: Component) => `${c.path}|${c.configuration}`;

/** 项目文件大小显示：1.26 MB / 856.3 KB 这样的可读字节数。拿不到返回空串。 */
function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}


const MOVE_CHANNELS: MoveChannel[] = ["tx", "ty", "tz", "rx", "ry", "rz"];

/** 固定件六个轴都锁住。四杆只放开与销轴重合的那个转动，平移即使能被投影成转角也灰掉。按配合限制时，重合锁死的轴同样灰掉。 */
function lockedMoveChannels(s: AssemblySnapshot, selectedId: string, respectMates: boolean): Set<MoveChannel> {
  const all = new Set<MoveChannel>(MOVE_CHANNELS);
  let targetId: string;
  try { targetId = assemblyMoveTarget(s, selectedId); }
  catch { return all; }
  let chain: Component[];
  try { chain = ancestorsOf(s, targetId); }
  catch { return all; }
  const at = chain.findIndex(c => c.id === targetId);
  if ((at >= 0 ? chain[at] : chain[0]).fixed) return all;
  const hinge = hingeAxisMoves(s, targetId);
  if (hinge) {
    const locked = new Set<MoveChannel>();
    for (const channel of MOVE_CHANNELS) if (!hinge[channel as AssemblyAxisChannel]) locked.add(channel);
    return locked;
  }
  if (!respectMates) return new Set();
  const origin = new THREE.Vector3().setFromMatrixPosition(worldMatrix(s.components.find(c => c.id === targetId)?.transformSI));
  const locked = new Set<MoveChannel>();
  for (const channel of MOVE_CHANNELS) {
    try {
      if (!rigidDeltaMoves(lockCoincidentDelta(s, targetId, assemblyAxisProbe(origin, channel)))) locked.add(channel);
    } catch { locked.add(channel); }
  }
  return locked;
}

/** 模块重载时把已打开的层级树收起一次，页面上只留「更多」 */
let closeAsmLevelOnLoad = true;

export default function Feudal3dAssembly({ onClose, onOpenPart, captureOnOpen=false, incomingSnapshot, onIncomingConsumed, initialRecentOpen=false, initialPurchasedOpen=false, onLiveSnapshot, onCopyModel, onPasteModel, focusPartId="", onOpenRecorded, otherWindows=[], selfInstance="", sketchTo3dOpen=false, onToggleSketchTo3d, devinChatOpen=false, onToggleDevinChat }: { onClose: () => void; onOpenPart?: (part: Feudal3dPartHandoff) => void; captureOnOpen?:boolean; incomingSnapshot?: unknown; onIncomingConsumed?: () => void; initialRecentOpen?: boolean; initialPurchasedOpen?: boolean; onLiveSnapshot?: (snapshot: AssemblySnapshot | null) => void; onCopyModel?: () => void; onPasteModel?: () => void; focusPartId?: string; onOpenRecorded?: (session: Feudal3dOpenSession) => void; otherWindows?: Feudal3dLiveWindow[]; selfInstance?: string; sketchTo3dOpen?: boolean; onToggleSketchTo3d?: () => void; devinChatOpen?: boolean; onToggleDevinChat?: () => void }) {
  const [snapshot, setSnapshot] = useState<AssemblySnapshot | null>(null);
  const [root, setRoot] = useState<THREE.Group | null>(null);
  const [interferenceReport, setInterferenceReport] = useState<(InterferenceCheckResult & { status: "checking" | "complete" | "error"; generatedAt: string; projectName: string; projectPath?: string; checkedComponents?: number; confirmed?: (InterferenceCheckResult["pairs"][number] & { componentAName?: string; componentBName?: string })[]; allowed?: (InterferenceCheckResult["pairs"][number] & { componentAName?: string; componentBName?: string; reason: string; source: string })[] }) | null>(null);
  const interferenceRequest = useRef(0);
  const [busy, setBusy] = useState(false); const [message, setMessage] = useState("正在读取已保存的装配…");
  const [rebuildVersion, setRebuildVersion] = useState(0);
  const [selected, setSelected] = useState(""); const [mateId, setMateId] = useState(""); const [hidden, setHidden] = useState(new Set<string>()); const [ghost, setGhost] = useState<Set<string>>(() => new Set());
  const datumIds = (snapshot?.components ?? []).filter(c => c.name.startsWith("基准面")).map(c => c.id);
  const datumShown = datumIds.some(id => !hidden.has(id));
  const [multiSelectMode, setMultiSelectMode] = useState(false);
  const [multiSelectedIds, setMultiSelectedIds] = useState<Set<string>>(() => new Set());
  const [measuringDistance, setMeasuringDistance] = useState(false);
  const [measurePlanes, setMeasurePlanes] = useState(false);
  const [measurePickLines, setMeasurePickLines] = useState(false);
  const [measureItems, setMeasureItems] = useState<MeasureItem[]>([]);
  const [fit, setFit] = useState(0);
  const [mateListComponentId, setMateListComponentId] = useState(""); const [componentMateQuery, setComponentMateQuery] = useState("");
  const [selectedMateIds, setSelectedMateIds] = useState<Set<string>>(() => new Set());
  const [mateDraft, setMateDraft] = useState<{ type: string; label: string; picks: string[]; faces: MateFacePick[]; dimensionMm?: number } | null>(null);
  const [persp, setPersp] = useState(false);
  /** 影棚渲染：深色影棚底 + PBR 环境反射 + 轮廓光，与建模页共用同一个开关存储 */
  const [studio, setStudio] = useState(() => {
    try { return window.localStorage.getItem("feudal3d.studio") === "1" || window.location.hash.includes("studio"); }
    catch { return false; }
  });
  useEffect(() => {
    try { window.localStorage.setItem("feudal3d.studio", studio ? "1" : "0"); } catch { /* ignore */ }
  }, [studio]);
  const [viewAlign, setViewAlign] = useState<AssemblyViewAlign | null>(null);
  const [isolated,setIsolated]=useState<string|null>(null);
  const [treeOpen,setTreeOpen]=useState(false);
  if (closeAsmLevelOnLoad) {
    closeAsmLevelOnLoad = false;
    if (treeOpen) setTreeOpen(false);
  }
  const [asmShot, setAsmShot] = useState(false);
  /** 剖面视图：X/Y/Z 三轴可各自开关、拖移与反向，画布内半透明剖面可沿轴拖动 */
  const [sectionOpen, setSectionOpen] = useState(false);
  const [sectionPlanes, setSectionPlanes] = useState<SectionPlaneDef[]>([]);

  /** 已收起的装配体 id；子级不渲染，顶层收起后整棵树只剩该装配体一行 */
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());
  /** 已在装配树里展开特征树的零件 id（零件行「展」按钮） */
  const [featureTreeIds, setFeatureTreeIds] = useState<Set<string>>(() => new Set());
  /** 特征树里点中的部位，3D 里蓝色发光；点 3D 或树行回到零件级选择时清除 */
  const [featureFocus, setFeatureFocus] = useState<FeatureFocus | null>(null);
  const [componentQuery, setComponentQuery] = useState("");
  const fittedCache = useRef(new Map<string, FittedPart>());
  const fittedSourceCache = useRef(new Map<string, unknown>());
  const solidClient = useRef(new Feudal3dSolidClient());
  /** 后台并集棱线：独立 worker，不占首帧 */
  const outlineClient = useRef<Feudal3dOutlineClient | null>(null);
  const outlineJobSeq = useRef(0);
  const scenePartTemplates = useRef(new Map<string, { source: unknown; group: THREE.Group }>());
  const retiredSceneTemplates = useRef<THREE.Group[]>([]);
  const [ignoreMateConstraints, setIgnoreMateConstraints] = useState(true);
  const [coordinateRefresh, setCoordinateRefresh] = useState(0);
  const coordinateRefreshAt = useRef(0);
  const originalTransforms = useRef(new Map<string, THREE.Matrix4>());
  const [moveChannel, setMoveChannel] = useState<MoveChannel>("tx");
  const [cameraOrientation, setCameraOrientation] = useState(() => new THREE.Quaternion());
  const onCameraOrientation = useCallback((next: THREE.Quaternion) => {
    setCameraOrientation(current => current.angleTo(next) < 0.003 ? current : next);
  }, []);
  const [manualOffset, setManualOffset] = useState("0");
  const [absoluteInputs, setAbsoluteInputs] = useState({ x: "0", y: "0", z: "0", rx: "0", ry: "0", rz: "0" });

  const [projectFilePath, setProjectFilePath] = useState(() => getFeudal3dProjectFilePath());
  const [projectFileSize, setProjectFileSize] = useState(0);
  const [history, setHistory] = useState<AssemblySnapshot[]>([]);
  const [future, setFuture] = useState<AssemblySnapshot[]>([]);
  const snapshotRef = useRef<AssemblySnapshot | null>(null);
  const upload = useRef<HTMLInputElement>(null);
  const stepUpload = useRef<HTMLInputElement>(null);
  const treeListRef = useRef<HTMLDivElement | null>(null);
  /** 移动模式刚写进快照的那份数据：场景节点已手动就位，snapshot 恰好是它时跳过重建（重建会把相机重置回默认视角） */
  const skipRebuildFor = useRef<AssemblySnapshot | null>(null);
  const [moveMode, setMoveMode] = useState(false);
  /** 电机模式：点浮动零件绑旋转变量，变量按各自速度自转做仿真（只动场景不写快照，停止还原姿态） */
  const [motorMode, setMotorMode] = useState(false);
  const [motorPlaying, setMotorPlaying] = useState(false);
  const motorPlayingRef = useRef(false);
  const [motorPaused, setMotorPaused] = useState(false);
  const motorPausedRef = useRef(false);
  const [motorCollide, setMotorCollide] = useState(true);
  const motorPhysLimits = useRef(new Map<string, TravelRangeResult>());
  const motorRangeReq = useRef(0);
  /** 运行中的实时碰撞：撞上的零件对 + 当时各电机角度；null = 没撞 */
  const [motorHit, setMotorHit] = useState<{ pairs: { a: string; b: string; text: string; volumeMm3: number }[]; angles: string } | null>(null);
  /** 这次运行里被「忽略这一对」放行的零件对（两个 id 升序拼起来） */
  const motorIgnoredPairs = useRef(new Set<string>());
  const motorHitReq = useRef(0);
  const motorHitBusy = useRef(false);
  /** 最近一个确认没碰撞的位姿（连同当时的电机偏移/方向），撞上时退回这里 */
  const motorLastClear = useRef<{ components: Component[]; offsets: Map<string, number>; directions: Map<string, number> } | null>(null);
  /** 电机仿真算出的最新位姿，实时碰撞检查拿它去求交 */
  const motorSimRef = useRef<AssemblySnapshot | null>(null);
  /** 各零件的局部包围盒：零件自身不变，算一次就够，场景重建时清 */
  const localBoxCache = useRef(new Map<string, THREE.Box3>());
  useEffect(() => { localBoxCache.current.clear(); motorSimRef.current = null; }, [root]);
  /** 仿真中每个旋转变量自提交角度起累计的偏移（度）；每帧从真值快照重算目标角，不累积误差 */
  const motorOffsets = useRef(new Map<string, number>());
  const motorDirections = useRef(new Map<string, number>());
  const motorStalled = useRef(new Set<string>());
  const motorTickRef = useRef<(dt: number) => void>(() => {});
  /** 正在拾取转轴的电机 id：拾取态下面拾取打开，点圆柱面取其轴心线 */
  const [motorAxisPick, setMotorAxisPick] = useState<string | null>(null);
  /** 动作栏/仿真里当前在动的电机集合；空集=全部 */
  const [motorRunSet, setMotorRunSet] = useState<ReadonlySet<string>>(new Set());
  const motorRunRef = useRef<Set<string>>(new Set());
  function setMotorRuns(ids: Iterable<string>) {
    const next = new Set(ids);
    motorRunRef.current = next;
    setMotorRunSet(next);
  }
  const [recentOpen, setRecentOpen] = useState(initialRecentOpen);
  const [purchasedOpen, setPurchasedOpen] = useState(initialPurchasedOpen);
  const purchasedDirty = useRef(false);
  const purchasedSaveTimer = useRef(0);
  const [arrayOpen, setArrayOpen] = useState(false);
  const [arrayPartIds, setArrayPartIds] = useState<Set<string>>(() => new Set());
  const [arrayAxis, setArrayAxis] = useState<"x" | "y" | "z">("x");
  const [arraySpacing, setArraySpacing] = useState("100");
  const [arrayCount, setArrayCount] = useState("2");
  const [arrayName, setArrayName] = useState("零件阵列");
  /** 项目模型列表面板：从当前快照派生，新建/插入/阵列的模型自动进列表 */
  const [modelsOpen, setModelsOpen] = useState(false);
  /** 零件栏「打印时间」：最近一次切片估算结果与进行中标记 */
  const [printEstimate, setPrintEstimate] = useState<{ id: string; text: string } | null>(null);
  const [printEstimateBusy, setPrintEstimateBusy] = useState(false);
  /** 右上角参考窗：装配页里缩略卡收进「更多」，菜单项按这个状态显示 */
  const referenceState = useSyncExternalStore(onFeudal3dReferenceState, feudal3dReferenceState);
  // 项目文件字节数：打开/保存后刷新，「更多」菜单的提示里显示
  useEffect(() => {
    if (!projectFilePath || /^browser-feudal3d[\\/]/i.test(projectFilePath)) { setProjectFileSize(0); return; }
    let alive = true;
    void fetchFeudal3dProjectSize(projectFilePath).then((n) => { if (alive) setProjectFileSize(n); });
    return () => { alive = false; };
  }, [projectFilePath, snapshot]);

  function rememberProjectPath(p: string) {
    const t = p.trim();
    if (!t) return;
    setFeudal3dProjectFilePath(t);
    setProjectFilePath(t);
  }
  const onOpenRecordedRef = useRef(onOpenRecorded);
  onOpenRecordedRef.current = onOpenRecorded;
  const shareTimer = useRef(0);
  const sharePending = useRef(false);
  function cancelShare() {
    sharePending.current = false;
    window.clearTimeout(shareTimer.current);
  }
  /** 本地改动写回同一份项目文件，打开它的其它窗口会跟着变。从磁盘读入的不回写。 */
  function shareSnapshot() {
    sharePending.current = true;
    window.clearTimeout(shareTimer.current);
    shareTimer.current = window.setTimeout(() => {
      sharePending.current = false;
      const live = snapshotRef.current;
      if (!live) return;
      void publishOpenFeudal3dProject(live).catch((err) => {
        setMessage(`同步到其他窗口失败：${err instanceof Error ? err.message : String(err)}`);
      });
    }, 400);
  }
  useEffect(() => onDocChanged((id) => {
    const own = getFeudal3dProjectFilePath();
    if (!own || projectPathKey(id) !== projectPathKey(own)) return;
    cancelShare();
  }), []);
  function sameOpenDoc(path: string) {
    const own = getFeudal3dProjectFilePath() || projectFilePath;
    return !!own && !!path && path !== "feudal3d:last" && projectPathKey(path) === projectPathKey(own);
  }
  function revealProjectFolder() {
    void revealFeudal3dProjectFolder(projectFilePath)
      .then(() => setMessage("已在文件管理器里打开项目文件夹"))
      .catch((err) => setMessage(`打不开项目文件夹：${err instanceof Error ? err.message : String(err)}`));
  }
  function openWindowRow(row: Feudal3dLiveWindow) {
    if (row.instance === selfInstance) return;
    if (sameOpenDoc(row.path)) {
      if (row.activePartId) setSelected(row.activePartId);
      setMessage(row.kind === "part" ? "同一份模型文档，改动会一起变" : "同一份装配文档，改动会一起变");
      return;
    }
    if (row.path === "feudal3d:last") { setMessage("那是建模页的模型文档"); return; }
    void openProjectAt(row.path);
  }
  function windowItems(section: string) {
    return sharedWindowOverflowItems({
      windows: otherWindows,
      selfInstance,
      includeNewWindow: false,
      section,
      rowsDisabled: busy,
      sameDoc: (row) => sameOpenDoc(row.path),
      openWindow: openWindowRow,
    });
  }
  async function recordOpen(snap: AssemblySnapshot, activePartId: string) {
    const filePath = getFeudal3dProjectFilePath();
    if (!/\.f3d\.json$/i.test(filePath)) return;
    try {
      const session = await saveFeudal3dOpenSession({
        instance: getInstanceId(),
        kind: "assembly",
        name: snap.name || "未命名项目",
        path: filePath,
        activePartId,
        parts: partsFromAssembly(snap),
      });
      onOpenRecordedRef.current?.(session);
    } catch (err) {
      setMessage(`打开记录没写上：${err instanceof Error ? err.message : String(err)}`);
    }
  }
  useEffect(()=>()=>{root?.traverse(o=>{if(o instanceof THREE.Mesh){for(const m of Array.isArray(o.material)?o.material:[o.material])m.dispose();}});},[root]);
  useEffect(() => () => {
    solidClient.current.dispose("装配视图已关闭");
    outlineJobSeq.current++;
    outlineClient.current?.dispose("装配视图已关闭");
    outlineClient.current = null;
    for (const group of [...scenePartTemplates.current.values()].map(x => x.group).concat(retiredSceneTemplates.current)) group.traverse(o => {
      if (o instanceof THREE.Mesh) { o.geometry.dispose(); for (const m of Array.isArray(o.material) ? o.material : [o.material]) m.dispose(); }
    });
  }, []);
  const onLiveSnapshotRef = useRef(onLiveSnapshot);
  onLiveSnapshotRef.current = onLiveSnapshot;
  useEffect(() => { snapshotRef.current = snapshot; onLiveSnapshotRef.current?.(snapshot); }, [snapshot]);
  // 外部脚本摆位/切视角（机械课逐帧渲染器）：只动画面，不写快照不落盘。闭包随渲染刷新，钩子对象只装一次。
  const interferenceReportRef = useRef(interferenceReport);
  interferenceReportRef.current = interferenceReport;
  const automationRef = useRef({ setTransforms: (_byId: Record<string, number[]>) => {}, setHidden: (_ids: readonly string[] | null) => {}, setGhost: (_ids: readonly string[]) => {}, setHighlight: (_ids: readonly string[]) => {}, setPersp: (_on: boolean) => {}, setStudio: (_on: boolean) => {}, fit: () => {} });
  automationRef.current = {
    setTransforms: (byId) => {
      const cur = snapshotRef.current;
      if (!cur) return;
      syncExistingSceneTransforms({ ...cur, components: cur.components.map(c => (byId[c.id]?.length === 13 ? { ...c, transformSI: byId[c.id] } : c)) });
    },
    // 传 null = 回到快照里的隐藏状态
    setHidden: (ids) => setHidden(new Set(ids ?? (snapshotRef.current?.components ?? []).filter(c => c.hidden).map(c => c.id))),
    setGhost: (ids) => setGhost(new Set(ids)),
    setHighlight: (ids) => { setSelected(""); setMultiSelectedIds(new Set(ids)); },
    setPersp,
    setStudio,
    fit: () => setFit(f => f + 1),
  };
  useEffect(() => {
    window.__feudal3dAssembly = {
      getInterferenceReport: () => interferenceReportRef.current,
      setTransforms: byId => automationRef.current.setTransforms(byId),
      setHidden: ids => automationRef.current.setHidden(ids),
      setGhost: ids => automationRef.current.setGhost(ids),
      setHighlight: ids => automationRef.current.setHighlight(ids),
      setPersp: on => automationRef.current.setPersp(on),
      setStudio: on => automationRef.current.setStudio(on),
      fit: () => automationRef.current.fit(),
    };
    return () => { if (window.__feudal3dAssembly?.getInterferenceReport) delete window.__feudal3dAssembly; };
  }, []);
  useEffect(() => {
    if (!focusPartId || !snapshot?.components.some((row) => row.id === focusPartId)) return;
    setSelected((current) => (current === focusPartId ? current : focusPartId));
  }, [focusPartId, snapshot]);
  const selectionReadyRef = useRef(false);
  const openPartSig = snapshot?.components.filter((row) => !row.assembly).map((row) => row.id).join(",") ?? "";
  useEffect(() => {
    if (!snapshot || !openPartSig) return;
    if (!selectionReadyRef.current) {
      selectionReadyRef.current = true;
      return;
    }
    const activePartId = selected;
    const timer = window.setTimeout(() => { void recordOpen(snapshot, activePartId); }, 300);
    return () => window.clearTimeout(timer);
  }, [selected, openPartSig]);
  useEffect(() => {
    const covered = (id: string) => {
      for (const h of hidden) if (id === h || id.startsWith(h + "/")) return true;
      return false;
    };
    setMeasureItems(items => {
      const next = items.filter(item => !covered(item.kind === "face" ? item.face.componentId : item.line.componentId));
      return next.length === items.length ? items : next;
    });
    setMateDraft(draft => {
      if (!draft?.faces.length) return draft;
      const faces = draft.faces.filter(face => !covered(face.componentId));
      if (faces.length === draft.faces.length) return draft;
      return { ...draft, faces, picks: [...new Set(faces.map(face => face.componentId))] };
    });
  }, [hidden]);
  useEffect(() => () => {
    onLiveSnapshotRef.current?.(null);
    window.clearTimeout(purchasedSaveTimer.current);
    window.clearTimeout(shareTimer.current);
    if (sharePending.current) {
      sharePending.current = false;
      const shared = snapshotRef.current;
      if (shared) void publishOpenFeudal3dProject(shared).catch(() => undefined);
    }
    const live = snapshotRef.current;
    if (live && purchasedDirty.current) {
      purchasedDirty.current = false;
      void save(live).catch(() => undefined);
      const filePath = getFeudal3dProjectFilePath();
      if (filePath) void writeOpenFeudal3dProject(filePath, live).catch(() => undefined);
    }
  }, []);

  const initialCapture=useRef<Promise<AssemblySnapshot>|null>(null);
  /** 接口推送的项目优先于「上次记住的文件」，避免打开简易机器人时被升降台盖回去。 */
  const externalOpenRef = useRef(false);
  useEffect(() => {
    let alive=true;
    if (incomingSnapshot) { externalOpenRef.current = true; return () => { alive = false; }; }
    // 深链/外部打开已经在走（有打开的 trace）就别再读「上次项目」：既省一次 10MB 读盘，
    // 也避免它后到把正在打开的项目盖回去；更不能再 cancel 掉别人的 trace。
    if (!captureOnOpen && activeOpenPerfId()) return () => { alive = false; };
    const perfId = captureOnOpen ? 0 : beginOpenPerf("project", "上次打开的项目");
    if(captureOnOpen){setBusy(true);setMessage("正在读取当前 SolidWorks 模型的真实边界、装配层级和配合…");initialCapture.current??=readCurrent();}
    (captureOnOpen?initialCapture.current!:loadCurrentProject()).then(async s=>{if(!alive||externalOpenRef.current)return;if(s){markOpenPerf(perfId, "读取/恢复上次项目");await save(s);markOpenPerf(perfId, "写入本地库（IndexedDB）");if(!alive||externalOpenRef.current)return;setSnapshot(s);setHidden(new Set(s.components.filter(c=>c.hidden).map(c=>c.id)));void recordOpen(s, "");}else cancelOpenPerf(perfId);setMessage(s?"已打开项目":"点「更多」里的新建或打开项目；另一个窗口的项目在「窗口」里切换");}).catch(e=>{if(alive){setMessage(String(e));abortOpenPerf(perfId, String(e));}}).finally(()=>{if(alive)setBusy(false);});
    return()=>{alive=false;cancelOpenPerf(perfId);};
  },[captureOnOpen]);

  /** 反向拟合全部零件 → feudal3d 特征实体组装装配树（画出来，不依赖任何 SW 导出网格显示） */
  useEffect(() => {
    // 不在跳过时清标记：StrictMode 会把 effect 跑两遍，清掉后第二遍会多跑一次全量重建
    if (snapshot && skipRebuildFor.current === snapshot) return;
    if (!snapshot) { outlineJobSeq.current++; outlineClient.current?.dispose(); outlineClient.current = null; setRoot(null); return; }
    let cancelled = false;
    const perfId = activeOpenPerfId();
    // 真正重建场景才作废上一次的后台并集（位姿改动不换 root，不该打断它）
    const outlineJob = ++outlineJobSeq.current;
    outlineClient.current?.dispose();
    outlineClient.current = null;
    setMessage(`正在用 Feudal3D 重建 ${Object.keys(snapshot.parts).length} 个零件…`);
    const timer = window.setTimeout(() => {
      if (cancelled) return;
      void (async () => { try {
        markOpenPerf(perfId, "等待重建调度");
        for (const [key, row] of Object.entries(snapshot.parts)) {
          const existingFit = fittedCache.current.get(key);
          const needsNativeEvaluation = row.nativeBodies?.some(body => (body.operations?.length ?? 0) > 0 && !body.evaluated) ?? false;
          const evaluatedNativeBodiesReady = !needsNativeEvaluation || !!existingFit?.nativeBodies?.every(body => !(body.operations?.length) || !!body.evaluated);
          if (fittedSourceCache.current.get(key) === row && existingFit && evaluatedNativeBodiesReady) continue;
          try {
            if (row.sheet) fittedCache.current.set(key, { sheet: row.sheet, features: [], cuts: [], report: null });
            else if (row.nativeBodies) {
              const nativeBodies = await Promise.all(row.nativeBodies.map(async body => {
                if ((body.operations?.length ?? 0) > 0 && !body.evaluated) {
                  return { ...body, evaluated: await solidClient.current.evaluate(body) } as NativeBody;
                }
                return body;
              }));
              fittedCache.current.set(key, { nativeBodies, features: [], cuts: [], report: null });
            }
            else if (row.mesh) fittedCache.current.set(key, { nativeBodies: (row.bodyMeshes?.length ? row.bodyMeshes : [row.mesh]).map((m, i) => reconstructBody(m, `实体 ${i + 1}`)), features: [], cuts: [], report: null });
            else fittedCache.current.set(key, { features: [], cuts: [], report: null, error: "无网格素材" });
          } catch (e) {
            fittedCache.current.set(key, { features: [], cuts: [], report: null, error: String(e) });
          }
          fittedSourceCache.current.set(key, row);
        }
        markOpenPerf(perfId, "零件求值/拟合", `${Object.keys(snapshot.parts).length} 个零件`);
        if (cancelled) return;
        const activePartKeys = new Set(Object.keys(snapshot.parts));
        for (const key of fittedSourceCache.current.keys()) if (!activePartKeys.has(key)) {
          fittedSourceCache.current.delete(key);
          fittedCache.current.delete(key);
          const staleTemplate = scenePartTemplates.current.get(key);
          if (staleTemplate) { retiredSceneTemplates.current.push(staleTemplate.group); scenePartTemplates.current.delete(key); }
        }
        const sceneRoot = new THREE.Group();
        const templates = new Map<string,THREE.Group>();
        const nodeOf = new Map<string, THREE.Object3D>();
        const world = new Map(snapshot.components.map(c=>[c.id,siToMatrix(c.transformSI)]));
        let templateBuildMs = 0, instanceCloneMs = 0;
        const buildTiming: PartBuildTiming = { geometryMs: 0, surfaceMs: 0 };
        for (const comp of snapshot.components) {
          const node = new THREE.Group();
          node.name = comp.id;
          node.userData.componentId=comp.id;
          node.visible=!comp.suppressed;
          const parentWorld=world.get(comp.parentId);
          node.applyMatrix4(parentWorld?parentWorld.clone().invert().multiply(world.get(comp.id)!):world.get(comp.id)!);
          nodeOf.set(comp.id, node);
          if (!comp.assembly && !comp.suppressed) {
            const fitted = fittedCache.current.get(docKeyOf(comp));
            if (fitted) {
              const key=docKeyOf(comp);
              if(!templates.has(key)) {
                const cached = scenePartTemplates.current.get(key);
                // Key the scene template to the fitted result, not the source row.
                // Native bodies can gain an evaluated mesh after async feature
                // evaluation while the persisted source row stays the same.
                const templateStarted = performance.now();
                const template = cached?.source === fitted ? cached.group : buildPartGroup(fitted, buildTiming);
                if (cached?.source !== fitted) templateBuildMs += performance.now() - templateStarted;
                if (cached?.source !== fitted) {
                  if (cached) retiredSceneTemplates.current.push(cached.group);
                  scenePartTemplates.current.set(key, { source: fitted, group: template });
                }
                templates.set(key, template);
              }
              const cloneStarted = performance.now();
              const inst = templates.get(key)!.clone(true);
              inst.traverse(o => {
                o.userData.componentId = comp.id;
                if ((o as THREE.Mesh).isMesh) { const m = o as THREE.Mesh; m.material = Array.isArray(m.material) ? m.material.map(x => x.clone()) : m.material.clone(); }
              });
              node.add(inst);
              instanceCloneMs += performance.now() - cloneStarted;
            }
          }
        }
        for(const comp of snapshot.components)(nodeOf.get(comp.parentId)??sceneRoot).add(nodeOf.get(comp.id)!);
        markOpenPerf(perfId, "构建场景（三角化/分体棱线/实例化）", `${templates.size} 个零件模板 / ${snapshot.components.length} 个组件 · 模板 ${(templateBuildMs / 1000).toFixed(1)} s，实例克隆 ${(instanceCloneMs / 1000).toFixed(1)} s · 三角化 ${(buildTiming.geometryMs / 1000).toFixed(1)} s，表面网格 ${(buildTiming.surfaceMs / 1000).toFixed(1)} s（并集轮廓已移到首帧后后台算）`);
        if (!cancelled) {
          setRoot(sceneRoot);
          const parts = Object.keys(snapshot.parts).length;
          const failed = [...fittedCache.current.values()].filter(f => f.error).length;
          const sheets = [...fittedCache.current.values()].filter(f => f.sheet).length;
          const bodies=[...fittedCache.current.values()].flatMap(p=>p.nativeBodies??[]);
          const native=bodies.filter(b=>b.type==="extrusion"||b.type==="revolve"||b.type==="sprocket").length;
          setMessage(`Feudal3D 已绘制 ${snapshot.components.length} 个组件、${parts} 个零件：${sheets} 个钣金件、${native} 个参数化实体、${bodies.length-native} 个保形导入体；保留 ${snapshot.mates.length} 条配合记录${failed?`；${failed} 个零件失败`:""}${Object.values(snapshot.parts).some(p=>(p.mesh?.qMm??0)>.001)?"；旧文件精度不足，请重新读取":""}`);
          // 首帧画完后再到后台算并集棱线（519 个实体在主线程同步并集要十几秒）
          const startOutlineJob = () => {
            if (outlineJob !== outlineJobSeq.current) return;
            const plan: { key: string; bodies: NativeBody[] }[] = [];
            for (const key of Object.keys(snapshot.parts)) {
              const partsBodies = fittedCache.current.get(key)?.nativeBodies;
              if (!partsBodies) continue;
              if (partsBodies.filter((b) => !(typeof b.opacity === "number" && b.opacity < 1)).length < 2) continue;
              plan.push({ key, bodies: partsBodies });
            }
            if (!plan.length) return;
            const client = new Feudal3dOutlineClient();
            outlineClient.current = client;
            const startedAt = performance.now();
            void (async () => {
              let done = 0;
              let reportedFailure = false;
              for (const item of plan) {
                if (outlineJob !== outlineJobSeq.current) return;
                await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
                if (outlineJob !== outlineJobSeq.current) return;
                try {
                  const result = await client.outline(item.bodies);
                  if (outlineJob !== outlineJobSeq.current) return;
                  applyOutlineToInstances(nodeOf, snapshot, item.key, result);
                  done++;
                } catch (error) {
                  /* 并集失败或被取消：保留分体棱线 */
                  if (!reportedFailure && outlineJob === outlineJobSeq.current) {
                    reportedFailure = true;
                    console.warn("[Feudal3D] 后台并集棱线失败，保留分体棱线：", error);
                  }
                }
              }
              if (outlineJob === outlineJobSeq.current) {
                const seconds = ((performance.now() - startedAt) / 1000).toFixed(1);
                console.info(`[Feudal3D] 后台并集棱线完成：${done}/${plan.length} 个零件，${seconds} s`);
                appendFeudal3dLog("info", `并集轮廓后台完成 ${seconds} s`, `${done}/${plan.length} 个零件换上共面无缝棱线（首帧打开后才算，不阻塞打开）`);
              }
            })();
          };
          requestAnimationFrame(() => requestAnimationFrame(() => {
            if (outlineJob !== outlineJobSeq.current) return;
            if (perfId) {
              markOpenPerf(perfId, "首帧绘制");
              finishOpenPerf(perfId);
            }
            startOutlineJob();
          }));
        }
      } catch (e) { if (!cancelled) { setMessage(`装配绘制失败：${String(e)}`); abortOpenPerf(perfId, `装配绘制失败：${String(e)}`); } } })();
    }, 30);
    return () => { cancelled = true; window.clearTimeout(timer); };
  // Existing projects are drawn on open; pose edits are synced in place, and structural
  // edits re-enter here because applySnapshot clears skipRebuildFor when they change
  // components or part rows. The manual 重建模型 button stays as an escape hatch.
  }, [snapshot?.components, snapshot?.parts, rebuildVersion]);

  useEffect(() => {
    if (!root || !snapshot) { setInterferenceReport(null); return; }
    const requestId = ++interferenceRequest.current;
    setInterferenceReport({ status: "checking", generatedAt: new Date().toISOString(), projectName: snapshot.name, pairs: [], uncheckable: [] });
    const timer = window.setTimeout(() => {
      void (async () => {
        root.updateWorldMatrix(true, true);
        const componentById = new Map(snapshot.components.map(c => [c.id, c]));
        const active = (component: Component) => {
          let current: Component | undefined = component;
          const seen = new Set<string>();
          while (current) {
            if (current.suppressed || seen.has(current.id)) return false;
            seen.add(current.id);
            current = current.parentId ? componentById.get(current.parentId) : undefined;
          }
          return true;
        };
        const activeComponents = snapshot.components.filter(c => !c.assembly && active(c));
        const activeNames = new Map(activeComponents.map(c => [c.id, c.name]));
        const meshes: InterferenceMesh[] = [];
        for (const component of activeComponents) {
          const fitted = fittedCache.current.get(docKeyOf(component));
          if (fitted?.nativeBodies) {
            fitted.nativeBodies.forEach((body, bodyIndex) => {
              try {
                if ((body.operations?.length ?? 0) > 0 && !body.evaluated) throw new Error("实体有追加特征但没有最终求值网格");
                const geometry = body.evaluated
                  ? (() => { const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(body.evaluated!.positions, 3)); g.setIndex(body.evaluated!.indices); return g; })()
                  : bodyGeometry(body, true);
                const position = geometry.getAttribute("position"), index = geometry.index;
                if (position && position.count >= 3) meshes.push({ componentId: component.id, componentName: component.name, bodyIndex, positions: Array.from(position.array), indices: index ? Array.from(index.array) : Array.from({ length: position.count }, (_, i) => i), matrix: (nodeOfIn(root, component.id)?.matrixWorld ?? new THREE.Matrix4()).elements.slice(), source: "native" });
                else meshes.push({ componentId: component.id, componentName: component.name, bodyIndex, positions: [], indices: [], matrix: (nodeOfIn(root, component.id)?.matrixWorld ?? new THREE.Matrix4()).elements.slice(), source: "native", note: "实体网格顶点不足，无法检查" });
                geometry.dispose();
              } catch (error) {
                meshes.push({ componentId: component.id, componentName: component.name, bodyIndex, positions: [], indices: [], matrix: (nodeOfIn(root, component.id)?.matrixWorld ?? new THREE.Matrix4()).elements.slice(), source: "native", note: `实体网格构建失败：${error instanceof Error ? error.message : String(error)}` });
              }
            });
            continue;
          }
          if (fitted?.sheet) {
            meshes.push({ componentId: component.id, componentName: component.name, bodyIndex: 0, positions: [], indices: [], matrix: new THREE.Matrix4().elements.slice(), source: "sheet" });
            continue;
          }
          if (fitted?.features.length || fitted?.cuts.length) {
            meshes.push({ componentId: component.id, componentName: component.name, bodyIndex: 0, positions: [], indices: [], matrix: new THREE.Matrix4().elements.slice(), source: "legacy" });
            continue;
          }
          const row = snapshot.parts[docKeyOf(component)];
          if (row?.mesh || row?.bodyMeshes?.length) {
            const sources = row.bodyMeshes?.length ? row.bodyMeshes : row.mesh ? [row.mesh] : [];
            sources.forEach((source, bodyIndex) => {
              try {
                const decoded = decodeMesh(source);
                meshes.push({ componentId: component.id, componentName: component.name, bodyIndex, positions: decoded.positions, indices: decoded.indices, matrix: (nodeOfIn(root, component.id)?.matrixWorld ?? new THREE.Matrix4()).elements.slice(), source: "mesh" });
              } catch (error) {
                meshes.push({ componentId: component.id, componentName: component.name, bodyIndex, positions: [], indices: [], matrix: (nodeOfIn(root, component.id)?.matrixWorld ?? new THREE.Matrix4()).elements.slice(), source: "mesh", note: `导入网格解码失败：${error instanceof Error ? error.message : String(error)}` });
              }
            });
            continue;
          }
          meshes.push({ componentId: component.id, componentName: component.name, bodyIndex: -1, positions: [], indices: [], matrix: new THREE.Matrix4().elements.slice(), source: "legacy", note: `没有可检查的实体网格${fitted?.error ? `：${fitted.error}` : "（零件没有求值结果、钣金、旧式特征或导入网格）"}` });
        }
        try {
          const result = await solidClient.current.checkInterferences(meshes);
          if (requestId !== interferenceRequest.current) return;
          const rules = snapshot.interferenceRules ?? [];
          const ruleFor = (a: string, b: string) => rules.find(rule => (rule.componentA === a && rule.componentB === b) || (rule.componentA === b && rule.componentB === a));
          const names = activeNames;
          const confirmed = result.pairs.filter(pair => !ruleFor(pair.componentA, pair.componentB)).map(pair => ({ ...pair, componentAName: names.get(pair.componentA) ?? pair.componentA, componentBName: names.get(pair.componentB) ?? pair.componentB }));
          const allowed = result.pairs.flatMap(pair => {
            const rule = ruleFor(pair.componentA, pair.componentB);
            return rule ? [{ ...pair, componentAName: names.get(pair.componentA) ?? pair.componentA, componentBName: names.get(pair.componentB) ?? pair.componentB, reason: rule.reason, source: rule.source ?? "project" }] : [];
          });
          const report = { status: "complete" as const, generatedAt: new Date().toISOString(), projectName: snapshot.name, projectPath: getFeudal3dProjectFilePath(), checkedComponents: [...new Set(meshes.filter(mesh => mesh.positions.length >= 9).map(mesh => mesh.componentId))].length, confirmed, allowed, pairs: confirmed, uncheckable: result.uncheckable };
          setInterferenceReport(report);
          setMessage(`干涉检查完成：${confirmed.length} 对未声明干涉，${allowed.length} 个已声明接口，${result.uncheckable.length} 项无法检查`);
          void fetch(`${getChatProxyDefaultOrigin()}/api/feudal3d-interference`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ report, projectPath: report.projectPath }) }).catch(() => undefined);
        } catch (error) {
          if (requestId !== interferenceRequest.current) return;
          const report = { status: "error" as const, generatedAt: new Date().toISOString(), projectName: snapshot.name, projectPath: getFeudal3dProjectFilePath(), checkedComponents: 0, confirmed: [], allowed: [], pairs: [], uncheckable: [{ componentId: "", bodyIndex: -1, reason: error instanceof Error ? error.message : String(error) }] };
          setInterferenceReport(report);
          void fetch(`${getChatProxyDefaultOrigin()}/api/feudal3d-interference`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ report, projectPath: report.projectPath }) }).catch(() => undefined);
        }
      })();
    }, 40);
    return () => { window.clearTimeout(timer); interferenceRequest.current++; };
  }, [root, snapshot?.components, snapshot?.parts, snapshot?.interferenceRules, rebuildVersion]);

  function syncExistingSceneTransforms(s: AssemblySnapshot, exceptId = "") {
    if (!root) return;
    const byId = new Map(s.components.map(c => [c.id, c]));
    for (const comp of s.components) {
      if (comp.id === exceptId) continue;
      const node = nodeOfIn(root, comp.id);
      if (!node) continue;
      const parent = comp.parentId ? byId.get(comp.parentId) : undefined;
      const local = parent
        ? worldMatrix(parent.transformSI).invert().multiply(worldMatrix(comp.transformSI))
        : worldMatrix(comp.transformSI);
      local.decompose(node.position, node.quaternion, node.scale);
      node.visible = !comp.suppressed;
      node.updateMatrix();
    }
    root.updateWorldMatrix(true, true);
  }

  async function applySnapshot(s: AssemblySnapshot, keep?: { mateId?: string; selectedId?: string }, share = true) {
    const perfId = activeOpenPerfId();
    markOpenPerf(perfId, "接收快照/校验");
    validate(s);
    await save(s);
    if (perfId) markOpenPerf(perfId, "写入本地库（IndexedDB）", `${s.components.length} 个组件 / ${Object.keys(s.parts).length} 个零件`);
    if (share) shareSnapshot();
    else {
      cancelShare();
      const filePath = getFeudal3dProjectFilePath();
      if (filePath) notePublishedProject(filePath, s);
      markOpenPerf(perfId, "发布状态准备");
    }
    // Apply pose changes to existing nodes in place. Structural edits (components or
    // part rows changed) drop skipRebuildFor so the scene effect regenerates the tree;
    // rebuilds keep the camera (View only re-places it on first draw / fit / isolate).
    syncExistingSceneTransforms(s);
    const structural = sceneStructureChanged(snapshotRef.current, s);
    skipRebuildFor.current = structural ? null : s;
    if (structural) setRebuildVersion(v => v + 1);
    snapshotRef.current = s;
    setSnapshot(s);
    if (keep?.selectedId) setSelected(keep.selectedId);
    else { setSelected(""); setIsolated(null); }
    setMateId(keep?.mateId ?? "");
    setMateDraft(null);
    setHidden(new Set(s.components.filter(c => c.hidden).map(c => c.id)));
  }
  function remember(cur: AssemblySnapshot) {
    setHistory(h => (h[h.length - 1] === cur ? h : [...h.slice(-29), cur]));
    setFuture([]);
  }
  async function accept(s: AssemblySnapshot, keep?: { mateId?: string; selectedId?: string }, share = true) { const cur = snapshotRef.current; if (cur) remember(cur); await applySnapshot(s, keep, share); }
  async function undoStep() {
    if (busy) return;
    const prev = history[history.length - 1];
    if (!prev) { setMessage("没有可还原的上一步"); return; }
    const cur = snapshotRef.current;
    setHistory(h => h.slice(0, -1));
    if (cur) setFuture(f => [...f.slice(-29), cur]);
    try { await applySnapshot(prev); if (JSON.stringify(cur?.purchased ?? []) !== JSON.stringify(prev.purchased ?? [])) schedulePurchasedFlush(); setMessage("已还原上一步"); } catch (e) { setMessage(String(e)); }
  }
  async function redoStep() {
    if (busy) return;
    const next = future[future.length - 1];
    if (!next) { setMessage("没有可恢复的下一步"); return; }
    const cur = snapshotRef.current;
    setFuture(f => f.slice(0, -1));
    if (cur) setHistory(h => (h[h.length - 1] === cur ? h : [...h.slice(-29), cur]));
    try { await applySnapshot(next); if (JSON.stringify(cur?.purchased ?? []) !== JSON.stringify(next.purchased ?? [])) schedulePurchasedFlush(); setMessage("已恢复上一步"); } catch (e) { setMessage(String(e)); }
  }
  function ghostIds(): string[] {
    return multiSelectedIds.size ? [...multiSelectedIds] : selected ? [selected] : [];
  }
  function componentIsGhost(id: string): boolean {
    if (!snapshot) return ghost.has(id);
    const byId = new Map(snapshot.components.map(c => [c.id, c]));
    let current = byId.get(id);
    const seen = new Set<string>();
    while (current && !seen.has(current.id)) {
      if (ghost.has(current.id)) return true;
      seen.add(current.id);
      current = current.parentId ? byId.get(current.parentId) : undefined;
    }
    return false;
  }
  function toggleGhostIds(ids: string[]) {
    if (!ids.length) { setMessage("先在模型或装配树里选中零件，再透明化"); return; }
    const allOn = ids.every(id => ghost.has(id));
    setGhost(old => {
      const next = new Set(old);
      for (const id of ids) allOn ? next.delete(id) : next.add(id);
      return next;
    });
    const names = ids.map(id => snapshot?.components.find(c => c.id === id)?.name ?? id);
    const shown = names.slice(0, 3).join("、");
    const extra = names.length > 3 ? ` 等 ${names.length} 件` : "";
    setMessage(allOn ? `已取消透明：${shown}${extra}` : `已透明化：${shown}${extra}`);
  }
  function exportAssembly3mf() {
    if (!root || !snapshot) { setMessage("没有可导出的模型"); return; }
    const names = new Map(snapshot.components.map(c => [c.id, c.name]));
    const objects = assembly3mfMeshes(root, names);
    if (!objects.length) { setMessage("没有可导出的实体"); return; }
    const stem = fileStem3mf(snapshot.name || "装配");
    download3mf(`${stem}.3mf`, objects);
    setMessage(`已导出 ${stem}.3mf，共 ${objects.length} 个网格`);
  }
  function exportAssemblyStl() {
    if (!root || !snapshot) { setMessage("没有可导出的模型"); return; }
    const names = new Map(snapshot.components.map(c => [c.id, c.name]));
    const objects = assembly3mfMeshes(root, names);
    if (!objects.length) { setMessage("没有可导出的实体"); return; }
    const saved = downloadStl(fileStem3mf(snapshot.name || "装配"), objects);
    setMessage(objects.length === 1 ? `已导出 ${saved}` : `已导出 ${saved}，里面 ${objects.length} 个 STL，每个实体一个文件`);
  }
  function toggleGhostSelected() { toggleGhostIds(ghostIds()); }
  /** 选中件（含子装配全部后代）合成一个 STL 发服务端切片，读回打印时间/用料估算 */
  async function estimatePrintTime(comp: Component) {
    if (!root || !snapshot || printEstimateBusy) return;
    const ids = new Set<string>([comp.id]);
    let grew = true;
    while (grew) {
      grew = false;
      for (const c of snapshot.components) if (c.parentId && ids.has(c.parentId) && !ids.has(c.id)) { ids.add(c.id); grew = true; }
    }
    root.updateWorldMatrix(true, true);
    const objects: Mesh3mf[] = [];
    root.traverse(obj => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh || mesh.userData.isCut || !ids.has(String(mesh.userData.componentId || ""))) return;
      let node: THREE.Object3D | null = mesh;
      while (node) { if (!node.visible) return; node = node.parent; }
      let matrix = mesh.matrixWorld;
      if (!comp.assembly) {
        const componentId = String(mesh.userData.componentId || "");
        let owner: THREE.Object3D | null = mesh;
        while (owner && !(owner.name === componentId && owner.userData.componentId === componentId)) owner = owner.parent;
        if (owner) matrix = owner.matrixWorld.clone().invert().multiply(mesh.matrixWorld);
      }
      const item = meshFromGeometry(comp.name, mesh.geometry, matrix, false);
      if (item) objects.push(item);
    });
    if (!objects.length) { setMessage("这个零件没有可切的实体网格"); return; }
    let totalV = 0, totalT = 0;
    for (const m of objects) { totalV += m.vertices.length; totalT += m.triangles.length; }
    const vertices = new Float32Array(totalV), triangles = new Uint32Array(totalT);
    let vo = 0, to = 0;
    for (const m of objects) {
      const base = vo / 3;
      vertices.set(m.vertices, vo); vo += m.vertices.length;
      for (let i = 0; i < m.triangles.length; i++) triangles[to + i] = m.triangles[i] + base;
      to += m.triangles.length;
    }
    // 超床预检：切片器对放不下的件直接拒绝（顶盖 303×241 > 256×256 实测）
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (let i = 0; i < vertices.length; i += 3) {
      const x = vertices[i], y = vertices[i + 1], z = vertices[i + 2];
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
      if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
    }
    const bw = maxX - minX, bd = maxY - minY, bh = maxZ - minZ;
    if (bw > 256 || bd > 256 || bh > 256) {
      setPrintEstimate({ id: comp.id, text: `超出热床：件 ${bw.toFixed(0)}×${bd.toFixed(0)}×${bh.toFixed(0)}mm，Centauri Carbon 热床 256×256×256，一盘放不下，得拆件` });
      return;
    }
    const stl = buildStl({ name: comp.name, vertices, triangles });
    let bin = "";
    for (let i = 0; i < stl.length; i += 0x8000) bin += String.fromCharCode(...stl.subarray(i, i + 0x8000));
    setPrintEstimateBusy(true);
    setPrintEstimate({ id: comp.id, text: "切片估算中（约十几秒到一分钟）…" });
    try {
      const payload = JSON.stringify({ stl: btoa(bin), name: comp.name });
      // 同源优先；失败（网络错 / 404 / 非业务错误的 5xx）换 :8794 直连——5173 页的 8787
      // 可能是启动时加载的旧模块没这个路由，代理也可能有 body 上限，直连最稳
      const origins = [getChatProxyDefaultOrigin()];
      if (!isCapacitorNative() && typeof window !== "undefined") {
        const direct = `${window.location.protocol}//${window.location.hostname}:8794`;
        if (!origins.includes(direct)) origins.push(direct);
      }
      let lastError = "";
      for (const origin of origins) {
        try {
          const res = await fetch(`${origin}/api/feudal3d-print-time`, {
            method: "POST", headers: { "Content-Type": "application/json" }, body: payload,
          });
          const data = await res.json().catch(() => null) as { ok?: boolean; error?: string; message?: string; time?: string; grams?: number } | null;
          if (res.ok && data?.ok) {
            setPrintEstimate({ id: comp.id, text: `约 ${data.time || "?"} · 用料 ${data.grams || "?"}g（0.2mm 标准档 PLA）` });
            return;
          }
          lastError = `估算失败：${data?.error || data?.message || `HTTP ${res.status}`}`;
          if (data && "ok" in data && !data.ok) break; // 本接口的业务错误（切片失败等）不换源
        } catch (e) {
          lastError = `估算失败：${e instanceof Error ? e.message : String(e)}`;
        }
      }
      setPrintEstimate({ id: comp.id, text: lastError || "估算失败" });
    } finally {
      setPrintEstimateBusy(false);
    }
  }
  /** 进入/退出移动模式（左上角「观察|移动」、菜单与 Esc 共用） */
  function enterMoveMode() {
    if (moveMode) return;
    if (motorMode) exitMotorMode();
    setMoveMode(true);
    setMessage("移动模式：青绿色零件可动——点选后按住拖动，或用右上角 XYZ 按钮精确平移/旋转；灰色已固定。Esc 或点「观察」退出");
  }
  function exitMoveMode() {
    if (!moveMode) return;
    setMoveMode(false);
    setMessage("已退出移动模式");
  }
  /** 进入/退出电机模式（左上角「观察|移动|电机」、菜单与 Esc 共用）。有电机时自动开始仿真。 */
  function enterMotorMode() {
    if (motorMode) return;
    exitMoveMode();
    setMotorMode(true);
    const count = snapshotRef.current?.motors?.length ?? 0;
    if (count) startMotorSim();
    else setMessage("电机模式：点浮动零件绑定旋转变量，它会按设定速度自转做仿真；Esc 或点「观察」退出");
  }
  function exitMotorMode() {
    if (!motorMode) return;
    stopMotorSim();
    setMotorMode(false);
    setMotorAxisPick(null);
    setMessage("已退出电机模式");
  }
  /** 运动件有效行程：显式限位 > 碰撞实测 > 不限 */
  const motorLimitOf = (m: AssemblyMotor) => {
    const phys = motorPhysLimits.current.get(m.id);
    return { lo: m.minDeg ?? phys?.minDeg ?? -Infinity, hi: m.maxDeg ?? phys?.maxDeg ?? Infinity };
  };
  /** 组件的零件本地碰撞网格（半透明参考件不参与） */
  function componentLocalMeshes(comp: Component): { positions: number[]; indices: number[] }[] {
    const fitted = fittedCache.current.get(docKeyOf(comp));
    if (fitted?.nativeBodies) {
      const out: { positions: number[]; indices: number[] }[] = [];
      for (const body of fitted.nativeBodies) {
        if (typeof body.opacity === "number" && body.opacity < 1) continue;
        if (/孔位/.test(body.name ?? "")) continue; // 蓝色安装孔标记管是示意件非实体材料，扫掠会假碰撞
        try {
          if (body.evaluated) out.push({ positions: body.evaluated.positions, indices: body.evaluated.indices });
          else {
            const g = bodyGeometry(body, true);
            const p = g.getAttribute("position"), i = g.index;
            if (p && p.count >= 3) out.push({ positions: Array.from(p.array), indices: i ? Array.from(i.array) : Array.from({ length: p.count }, (_, k) => k) });
            g.dispose();
          }
        } catch { /* 单 body 失败跳过 */ }
      }
      return out;
    }
    const row = (snapshotRef.current ?? snapshot)?.parts[docKeyOf(comp)];
    const sources = row?.bodyMeshes?.length ? row.bodyMeshes : row?.mesh ? [row.mesh] : [];
    return sources.flatMap(source => { try { const d = decodeMesh(source); return [{ positions: d.positions, indices: d.indices }]; } catch { return []; } });
  }
  /** 后台 Worker 实体扫掠：给每个电机测出真实碰撞行程 */
  async function measureMotorRanges() {
    const truth = snapshotRef.current;
    if (!truth?.motors?.length) return;
    const requestId = ++motorRangeReq.current;
    const actives = truth.components.filter(c => !c.assembly && !c.suppressed);
    const meshesBy = new Map<string, { positions: number[]; indices: number[] }[]>();
    for (const c of actives) meshesBy.set(c.id, componentLocalMeshes(c));
    const rules = truth.interferenceRules ?? [];
    const ruled = (a: string, b: string) => rules.some(r => (r.componentA === a && r.componentB === b) || (r.componentA === b && r.componentB === a));
    const results = await Promise.all(truth.motors.map(async m => {
      // 铰链连杆（四杆）整体连动：单独转这一个零件、把别的杆当死物去扫，量出来的是「销钉一转就撞连杆」的假行程。
      // 这类电机不预扫，碰撞交给运行中的实时检查。
      if (hingePinAxis(truth, m.componentId)) return [m.id, undefined] as const;
      const comp = actives.find(c => c.id === m.componentId);
      const movingIds = new Set([m.componentId, ...(m.componentIds ?? [])]);
      // 随动件各按自身 transformSI 放世界系（各件局部系不同，不能共用 baseMatrix）；
      // baseMatrix 用单位阵，rotAt 只做绕支点纯增量旋转。
      const moving = actives.filter(c => movingIds.has(c.id) && !c.fixed).flatMap(c => {
        const wm = worldMatrix(c.transformSI);
        return (meshesBy.get(c.id) ?? []).map(mesh => {
          const v = new THREE.Vector3(), pos: number[] = [];
          for (let i = 0; i < mesh.positions.length; i += 3) { v.set(mesh.positions[i], mesh.positions[i + 1], mesh.positions[i + 2]).applyMatrix4(wm); pos.push(v.x, v.y, v.z); }
          return { positions: pos, indices: mesh.indices };
        });
      });
      if (!moving.length) return [m.id, undefined] as const;
      const statics = actives.filter(c => !movingIds.has(c.id) && !ruled(m.componentId, c.id))
        .flatMap(c => (meshesBy.get(c.id) ?? []).map(mesh => ({ name: c.name, positions: mesh.positions, indices: mesh.indices, matrix: worldMatrix(c.transformSI).elements.slice() })));
      const base = worldMatrix(m.baseTransformSI);
      const pivot = m.pivotSI ? new THREE.Vector3(m.pivotSI[0] * 1000, m.pivotSI[1] * 1000, m.pivotSI[2] * 1000) : new THREE.Vector3().setFromMatrixPosition(base); // pivotSI 存米、扫掠算毫米
      try {
        const result = await solidClient.current.travelRange({ moving, statics, baseMatrix: new THREE.Matrix4().identity().elements.slice(), axis: motorAxisVector(m).toArray() as [number, number, number], pivot: [pivot.x, pivot.y, pivot.z], maxDeg: 180 });
        return [m.id, result] as const;
      } catch { return [m.id, undefined] as const; }
    }));
    if (requestId !== motorRangeReq.current) return;
    motorPhysLimits.current.clear();
    const notes: string[] = [];
    for (const [id, result] of results) {
      if (!result) continue;
      motorPhysLimits.current.set(id, result);
      const m = truth.motors.find(x => x.id === id);
      const contact = [result.minContact, result.maxContact].filter(Boolean).join("/");
      notes.push(`「${m?.name}」${result.minDeg.toFixed(0)}°~${result.maxDeg.toFixed(0)}°${contact ? `（撞到 ${contact}）` : ""}`);
    }
    const linked = truth.motors.filter(m => hingePinAxis(truth, m.componentId)).length;
    const parts = [
      ...(notes.length ? [`碰撞行程实测：${notes.join("，")}`] : []),
      ...(linked ? [`${linked} 个电机带的是铰链连杆机构：不预扫行程，运行中实时查碰撞`] : []),
      ...(!notes.length && !linked ? ["碰撞检测已开，但没有可测量的闭合实体，电机自由转"] : []),
    ];
    setMessage(parts.join("；"));
  }
  /** 动作栏/零件栏共用：选中件对应的电机——主件直选或主件落在选中子装配里；
   *  选中的是没主机的叶子件时，取包含它的最小运动组（最近驱动源，如脚掌→膝）。 */
  function motorsForSelected(): AssemblyMotor[] {
    const motors = snapshotRef.current?.motors ?? [];
    const comps = snapshotRef.current?.components ?? [];
    const sel = new Set(multiSelectedIds.size ? [...multiSelectedIds] : selected ? [selected] : []);
    if (!sel.size) return [];
    const parentOf = (id: string) => comps.find(c => c.id === id)?.parentId ?? "";
    const hit = new Set<string>();
    for (const m of motors)
      for (let cur: string | undefined = m.componentId; cur; cur = parentOf(cur) || undefined)
        if (sel.has(cur)) { hit.add(m.id); break; }
    for (const id of sel) {
      if (motors.some(m => m.componentId === id)) continue;
      let best: AssemblyMotor | null = null, bestSize = Infinity;
      for (const m of motors) {
        if (hit.has(m.id)) continue;
        const set = new Set([m.componentId, ...(m.componentIds ?? [])]);
        if (set.has(id) && set.size < bestSize) { best = m; bestSize = set.size; }
      }
      if (best) hit.add(best.id);
    }
    return motors.filter(m => hit.has(m.id));
  }
  function startMotorSim(ids?: Iterable<string>) {
    if (motorPlayingRef.current) return;
    motorOffsets.current.clear();
    motorDirections.current.clear();
    motorStalled.current.clear();
    motorPausedRef.current = false;
    setMotorPaused(false);
    setMotorRuns(ids ?? (snapshotRef.current?.motors ?? []).map(m => m.id));
    motorPlayingRef.current = true;
    setMotorPlaying(true);
    motorIgnoredPairs.current.clear();
    setMotorHit(null);
    motorHitReq.current++;
    motorLastClear.current = null;
    motorSimRef.current = null;
    if (motorCollide) void measureMotorRanges();
    setMessage(`电机仿真运行中：各旋转变量按设定速度自转，停止后零件回到原姿态${motorCollide ? "；撞上别的零件会退回碰撞前并提示" : ""}`);
  }
  /** 暂停：停在当前位姿（不清角度/场景变换），继续接着转，停止才回原姿态 */
  /** 当前在动的电机及其角度，如「曲柄转速」127° */
  function motorAngleText() {
    return (snapshotRef.current?.motors ?? []).filter(m => motorRunRef.current.has(m.id))
      .map(m => `「${m.name}」${(m.angleDeg + (motorOffsets.current.get(m.id) ?? 0)).toFixed(0)}°`).join("，");
  }
  function pauseMotorSim() {
    if (!motorPlayingRef.current) return;
    motorPlayingRef.current = false;
    setMotorPlaying(false);
    motorPausedRef.current = true;
    setMotorPaused(true);
    const angles = motorAngleText();
    setMessage(`仿真已暂停${angles ? `：${angles}` : ""}——「继续」接着转，「停止」回原姿态`);
  }
  function resumeMotorSim() {
    if (!motorPausedRef.current) return;
    motorPausedRef.current = false;
    setMotorPaused(false);
    motorPlayingRef.current = true;
    setMotorPlaying(true);
    setMessage("电机仿真继续运行");
  }
  function stopMotorSim() {
    if (!motorPlayingRef.current && !motorPausedRef.current) return;
    motorPlayingRef.current = false;
    motorPausedRef.current = false;
    setMotorPlaying(false);
    setMotorPaused(false);
    motorOffsets.current.clear();
    motorDirections.current.clear();
    motorStalled.current.clear();
    motorHitReq.current++;
    setMotorHit(null);
    motorSimRef.current = null;
    setMotorRuns([]);
    const cur = snapshotRef.current;
    if (cur) syncExistingSceneTransforms(cur);
    setMessage("仿真已停止，零件回到原姿态");
  }
  /** 动作栏按钮：没在放就单播这个动作；在放时点同钮暂停，点别的切换播放对象 */
  function toggleMotorRun(m: AssemblyMotor) {
    if (!motorPlayingRef.current) { startMotorSim([m.id]); return; }
    if (motorRunRef.current.has(m.id)) {
      const next = new Set(motorRunRef.current);
      next.delete(m.id);
      motorOffsets.current.delete(m.id);
      motorDirections.current.delete(m.id);
      if (!next.size) { stopMotorSim(); return; }
      setMotorRuns(next);
      return;
    }
    setMotorRuns([m.id]);
  }
  /** 每帧推进各旋转变量：从真值快照算绝对目标角（含铰链四杆求解），只写场景节点不写快照 */
  function motorTick(dt: number) {
    if (!motorPlayingRef.current) return;
    const truth = snapshotRef.current;
    if (!truth?.motors?.length) return;
    const step = Math.min(dt, 0.1);
    let sim: AssemblySnapshot = truth;
    // 按运动链深度排序：父级(偏航)先落位，子级(髋/膝)才能用父级当前角算自己的轴
    const ordered = [...truth.motors].sort((a, b) => motorChainDepth(truth, a) - motorChainDepth(truth, b));
    for (const m of ordered) {
      if (motorRunRef.current.size && !motorRunRef.current.has(m.id)) continue;
      const speed = m.speedDegPerSec ?? 60;
      if (!speed) continue;
      const dir = motorDirections.current.get(m.id) ?? 1;
      const offset = (motorOffsets.current.get(m.id) ?? 0) + speed * dir * step;
      let target = m.angleDeg + offset;
      const { lo, hi } = motorLimitOf(m);
      if (target < lo || target > hi) {
        motorDirections.current.set(m.id, -dir); // 到机械限位反弹
        target = Math.min(hi, Math.max(lo, target));
      }
      const applied = applyMotorAngle(sim, m, target);
      if (!applied) {
        if (!motorStalled.current.has(m.id)) { motorStalled.current.add(m.id); setMessage(`电机「${m.name}」到极限转不动，已停住`); }
        continue;
      }
      motorStalled.current.delete(m.id);
      motorOffsets.current.set(m.id, applied.motor.angleDeg - m.angleDeg);
      sim = { ...applied.snapshot, motors: (applied.snapshot.motors ?? []).map(x => x.id === m.id ? applied.motor : x) };
    }
    if (sim !== truth) syncExistingSceneTransforms(sim);
    motorSimRef.current = sim;
    scheduleMotorHitCheck();
  }
  motorTickRef.current = motorTick;
  const pairKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);
  /** 零件的局部包围盒（缓存）；没有可检查的实体返回 null */
  function componentLocalBox(comp: Component): THREE.Box3 | null {
    let box = localBoxCache.current.get(comp.id);
    if (!box) {
      box = new THREE.Box3();
      const v = new THREE.Vector3();
      for (const mesh of componentLocalMeshes(comp))
        for (let i = 0; i < mesh.positions.length; i += 3) { v.set(mesh.positions[i], mesh.positions[i + 1], mesh.positions[i + 2]); box.expandByPoint(v); }
      if (box.isEmpty()) return null;
      localBoxCache.current.set(comp.id, box);
    }
    return box.clone();
  }
  /**
   * 运行中的实时碰撞检查：把当前位姿送去后台 Worker 求交。一次只跑一件，回来接着排下一件；
   * 先用包围盒筛出「可能相交、且至少一件在动」的零件对，大装配不至于把全部网格发去后台。
   * 撞上了：退回最近一个确认没碰撞的位姿、暂停、把相撞的零件选中最上方弹提示条（回弹 / 忽略这一对 / 复位）。
   */
  function scheduleMotorHitCheck() {
    if (!motorCollide || motorHitBusy.current || !motorPlayingRef.current) return;
    const sim = motorSimRef.current, truth = snapshotRef.current;
    if (!sim || !truth?.motors?.length) return;
    const runIds = motorRunRef.current;
    const moving = new Set(truth.motors.filter(m => !runIds.size || runIds.has(m.id)).flatMap(m => [m.componentId, ...(m.componentIds ?? [])]));
    if (!moving.size) return;
    const rules = truth.interferenceRules ?? [];
    const excused = (a: string, b: string) => motorIgnoredPairs.current.has(pairKey(a, b))
      || rules.some(r => (r.componentA === a && r.componentB === b) || (r.componentA === b && r.componentB === a));
    const comps = sim.components.filter(c => !c.assembly && !c.suppressed && !hidden.has(c.id));
    const boxes = new Map<string, THREE.Box3>();
    for (const c of comps) { const local = componentLocalBox(c); if (local) boxes.set(c.id, local.applyMatrix4(worldMatrix(c.transformSI))); }
    const involved = new Set<string>();
    for (let i = 0; i < comps.length; i++) for (let j = i + 1; j < comps.length; j++) {
      const a = comps[i], b = comps[j];
      if ((!moving.has(a.id) && !moving.has(b.id)) || excused(a.id, b.id)) continue;
      const ba = boxes.get(a.id), bb = boxes.get(b.id);
      if (ba && bb && ba.intersectsBox(bb)) { involved.add(a.id); involved.add(b.id); }
    }
    if (!involved.size) { rememberClearPose(sim); return; }
    const meshes: InterferenceMesh[] = [];
    for (const c of comps) {
      if (!involved.has(c.id)) continue;
      componentLocalMeshes(c).forEach((mesh, bodyIndex) => meshes.push({ componentId: c.id, componentName: c.name, bodyIndex, positions: mesh.positions, indices: mesh.indices, matrix: worldMatrix(c.transformSI).elements.slice(), source: "native" }));
    }
    const requestId = motorHitReq.current;
    motorHitBusy.current = true;
    solidClient.current.checkInterferences(meshes).then(result => {
      motorHitBusy.current = false;
      if (requestId !== motorHitReq.current) return; // 已经停止或重新开跑，这个结果作废
      const names = new Map(sim.components.map(c => [c.id, c.name]));
      const pairs = result.pairs.filter(pair => !excused(pair.componentA, pair.componentB))
        .map(pair => ({ a: pair.componentA, b: pair.componentB, volumeMm3: pair.volumeMm3, text: `「${names.get(pair.componentA) ?? pair.componentA}」撞上「${names.get(pair.componentB) ?? pair.componentB}」` }));
      if (!pairs.length) { rememberClearPose(sim); scheduleMotorHitCheck(); return; }
      const back = motorLastClear.current;
      if (back) {
        motorOffsets.current = new Map(back.offsets);
        motorDirections.current = new Map(back.directions);
        syncExistingSceneTransforms({ ...truth, components: back.components });
        motorSimRef.current = { ...truth, components: back.components };
      }
      motorPlayingRef.current = false;
      setMotorPlaying(false);
      motorPausedRef.current = true;
      setMotorPaused(true);
      setSelected(""); setMultiSelectedIds(new Set(pairs.flatMap(pair => [pair.a, pair.b])));
      const angles = motorAngleText();
      const text = pairs.map(pair => pair.text).join("；");
      const how = back ? "已退回碰撞前并暂停" : "起始位置就有干涉，已暂停";
      setMotorHit({ pairs, angles });
      setMessage(`碰撞：${text}${angles ? `（${angles}）` : ""}——${how}`);
    }).catch(() => { motorHitBusy.current = false; });
  }
  function rememberClearPose(sim: AssemblySnapshot) {
    motorLastClear.current = { components: sim.components.map(c => ({ ...c })), offsets: new Map(motorOffsets.current), directions: new Map(motorDirections.current) };
  }
  /** 碰撞提示条：回弹——整个仿真倒着转，从碰撞点退回去 */
  function bounceMotorHit() {
    for (const m of snapshotRef.current?.motors ?? []) motorDirections.current.set(m.id, -(motorDirections.current.get(m.id) ?? 1));
    setMotorHit(null); setMultiSelectedIds(new Set());
    resumeMotorSim();
  }
  /** 碰撞提示条：忽略这一对——这次运行里不再查它，接着转 */
  function ignoreMotorHit() {
    if (motorHit) for (const pair of motorHit.pairs) motorIgnoredPairs.current.add(pairKey(pair.a, pair.b));
    setMotorHit(null); setMultiSelectedIds(new Set());
    resumeMotorSim();
  }
  /** 碰撞提示条：复位——停止仿真，零件回原姿态 */
  function dismissMotorHit() {
    setMotorHit(null); setMultiSelectedIds(new Set());
    stopMotorSim();
  }
  /** 进入/退出测量（K 键与菜单共用） */
  function toggleMeasurePlanes() {
    if (measurePlanes) { setMeasurePlanes(false); setMeasureItems([]); setMessage("已退出测量"); }
    else { setMeasurePlanes(true); setMeasureItems([]); setMeasurePickLines(false); setMateId(""); setMessage("测量：点面。单个圆柱面显示直径；需要边线时打开「选线」"); }
  }
  useEffect(() => registerFeudal3dGamepadBack(() => {
    if (purchasedOpen) { setPurchasedOpen(false); return true; }
    if (recentOpen) { setRecentOpen(false); return true; }
    if (arrayOpen) { setArrayOpen(false); return true; }
    if (mateDraft) { cancelCreateMate(); return true; }
    if (measurePlanes) { setMeasurePlanes(false); setMeasureItems([]); setMessage("已退出测量"); return true; }
    if (mateListComponentId) { setMateListComponentId(""); setComponentMateQuery(""); setSelectedMateIds(new Set()); return true; }
    if (mateId) { setMateId(""); return true; }
    if (multiSelectMode) { setMultiSelectMode(false); return true; }
    if (motorAxisPick) { setMotorAxisPick(null); setMessage("已取消转轴拾取"); return true; }
    if (motorMode) { exitMotorMode(); return true; }
    return false;
  }), [purchasedOpen, recentOpen, arrayOpen, mateDraft, measurePlanes, mateListComponentId, mateId, multiSelectMode, motorMode, motorAxisPick]);
  useEffect(() => {
    const actions: Feudal3dGamepadMenuAction[] = [
      { id: "fit", label: "适应窗口", group: "视图", run: () => setFit(f => f + 1) },
      { id: "views", label: "视图定向", group: "视图", run: () => window.dispatchEvent(new Event(FEUDAL3D_OPEN_VIEWS)) },
      { id: "proj", label: persp ? "切换到正交" : "切换到透视", group: "视图", run: () => setPersp(p => !p) },
      { id: "studio", label: studio ? "关闭影棚渲染" : "影棚渲染", group: "视图", run: () => setStudio(s => !s) },
      { id: "view", label: "查看模式", group: "视图", run: () => { exitMoveMode(); exitMotorMode(); } },
      { id: "move", label: moveMode ? "退出移动" : "移动模式", group: "视图", run: () => { if (moveMode) exitMoveMode(); else enterMoveMode(); } },
      { id: "motor-mode", label: motorMode ? "退出电机" : "电机模式", group: "视图", run: () => { if (motorMode) exitMotorMode(); else enterMotorMode(); } },
      { id: "ghost", label: ghostIds().length && ghostIds().every(id => ghost.has(id)) ? "取消透明" : "透明所选", group: "视图", disabled: ghostIds().length === 0, run: () => toggleGhostSelected() },
      { id: "ghost-clear", label: "恢复全部实体", group: "视图", disabled: ghost.size === 0, run: () => { setGhost(new Set()); setMessage("已恢复全部实体"); } },
      { id: "export-3mf", label: "导出 3MF", group: "文件", disabled: !root, run: () => exportAssembly3mf() },
      { id: "export-stl", label: "导出 STL", group: "文件", disabled: !root, run: () => exportAssemblyStl() },
      { id: "tree", label: treeOpen ? "收起模型树" : "模型树", group: "视图", run: () => setTreeOpen(on => !on) },
      { id: "models", label: modelsOpen ? "关闭模型列表" : "项目模型列表", group: "视图", run: () => setModelsOpen(on => !on) },
      { id: "undo", label: "还原上一步", group: "项目", disabled: busy || history.length === 0, run: () => { void undoStep(); } },
      { id: "redo", label: "恢复上一步", group: "项目", disabled: busy || future.length === 0, run: () => { void redoStep(); } },
      { id: "sketch-to-3d", label: sketchTo3dOpen ? "关闭手绘转 3D" : "手绘转 3D", group: "项目", run: () => { onToggleSketchTo3d?.(); } },
      { id: "devin-chat", label: devinChatOpen ? "关闭 AI 对话 Devin" : "AI 对话 Devin", group: "项目", run: () => { onToggleDevinChat?.(); } },
      { id: "back", label: "返回建模", group: "项目", run: () => onClose() },
      { id: "capture", label: busy ? "读取中…" : "读取 SW 装配", group: "项目", disabled: busy, run: () => { void capture(); } },
      { id: "new-project", label: "新建项目", group: "项目", disabled: busy, run: () => { void createProject(); } },
      { id: "open", label: "打开项目", group: "项目", disabled: busy, run: () => { void openProjectFromDisk(); } },
      { id: "recent", label: recentOpen ? "关闭最近项目" : "最近项目", group: "项目", disabled: busy, run: () => setRecentOpen(open => !open) },
      { id: "new-window", label: "新窗口", group: "窗口", disabled: busy, run: () => { if (!openAnotherFeudal3dWindow()) setMessage("浏览器拦住了新窗口"); } },
      ...windowItems("窗口").map((item) => ({
        id: item.id,
        label: item.label,
        group: "窗口" as const,
        disabled: item.disabled,
        run: item.run,
      })),
      { id: "save", label: "保存项目", group: "项目", disabled: !snapshot || busy || projectDocReadOnly(snapshot), run: () => { void saveProjectToDisk(); } },
      { id: "close-project", label: "关闭项目", group: "项目", disabled: busy || (!snapshot && !projectFilePath), run: () => { void closeProject(); } },
      { id: "purchased", label: purchasedOpen ? "关闭外购清单" : `外购清单（${snapshot?.purchased?.length ?? 0}）`, group: "项目", disabled: busy, run: () => setPurchasedOpen(open => !open) },
      { id: "copy", label: "复制模型", group: "项目", disabled: !snapshot || busy, run: () => onCopyModel?.() },
      { id: "paste", label: "粘贴模型", group: "项目", disabled: busy, run: () => onPasteModel?.() },
      { id: "new-part", label: "新建普通模型", group: "项目", disabled: busy, run: () => { void createOrdinary(); } },
      { id: "insert", label: "插入普通模型", group: "项目", disabled: busy || !snapshot?.components.some(c => !c.assembly), run: () => { void insertOrdinary(); } },
      { id: "import-step", label: "导入 STEP", group: "项目", disabled: busy || !snapshot, run: () => stepUpload.current?.click() },
      { id: "array", label: arrayOpen ? "关闭零件阵列" : "零件阵列", group: "项目", disabled: busy || !snapshot?.components.some(c => !c.assembly), run: () => { setArrayPartIds(selected && snapshot?.components.some(c => c.id === selected && !c.assembly) ? new Set([selected]) : new Set()); setArrayOpen(open => !open); } },
      { id: "multi", label: multiSelectMode ? "完成多选" : "多选模型", group: "项目", disabled: busy || !snapshot?.components.some(c => !c.assembly) || !!mateDraft || moveMode, run: () => { if (multiSelectMode) setMultiSelectMode(false); else { setMultiSelectedIds(new Set()); setSelected(""); setMateId(""); setMultiSelectMode(true); setMessage("多选模式已开启，请在模型或装配树中选择两件模型"); } } },
      { id: "rebuild", label: "重建模型", group: "项目", disabled: !snapshot || busy, run: () => { skipRebuildFor.current = null; setRebuildVersion(v => v + 1); } },
      { id: "clear-multi", label: "清空多选", group: "项目", disabled: multiSelectedIds.size === 0, run: () => { setMultiSelectedIds(new Set()); setSelected(""); setMateId(""); setMessage("已清空多选"); } },
      { id: "mate", label: mateDraft ? "取消新建配合" : "新建配合", group: "配合", disabled: busy || !snapshot?.components.some(c => !c.assembly), run: () => { if (mateDraft) cancelCreateMate(); else beginCreateMate(); } },
      { id: "measure", label: measurePlanes ? "完成测量" : "测量", group: "配合", disabled: !root || busy, run: () => toggleMeasurePlanes() },
      { id: "gap", label: "测量间距", group: "配合", disabled: busy || multiSelectedIds.size !== 2 || !root, run: () => { void measureSelectedDistance(); } },
      { id: "motor-run", label: motorPlaying ? "停止电机仿真" : "运行电机仿真", group: "电机", disabled: !(snapshot?.motors?.length ?? 0), run: () => { if (motorPlaying) stopMotorSim(); else startMotorSim(); } },
      { id: "motor-collide", label: motorCollide ? "碰撞检测：开" : "碰撞检测：关", group: "电机", disabled: !(snapshot?.motors?.length ?? 0), run: () => { const next = !motorCollide; setMotorCollide(next); if (next) void measureMotorRanges(); else { motorPhysLimits.current.clear(); setMessage("碰撞检测已关闭，电机自由旋转（可能穿模）"); } } },
    ];
    actions.push({ id: "pose-save", label: multiSelectedIds.size ? `保存位姿快照（选中 ${multiSelectedIds.size} 件）` : "保存位姿快照", group: "项目", disabled: !snapshot || busy || projectDocReadOnly(snapshot), run: () => { const name = window.prompt("快照名称", `快照 ${(snapshot?.snapshots?.length ?? 0) + 1}`)?.trim(); if (name) void savePoseSnapshot(name); } });
    for (const s of snapshot?.snapshots ?? []) {
      actions.push(
        { id: `pose-open-${s.id}`, label: `▶ ${s.name}`, group: "快照", disabled: busy, run: () => { void applyPoseSnapshot(s.id); } },
        { id: `pose-del-${s.id}`, label: `删除「${s.name}」`, group: "快照", disabled: busy, run: () => deletePoseSnapshot(s.id) },
      );
    }
    if (measurePlanes) {
      actions.push({ id: "measure-lines", label: measurePickLines ? "关闭选线" : "开启选线", group: "配合", run: () => { setMeasurePickLines(on => { const next = !on; setMessage(next ? "选线已开：点模型会选最近的边线" : "选线已关：点模型会选面，圆柱面显示直径"); return next; }); } });
      actions.push({ id: "measure-clear", label: "清空测量", group: "配合", disabled: measureItems.length === 0, run: () => { setMeasureItems([]); setMessage(measurePickLines ? "已清空，请点边线" : "已清空，请点平面或圆柱面"); } });
    }
    if (mateDraft) {
      for (const opt of MATE_TYPE_OPTIONS) {
        actions.push({ id: `mate-type-${opt.type}`, label: mateDraft.type === opt.type ? `· ${opt.label}` : opt.label, group: "配合", run: () => chooseMateType(opt) });
      }
      if (mateDraft.type === "swMateDISTANCE") {
        const dist = mateDraft.dimensionMm ?? 0;
        actions.push(
          { id: "dist-dec", label: `距离 −（${dist}）`, group: "配合", run: () => setMateDraft(d => d ? { ...d, dimensionMm: Math.max(0, (d.dimensionMm ?? 0) - 1) } : d) },
          { id: "dist-inc", label: "距离 ＋", group: "配合", run: () => setMateDraft(d => d ? { ...d, dimensionMm: (d.dimensionMm ?? 0) + 1 } : d) },
        );
      }
      if (mateDraft.type === "swMateCOINCIDENT" || mateDraft.type === "feudal3dCENTER") {
        const slots = mateDraft.type === "feudal3dCENTER" ? 4 : 2;
        for (let i = 0; i < slots; i++) actions.push({ id: `mate-clear-${i}`, label: `清空第${i + 1}面`, group: "配合", disabled: !mateDraft.faces[i], run: () => clearMateFace(i) });
        actions.push(
          { id: "mate-clear-all", label: "全部清空配合面", group: "配合", disabled: !mateDraft.faces.length, run: () => clearMateFace("all") },
          { id: "mate-ok", label: mateDraft.type === "feudal3dCENTER" ? "确定居中" : "确定配合", group: "配合", disabled: mateDraft.faces.length < slots, run: () => { const center = mateDraft.type === "feudal3dCENTER"; void finishCreateMate(mateDraft.faces[0].componentId, mateDraft.faces[center ? 2 : 1].componentId, mateDraft); } },
        );
      }
    }
    const chosen = snapshot?.mates.find(m => m.id === mateId);
    if (chosen && !mateDraft) {
      actions.push(
        { id: "mate-align", label: "配合同向", group: "配合", disabled: busy || !mateCanReverse(chosen) || !chosen.alignment.includes("ANTI"), run: () => { void reverseSelectedMate(); } },
        { id: "mate-anti", label: "配合反向", group: "配合", disabled: busy || !mateCanReverse(chosen), run: () => { void reverseSelectedMate(); } },
        { id: "mate-del", label: "删除配合", group: "配合", disabled: busy, run: () => { void deleteSelectedMate(chosen.id); } },
        { id: "mate-close", label: "关闭配合", group: "配合", run: () => setMateId("") },
      );
    }
    if (mateListComponentId && snapshot) {
      const mates = snapshot.mates.filter(m => m.entities.some(e => e.componentId === mateListComponentId));
      actions.push(
        { id: "mates-close", label: "关闭配合列表", group: "配合", run: () => { setMateListComponentId(""); setComponentMateQuery(""); setSelectedMateIds(new Set()); } },
        { id: "mates-all", label: "全选当前配合", group: "配合", disabled: mates.length === 0, run: () => setSelectedMateIds(new Set(mates.map(m => m.id))) },
        { id: "mates-none", label: "清空配合选择", group: "配合", disabled: selectedMateIds.size === 0, run: () => setSelectedMateIds(new Set()) },
        { id: "mates-del", label: `删除所选配合（${selectedMateIds.size}）`, group: "配合", disabled: busy || selectedMateIds.size === 0, run: () => { void deleteCheckedMates(); } },
      );
      for (const mate of mates) actions.push({ id: `mate-pick-${mate.id}`, label: mateId === mate.id ? `· ${mate.name}` : mate.name, group: "配合", run: () => { setMateId(mate.id); setIsolated(null); } });
    }
    const comp = snapshot?.components.find(c => c.id === selected);
    if (comp && !mateDraft) {
      const parent = comp.parentId ? snapshot?.components.find(c => c.id === comp.parentId) : undefined;
      const locked = snapshot ? lockedMoveChannels(snapshot, comp.id, !ignoreMateConstraints) : new Set<MoveChannel>();
      actions.push(
        { id: "fix", label: comp.fixed ? "设为浮动" : "设为固定", group: "零件", disabled: busy, run: () => { void setComponentFixed(comp.id, !comp.fixed); } },
        { id: "parent", label: parent ? "选上一级" : "回顶层", group: "零件", run: () => selectParent() },
        { id: "copy-name", label: "复制零件名", group: "零件", run: () => { void copyFeudal3dText(feudal3dPartNameOf(comp.name, comp.path)); } },
        { id: "view-mates", label: "查看配合", group: "零件", run: () => { setMateListComponentId(comp.id); setComponentMateQuery(""); setSelectedMateIds(new Set()); } },
        { id: "isolate", label: isolated ? "返回整机" : "单独查看", group: "零件", run: () => { setIsolated(isolated ? null : comp.id); setFit(v => v + 1); } },
        { id: "comp-ghost", label: ghost.has(comp.id) ? "取消透明" : "透明此零件", group: "零件", run: () => toggleGhostIds([comp.id]) },
        { id: "comp-del", label: multiSelectedIds.size > 1 ? `删除所选模型（${multiSelectedIds.size}）` : comp.assembly ? "删除子装配" : "删除零件", group: "零件", disabled: busy, run: () => { void deleteSelected(); } },
        { id: "comp-clear", label: "取消选择", group: "零件", run: () => { setSelected(""); setMultiSelectedIds(new Set()); setIsolated(null); } },
        { id: "free-move", label: ignoreMateConstraints ? "· 自由移动" : "按配合限制", group: "姿态", run: () => setIgnoreMateConstraints(v => !v) },
        { id: "apply-abs", label: "应用绝对坐标", group: "姿态", disabled: busy || !root, run: () => { void applyAbsoluteCoordinates(comp.id); } },
      );
      const part = !comp.assembly ? fittedCache.current.get(docKeyOf(comp)) : undefined;
      if (part?.sheet) actions.push({ id: "edit-sheet", label: "钣金编辑", group: "零件", run: () => onOpenPart?.({ name: comp.name, features: [], sheet: part.sheet, partKey: docKeyOf(comp), sourcePath: snapshot!.sourcePath, capturedAt: snapshot!.capturedAt }) });
      if (part?.nativeBodies) actions.push({ id: "edit-native", label: "去建模编辑", group: "零件", run: () => onOpenPart?.({ name: comp.name, features: [], nativeBodies: part.nativeBodies!.map(copyNativeBody), partKey: docKeyOf(comp), sourcePath: snapshot!.sourcePath, capturedAt: snapshot!.capturedAt }) });
      if (part && !part.nativeBodies && !part.sheet) actions.push({ id: "edit-feat", label: "去建模编辑", group: "零件", run: () => onOpenPart?.({ name: comp.name, features: part.features }) });
      const channels: MoveChannel[] = ["tx", "ty", "tz", "rx", "ry", "rz"];
      for (const channel of channels) {
        const label = `${channel.startsWith("r") ? "转" : "移"}${channel.slice(1).toUpperCase()}`;
        actions.push({ id: `axis-${channel}`, label: moveChannel === channel ? `· ${label}` : label, group: "姿态", disabled: locked.has(channel), run: () => setMoveChannel(channel) });
      }
      const step = moveChannel.startsWith("r") ? 5 : 1;
      const big = moveChannel.startsWith("r") ? 15 : 10;
      const nudge = (amount: number) => {
        const axis = moveChannel.slice(1) as "x" | "y" | "z";
        const delta = moveChannel.startsWith("r") ? rotationStep(comp.id, axis, amount) : translationStep(comp.id, axis, amount);
        if (delta) finishContinuousMove(comp.id, delta, moveChannel.startsWith("r") ? "手柄旋转" : "手柄平移", moveChannel);
      };
      actions.push(
        { id: "nudge-neg", label: moveChannel.startsWith("r") ? `转 −${step}°` : `移 −${step} mm`, group: "姿态", disabled: busy || !root, run: () => nudge(-step) },
        { id: "nudge-pos", label: moveChannel.startsWith("r") ? `转 ＋${step}°` : `移 ＋${step} mm`, group: "姿态", disabled: busy || !root, run: () => nudge(step) },
        { id: "nudge-neg-big", label: moveChannel.startsWith("r") ? `转 −${big}°` : `移 −${big} mm`, group: "姿态", disabled: busy || !root, run: () => nudge(-big) },
        { id: "nudge-pos-big", label: moveChannel.startsWith("r") ? `转 ＋${big}°` : `移 ＋${big} mm`, group: "姿态", disabled: busy || !root, run: () => nudge(big) },
      );
      const motors = (snapshot?.motors ?? []).filter(m => m.componentId === comp.id);
      if (!motors.length) actions.push({ id: "motor-bind", label: "绑定旋转变量", group: "电机", disabled: busy || comp.fixed, run: () => { void bindMotor(comp.id); } });
      for (const motor of motors) {
        const axes: MotorAxis[] = ["x", "y", "z"];
        const nextAxis = axes[(axes.indexOf(motor.axis) + 1) % axes.length]!;
        actions.push(
          { id: `motor-axis-${motor.id}`, label: `电机轴 ${motor.axisVecSI ? "自定义" : motor.axis.toUpperCase()}`, group: "电机", disabled: busy, run: () => { void retargetMotorAxis(motor, nextAxis); } },
          { id: `motor-axispick-${motor.id}`, label: "转轴取圆柱面", group: "电机", disabled: busy, run: () => { setMotorAxisPick(motor.id); setMessage(`拾取转轴：点「${comp.name}」或相邻件上的圆柱面（销孔/圆盘），其轴心线作转轴、圆心作支点；Esc 取消`); } },
          { id: `motor-att-${motor.id}`, label: multiSelectedIds.size ? `挂多选件到电机（${multiSelectedIds.size} 件）` : motor.componentIds?.length ? `挂件 ${motor.componentIds.length} 个（Ctrl+点多选后重挂）` : "挂多选件到电机", group: "电机", disabled: busy || !multiSelectedIds.size, run: () => { void attachMotorComponents(motor, [...multiSelectedIds]); } },
          { id: `motor-det-${motor.id}`, label: "清空电机挂件", group: "电机", disabled: busy || !motor.componentIds?.length, run: () => { void attachMotorComponents(motor, []); } },
          { id: `motor-dec-${motor.id}`, label: `角度 −（${motor.angleDeg}°）`, group: "电机", disabled: busy, run: () => { void setMotorAngle(motor, motor.angleDeg - 5); } },
          { id: `motor-inc-${motor.id}`, label: "角度 ＋", group: "电机", disabled: busy, run: () => { void setMotorAngle(motor, motor.angleDeg + 5); } },
          { id: `motor-off-${motor.id}`, label: "解除电机", group: "电机", disabled: busy, run: () => { void unbindMotor(motor.id); } },
        );
      }
    }
    if (arrayOpen && snapshot) {
      actions.push(
        { id: "array-all", label: "阵列全选零件", group: "项目", run: () => setArrayPartIds(new Set(snapshot.components.filter(c => !c.assembly).map(c => c.id))) },
        { id: "array-none", label: "阵列清空", group: "项目", run: () => setArrayPartIds(new Set()) },
        { id: "array-x", label: arrayAxis === "x" ? "· 阵列 X" : "阵列 X", group: "项目", run: () => setArrayAxis("x") },
        { id: "array-y", label: arrayAxis === "y" ? "· 阵列 Y" : "阵列 Y", group: "项目", run: () => setArrayAxis("y") },
        { id: "array-z", label: arrayAxis === "z" ? "· 阵列 Z" : "阵列 Z", group: "项目", run: () => setArrayAxis("z") },
        { id: "array-gap-dec", label: `间距 −（${arraySpacing}）`, group: "项目", run: () => setArraySpacing(String(Math.max(0.001, (Number(arraySpacing) || 0) - 1))) },
        { id: "array-gap-inc", label: "间距 ＋", group: "项目", run: () => setArraySpacing(String((Number(arraySpacing) || 0) + 1)) },
        { id: "array-n-dec", label: `数量 −（${arrayCount}）`, group: "项目", run: () => setArrayCount(String(Math.max(2, (Number(arrayCount) || 2) - 1))) },
        { id: "array-n-inc", label: "数量 ＋", group: "项目", run: () => setArrayCount(String(Math.min(200, (Number(arrayCount) || 2) + 1))) },
        { id: "array-cancel", label: "取消阵列", group: "项目", run: () => setArrayOpen(false) },
        { id: "array-ok", label: "创建阵列装配体", group: "项目", disabled: busy || !arrayPartIds.size, run: () => { void createArray(); } },
      );
      for (const part of snapshot.components.filter(c => !c.assembly)) {
        actions.push({
          id: `array-part-${part.id}`,
          label: arrayPartIds.has(part.id) ? `· ${part.name}` : part.name,
          group: "项目",
          run: () => setArrayPartIds(old => { const next = new Set(old); if (next.has(part.id)) next.delete(part.id); else next.add(part.id); return next; }),
        });
      }
    }
    for (const item of snapshot?.components ?? []) {
      actions.push({ id: `pick-${item.id}`, label: selected === item.id ? `· ${item.name}` : item.name, group: "零件", run: () => pickComponent(item.id) });
      actions.push({
        id: `vis-${item.id}`,
        label: hidden.has(item.id) ? `显示 ${item.name}` : `隐藏 ${item.name}`,
        group: "零件",
        disabled: item.suppressed,
        run: () => setHidden(old => { const next = new Set(old); if (next.has(item.id)) next.delete(item.id); else next.add(item.id); return next; }),
      });
    }
    return registerFeudal3dGamepadMenu("assembly", actions);
  }, [persp, studio, moveMode, motorMode, motorPlaying, treeOpen, modelsOpen, busy, history.length, future.length, onClose, selected, multiSelectedIds, ghost, snapshot, root, recentOpen, purchasedOpen, arrayOpen, arrayPartIds, arrayAxis, arraySpacing, arrayCount, mateDraft, mateId, measurePlanes, measurePickLines, measureItems.length, multiSelectMode, isolated, ignoreMateConstraints, moveChannel, mateListComponentId, selectedMateIds, hidden, onCopyModel, onPasteModel, onOpenPart, otherWindows, selfInstance, projectFilePath, sketchTo3dOpen, onToggleSketchTo3d, devinChatOpen, onToggleDevinChat]);

  // 接口弹入的项目快照（ZCode POST → server 待办 → Feudal3dPage 轮询 → 这里打开）
  useEffect(() => {
    if (incomingSnapshot === null || incomingSnapshot === undefined) return;
    externalOpenRef.current = true;
    let alive = true;
    const perfId = activeOpenPerfId() || beginOpenPerf("project", String((incomingSnapshot as { name?: unknown }).name ?? "外部推送的装配"));
    void (async () => {
      try {
        const snap = validate(incomingSnapshot);
        await accept(snap, undefined, false);
        if (/\.f3d\.json$/i.test(snap.sourcePath)) rememberProjectPath(snap.sourcePath);
        await recordOpen(snap, focusPartId);
        if (alive) setMessage("已通过接口打开项目");
      } catch (e) {
        if (alive) setMessage(`接口打开项目失败：${String(e)}`);
        abortOpenPerf(perfId, `接口打开项目失败：${String(e)}`);
      } finally {
        onIncomingConsumed?.();
      }
    })();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [incomingSnapshot]);
  async function readCurrent(){const r=await swBridgeRequest({action:"capture_feudal3d_assembly"},{userInitiated:true}) as unknown as {success:boolean;message:string;data:unknown};if(!r.success)throw new Error(r.message);return validate(r.data);}
  async function capture() {
    if (busy) return; setBusy(true); setMessage("正在从 SolidWorks 读取层级、配合和零件特征素材，请稍候…");
    try { const r = await swBridgeRequest({ action: "capture_feudal3d_assembly" }, { userInitiated: true }) as unknown as { success: boolean; message: string; data: unknown }; if (!r.success) throw new Error(r.message); const incoming = validate(r.data); const kept = snapshotRef.current?.purchased ?? []; if (!incoming.purchased?.length && kept.length) incoming.purchased = kept.map(row => ({ ...row })); await accept(incoming); } catch (e) { setMessage(String(e)); } finally { setBusy(false); }
  }
  async function closeProject() {
    if (busy) return;
    const current = snapshotRef.current;
    const savedPath = getFeudal3dProjectFilePath();
    if (!current && !savedPath) { setMessage("当前没有打开的项目"); return; }
    if (!window.confirm("关闭当前项目？尚未保存的修改不会保留。项目文件和最近项目记录不会删除。")) return;
    setBusy(true);
    cancelShare();
    window.clearTimeout(purchasedSaveTimer.current);
    purchasedDirty.current = false;
    snapshotRef.current = null;
    setSnapshot(null);
    setRoot(null);
    setFeudal3dProjectFilePath("");
    setProjectFilePath("");
    setHistory([]);
    setFuture([]);
    setSelected("");
    setMateId("");
    setHidden(new Set());
    setGhost(new Set());
    setMultiSelectMode(false);
    setMultiSelectedIds(new Set());
    setSelectedMateIds(new Set());
    setMateDraft(null);
    setMeasurePlanes(false);
    setMeasurePickLines(false);
    setMeasureItems([]);
    setIsolated(null);
    setTreeOpen(false);
    setModelsOpen(false);
    setRecentOpen(false);
    setPurchasedOpen(false);
    setArrayOpen(false);
    setArrayPartIds(new Set());
    setMateListComponentId("");
    setComponentMateQuery("");
    setMoveMode(false);
    stopMotorSim();
    setMotorMode(false);
    setFeatureFocus(null);
    setInterferenceReport(null);
    skipRebuildFor.current = null;
    try {
      await clearCurrentSnapshot();
      const session = await saveFeudal3dOpenSession({
        instance: getInstanceId(),
        kind: "empty",
        name: "",
        path: "",
        activePartId: "",
        parts: [],
      });
      onOpenRecordedRef.current?.(session);
      setMessage("已关闭项目；项目文件和最近项目记录已保留");
    } catch (error) {
      setMessage(`项目已关闭，但清理恢复记录失败：${error instanceof Error ? error.message : String(error)}`);
    } finally {
      setBusy(false);
    }
  }

  async function createProject() {
    if (busy) return;
    const current = snapshotRef.current;
    const savedPath = getFeudal3dProjectFilePath();
    if (current && (current.components.length > 0 || current.mates.length > 0 || (current.purchased?.length ?? 0) > 0 || savedPath)) {
      if (!window.confirm("新建会关掉当前项目。还没保存的修改不会保留。继续？")) return;
    }
    const name = window.prompt("项目名称", "未命名项目")?.trim();
    if (!name) return;
    try {
      const next = emptySnapshot();
      next.name = name;
      const saved = await savePastedFeudal3dProject(next, name);
      await accept(next);
      setProjectFilePath(saved.path);
      await recordOpen(next, "");
      setMultiSelectedIds(new Set());
      setMultiSelectMode(false);
      setSelectedMateIds(new Set());
      setGhost(new Set());
      setMeasurePlanes(false);
      setMeasureItems([]);
      setArrayOpen(false);
      setMateListComponentId("");
      setComponentMateQuery("");
      setMoveMode(false);
      stopMotorSim();
      setMotorMode(false);
      setRecentOpen(false);
      setMessage(`已新建项目「${name}」，并记为最近项目：${saved.path}`);
    } catch (e) { setMessage(String(e)); }
  }
  function defaultOrdinaryName(s: AssemblySnapshot | null) {
    const n = 1 + (s?.components.filter(c => c.path.startsWith("feudal3d:")).length ?? 0);
    return `零件${n}`;
  }
  async function createOrdinary() {
    if (busy) return;
    const name = window.prompt("新普通模型名称", defaultOrdinaryName(snapshot))?.trim();
    if (!name) return;
    try {
      const { snapshot: next, component } = addOrdinaryComponent(snapshot ?? emptySnapshot(), name, []);
      await accept(next);
      setMessage(`已在项目中新建「${component.name}」，正在打开编辑…`);
      onOpenPart?.({ name: component.name, features: [], nativeBodies: [], partKey: docKeyOf(component), sourcePath: next.sourcePath, capturedAt: next.capturedAt });
    } catch (e) { setMessage(String(e)); }
  }
  async function openProjectAt(p: string) {
    if (busy) return;
    setBusy(true);
    const perfId = beginOpenPerf("project", p.split(/[\\/]/).pop() || p);
    try {
      const text = await readFeudal3dProjectText(p);
      markOpenPerf(perfId, "读取项目文件", `${(text.length / 1048576).toFixed(2)} MB`);
      await noteFeudal3dFileStat(p);
      const snap = validate(JSON.parse(text));
      markOpenPerf(perfId, "解析 JSON/校验");
      await accept(snap, undefined, false);
      rememberProjectPath(p);
      await recordOpen(snap, "");
      setRecentOpen(false);
      setMessage(`已打开 ${p}`);
    } catch (e) {
      abortOpenPerf(perfId, String(e));
      setMessage(String(e));
    } finally {
      setBusy(false);
    }
  }

  async function openProjectFromDisk() {
    if (busy) return;
    const api = getElectronApi();
    if (api?.openFile) {
      try {
        const p = await api.openFile({
          title: "打开 Feudal3D 项目",
          defaultPath: getFeudal3dProjectFilePath() || undefined,
          filters: [{ name: "Feudal3D 项目", extensions: ["json"] }],
        });
        if (!p) return;
        await openProjectAt(p);
      } catch (e) {
        setMessage(String(e));
      }
      return;
    }
    upload.current?.click();
  }

  function commitPurchased(items: PurchasedItem[], pushHistory: boolean): boolean {
    const cur = snapshotRef.current;
    if (!cur) { setMessage("请先打开或新建项目，外购清单记在项目里"); return false; }
    if (pushHistory) remember(cur);
    const next: AssemblySnapshot = { ...cur, purchased: items };
    snapshotRef.current = next;
    purchasedDirty.current = true;
    setSnapshot(next);
    schedulePurchasedFlush();
    return true;
  }
  async function savePoseSnapshot(name: string) {
    const cur = snapshotRef.current;
    if (!cur) { setMessage("先打开项目再存快照"); return; }
    if (projectDocReadOnly(cur)) {
      setMessage(formatProjectReadOnlyMessage(projectReadOnlyNote(cur)));
      return;
    }
    // Ctrl+点选 / 多选模式选中的模型：快照只记这些件（选中子装配会展开到它全部零件后代），存完立即只显示它们
    const scope = multiSelectedIds.size ? [...multiSelectedIds] : null;
    const scoped = scope ? new Set(cur.components.filter(c => {
      if (c.assembly) return false;
      return scope.some(id => {
        if (c.id === id || c.id.startsWith(id + "/")) return true;
        let node: Component | undefined = c;
        while (node?.parentId) {
          if (node.parentId === id) return true;
          node = cur.components.find(x => x.id === node!.parentId);
        }
        return false;
      });
    }).map(c => c.id)) : null;
    const poses = Object.fromEntries(cur.components.filter(c => !c.assembly && c.transformSI && !hidden.has(c.id) && !c.hidden && (!scoped || scoped.has(c.id))).map(c => [c.id, c.transformSI!.slice()]));
    if (scoped && !Object.keys(poses).length) { setMessage("选中的模型里没有可保存位姿的零件"); return; }
    const entry = { id: `pose-${Date.now().toString(36)}`, name, poses };
    const snapshots = [...(cur.snapshots ?? []).filter(s => s.name !== name), entry];
    if (scoped) {
      const next: AssemblySnapshot = { ...cur, snapshots, components: cur.components.map(c => c.assembly ? c : { ...c, hidden: !poses[c.id] }) };
      try { validate(next); } catch (e) { setMessage(String(e)); return; }
      await accept(next, { selectedId: selected || undefined });
      setMessage(`已存快照「${name}」，只显示选中的 ${Object.keys(poses).length} 件`);
      return;
    }
    const next: AssemblySnapshot = { ...cur, snapshots };
    remember(cur);
    snapshotRef.current = next;
    setSnapshot(next);
    void save(next);
    setMessage(`已存快照「${name}」（${Object.keys(poses).length} 件位姿）`);
  }
  async function applyPoseSnapshot(id: string) {
    const cur = snapshotRef.current;
    const snap = cur?.snapshots?.find(s => s.id === id);
    if (!cur || !snap) return;
    const next: AssemblySnapshot = {
      ...cur,
      components: cur.components.map(c => {
        const pose = snap.poses[c.id];
        if (pose) return { ...c, transformSI: pose.slice(), hidden: false };
        return c.assembly ? c : { ...c, hidden: true };
      }),
    };
    try { validate(next); } catch (e) { setMessage(String(e)); return; }
    await accept(next);
    setHidden(new Set(next.components.filter(c => c.hidden).map(c => c.id)));
    setMessage(`已切到快照「${snap.name}」，只显示快照内 ${Object.keys(snap.poses).length} 件`);
  }
  function deletePoseSnapshot(id: string) {
    const cur = snapshotRef.current;
    if (!cur) return;
    const next: AssemblySnapshot = { ...cur, snapshots: (cur.snapshots ?? []).filter(s => s.id !== id) };
    remember(cur);
    snapshotRef.current = next;
    setSnapshot(next);
    void save(next);
    setMessage("已删除快照");
  }
  function schedulePurchasedFlush() {
    purchasedDirty.current = true;
    window.clearTimeout(purchasedSaveTimer.current);
    purchasedSaveTimer.current = window.setTimeout(() => { void flushPurchased(); }, 500);
  }
  async function flushPurchased() {
    const live = snapshotRef.current;
    if (!live || !purchasedDirty.current) return;
    purchasedDirty.current = false;
    try { await save(live); }
    catch (e) { purchasedDirty.current = true; setMessage(`外购清单没写入本机缓存：${e instanceof Error ? e.message : String(e)}`); return; }
    const filePath = getFeudal3dProjectFilePath();
    const latest = snapshotRef.current ?? live;
    if (filePath) {
      try { await writeOpenFeudal3dProject(filePath, latest); }
      catch (e) { setMessage(`外购清单已记在本窗口，写入项目文件失败：${e instanceof Error ? e.message : String(e)}`); }
    }
    if (snapshotRef.current !== latest) {
      purchasedDirty.current = true;
      void flushPurchased();
    }
  }
  async function saveProjectToDisk() {
    if (!snapshot || busy) return;
    if (projectDocReadOnly(snapshot)) {
      setMessage(formatProjectReadOnlyMessage(projectReadOnlyNote(snapshot)));
      return;
    }
    const suggested = `${(snapshot.name || "未命名项目").replace(/\.[^.]+$/, "")}.f3d.json`;
    try {
      let p = getFeudal3dProjectFilePath();
      const api = getElectronApi();
      if (!p && api?.saveFile) {
        p = (await api.saveFile({
          title: "保存 Feudal3D 项目",
          defaultPath: suggested,
          filters: [{ name: "Feudal3D 项目", extensions: ["json"] }],
        })) ?? "";
        if (p) rememberProjectPath(p);
      }
      if (p) {
        window.clearTimeout(purchasedSaveTimer.current);
        purchasedDirty.current = false;
        const wres = await writeOpenFeudal3dProject(p, snapshotRef.current ?? snapshot);
        setMessage(wres.synced ? `已保存 ${p}` : `已保存到手机 ${p}（未连上电脑，电脑上还是旧版本）`);
        return;
      }
      if (isCapacitorNative()) {
        // App：没有打开的文件时直接落手机（联网存进电脑 my_data，断网存手机本地库）
        const saved = await savePastedFeudal3dProject(snapshotRef.current ?? snapshot, suggested.replace(/\.f3d\.json$/i, ""), "");
        setMessage(saved.message);
        return;
      }
      downloadJson(suggested, snapshot);
      setMessage("已下载项目文件；请用「打开项目」选磁盘上的 .f3d.json，工程图 DXF 才会写到同一文件夹");
    } catch (e) {
      setMessage(String(e));
    }
  }

  function cancelCreateMate() {
    setMateDraft(null);
    setMessage("已取消新建配合");
  }
  function beginCreateMate() {
    if (busy || !snapshot) { setMessage("请先打开或新建项目"); return; }
    const parts = snapshot.components.filter(c => !c.assembly);
    if (parts.length < 2) { setMessage("至少需要两个零件才能新建配合"); return; }
    setMoveMode(false); // 配合选面/选件与移动拖拽冲突，先退出移动模式
    stopMotorSim();
    setMotorMode(false);
    setMultiSelectMode(false);
    setMultiSelectedIds(new Set());
    setMateDraft({ type: "", label: "", picks: [], faces: [] });
    setMateId("");
    setSelected("");
    setIsolated(null);
    setMessage("请在右上角选择配合类型，包括居中配合");
  }
  function chooseMateType(opt: { label: string; type: string }) {
    setMateDraft({
      type: opt.type,
      label: opt.label,
      picks: [],
      faces: [],
      ...(opt.type === "swMateDISTANCE" ? { dimensionMm: 0 } : {}),
    });
    setMessage(opt.type === "swMateCOINCIDENT" || opt.type === "feudal3dCENTER"
      ? `已选类型「${opt.label}」。请在模型上选择平面${opt.type === "feudal3dCENTER" ? "（先同一零件两个面，再另一零件两个面）" : ""}`
      : `已选类型「${opt.label}」，请点选第一个零件`);
  }
  /** 面属于零件里哪个实体/特征（nativeBodies[bodyIndex].name），用于点面后的归属显示 */
  function faceBodyName(face: MateFacePick | undefined): string {
    if (!face) return "";
    const comp = snapshot?.components.find(c => c.id === face.componentId);
    const bodies = comp ? snapshot?.parts?.[docKeyOf(comp)]?.nativeBodies : undefined;
    return bodies?.[face.bodyIndex ?? 0]?.name ?? "";
  }
  function faceSlotText(face: MateFacePick | undefined) {
    if (!face) return "未选择";
    const name = snapshot?.components.find(c => c.id === face.componentId)?.name ?? face.componentId;
    const body = faceBodyName(face);
    const kind = face.kind === "plane" ? "平面" : face.kind === "cylinder" ? "圆柱面" : "曲面";
    return `${name}${body && body !== name ? ` · ${body}` : ""} · ${kind}`;
  }
  function clearMateFace(which: number | "all") {
    if (!mateDraft) return;
    if (which === "all") {
      setMateDraft({ ...mateDraft, picks: [], faces: [] });
      setMessage("已清空所选面，请重新点选平面");
      return;
    }
    const faces = mateDraft.type === "feudal3dCENTER"
      ? mateDraft.faces.slice(0, which)
      : mateDraft.faces.filter((_, i) => i !== which);
    setMateDraft({ ...mateDraft, picks: [...new Set(faces.map(f => f.componentId))], faces });
    setMessage(`已清空该面，还需选择 ${mateDraft.type === "feudal3dCENTER" ? 4 - faces.length : 2 - faces.length} 个平面`);
  }
  async function finishCreateMate(aId: string, bId: string, draft: { type: string; label: string; faces: MateFacePick[]; dimensionMm?: number }) {
    if (!snapshot) return;
    const a = snapshot.components.find(c => c.id === aId);
    const b = snapshot.components.find(c => c.id === bId);
    const dimensionSI = draft.type === "swMateDISTANCE" && draft.dimensionMm != null && Number.isFinite(draft.dimensionMm)
      ? draft.dimensionMm / 1000
      : undefined;
    const faces = (draft.type === "feudal3dCENTER" && draft.faces.length === 4) || (draft.type === "swMateCOINCIDENT" && draft.faces.length === 2) ? draft.faces : undefined;
    try {
      const actualAId = draft.type === "feudal3dCENTER" ? centerMateGroupRoot(snapshot, [draft.faces[0], draft.faces[1]]) ?? aId : aId;
      const actualBId = draft.type === "feudal3dCENTER" ? centerMateGroupRoot(snapshot, [draft.faces[2], draft.faces[3]]) ?? bId : bId;
      const { snapshot: next, mate, movedId } = addMateBetween(snapshot, actualAId ?? aId, actualBId ?? bId, draft.type, dimensionSI, faces);
      await accept(next);
      setMateId(mate.id);
      setTreeOpen(true);
      const moved = movedId ? next.components.find(c => c.id === movedId) : undefined;
      setMessage(`已新建配合「${mate.name}」（${draft.label}）：${a?.name} ↔ ${b?.name}${moved ? draft.type === "feudal3dCENTER" ? `，已将「${moved.name}」移到两面组的等距中间` : `，已将「${moved.name}」${moved.assembly ? "整组装配体" : ""}贴到第一面` : ""}`);
    } catch (e) { setMessage(String(e)); }
    finally { setMateDraft(null); }
  }
  function setComponentHidden(id: string, hide: boolean) {
    const comp = snapshot?.components.find(c => c.id === id);
    if (!comp || comp.suppressed) return;
    setHidden(old => {
      const next = new Set(old);
      if (hide) next.add(id); else next.delete(id);
      return next;
    });
    setMessage(hide ? `已隐藏「${comp.name}」。指针放回原处按 Shift+Tab 可重新显示` : `已显示「${comp.name}」`);
  }
  function setComponentGhost(id: string, on: boolean) {
    const comp = snapshot?.components.find(c => c.id === id);
    if (!comp || comp.suppressed) return;
    let changed = false;
    setGhost(old => {
      if (old.has(id) === on) return old;
      changed = true;
      const next = new Set(old);
      if (on) next.add(id); else next.delete(id);
      return next;
    });
    if (!changed) return;
    setMessage(on ? `已透明化「${comp.name}」。指针放回原处按 Shift+Tab 可还原` : `已还原「${comp.name}」`);
  }
  function pickComponent(id: string, additive = false) {
    setFeatureFocus(null);
    if (moveMode) {
      if (!id || !snapshot) return;
      let target = id;
      try { target = assemblyMoveTarget(snapshot, id); } catch { setMessage("请先选中一个零件"); return; }
      if (!canMoveComponent(target)) return;
      setSelected(target);
      setMateId("");
      if (isolated && target) setIsolated(target);
      const picked = snapshot.components.find(c => c.id === id);
      const comp = snapshot.components.find(c => c.id === target);
      if (comp && picked && target !== id) setMessage(`「${picked.name}」在子装配「${comp.name}」内，使用右上角 XYZ 按钮精确平移或旋转该子装配`);
      else if (target !== selected) setMessage(`已选中「${comp?.name ?? target}」，可使用右上角 XYZ 按钮精确平移或旋转`);
      return;
    }
    if (motorMode && !additive) {
      if (!id) { setSelected(""); setMateId(""); return; }
      const comp = snapshot?.components.find(c => c.id === id);
      if (!comp) return;
      setSelected(id);
      setMateId("");
      const existing = (snapshot?.motors ?? []).find(m => m.componentId === id);
      if (existing) { setMessage(`「${comp.name}」已绑旋转变量「${existing.name}」，可在右侧面板调速度和角度`); return; }
      if (comp.fixed) { setMessage("固定件没有转动自由度，不能绑电机"); return; }
      if (comp.suppressed || comp.hidden) { setMessage("已压缩或隐藏的零件不能绑电机"); return; }
      void bindMotor(id);
      return;
    }
    if (multiSelectMode && !mateDraft) {
      if (!id) { setMultiSelectedIds(new Set()); setSelected(""); setIsolated(null); setMateId(""); return; }
      const next = new Set(multiSelectedIds);
      if (next.has(id)) next.delete(id); else next.add(id);
      setMultiSelectedIds(next);
      setSelected(next.has(id) ? id : [...next].at(-1) ?? "");
      setMateId("");
      setIsolated(null);
      setMessage(next.size === 2 ? "已选中 2 个模型，可测量它们之间的最近间距" : `已选中 ${next.size} 个模型；选择两件后可测量间距`);
      return;
    }
    // Ctrl/Cmd+点零件：不开多选模式也能把零件加进/移出多选集合；配合草稿下照旧单选
    if (additive && !mateDraft) {
      if (!id) return;
      const next = new Set(multiSelectedIds);
      if (!next.size && selected) next.add(selected);
      if (next.has(id)) next.delete(id); else next.add(id);
      setMultiSelectedIds(next);
      setSelected(next.has(id) ? id : [...next].at(-1) ?? "");
      setMateId("");
      setIsolated(null);
      setMessage(next.size ? `已选中 ${next.size} 个模型（Ctrl+点击可加选/取消；「保存位姿快照」只存选中件）` : "已清空多选");
      return;
    }
    setMultiSelectedIds(new Set());
    if (!mateDraft?.type || mateDraft.type === "swMateCOINCIDENT") {
      setSelected(id);
      if (isolated && id) setIsolated(id);
      setMateId("");
      return;
    }
    if (!id) return;
    const c = snapshot?.components.find(x => x.id === id);
    if (!c || c.assembly) { setMessage("请选择零件，不要选子装配"); return; }
    if (mateDraft.picks[0] === id) {
      setMateDraft({ ...mateDraft, picks: [], faces: [] });
      setSelected(id);
      setMessage(`已选类型「${mateDraft.label}」，请点选第一个零件`);
      return;
    }
    setSelected(id);
    if (isolated) setIsolated(id);
    if (mateDraft.picks.length === 0) {
      setMateDraft({ ...mateDraft, picks: [id] });
      setMessage(`「${mateDraft.label}」已选「${c.name}」，请再点选第二个零件`);
      return;
    }
    void finishCreateMate(mateDraft.picks[0], id, mateDraft);
  }
  async function measureSelectedDistance() {
    if (!root || !snapshot || multiSelectedIds.size !== 2 || measuringDistance) return;
    setMeasuringDistance(true);
    setMessage("正在计算两个模型表面的最近间距…");
    await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
    try {
      root.updateWorldMatrix(true, true);
      const ids = [...multiSelectedIds];
      const selectedComponents = ids.map(id => snapshot.components.find(c => c.id === id)).filter((c): c is Component => !!c);
      if (selectedComponents.length !== 2) throw new Error("所选模型已不存在，请重新选择");
      const isAncestorOf = (ancestorId: string, component: Component) => {
        let current: Component | undefined = component;
        while (current) {
          if (current.id === ancestorId) return true;
          current = current.parentId ? snapshot.components.find(c => c.id === current!.parentId) : undefined;
        }
        return false;
      };
      if (isAncestorOf(selectedComponents[0].id, selectedComponents[1]) || isAncestorOf(selectedComponents[1].id, selectedComponents[0])) {
        throw new Error("所选模型存在装配包含关系，请改选两个互不包含的模型");
      }
      const meshesFor = (component: Component) => {
        const descendants = new Set(snapshot.components.filter(candidate => isAncestorOf(component.id, candidate)).map(c => c.id));
        return [...descendants].flatMap(componentId => meshesOfComponent(root, componentId)).filter(mesh => {
          const position = mesh.geometry.getAttribute("position");
          return !!position && position.count >= 3;
        });
      };
      const meshesA = meshesFor(selectedComponents[0]), meshesB = meshesFor(selectedComponents[1]);
      if (!meshesA.length || !meshesB.length) throw new Error("所选模型没有可测量的三角网格");
      const distanceMm = nearestMeshDistanceMm(distanceMeshOf(meshesA), distanceMeshOf(meshesB));
      if (!Number.isFinite(distanceMm)) throw new Error("无法从当前模型网格算出间距");
      setMessage(`「${selectedComponents[0].name}」↔「${selectedComponents[1].name}」最近间距：${distanceMm.toFixed(2)} mm`);
    } catch (error) {
      setMessage(`测量失败：${error instanceof Error ? error.message : String(error)}`);
    } finally {
      setMeasuringDistance(false);
    }
  }
  function cylinderDiameterText(face: MateFacePick) {
    return face.kind === "cylinder" && face.radiusMm && face.radiusMm > 0 ? `直径 ⌀${(face.radiusMm * 2).toFixed(2)} mm` : "";
  }
  function measureReadout(items: MeasureItem[]) {
    if (items.length === 1 && items[0].kind === "face") {
      const dia = cylinderDiameterText(items[0].face);
      if (dia) return dia;
    }
    if (items.length < 2) return "还没选满两项";
    return measurePairText(items[0], items[1]);
  }
  function describeMeasure(items: MeasureItem[]) {
    const nameOf = (id: string) => snapshot?.components.find(c => c.id === id)?.name ?? "零件";
    const label = (item: MeasureItem) => item.kind === "line" ? `「${nameOf(item.line.componentId)}」的边线` : `「${nameOf(item.face.componentId)}${(() => { const b = faceBodyName(item.face); return b && b !== nameOf(item.face.componentId) ? `·${b}` : ""; })()}」的${item.face.kind === "plane" ? "平面" : item.face.kind === "cylinder" ? "圆柱面" : "面"}`;
    if (!items.length) return measurePickLines ? "已取消，请点边线" : "已取消，请点平面或圆柱面";
    if (items.length < 2) {
      const dia = items[0].kind === "face" ? cylinderDiameterText(items[0].face) : "";
      if (dia) return `已选${label(items[0])}，${dia}。再点一个面可量距离；再点已选项可取消`;
      return `已选${label(items[0])}。再点一个${measurePickLines ? "边线" : "平面或圆柱面"}；再点已选项可取消`;
    }
    return `${label(items[0])} ↔ ${label(items[1])}：${measurePairText(items[0], items[1])}。再点已选项可取消`;
  }
  function pickMeasurePlane(face: MateFacePick | null, _componentId?: string, line?: MeasureLine | null, faceIndex?: number, object?: THREE.Object3D) {
    const mesh = object ? hitMeshOf(object) : null;
    const cylinder = !measurePickLines && mesh && faceIndex != null ? cylinderMeasureFace(mesh, faceIndex) : null;
    const useLine = measurePickLines ? line ?? null : null;
    const useFace = measurePickLines ? null : cylinder ?? face;
    const item: MeasureItem | null = useLine ? { kind: "line", line: useLine } : useFace ? { kind: "face", face: useFace } : null;
    if (!item) { setMessage(measurePickLines ? "附近没有可测的边线" : "请点到零件的面上"); return; }
    if (item.kind === "face" && item.face.kind !== "plane" && item.face.kind !== "cylinder") { setMessage("这类曲面量不了，请点平面或圆柱面"); return; }
    const same = (existing: MeasureItem) => item.kind === "line"
      ? existing.kind === "line" && existing.line.key === item.line.key && existing.line.componentId === item.line.componentId
      : existing.kind === "face" && existing.face.kind === item.face.kind && existing.face.componentId === item.face.componentId && existing.face.bodyIndex === item.face.bodyIndex && existing.face.faceId === item.face.faceId;
    if (measureItems.some(same)) {
      const next = measureItems.filter(existing => !same(existing));
      setMeasureItems(next);
      setMessage(describeMeasure(next));
      return;
    }
    const next = measureItems.length >= 2 ? [item] : [...measureItems, item];
    setMeasureItems(next);
    setMessage(describeMeasure(next));
  }
  function pickMateFace(face: MateFacePick | null, componentId: string) {
    if (!mateDraft || (mateDraft.type !== "swMateCOINCIDENT" && mateDraft.type !== "feudal3dCENTER")) {
      pickComponent(componentId);
      return;
    }
    if (!face) { setMessage("请点到零件面上"); return; }
    const c = snapshot?.components.find(x => x.id === face.componentId);
    if (!c || c.assembly) { setMessage("请选择零件上的面"); return; }
    if (face.kind !== "plane") { setMessage(`${mateDraft.label}配合请点平面（折弯面不可用）`); return; }
    const sameAs = (other?: MateFacePick) => !!other && other.componentId === face.componentId && other.bodyIndex === face.bodyIndex && other.faceId === face.faceId;
    const picked = mateDraft.faces.find(existing => sameAs(existing));
    if (picked) {
      const faces = mateDraft.faces.filter(existing => !sameAs(existing));
      setMateDraft({ ...mateDraft, picks: [...new Set(faces.map(f => f.componentId))], faces });
      setSelected(face.componentId);
      setMessage(faces.length ? "已取消该面，可重新点选" : "已取消所选面，请重新点选平面");
      return;
    }
    setSelected(face.componentId);
    if (mateDraft.type === "feudal3dCENTER") {
      const count = mateDraft.faces.length;
      const overlaps = (groupRoot: string, componentId: string) => ancestorsOf(snapshot!, componentId).some(x => x.id === groupRoot) || ancestorsOf(snapshot!, groupRoot).some(x => x.id === componentId);
      if (count === 1 && !centerMateGroupRoot(snapshot!, [mateDraft.faces[0], face])) { setMessage("居中配合：一组的两个面必须来自同一个零件，或同一个子装配体"); return; }
      if (count === 2) {
        const firstRoot = centerMateGroupRoot(snapshot!, [mateDraft.faces[0], mateDraft.faces[1]]);
        if (firstRoot && overlaps(firstRoot, face.componentId)) { setMessage("居中配合：第三个面请从另一可移动的零件或子装配体选择"); return; }
      }
      if (count === 3) {
        const firstRoot = centerMateGroupRoot(snapshot!, [mateDraft.faces[0], mateDraft.faces[1]]);
        const secondRoot = centerMateGroupRoot(snapshot!, [mateDraft.faces[2], face]);
        if (!secondRoot) { setMessage("居中配合：第三和第四个面必须来自同一个零件，或同一个子装配体"); return; }
        if (firstRoot && (firstRoot === secondRoot || overlaps(firstRoot, mateDraft.faces[2].componentId))) { setMessage("居中配合：两组面必须属于可分别移动的零件或子装配体"); return; }
      }
      const faces = [...mateDraft.faces, face];
      setMateDraft({ ...mateDraft, picks: [...new Set(faces.map(f => f.componentId))], faces });
      const prompts = ["请在同一个零件或子装配体内再选第二个面", "请在另一可移动零件或子装配体上选择第一个面", "请在第二组同一零件或子装配体内再选一个面", "四个面已选好，可创建居中配合"];
      setMessage(`已选${faceSlotText(face)}（第 ${count + 1} 面）。${prompts[count]}`);
      return;
    }
    if (!mateDraft.faces[0]) {
      setMateDraft({ ...mateDraft, picks: [face.componentId, mateDraft.faces[1]?.componentId].filter(Boolean) as string[], faces: mateDraft.faces[1] ? [face, mateDraft.faces[1]] : [face] });
      setMessage(`第一面：${faceSlotText(face)}。请点选第二个平面`);
      return;
    }
    if (mateDraft.faces[0].componentId === face.componentId) {
      setMessage("两个面必须属于不同零件");
      return;
    }
    setMateDraft({ ...mateDraft, picks: [mateDraft.faces[0].componentId, face.componentId], faces: [mateDraft.faces[0], face] });
    setMessage(`第二面：${faceSlotText(face)}。可点「确定配合」，或清空后重选`);
  }
  async function insertOrdinary() {
    if (busy) return;
    if (!snapshot?.components.length) { setMessage("项目里还没有普通模型，请先新建"); return; }
    const source = snapshot.components.find(c => c.id === selected && !c.assembly) ?? snapshot.components.find(c => !c.assembly);
    if (!source) { setMessage("请先选中一个普通模型再插入实例"); return; }
    try {
      const { snapshot: next, component } = addOrdinaryInstance(snapshot, source);
      await accept(next);
      setSelected(component.id);
      setMessage(`已在项目中插入「${component.name}」（与「${source.name}」共用同一零件）`);
    } catch (e) { setMessage(String(e)); }
  }
  /** 导入 STEP：解析成保形网格体，按文件层级插成组件/子装配 */
  async function importStepFile(file: File) {
    if (busy || !snapshot) return;
    setBusy(true);
    setMessage(`正在解析 ${file.name}（首次需加载几何内核，大装配体要等一会儿）…`);
    try {
      const result = await parseStepFile(file);
      const { snapshot: next, topId, partCount, meshCount } = addStepComponents(snapshot, result, file.name);
      await accept(next, { selectedId: topId });
      setMessage(`已导入 ${file.name}：${partCount} 个零件、${meshCount} 个实体网格；层级与颜色按 STEP 保留，可作配合对象`);
    } catch (e) { setMessage(String(e)); }
    finally { setBusy(false); }
  }
  async function createArray() {
    if (busy || !snapshot) return;
    const spacing = Number(arraySpacing), count = Math.floor(Number(arrayCount));
    if (!Number.isFinite(spacing) || spacing <= 0) { setMessage("阵列间距必须大于 0 mm"); return; }
    if (!Number.isFinite(count) || count < 2 || count > 200) { setMessage("阵列数量请设为 2 到 200"); return; }
    const name = arrayName.trim() || "零件阵列";
    try {
      const { snapshot: next, assembly } = buildPartArray(snapshot, [...arrayPartIds], arrayAxis, spacing, count, name);
      await accept(next, { selectedId: assembly.id });
      setCollapsed(old => { const n = new Set(old); n.delete(assembly.id); return n; });
      setArrayOpen(false);
      setMessage(`已创建「${assembly.name}」，包含 ${arrayPartIds.size} 个零件 × ${count} 个阵列位置`);
    } catch (e) { setMessage(String(e)); }
  }
  async function deleteSelectedMate(id = mateId) {
    if (busy || !snapshot || !id) return;
    const mate = snapshot.mates.find(m => m.id === id);
    if (!mate) return;
    if (!window.confirm(`删除配合「${mate.name}」？零件位置保持不变。`)) return;
    try {
      const r = removeMate(snapshot, mate.id);
      await accept(r.snapshot);
      setMateId("");
      setSelectedMateIds(old => { const next = new Set(old); next.delete(r.mate.id); return next; });
      setMessage(`已删除配合「${r.mate.name}」`);
    } catch (e) { setMessage(String(e)); }
  }
  async function deleteCheckedMates() {
    if (busy || !snapshot || !selectedMateIds.size) return;
    const visibleIds = new Set(componentMates.map(m => m.id));
    const targets = snapshot.mates.filter(m => selectedMateIds.has(m.id) && visibleIds.has(m.id));
    if (!targets.length) { setSelectedMateIds(new Set()); return; }
    const names = targets.slice(0, 4).map(m => m.name).join("、");
    const more = targets.length > 4 ? ` 等 ${targets.length} 条` : "";
    if (!window.confirm(`删除选中的 ${targets.length} 条配合：${names}${more}？零件位置保持不变。`)) return;
    try {
      await accept({ ...snapshot, mates: snapshot.mates.filter(m => !targets.some(target => target.id === m.id)) }, { selectedId: mateListComponentId });
      setMateId("");
      setSelectedMateIds(new Set());
      setMessage(`已删除 ${targets.length} 条配合`);
    } catch (e) { setMessage(String(e)); }
  }
  async function reverseSelectedMate() {
    if (busy || !snapshot || !mateId) return;
    try {
      const r = reverseMate(snapshot, mateId);
      await accept(r.snapshot, { mateId: r.mate.id });
      const moved = r.snapshot.components.find(c => c.id === r.movedId);
      const label = r.mate.alignment.includes("ANTI") ? "反向" : "同向";
      setMessage(`已将配合「${r.mate.name}」改为${label}${moved ? `，并翻转「${moved.name}」` : ""}`);
    } catch (e) { setMessage(String(e)); }
  }
  async function deleteSelected() {
    if (busy || !snapshot) return;
    const requestedIds = multiSelectedIds.size > 1 ? [...multiSelectedIds] : selected ? [selected] : [];
    const targets = requestedIds.map(id => snapshot.components.find(c => c.id === id)).filter((c): c is Component => !!c);
    if (!targets.length) return;
    const targetIds = new Set(targets.map(c => c.id));
    const isNestedUnderAnotherTarget = (component: Component) => {
      let parentId = component.parentId;
      while (parentId) {
        if (targetIds.has(parentId)) return true;
        parentId = snapshot.components.find(c => c.id === parentId)?.parentId ?? "";
      }
      return false;
    };
    const roots = targets.filter(c => !isNestedUnderAnotherTarget(c));
    let next = snapshot;
    const removedIds = new Set<string>(), orphanPartKeys = new Set<string>();
    let removedMates = 0;
    for (const target of roots) {
      const result = removeComponentTree(next, target.id);
      next = result.snapshot;
      result.removedIds.forEach(id => removedIds.add(id));
      result.orphanPartKeys.forEach(key => orphanPartKeys.add(key));
      removedMates += result.removedMates;
    }
    const names = roots.slice(0, 4).map(c => `「${c.name}」`).join("、");
    const more = roots.length > 4 ? ` 等 ${roots.length} 个模型` : "";
    const lines = [roots.length > 1 ? `删除选中的 ${roots.length} 个模型：${names}${more}？` : `删除「${roots[0].name}」？`];
    if (removedIds.size > roots.length) lines.push(`其中 ${removedIds.size - roots.length} 个子组件将一并删除。`);
    if (orphanPartKeys.size) lines.push(`${orphanPartKeys.size} 个已无实例引用的零件数据将一并删除。`);
    if (removedMates) lines.push(`相关配合 ${removedMates} 条将一并移除。`);
    if (!window.confirm(lines.join("\n"))) return;
    try {
      await accept(next);
      setMultiSelectedIds(new Set());
      setMessage(roots.length > 1 ? `已删除 ${roots.length} 个所选模型及其子组件，清除 ${orphanPartKeys.size} 个无引用零件数据和 ${removedMates} 条相关配合` : `已删除「${roots[0].name}」${removedIds.size > 1 ? `及其 ${removedIds.size - 1} 个子组件` : ""}${orphanPartKeys.size ? `，${orphanPartKeys.size} 个无实例引用的零件数据已清除` : ""}`);
    } catch (e) { setMessage(String(e)); }
  }
  /** 选中组件改固定或浮动。固定只钉在所属装配内；上级子装配仍可整组被配合或拖动带走。 */
  async function setComponentFixed(id: string, fixed: boolean) {
    if (busy) return;
    const cur = snapshotRef.current;
    const comp = cur?.components.find(c => c.id === id);
    if (!cur || !comp || comp.fixed === fixed) return;
    const next: AssemblySnapshot = { ...cur, components: cur.components.map(c => c.id === id ? { ...c, fixed } : c) };
    try {
      await accept(next, { selectedId: id });
      setMessage(`已将「${comp.name}」设为${fixed ? "固定" : "浮动"}`);
    } catch (e) { setMessage(String(e)); }
  }
  /** 选中当前组件的父级子装配；已是最顶层则回到整个项目（取消选择、退出隔离） */
  function selectParent() {
    const parent = snapshot && component?.parentId ? snapshot.components.find(c => c.id === component.parentId) : undefined;
    setSelected(parent?.id ?? "");
    if (isolated) setIsolated(parent ? parent.id : null);
  }
  // Delete 删除单选或多选的组件。配合记录按组件引用清除（输入框内除外）
  useEffect(() => {
    if (!snapshot || busy) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Delete" || e.ctrlKey || e.altKey || e.metaKey || e.repeat) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      if (!selected && !multiSelectedIds.size) return;
      e.preventDefault();
      void deleteSelected();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
  // Ctrl+Z 还原上一步，Ctrl+Y / Ctrl+Shift+Z 恢复（输入框内除外，交给原生撤销）
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      const key = e.key.toLowerCase();
      const undo = key === "z" && !e.shiftKey;
      const redo = key === "y" || (key === "z" && e.shiftKey);
      if (!undo && !redo) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      e.preventDefault();
      if (redo) void redoStep();
      else void undoStep();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
  // 移动模式：Esc 退出（拖拽中的位移会随收尾一并提交）
  useEffect(() => {
    if (!moveMode) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.repeat) return;
      setMoveMode(false);
      setMessage("已退出移动模式");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [moveMode]);
  // 电机模式：Esc 先取消转轴拾取，再退出（仿真停止、姿态还原）
  useEffect(() => {
    if (!motorMode) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.repeat) return;
      if (motorAxisPick) { setMotorAxisPick(null); setMessage("已取消转轴拾取"); return; }
      exitMotorMode();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [motorMode, motorAxisPick]);
  // K：进入/退出测量。配合草稿或弹窗开着时不进入，避免打断当前操作
  useEffect(() => {
    if (!root || busy) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      if (e.key.toLowerCase() !== "k") return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      if (!measurePlanes && (mateDraft || recentOpen || arrayOpen)) return;
      e.preventDefault();
      toggleMeasurePlanes();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [root, busy, measurePlanes, mateDraft, recentOpen, arrayOpen]);
  // 选中组件（如 3D 里点零件）时：沿父级展开到该节点并滚动（树开着才生效，不自动开树）
  const revealedFor = useRef("");
  useEffect(() => {
    if (!selected || !snapshot || mateDraft) return;
    if (revealedFor.current === selected) return;
    revealedFor.current = selected;
    setCollapsed(old => {
      const n = new Set(old);
      let cur = snapshot.components.find(c => c.id === selected);
      let changed = false;
      const guard = new Set<string>();
      while (cur?.parentId && !guard.has(cur.id)) {
        guard.add(cur.id);
        if (n.delete(cur.parentId)) changed = true;
        cur = snapshot.components.find(c => c.id === cur!.parentId);
      }
      return changed ? n : old;
    });
  }, [selected, snapshot, mateDraft]);
  useEffect(() => {
    if (!selected || !treeOpen) return;
    const el = treeListRef.current?.querySelector(`[data-tree-id="${CSS.escape(selected)}"]`);
    el?.scrollIntoView({ block: "nearest" });
  }, [selected, treeOpen, snapshot, collapsed]);
  /** 把一段世界刚体增量（mm 矩阵，可含旋转）写回快照并保存；场景节点已手动就位，用 skipRebuildFor 跳过重建以保持当前视角 */
  function constrainMoveDelta(id: string, delta: THREE.Matrix4): THREE.Matrix4 | null {
    const cur = snapshotRef.current;
    if (!cur) return delta;
    const hinge = solvePlanarHinges(cur, id, delta);
    if (hinge) {
      // 拖动中只改其余杆件；正在拖的那根由手势按返回的增量摆放。
      syncExistingSceneTransforms(hinge.snapshot, id);
      return hinge.drivenDelta;
    }
    try { return lockCoincidentDelta(cur, id, delta); }
    catch (e) { setMessage(String(e)); return null; }
  }
  async function commitMoveMatrix(id: string, delta: THREE.Matrix4, verb?: string, rebuildAfter = false, respectMates = !ignoreMateConstraints): Promise<boolean> {
    const cur = snapshotRef.current;
    if (!cur) return false;
    const hinge = solvePlanarHinges(cur, id, delta);
    if (hinge) {
      const pos = new THREE.Vector3();
      const quat = new THREE.Quaternion();
      hinge.drivenDelta.decompose(pos, quat, new THREE.Vector3());
      const angle = 2 * Math.acos(Math.min(1, Math.abs(quat.w)));
      if (pos.lengthSq() < 1e-9 && angle < 1e-6) {
        syncExistingSceneTransforms(cur);
        setMessage("铰链已到极限，或这个方向转不动；销钉仍留在孔里");
        return false;
      }
      const next = hinge.snapshot;
      try { validate(next); } catch (e) { syncExistingSceneTransforms(cur); setMessage(String(e)); return false; }
      syncExistingSceneTransforms(next);
      snapshotRef.current = next;
      try { await save(next); } catch (e) { snapshotRef.current = cur; syncExistingSceneTransforms(cur); setMessage(`移动保存失败：${String(e)}`); return false; }
      remember(cur);
      skipRebuildFor.current = next;
      setSnapshot(next);
      shareSnapshot();
      const name = next.components.find(c => c.id === id)?.name ?? id;
      const f = (v: number) => String(Math.round(v * 10) / 10);
      const bits: string[] = [];
      if (pos.lengthSq() >= 1e-6) bits.push(`平移 ${f(pos.x)}, ${f(pos.y)}, ${f(pos.z)} mm`);
      if (angle >= 1e-4) bits.push(`旋转 ${(angle * 180 / Math.PI).toFixed(1)}°`);
      const action = verb ?? (angle >= 1e-4 && pos.lengthSq() < 1e-6 ? "已旋转" : "已平移");
      setMessage(`${action}「${name}」${bits.join("，")}，铰链带动其余杆件，销钉留在孔里（Ctrl+Z 可还原，Ctrl+Y 可恢复）`);
      return true;
    }
    let locked: THREE.Matrix4;
    try { locked = respectMates ? lockCoincidentDelta(cur, id, delta) : delta; }
    catch (e) { setMessage(String(e)); return false; }
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    locked.decompose(pos, quat, new THREE.Vector3());
    const angle = 2 * Math.acos(Math.min(1, Math.abs(quat.w)));
    const node = root ? nodeOfIn(root, id) : null;
    const syncPose = (s: AssemblySnapshot) => {
      const comp = s.components.find(c => c.id === id);
      if (!node?.parent || !comp) return;
      node.parent.updateWorldMatrix(true, false);
      const local = node.parent.matrixWorld.clone().invert().multiply(worldMatrix(comp.transformSI));
      local.decompose(node.position, node.quaternion, node.scale);
      node.updateMatrix();
    };
    if (pos.lengthSq() < 1e-9 && angle < 1e-6) {
      syncPose(cur);
      setMessage("重合配合已锁住该方向，不能沿法向把贴合面分开");
      return false;
    }
    delta = locked;
    if (!cur.components.some(c => c.id === id)) return false;
    const next = applyWorldDelta(cur, id, delta);
    try { validate(next); } catch (e) { syncPose(cur); setMessage(String(e)); return false; }
    // 画面与保存使用同一份约束后的世界位姿，不能保留调用方的自由移动预览。
    syncPose(next);
    snapshotRef.current = next;
    try { await save(next); } catch (e) { snapshotRef.current = cur; syncPose(cur); setMessage(`移动保存失败：${String(e)}`); return false; }
    remember(cur);
    skipRebuildFor.current = rebuildAfter ? null : next;
    setSnapshot(next);
    shareSnapshot();
    const name = next.components.find(c => c.id === id)?.name ?? id;
    const f = (v: number) => String(Math.round(v * 10) / 10);
    const bits: string[] = [];
    if (pos.lengthSq() >= 1e-6) bits.push(`平移 ${f(pos.x)}, ${f(pos.y)}, ${f(pos.z)} mm`);
    if (angle >= 1e-4) bits.push(`旋转 ${(angle * 180 / Math.PI).toFixed(1)}°`);
    const action = verb ?? (angle >= 1e-4 && pos.lengthSq() < 1e-6 ? "已旋转" : "已平移");
    setMessage(`${action}「${name}」${bits.join("，")}，已写入项目（Ctrl+Z 可还原，Ctrl+Y 可恢复）`);
    return true;
  }
  function moveTargetOf(selectedId: string): string | null {
    const cur = snapshotRef.current;
    if (!cur) return null;
    let targetId: string;
    try { targetId = assemblyMoveTarget(cur, selectedId); }
    catch { setMessage("请先选择一个零件或子装配体"); return null; }
    return canMoveComponent(targetId) ? targetId : null;
  }
  function originalWorldFor(id: string): THREE.Matrix4 | null {
    const known = originalTransforms.current.get(id);
    if (known) return known.clone();
    const comp = snapshotRef.current?.components.find(c => c.id === id);
    if (!comp) return null;
    const matrix = worldMatrix(comp.transformSI);
    originalTransforms.current.set(id, matrix.clone());
    return matrix;
  }
  function offsetsFromWorld(base: THREE.Matrix4, current: THREE.Matrix4): Record<MoveChannel, number> {
    const basePos = new THREE.Vector3().setFromMatrixPosition(base);
    const currentPos = new THREE.Vector3().setFromMatrixPosition(current);
    const baseQuat = new THREE.Quaternion().setFromRotationMatrix(base);
    const currentQuat = new THREE.Quaternion().setFromRotationMatrix(current);
    const relativeQuat = currentQuat.multiply(baseQuat.invert());
    const euler = new THREE.Euler().setFromQuaternion(relativeQuat, "XYZ");
    return {
      tx: currentPos.x - basePos.x, ty: currentPos.y - basePos.y, tz: currentPos.z - basePos.z,
      rx: euler.x * 180 / Math.PI, ry: euler.y * 180 / Math.PI, rz: euler.z * 180 / Math.PI,
    };
  }
  function applyLiveWorldDelta(id: string, delta: THREE.Matrix4): boolean {
    const node = root ? nodeOfIn(root, id) : null;
    if (!node?.parent) return false;
    node.parent.updateWorldMatrix(true, false);
    node.updateWorldMatrix(true, false);
    const local = node.parent.matrixWorld.clone().invert().multiply(delta).multiply(node.matrixWorld);
    local.decompose(node.position, node.quaternion, node.scale);
    node.updateMatrix();
    root?.updateWorldMatrix(true, true);
    const now = performance.now();
    if (now - coordinateRefreshAt.current > 100) { coordinateRefreshAt.current = now; setCoordinateRefresh(v => v + 1); }
    return true;
  }
  function translationStep(selectedId: string, axis: "x" | "y" | "z", speedMmPerSecond: number): THREE.Matrix4 | null {
    const targetId = moveTargetOf(selectedId);
    if (!targetId) return null;
    if (!originalWorldFor(targetId)) return null;
    const amount = speedMmPerSecond;
    const delta = new THREE.Matrix4().makeTranslation(axis === "x" ? amount : 0, axis === "y" ? amount : 0, axis === "z" ? amount : 0);
    return applyLiveWorldDelta(targetId, delta) ? delta : null;
  }
  async function commitAssembly(next: AssemblySnapshot, verb: string) {
    const cur = snapshotRef.current;
    if (!cur) return;
    if (projectDocReadOnly(cur)) {
      setMessage(formatProjectReadOnlyMessage(projectReadOnlyNote(cur)));
      return;
    }
    try { validate(next); } catch (e) { setMessage(String(e)); return; }
    snapshotRef.current = next;
    try { await save(next); }
    catch (e) { snapshotRef.current = cur; setMessage(`保存失败：${String(e)}`); return; }
    remember(cur);
    skipRebuildFor.current = next;
    setSnapshot(next);
    syncExistingSceneTransforms(next);
    shareSnapshot();
    setMessage(verb);
  }
  async function bindMotor(componentId: string) {
    const cur = snapshotRef.current;
    const comp = cur?.components.find(c => c.id === componentId);
    if (!cur || !comp) return;
    if (comp.fixed) { setMessage("固定件没有转动自由度，不能绑电机"); return; }
    if ((cur.motors ?? []).some(m => m.componentId === componentId)) { setMessage("这个零件已经绑了电机"); return; }
    const axis = defaultMotorAxis(cur, componentId);
    const motor: AssemblyMotor = {
      id: `motor-${Date.now()}`,
      name: `${comp.name} 转角`,
      componentId,
      axis,
      angleDeg: 0,
      speedDegPerSec: 60,
      baseTransformSI: [...(comp.transformSI ?? IDENTITY_SI)],
    };
    await commitAssembly(
      { ...cur, motors: [...(cur.motors ?? []), motor] },
      `已把「${comp.name}」绑到旋转变量「${motor.name}」。0° 是现在的姿态，改角度就绕${axis.toUpperCase()}转；电机模式下按 60°/s 自转。`,
    );
    if (motorMode) startMotorSim();
  }
  async function setMotorSpeed(motor: AssemblyMotor, speedDegPerSec: number) {
    const cur = snapshotRef.current;
    if (!cur) return;
    if (!Number.isFinite(speedDegPerSec)) { setMessage("请输入有效的速度"); return; }
    await commitAssembly(
      { ...cur, motors: (cur.motors ?? []).map(m => m.id === motor.id ? { ...m, speedDegPerSec } : m) },
      `电机「${motor.name}」速度 = ${speedDegPerSec}°/s`,
    );
  }
  async function unbindMotor(motorId: string) {
    const cur = snapshotRef.current;
    if (!cur) return;
    const motor = (cur.motors ?? []).find(m => m.id === motorId);
    if (!motor) return;
    await commitAssembly(
      { ...cur, motors: (cur.motors ?? []).filter(m => m.id !== motorId) },
      `已解除「${motor.name}」，零件停在当前角度`,
    );
  }
  async function retargetMotorAxis(motor: AssemblyMotor, axis: MotorAxis) {
    const cur = snapshotRef.current;
    const comp = cur?.components.find(c => c.id === motor.componentId);
    if (!cur || !comp || axis === motor.axis) return;
    const nextMotor: AssemblyMotor = { ...motor, axis, angleDeg: 0, baseTransformSI: [...(comp.transformSI ?? IDENTITY_SI)] };
    delete nextMotor.axisVecSI;
    delete nextMotor.pivotSI;
    await commitAssembly(
      { ...cur, motors: (cur.motors ?? []).map(m => m.id === motor.id ? nextMotor : m) },
      `旋转变量「${motor.name}」改绕${axis.toUpperCase()}，当前姿态记为 0°`,
    );
  }
  /** 挂接件：散件装配里把多个零件绑到同一旋转上（整条腿跟大腿一起动） */
  async function attachMotorComponents(motor: AssemblyMotor, componentIds: string[]) {
    const cur = snapshotRef.current;
    if (!cur) return;
    const extra = componentIds.filter(id => id !== motor.componentId && cur.components.some(c => c.id === id && !c.assembly));
    const nextMotor: AssemblyMotor = { ...motor, componentIds: extra.length ? extra : undefined };
    await commitAssembly(
      { ...cur, motors: (cur.motors ?? []).map(m => m.id === motor.id ? nextMotor : m) },
      extra.length ? `电机「${motor.name}」挂 ${extra.length} 个随动件，转动时一起动` : `电机「${motor.name}」挂件已清空`,
    );
  }
  /** 拾取圆柱面定转轴：轴心线方向作转轴、轴线上圆心作支点（斜置关节轴也能绑） */
  async function retargetMotorAxisPick(motorId: string, pivotSI: [number, number, number], axisSI: [number, number, number]) {
    const cur = snapshotRef.current;
    const motor = cur?.motors?.find(m => m.id === motorId);
    const comp = cur?.components.find(c => c.id === motor?.componentId);
    if (!cur || !motor || !comp) return;
    const axis = new THREE.Vector3(...axisSI);
    if (axis.lengthSq() < 1e-8) { setMessage("这个圆柱面取不出轴心线"); return; }
    axis.normalize();
    const nextMotor: AssemblyMotor = { ...motor, axisVecSI: axis.toArray() as [number, number, number], pivotSI, angleDeg: 0, baseTransformSI: [...(comp.transformSI ?? IDENTITY_SI)] };
    await commitAssembly(
      { ...cur, motors: (cur.motors ?? []).map(m => m.id === motor.id ? nextMotor : m) },
      `旋转变量「${motor.name}」转轴=所选圆柱轴（自定义），当前姿态记为 0°`,
    );
  }
  /** 拾取态下的面点击：圆柱面直接给转轴+支点；点偏了提示重点，Esc 退出拾取 */
  function pickMotorAxisFace(face: MateFacePick | null, _componentId: string, _line?: MeasureLine | null, faceIndex?: number, object?: THREE.Object3D) {
    if (!motorAxisPick) return;
    const mesh = object ? hitMeshOf(object) : null;
    const cylinder = mesh && faceIndex != null ? cylinderMeasureFace(mesh, faceIndex) : null;
    const pick = cylinder ?? (face?.kind === "cylinder" ? face : null);
    if (!pick || pick.parametersSI.length < 6) { setMessage("请点到圆柱面上（销孔/圆盘/凸台）；Esc 取消拾取"); return; }
    const pivotSI = [pick.parametersSI[0], pick.parametersSI[1], pick.parametersSI[2]] as [number, number, number];
    const axisSI = [pick.parametersSI[3], pick.parametersSI[4], pick.parametersSI[5]] as [number, number, number];
    setMotorAxisPick(null);
    void retargetMotorAxisPick(motorAxisPick, pivotSI, axisSI);
  }
  async function setMotorAngle(motor: AssemblyMotor, angleDeg: number) {
    const cur = snapshotRef.current;
    if (!cur) return;
    if (!Number.isFinite(angleDeg)) { setMessage("请输入有效的转角"); return; }
    const { lo, hi } = motorLimitOf(motor);
    angleDeg = Math.min(hi, Math.max(lo, angleDeg));
    const applied = applyMotorAngle(cur, motor, angleDeg);
    if (!applied) { setMessage("这个角度转不动，铰链已到极限，销钉仍留在孔里"); return; }
    const motors = (cur.motors ?? []).map(m => m.id === motor.id ? applied.motor : m);
    await commitAssembly(
      { ...applied.snapshot, motors },
      `电机「${motor.name}」= ${angleDeg.toFixed(1)}°`,
    );
  }
  function rotationStep(selectedId: string, axis: "x" | "y" | "z", speedDegPerSecond: number): THREE.Matrix4 | null {
    const targetId = moveTargetOf(selectedId);
    if (!targetId) return null;
    if (!originalWorldFor(targetId)) return null;
    const node = root ? nodeOfIn(root, targetId) : null;
    if (!node) return null;
    node.updateWorldMatrix(true, true);
    const pivot = node.getWorldPosition(new THREE.Vector3());
    const axisVector = axis === "x" ? new THREE.Vector3(1, 0, 0) : axis === "y" ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(0, 0, 1);
    const rotation = new THREE.Matrix4().makeRotationAxis(axisVector, speedDegPerSecond * Math.PI / 180);
    const delta = new THREE.Matrix4().makeTranslation(pivot.x, pivot.y, pivot.z).multiply(rotation).multiply(new THREE.Matrix4().makeTranslation(-pivot.x, -pivot.y, -pivot.z));
    return applyLiveWorldDelta(targetId, delta) ? delta : null;
  }
  function finishContinuousMove(selectedId: string, delta: THREE.Matrix4, label: string, channel: MoveChannel) {
    const targetId = moveTargetOf(selectedId);
    if (targetId) void commitMoveMatrix(targetId, delta, label, true).then(ok => {
      const base = originalWorldFor(targetId);
      const current = snapshotRef.current?.components.find(c => c.id === targetId);
      if (ok && base && current) setManualOffset(String(Math.round(offsetsFromWorld(base, worldMatrix(current.transformSI))[channel] * 100) / 100));
    });
  }
  async function applyManualOffset(selectedId: string) {
    const targetId = moveTargetOf(selectedId);
    if (!targetId) return;
    const currentComp = snapshotRef.current?.components.find(c => c.id === targetId);
    const base = originalWorldFor(targetId);
    if (!currentComp || !base) return;
    const current = worldMatrix(currentComp.transformSI);
    const offsets = offsetsFromWorld(base, current);
    const requested = Number(manualOffset);
    if (!Number.isFinite(requested)) { setMessage("请输入有效的移动量或旋转角度"); return; }
    offsets[moveChannel] = requested;
    const basePosition = new THREE.Vector3().setFromMatrixPosition(base);
    const baseQuaternion = new THREE.Quaternion().setFromRotationMatrix(base);
    const position = basePosition.add(new THREE.Vector3(offsets.tx, offsets.ty, offsets.tz));
    const relativeRotation = new THREE.Quaternion().setFromEuler(new THREE.Euler(offsets.rx * Math.PI / 180, offsets.ry * Math.PI / 180, offsets.rz * Math.PI / 180, "XYZ"));
    const quaternion = relativeRotation.multiply(baseQuaternion);
    const scale = new THREE.Vector3().setFromMatrixScale(base);
    const desired = new THREE.Matrix4().compose(position, quaternion, scale);
    const delta = desired.multiply(current.clone().invert());
    const verb = moveChannel.startsWith("r") ? `设置相对原位姿旋转 ${requested}°` : `设置相对原位置移动 ${requested} mm`;
    const ok = await commitMoveMatrix(targetId, delta, verb, true);
    const updated = snapshotRef.current?.components.find(c => c.id === targetId);
    if (ok && updated) setManualOffset(String(Math.round(offsetsFromWorld(base, worldMatrix(updated.transformSI))[moveChannel] * 100) / 100));
  }
  async function applyAbsoluteCoordinates(selectedId: string) {
    const targetId = moveTargetOf(selectedId);
    if (!targetId) return;
    const currentComp = snapshotRef.current?.components.find(c => c.id === targetId);
    if (!currentComp) return;
    const values = [absoluteInputs.x, absoluteInputs.y, absoluteInputs.z, absoluteInputs.rx, absoluteInputs.ry, absoluteInputs.rz].map(Number);
    if (values.some(v => !Number.isFinite(v))) { setMessage("请输入有效的绝对位置和角度"); return; }
    const current = worldMatrix(currentComp.transformSI);
    const position = new THREE.Vector3(values[0], values[1], values[2]);
    const quaternion = new THREE.Quaternion().setFromEuler(new THREE.Euler(values[3] * Math.PI / 180, values[4] * Math.PI / 180, values[5] * Math.PI / 180, "XYZ"));
    const scale = new THREE.Vector3().setFromMatrixScale(current);
    const desired = new THREE.Matrix4().compose(position, quaternion, scale);
    const delta = desired.multiply(current.clone().invert());
    await commitMoveMatrix(targetId, delta, "已设置绝对坐标", true);
  }
  /** 移动模式下能否拖动该组件：这一级自己已固定则禁止（固定只钉在所属装配内，嵌套子装配在固定上级内部仍可整体挪动）。子件的固定不挡住上级整组。 */
  function canMoveComponent(id: string): boolean {
    if (busy) { setMessage("正在处理，请稍候"); return false; }
    const cur = snapshotRef.current;
    if (!cur) { setMessage("请先打开或读取项目"); return false; }
    let chain: Component[];
    try { chain = ancestorsOf(cur, id); } catch { return false; }
    if (!chain.length) return false;
    const at = chain.findIndex(c => c.id === id);
    const grounded = at >= 0 ? chain[at] : chain[0];
    if (grounded.fixed) { setMessage(`「${grounded.name}」已固定，无法移动`); return false; }
    const node = at >= 0 ? chain[at] : chain[0];
    if (node.suppressed || node.hidden) { setMessage(`「${node.name}」已压缩或隐藏，无法移动`); return false; }
    return true;
  }
  function nodeOfIn(parent: THREE.Object3D, id: string): THREE.Object3D | null {
    for (const c of parent.children) {
      if (c.name === id) return c;
      const r = nodeOfIn(c, id);
      if (r) return r;
    }
    return null;
  }
  const component = snapshot?.components.find(c => c.id === selected);
  const parentComp = component?.parentId ? snapshot?.components.find(c => c.id === component.parentId) : undefined;
  let controlledComponent = component;
  if (snapshot && component) {
    try { const targetId = assemblyMoveTarget(snapshot, component.id); controlledComponent = snapshot.components.find(c => c.id === targetId) ?? component; }
    catch { controlledComponent = component; }
  }
  const controlledNode = root && controlledComponent ? nodeOfIn(root, controlledComponent.id) : null;
  controlledNode?.updateWorldMatrix(true, false);
  const absoluteMatrix = controlledNode?.matrixWorld ?? (controlledComponent ? worldMatrix(controlledComponent.transformSI) : new THREE.Matrix4());
  const absolutePosition = new THREE.Vector3().setFromMatrixPosition(absoluteMatrix);
  const selectedPosition = component
    ? new THREE.Vector3().setFromMatrixPosition(worldMatrix(component.transformSI))
    : null;
  const absoluteQuaternion = new THREE.Quaternion().setFromRotationMatrix(absoluteMatrix);
  const absoluteEuler = new THREE.Euler().setFromQuaternion(absoluteQuaternion, "XYZ");
  const controlledBase = controlledComponent
    ? originalTransforms.current.get(controlledComponent.id) ?? worldMatrix(controlledComponent.transformSI)
    : absoluteMatrix;
  const currentOffsets = offsetsFromWorld(controlledBase, absoluteMatrix);
  const coordinate = (value: number) => { void coordinateRefresh; return (Math.round(value * 10) / 10).toFixed(1); };
  useEffect(() => {
    if (!controlledComponent) return;
    setAbsoluteInputs({
      x: coordinate(absolutePosition.x), y: coordinate(absolutePosition.y), z: coordinate(absolutePosition.z),
      rx: coordinate(absoluteEuler.x * 180 / Math.PI), ry: coordinate(absoluteEuler.y * 180 / Math.PI), rz: coordinate(absoluteEuler.z * 180 / Math.PI),
    });
  }, [controlledComponent?.id, snapshot?.components]);
  const chosenMate = snapshot?.mates.find(m => m.id === mateId);
  let moveTargetId = "";
  if (moveMode && selected && snapshot) {
    try { moveTargetId = assemblyMoveTarget(snapshot, selected); } catch { moveTargetId = ""; }
  }
  /** 移动模式着色：顶层固定/压缩/隐藏的整组算锁死，子件跟随上级（与 canMoveComponent 同一套判定） */
  const moveLockedIds = useMemo(() => {
    const set = new Set<string>();
    const cur = snapshot;
    if (!cur) return set;
    for (const c of cur.components) {
      try {
        const chain = ancestorsOf(cur, c.id);
        const top = chain[chain.length - 1];
        if (top && (top.fixed || top.suppressed || top.hidden)) set.add(c.id);
      } catch { /* 层级异常按未锁处理 */ }
    }
    return set;
  }, [snapshot]);
  const shownMateFaces = useMemo(() => (root && chosenMate && !mateDraft ? highlightFacesForMate(root, chosenMate) : []), [root, chosenMate, mateDraft]);
  const shownMateFocus = useMemo(() => (snapshot && chosenMate && !mateDraft ? mateFocusPoints(snapshot, chosenMate) : []), [snapshot, chosenMate, mateDraft]);
  const highlights = chosenMate
    ? [...new Set(shownMateFocus.map(p => p.componentId).filter(Boolean))]
    : mateDraft
      ? [...mateDraft.picks, selected].filter(Boolean)
      : moveTargetId ? [moveTargetId] : multiSelectedIds.size ? [...multiSelectedIds] : selected ? [selected] : [];
  // The selected component's own subassembly scope contains its internal mates.
  // Show only mates in its parent scope, so a selected subassembly lists its
  // external connections while hiding mates between its child components.
  const componentMateScope = snapshot && mateListComponentId
    ? snapshot.components.find(c => c.id === mateListComponentId)?.parentId ?? ""
    : "";
  const componentMates = snapshot && mateListComponentId ? snapshot.mates.filter(m => (m.scope || "") === componentMateScope && m.entities.some(e => {
    if (!e.componentId) return false;
    let current = snapshot.components.find(c => c.id === e.componentId);
    while (current) {
      if (current.id === mateListComponentId) return true;
      current = current.parentId ? snapshot.components.find(c => c.id === current!.parentId) : undefined;
    }
    current = snapshot.components.find(c => c.id === mateListComponentId);
    while (current) {
      if (current.id === e.componentId) return true;
      current = current.parentId ? snapshot.components.find(c => c.id === current!.parentId) : undefined;
    }
    return false;
  })) : [];
  const filteredComponentMates = componentMateQuery
    ? componentMates.filter(m => JSON.stringify(m).toLowerCase().includes(componentMateQuery.toLowerCase()))
    : componentMates;
  const mateListComponent = snapshot?.components.find(c => c.id === mateListComponentId);
  const children = useMemo(() => { const map = new Map<string, Component[]>(); for (const c of snapshot?.components || []) map.set(c.parentId, [...(map.get(c.parentId) || []), c]); return map; }, [snapshot]);
  const lockedAxes = useMemo(() => snapshot && selected ? lockedMoveChannels(snapshot, selected, !ignoreMateConstraints) : new Set<MoveChannel>(), [snapshot, selected, ignoreMateConstraints]);
  const axisLocked = lockedAxes.has(moveChannel);
  const componentSearch = componentQuery.trim().toLocaleLowerCase();
  const componentSearchIds = useMemo(() => {
    if (!componentSearch || !snapshot) return null;
    const matched = new Set<string>();
    const byId = new Map(snapshot.components.map(c => [c.id, c]));
    for (const component of snapshot.components) {
      if (!component.name.toLocaleLowerCase().includes(componentSearch)) continue;
      let current: Component | undefined = component;
      const visited = new Set<string>();
      while (current && !visited.has(current.id)) {
        visited.add(current.id);
        matched.add(current.id);
        current = current.parentId ? byId.get(current.parentId) : undefined;
      }
    }
    return matched;
  }, [componentSearch, snapshot]);
  const componentSearchCount = componentSearch && snapshot
    ? snapshot.components.filter(c => c.name.toLocaleLowerCase().includes(componentSearch)).length
    : 0;
  useEffect(() => {
    if (componentQuery) treeListRef.current?.scrollTo({ top: 0 });
  }, [componentQuery]);
  const foldableIds = useMemo(() => {
    const ids: string[] = [];
    for (const c of snapshot?.components || []) {
      if (c.assembly && (children.get(c.id)?.length ?? 0) > 0) ids.push(c.id);
    }
    return ids;
  }, [snapshot, children]);
  const foldedToTop = foldableIds.length > 0 && foldableIds.every(id => collapsed.has(id));
  function toggleFold(id: string) {
    setCollapsed(old => {
      const n = new Set(old);
      if (n.has(id)) n.delete(id); else n.add(id);
      return n;
    });
  }
  function toggleFeatureTree(id: string) {
    setFeatureTreeIds(old => {
      const n = new Set(old);
      if (n.has(id)) n.delete(id); else n.add(id);
      return n;
    });
  }
  /** 特征树点行：3D 高亮该部位（再点取消）；顺带选中所属零件，多选模式下不动选择 */
  function pickFeature(componentId: string, pick: FeaturePick) {
    const same = !!featureFocus && featureFocus.componentId === componentId && sameFeaturePick(featureFocus, pick);
    setFeatureFocus(same ? null : { componentId, ...pick });
    if (!same && !multiSelectMode) { setSelected(componentId); setMateId(""); }
  }
  const featureSource = (() => {
    if (!featureFocus || !snapshot) return null;
    const comp = snapshot.components.find(c => c.id === featureFocus.componentId);
    return comp ? fittedCache.current.get(docKeyOf(comp)) ?? null : null;
  })();

  function tree(parent: string, depth = 0): React.ReactNode { return (children.get(parent) || [])
    .filter(c => !componentSearchIds || componentSearchIds.has(c.id))
    .map(c => {
    const canFold = c.assembly && (children.get(c.id)?.length ?? 0) > 0;
    const folded = canFold && collapsed.has(c.id) && !componentSearchIds;
    const featureOpen = !c.assembly && featureTreeIds.has(c.id);
    return <div key={c.id}>
    <div data-tree-id={c.id} style={{ ...(selected === c.id || multiSelectedIds.has(c.id) ? treeItemSelectedStyle : treeItemStyle), paddingLeft: depth * 12 + 4 }} title={c.assembly ? undefined : "单击选中（编辑模型 / 透明 / 隐藏 / 删除在「零件栏」里）；Ctrl+点击加选/取消多选"} onClick={e => { const additive = e.ctrlKey || e.metaKey; pickComponent(c.id, additive); }}>
      {canFold ? (
        <button
          type="button"
          aria-label={folded ? `展开 ${c.name}` : `收起 ${c.name}`}
          title={folded ? "展开" : "收起"}
          style={{ width: 16, flexShrink: 0, padding: 0, border: "none", background: "transparent", color: "#64748b", fontSize: 11, lineHeight: 1, cursor: "pointer" }}
          onClick={e => { e.stopPropagation(); toggleFold(c.id); }}
        >{folded ? "▸" : "▾"}</button>
      ) : <span style={{ width: 16, flexShrink: 0 }} />}
      <input type="checkbox" aria-label={`显示 ${c.name}`} title={hidden.has(c.id) ? "显示这个零件" : "隐藏这个零件。指针放在零件上按 Tab，Shift+Tab 在原处显示"} disabled={c.suppressed} checked={!hidden.has(c.id)&&!c.suppressed} onClick={e => e.stopPropagation()} onChange={() => setHidden(old => { const n = new Set(old); n.has(c.id) ? n.delete(c.id) : n.add(c.id); return n; })} />
      <span style={{ minWidth: 0, flex: 1, display: "flex", flexDirection: "column" }}>
        <span style={treeItemNameStyle}>{c.assembly ? "▣" : "◇"} {c.name}</span>

      </span>
      <span style={treeItemTypeStyle}>{[c.fixed ? "固定" : c.suppressed ? "压缩" : "", componentIsGhost(c.id) ? "透明" : ""].filter(Boolean).join(" ")}</span>
    </div>
    {featureOpen ? <div style={{ marginLeft: depth * 12 + 38, padding: "2px 0", display: "flex", flexDirection: "column" }}>{partFeatureRows(fittedCache.current.get(docKeyOf(c)) ?? { features: [], cuts: [], report: null }, featureFocus?.componentId === c.id ? featureFocus : null, pick => pickFeature(c.id, pick), setMessage)}</div> : null}
    {folded ? null : tree(c.id, depth + 1)}
  </div>; }); }
  const fitted: FittedPart | null = component && !component.assembly ? fittedCache.current.get(docKeyOf(component)) ?? null : null;
  const hasParts = !!snapshot?.components.some(c => !c.assembly);
  /** 当前项目隶属的模型（不含子装配体）；列表从快照派生，新建的模型自动加进来 */
  const projectModels = snapshot?.components.filter(c => !c.assembly) ?? [];

  function applyAssemblyView(id: StandardViewId): boolean {
    const planeFace = () => {
      for (let i = measureItems.length - 1; i >= 0; i--) {
        const item = measureItems[i];
        if (item.kind === "face" && item.face.kind === "plane") return item.face;
      }
      const faces = mateDraft?.faces ?? [];
      for (let i = faces.length - 1; i >= 0; i--) {
        if (faces[i].kind === "plane") return faces[i];
      }
      return undefined;
    };
    if (id === "normal") {
      const face = planeFace();
      if (!face || face.parametersSI.length < 6) {
        setMessage("先选中一个平面，再正视于");
        return false;
      }
      const pose = viewPoseFromNormal(
        [face.parametersSI[3], face.parametersSI[4], face.parametersSI[5]],
        [0, 0, 1],
      );
      if (!pose) {
        setMessage("先选中一个平面，再正视于");
        return false;
      }
      setViewAlign(prev => ({
        seq: (prev?.seq ?? 0) + 1,
        eye: pose.eye,
        up: pose.up,
        target: [face.parametersSI[0] * 1000, face.parametersSI[1] * 1000, face.parametersSI[2] * 1000],
      }));
      setMessage("正视于");
      return true;
    }
    const pose = standardViewPose(id, "z");
    setViewAlign(prev => ({ seq: (prev?.seq ?? 0) + 1, eye: pose.eye, up: pose.up }));
    setMessage(pose.label);
    return true;
  }

  const sectionBounds = useMemo(() => {
    if (!root) return null;
    root.updateMatrixWorld(true);
    const b = new THREE.Box3().setFromObject(root);
    return b.isEmpty() ? null : b;
  }, [root]);
  const toggleSectionAxis = (axis: "x" | "y" | "z") => {
    setSectionPlanes(ps => {
      if (ps.some(p => p.axis === axis)) return ps.filter(p => p.axis !== axis);
      const value = sectionBounds ? (sectionBounds.min[axis] + sectionBounds.max[axis]) / 2 : 0;
      return [...ps, { axis, value: Math.round(value * 10) / 10, flip: false }];
    });
  };

  const assemblyReadOnly = projectDocReadOnly(snapshot);
  return <div style={{ position: "absolute", inset: 0, zIndex: 30, background: "#e8edf4" }}>
    {assemblyReadOnly ? (
      <div style={{ position: "absolute", top: 8, left: "50%", transform: "translateX(-50%)", zIndex: 40, padding: "6px 14px", borderRadius: 8, background: "#fef3c7", border: "1px solid #f59e0b", color: "#92400e", fontSize: 12, fontWeight: 600, pointerEvents: "none", maxWidth: "min(92vw, 520px)", textAlign: "center" }}>
        只读 · {projectReadOnlyNote(snapshot) || "打印件已按此版加工"}（另存为新文件或改 build 输出路径后可继续改几何）
      </div>
    ) : null}
    <Canvas gl={{ antialias: true, preserveDrawingBuffer: true, logarithmicDepthBuffer: true }} camera={{ position: [2, 2, 2], fov: 42 }} style={{ position: "absolute", inset: 0, touchAction: "none" }}>
      <color attach="background" args={["#edf1f7"]} />
      <OrthoCamera active={!persp} />
      <AssemblyStudioLook on={studio} />
      {studio ? (
        <>
          <hemisphereLight args={["#93a7c9", "#11141a", 0.55]} />
          <directionalLight position={[5, 8, 5]} intensity={3.2} />
          <directionalLight position={[-6, 9, -7]} intensity={1.6} color="#bfd4ff" />
        </>
      ) : (
        <>
          <hemisphereLight args={["#ffffff", "#667788", 2]} />
          <directionalLight position={[5, 8, 5]} intensity={2} />
        </>
      )}
      {root && <View root={root} fit={fit} align={viewAlign} selected={highlights} hidden={hidden} ghost={ghost} isolated={isolated} componentNames={snapshot?.components.map(c => ({ id: c.id, name: c.name })) ?? []} facePicks={measurePlanes ? measureItems.flatMap((item, slot) => item.kind === "face" ? [{ ...item.face, slot }] : []) : mateDraft?.type === "swMateCOINCIDENT" || mateDraft?.type === "feudal3dCENTER" ? mateDraft.faces : shownMateFaces} pickFaces={measurePlanes || !!motorAxisPick || mateDraft?.type === "swMateCOINCIDENT" || mateDraft?.type === "feudal3dCENTER"} pickLines={measurePlanes && measurePickLines} lineMarks={measureItems.flatMap((item, slot) => item.kind === "line" ? [{ ...item.line, slot }] : [])} moveMode={moveMode && !mateDraft && !busy && !measurePlanes} moveTargetId={moveTargetId} moveLockedIds={moveLockedIds} canMove={canMoveComponent} constrainDelta={constrainMoveDelta} onMoveCommit={commitMoveMatrix} onMoveBlocked={() => setMessage("重合配合已锁住贴合方向，不能沿法向把面分开；可以在面上滑动，或绕法向转动")} onSelect={pickComponent} onHiddenChange={setComponentHidden} onGhostChange={setComponentGhost} onPickFace={measurePlanes ? pickMeasurePlane : motorAxisPick ? pickMotorAxisFace : pickMateFace} focusKey={chosenMate && !mateDraft ? chosenMate.id : ""} focusPoints={shownMateFocus} onCameraOrientation={onCameraOrientation} featureFocus={featureFocus} featureSource={featureSource} />}
      <AssemblyGamepad moveMode={moveMode && !mateDraft && !busy && !measurePlanes} pickFaces={measurePlanes || !!motorAxisPick || mateDraft?.type === "swMateCOINCIDENT" || mateDraft?.type === "feudal3dCENTER"} pickLines={measurePlanes && measurePickLines} onFit={() => setFit(f => f + 1)} onTogglePersp={() => setPersp(p => !p)} onCancel={() => { if (measurePlanes) { setMeasurePlanes(false); setMeasureItems([]); setMessage("已退出测量"); } else if (motorAxisPick) { setMotorAxisPick(null); setMessage("已取消转轴拾取"); } else if (moveMode) { setMoveMode(false); setMessage("已退出移动模式"); } else if (motorMode) { exitMotorMode(); } }} onHint={setMessage} onSelect={pickComponent} onPickFace={measurePlanes ? pickMeasurePlane : motorAxisPick ? pickMotorAxisFace : pickMateFace} />
      <MotorSimRunner tickRef={motorTickRef} />
      {sectionOpen && sectionPlanes.length ? <SectionCut planes={sectionPlanes} /> : null}
    </Canvas>
    {/* 碰撞提示条：仿真运行中查到零件相撞，退回碰撞前并暂停，等人选 */}

    {motorHit && <div role="alert" data-testid="motor-hit" style={{ position: "absolute", left: "50%", bottom: 64, transform: "translateX(-50%)", display: "flex", alignItems: "center", gap: 10, padding: "10px 14px", borderRadius: 10, background: "rgba(185,28,28,.96)", color: "#fff", boxShadow: "0 6px 20px rgba(15,23,42,.35)", zIndex: 41, maxWidth: "92%", fontSize: 13, lineHeight: 1.45 }}>
      <span style={{ fontSize: 20, lineHeight: 1 }}>⚠</span>
      <span style={{ maxWidth: 660 }}>
        <b>碰撞</b>：{motorHit.pairs.map(pair => pair.text).join("；")}{motorHit.angles ? `（${motorHit.angles}）` : ""}。已暂停，相撞的零件已选中。
      </span>
      <button type="button" style={{ ...compactBtn, fontWeight: 700 }} title="整个仿真倒着转，从碰撞点退回去" onClick={bounceMotorHit}>回弹</button>
      <button type="button" style={compactBtn} title="这次运行里不再检查这一对，接着转" onClick={ignoreMotorHit}>忽略这一对</button>
      <button type="button" style={compactBtn} title="停止仿真，零件回原姿态" onClick={dismissMotorHit}>复位</button>
    </div>}
    {/* 动作栏：点零件才出它的动作（主件/随动件或同属一个子装配即匹配）；没选中整条不显示，播放中例外保留停止 */}
    {(() => {
      const motors = snapshot?.motors ?? [];
      if (!motors.length) return null;
      const visible = motorsForSelected();
      if (!visible.length && !motorPlaying && !motorPaused) return null;
      return <div style={{ position: "absolute", left: "50%", bottom: 14, transform: "translateX(-50%)", display: "flex", alignItems: "center", gap: 6, padding: "6px 10px", borderRadius: 10, background: "rgba(255,255,255,.94)", border: "1px solid #d7dee8", boxShadow: "0 4px 14px rgba(15,23,42,.14)", zIndex: 40, maxWidth: "92%", overflowX: "auto" }}>
        <span style={{ fontSize: 11, fontWeight: 700, color: "#334155", whiteSpace: "nowrap" }}>动作</span>
        {!visible.length ? <span style={{ fontSize: 11, color: "#94a3b8", whiteSpace: "nowrap" }}>该零件没有动作</span>
          : visible.map(m => {
            const on = motorPlaying && motorRunSet.has(m.id);
            return <button key={m.id} type="button" title={`播放「${m.name}」${m.axisVecSI ? "（自定义转轴）" : ""}；碰撞检测${motorCollide ? "开，撞上会退回并提示" : "关"}`} style={{ ...compactBtn, whiteSpace: "nowrap", ...(on ? { background: "#dbeafe", borderColor: "#60a5fa", color: "#1d4ed8" } : {}) }} onClick={() => toggleMotorRun(m)}>{on ? "■ " : "▶ "}{m.name}</button>;
          })}
        {motorPlaying ? <>
            <button type="button" style={compactBtn} onClick={() => pauseMotorSim()}>暂停</button>
            <button type="button" style={compactBtn} onClick={() => stopMotorSim()}>停止</button>
          </> : motorPaused ? <>
            <button type="button" style={compactBtn} onClick={() => resumeMotorSim()}>继续</button>
            <button type="button" style={compactBtn} onClick={() => stopMotorSim()}>复位</button>
          </> : motors.length > 1 ? <button type="button" style={compactBtn} onClick={() => startMotorSim()}>全部</button> : null}
      </div>;
    })()}
    <Feudal3dViewOrientation suspended={recentOpen || arrayOpen || asmShot} onPick={applyAssemblyView} />
    <Feudal3dGamepadCrosshair />
    <Feudal3dGamepadMenuOverlay />
    <Feudal3dGamepadRadialOverlay />
    <input hidden ref={upload} type="file" accept=".json,.f3d.json" onChange={async e => { try { const f = e.target.files?.[0]; if (f) { const disk = await resolveOpenedFeudal3dProjectPath(f); setProjectFilePath(disk); const snap = validate(JSON.parse(await f.text())); await accept(snap, undefined, false); if (disk) { rememberProjectPath(disk); await recordOpen(snap, ""); } setMessage(disk ? `已打开 ${disk}` : "已打开项目（未拿到磁盘路径，DXF 无法写到 f3d 同目录）"); } } catch (err) { setMessage(String(err)); } e.target.value = ""; }} />
    <input hidden ref={stepUpload} type="file" accept=".step,.stp" onChange={async e => { const f = e.target.files?.[0]; if (f) await importStepFile(f); e.target.value = ""; }} />
    {recentOpen ? <Feudal3dRecentProjectsDialog busy={busy} onClose={() => setRecentOpen(false)} onOpen={(p) => { void openProjectAt(p); }} /> : null}
    {purchasedOpen ? <Feudal3dPurchasedPanel items={snapshot?.purchased ?? []} projectName={snapshot?.name ?? ""} projectFilePath={projectFilePath} busy={busy} onClose={() => setPurchasedOpen(false)} onCommit={commitPurchased} /> : null}
    {arrayOpen ? <div style={{ position: "absolute", inset: 0, zIndex: 100, background: "#0f172a66", display: "grid", placeItems: "center", padding: 16 }}>
      <div style={{ ...cardStyle, width: 390, maxWidth: "100%", maxHeight: "90%", overflow: "auto", padding: 14 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, fontWeight: 700, fontSize: 15 }}>
          零件阵列 <span style={{ flex: 1 }} /><button type="button" style={compactBtn} onClick={() => setArrayOpen(false)}>关闭</button>
        </div>
        <div style={{ color: "#64748b", fontSize: 12, margin: "6px 0" }}>多选零件后生成阵列，原件和副本会归入同一个子装配体。</div>
        <div style={{ display: "flex", gap: 6, marginBottom: 6 }}>
          <button type="button" style={compactBtn} onClick={() => setArrayPartIds(new Set(snapshot?.components.filter(c => !c.assembly).map(c => c.id) ?? []))}>全选零件</button>
          <button type="button" style={compactBtn} onClick={() => setArrayPartIds(new Set())}>清空</button>
          <span style={{ alignSelf: "center", color: "#64748b", fontSize: 11 }}>已选 {arrayPartIds.size}</span>
        </div>
        <div style={{ border: "1px solid #d6dde7", borderRadius: 7, maxHeight: 220, overflow: "auto", padding: "3px 6px" }}>
          {(snapshot?.components.filter(c => !c.assembly) ?? []).map(c => <label key={c.id} style={{ display: "flex", alignItems: "center", gap: 7, padding: "4px 2px", fontSize: 12, cursor: "pointer" }}>
            <input type="checkbox" checked={arrayPartIds.has(c.id)} onChange={e => setArrayPartIds(old => { const next = new Set(old); e.target.checked ? next.add(c.id) : next.delete(c.id); return next; })} />
            <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{c.name}</span>
            <span style={{ marginLeft: "auto", color: "#94a3b8", fontSize: 10 }}>{c.parentId ? "子装配内" : "顶层"}</span>
          </label>)}
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginTop: 10, fontSize: 12 }}>
          <label>阵列方向<select value={arrayAxis} onChange={e => setArrayAxis(e.target.value as "x" | "y" | "z")} style={{ display: "block", width: "100%", marginTop: 3, padding: 5 }}><option value="x">X 方向</option><option value="y">Y 方向</option><option value="z">Z 方向</option></select></label>
          <label>间距 mm<input type="number" min="0.001" step="1" value={arraySpacing} onChange={e => setArraySpacing(e.target.value)} style={{ display: "block", width: "100%", boxSizing: "border-box", marginTop: 3, padding: 5 }} /></label>
          <label>阵列数量（含原件）<input type="number" min="2" max="200" step="1" value={arrayCount} onChange={e => setArrayCount(e.target.value)} style={{ display: "block", width: "100%", boxSizing: "border-box", marginTop: 3, padding: 5 }} /></label>
          <label>装配体名称<input value={arrayName} onChange={e => setArrayName(e.target.value)} style={{ display: "block", width: "100%", boxSizing: "border-box", marginTop: 3, padding: 5 }} /></label>
        </div>
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 6, marginTop: 12 }}>
          <button type="button" style={compactBtn} onClick={() => setArrayOpen(false)}>取消</button>
          <button type="button" style={compactPrimaryBtn} disabled={busy || !arrayPartIds.size} onClick={() => { void createArray(); }}>创建阵列装配体</button>
        </div>
      </div>
    </div> : null}
    {asmShot ? <Feudal3dRegionScreenshot autoStart onClosed={() => setAsmShot(false)} /> : null}
    <div style={hintChipStyle}>
      <div style={{ pointerEvents: "auto", alignSelf: "flex-start", display: "flex", alignItems: "center", gap: 6 }}>
          <Feudal3dOverflowMenu
            label="更多"
            title="项目 / 模型 / 视图 / 配合"
            hint={[snapshot?.name || "未打开", [projectFilePath, formatFileSize(projectFileSize)].filter(Boolean).join(" · "), message].filter(Boolean).join("\n")}
            items={[
              sharedSketchTo3dOverflowItem({ open: sketchTo3dOpen, onToggle: () => { onToggleSketchTo3d?.(); } }),
              sharedDevinChatOverflowItem({ open: devinChatOpen, onToggle: () => { onToggleDevinChat?.(); } }),
              { id: "new-project", section: "项目", label: "新建项目", title: "新建一个空项目，不覆盖当前已保存的文件", disabled: busy, primary: true, run: () => { void createProject(); } },
              { id: "capture", section: "项目", label: busy ? "读取中…" : "读取 SW 装配", disabled: busy, run: () => { void capture(); } },
              { id: "open", section: "项目", label: "打开项目", disabled: busy, run: () => { void openProjectFromDisk(); } },
              sharedRecentOverflowItem({ section: "项目", disabled: busy, onRecent: () => setRecentOpen(true) }),
              sharedRevealFolderOverflowItem({ section: "项目", filePath: projectFilePath, disabled: busy, onReveal: revealProjectFolder }),
              sharedLazyBrowserOverflowItem({ section: "项目", source: "lazystones" }),
              sharedLazyBrowserOverflowItem({ section: "项目", source: "jlc" }),
              ...sharedWindowOverflowItems({
                windows: otherWindows,
                selfInstance,
                rowsDisabled: busy,
                newWindowTitle: "开一个装配页新窗口（不带这个项目），在本标签页打开，浏览器返回回到这里",
                sameDoc: (row) => sameOpenDoc(row.path),
                openWindow: openWindowRow,
              }),
              { id: "save", section: "项目", label: "保存项目", disabled: !snapshot || busy || assemblyReadOnly, run: () => { void saveProjectToDisk(); } },
              { id: "close-project", section: "项目", label: "关闭项目", title: "关闭当前项目但保留项目文件和最近项目记录", disabled: busy || (!snapshot && !projectFilePath), run: () => { void closeProject(); } },
              sharedPurchasedOverflowItem({ section: "项目", open: purchasedOpen, count: snapshot?.purchased?.length ?? 0, disabled: busy, onToggle: () => setPurchasedOpen(open => !open) }),
              ...sharedClipboardOverflowItems({
                section: "项目",
                copyTitle: "复制当前项目到剪贴板，另一台 Feudal3D 可粘贴",
                copyDisabled: !snapshot || busy,
                onCopy: () => onCopyModel?.(),
                pasteDisabled: busy,
                onPaste: () => onPasteModel?.(),
              }),
              { id: "back", section: "项目", label: "返回建模", run: () => onClose() },
              { id: "models", section: "模型", label: `项目模型列表（${projectModels.length}）`, title: "列出当前项目隶属的所有模型，新建的模型会自动加进列表", primary: modelsOpen, run: () => setModelsOpen(open => !open) },
              { id: "tree", section: "模型", label: treeOpen ? "收起模型树" : "模型树", title: "展开左侧模型树（装配层级，含子装配分组），配合「项目模型列表」用", primary: treeOpen, run: () => setTreeOpen(open => !open) },
              { id: "new-part", section: "模型", label: "新建普通模型", disabled: busy, run: () => { void createOrdinary(); } },
              { id: "insert", section: "模型", label: "插入普通模型", disabled: busy || !hasParts, run: () => { void insertOrdinary(); } },
              { id: "import-step", section: "模型", label: "导入 STEP", title: "把 .step/.stp 文件解析成组件插进当前装配；层级变子装配，实体成保形网格体", disabled: busy || !snapshot, run: () => stepUpload.current?.click() },
              { id: "array", section: "模型", label: "零件阵列", title: "多选零件并按方向、间距和数量创建阵列子装配体", disabled: busy || !hasParts, run: () => { setArrayPartIds(selected && snapshot?.components.some(c => c.id === selected && !c.assembly) ? new Set([selected]) : new Set()); setArrayOpen(true); } },
              { id: "multi", section: "模型", label: multiSelectMode ? "完成多选" : "多选模型", title: multiSelectMode ? "结束多选；当前选择保留用于测量" : "开启后可在模型或装配树中逐个选择模型，再点一次取消选择", disabled: busy || !hasParts || !!mateDraft || moveMode, primary: multiSelectMode, run: () => { if (multiSelectMode) setMultiSelectMode(false); else { setMultiSelectedIds(new Set()); setSelected(""); setMateId(""); setMultiSelectMode(true); setMessage("多选模式已开启，请在模型或装配树中选择两件模型"); } } },
              { id: "rebuild", section: "模型", label: "重建模型", title: "重新生成所有零件的三维显示；增删零件或修改零件数据后会自动重建，删除或修改配合不需要重建", disabled: !snapshot || busy, run: () => { skipRebuildFor.current = null; setRebuildVersion(v => v + 1); } },
              { id: "interference", section: "模型", label: interferenceReport?.status === "checking" ? "干涉检查中…" : `干涉 ${interferenceReport?.confirmed?.length ?? interferenceReport?.pairs.length ?? 0} / 接口 ${interferenceReport?.allowed?.length ?? 0} / 未检查 ${interferenceReport?.uncheckable.length ?? 0}`, title: "显示未声明的实体体积相交、已声明装配接口及无法检查的实体", disabled: interferenceReport?.status === "checking" || !interferenceReport, run: () => {
                const report = interferenceReport;
                if (!report) return;
                const line = (pair: InterferenceCheckResult["pairs"][number] & { componentAName?: string; componentBName?: string }) => `${pair.componentAName ?? pair.componentA} ↔ ${pair.componentBName ?? pair.componentB}：${pair.volumeMm3.toFixed(2)} mm³`;
                const confirmed = (report.confirmed ?? report.pairs).map(line).join("\n");
                const allowed = (report.allowed ?? []).map(pair => `${line(pair)}（${pair.reason}）`).join("\n");
                const unsupported = report.uncheckable.map(item => `${item.componentId || "检查"}${item.bodyIndex >= 0 ? ` / 实体 ${item.bodyIndex + 1}` : ""}：${item.reason}`).join("\n");
                window.alert([`项目：${report.projectName}`, `检查时间：${report.generatedAt}`, `状态：${report.status}`, confirmed ? `未声明干涉：\n${confirmed}` : "没有未声明的实体体积干涉", allowed ? `已声明接口重叠：\n${allowed}` : "", unsupported ? `无法检查：\n${unsupported}` : ""].filter(Boolean).join("\n\n"));
              } },
              { id: "3mf", section: "模型", label: "导出3MF", title: "把当前装配导出为 .3mf（毫米，Z 朝上），隐藏的零件不导出", disabled: !root || busy, run: () => exportAssembly3mf() },
              { id: "stl", section: "模型", label: "导出STL", title: "导出 STL（毫米，Z 朝上）。多个实体打成一个 zip，每个实体一个 .stl，切片软件里能分开看到", disabled: !root || busy, run: () => exportAssemblyStl() },
              { id: "undo", section: "模型", label: "还原上一步", title: "撤销最近一次项目更改（读取 SW / 打开 / 新建 / 插入 / 删除），可连续还原，Ctrl+Z", disabled: busy || !history.length, run: () => { void undoStep(); } },
              { id: "redo", section: "模型", label: "恢复上一步", title: "把刚才还原掉的项目更改加回来，Ctrl+Y", disabled: busy || !future.length, run: () => { void redoStep(); } },
              ...(multiSelectedIds.size > 0 ? [{ id: "clear-multi", section: "模型", label: "清空多选", disabled: busy, run: () => { setMultiSelectedIds(new Set()); setSelected(""); setMateId(""); setMessage("已清空多选"); } }] : []),
              ...sharedViewOverflowItems({
                section: "视图",
                onFit: () => setFit(f => f + 1),
                views: true,
                proj: { persp, onToggle: () => setPersp(p => !p) },
                studio: { on: studio, onToggle: () => setStudio(s => !s) },
              }),
              { id: "view", section: "视图", label: "查看模式", title: "默认模式：拖动转视角，滚轮缩放", primary: !moveMode && !motorMode, run: () => { exitMoveMode(); exitMotorMode(); } },
              { id: "datum", section: "视图", label: "基准面", title: "显示/隐藏基准面参考件（半透明薄板，不参与打印与碰撞）", disabled: busy || !datumIds.length, primary: datumShown && !!datumIds.length, run: () => { const show = !datumShown; setHidden(old => { const next = new Set(old); for (const id of datumIds) { if (show) next.delete(id); else next.add(id); } return next; }); setMessage(show ? "已显示基准面" : "已隐藏基准面"); } },
              { id: "section", section: "视图", label: sectionPlanes.length ? `剖面视图（${sectionPlanes.length}面）` : "剖面视图", title: "X/Y/Z 三轴剖切显示；面板滑杆控制剖面位置", primary: sectionOpen, run: () => { setSectionOpen(o => { if (o) setSectionPlanes([]); return !o; }); } },
              ...sharedViewOverflowItems({
                section: "视图",
                move: { on: moveMode, onToggle: () => { if (moveMode) exitMoveMode(); else enterMoveMode(); } },
              }),
              { id: "motor-mode", section: "视图", label: "电机模式", title: "点浮动零件绑定旋转变量并自动运转做仿真；停止后回到原姿态；Esc 退出", primary: motorMode, run: () => { if (motorMode) exitMotorMode(); else enterMotorMode(); } },
              ...((snapshot?.motors?.length ?? 0) ? [{ id: "motor-run", section: "视图", label: motorPlaying ? "停止仿真" : "运行仿真", title: "运行/停止电机仿真；停止后零件回到原姿态", primary: motorPlaying, run: () => { if (motorPlaying) stopMotorSim(); else startMotorSim(); } }] : []),
              ...sharedViewOverflowItems({
                section: "视图",
                ghost: { active: ghostIds().length > 0 && ghostIds().every(id => ghost.has(id)), disabled: !ghostIds().length, onToggle: () => toggleGhostSelected() },
                ghostClear: ghost.size ? { onClear: () => { setGhost(new Set()); setMessage("已恢复全部实体"); } } : undefined,
              }),
              { id: "pose-save", section: "快照", label: multiSelectedIds.size ? `保存位姿快照（选中 ${multiSelectedIds.size} 件）` : "保存位姿快照", title: "把当前所有零件的位姿存成命名快照，随项目文件保存；Ctrl+点选多个零件后只存选中件并立即只显示它们", disabled: !snapshot || busy, run: () => { const name = window.prompt("快照名称", `快照 ${(snapshot?.snapshots?.length ?? 0) + 1}`)?.trim(); if (name) void savePoseSnapshot(name); } },
              ...(snapshot?.snapshots ?? []).flatMap(s => [
                { id: `pose-open-${s.id}`, section: "快照", label: `▶ ${s.name}`, title: "把快照里存了位姿的零件恢复到保存位置", disabled: busy, run: () => { void applyPoseSnapshot(s.id); } },
                { id: `pose-del-${s.id}`, section: "快照", label: `删除「${s.name}」`, disabled: busy, run: () => deletePoseSnapshot(s.id) },
              ]),
              sharedShotOverflowItem({ section: "视图", onShot: () => setAsmShot(true) }),
              { id: "reference", section: "视图", label: referenceState.open ? "关闭参考窗口" : "参考窗口", title: "右上角参考图/参考模型的查看窗；装配页里缩略卡收进这个菜单，手柄三杠 / Start 同样开关", disabled: !referenceState.available, primary: referenceState.open, run: () => window.dispatchEvent(new Event(FEUDAL3D_REFERENCE_OPEN_EVENT)) },
              sharedRefSitesOverflowItem({
                section: "视图",
                onOpenSite: (site) => openRefSitePopup(site.url, site.embed === "lazystones" ? "feudal3d-lazystones" : `feudal3d-ref-${site.id}`),
              }),
              { id: "mate", section: "配合", label: mateDraft ? "取消新建配合" : "新建配合", title: mateDraft ? "正在新建配合，再点可取消" : "先选择配合类型；重合配合点两个平面，所属装配体整组贴合", disabled: busy || !hasParts, primary: !!mateDraft, run: () => { if (mateDraft) cancelCreateMate(); else beginCreateMate(); } },
              sharedMeasureOverflowItem({ section: "配合", on: measurePlanes, disabled: !root || busy, onToggle: () => toggleMeasurePlanes() }),
              { id: "gap", section: "配合", label: measuringDistance ? "测量中…" : "测量间距", title: "测量所选两件模型三角网格表面之间的最近距离", disabled: busy || measuringDistance || multiSelectedIds.size !== 2 || !root, run: () => { void measureSelectedDistance(); } },
            ]}
          />
      </div>
      {sectionOpen ? (
        <div style={{ ...cardStyle, pointerEvents: "auto", alignSelf: "flex-start", padding: "7px 10px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12, fontWeight: 700, color: "#334155" }}>
            剖面
            <span style={{ flex: 1 }} />
            <button type="button" style={compactBtn} title="关闭剖面视图" onClick={() => { setSectionOpen(false); setSectionPlanes([]); }}>×</button>
          </div>
          {(["x", "y", "z"] as const).map(a => {
            const p = sectionPlanes.find(q => q.axis === a);
            const lo = sectionBounds ? sectionBounds.min[a] - 10 : -300;
            const hi = sectionBounds ? sectionBounds.max[a] + 10 : 300;
            return (
              <div key={a} style={{ display: "flex", alignItems: "center", gap: 5, fontSize: 11, marginTop: 4 }}>
                <button type="button" style={{ ...compactBtn, width: 22, ...(p ? { background: "#dbeafe", borderColor: "#60a5fa", color: "#1d4ed8" } : {}) }} title={`${a.toUpperCase()} 轴剖面`} onClick={() => toggleSectionAxis(a)}>{a.toUpperCase()}</button>
                <input type="range" min={lo} max={hi} step={0.5} value={p?.value ?? 0} disabled={!p} style={{ width: 110 }} onChange={e => setSectionPlanes(ps => ps.map(q => q.axis === a ? { ...q, value: +e.target.value } : q))} />
                <input type="number" value={p ? +p.value.toFixed(1) : 0} disabled={!p} style={{ width: 52, fontSize: 11, padding: "1px 3px" }} onChange={e => { const v = +e.target.value; if (Number.isFinite(v)) setSectionPlanes(ps => ps.map(q => q.axis === a ? { ...q, value: v } : q)); }} />
                <button type="button" style={compactBtn} disabled={!p} title="反转剖切方向" onClick={() => setSectionPlanes(ps => ps.map(q => q.axis === a ? { ...q, flip: !q.flip } : q))}>⇋</button>
              </div>
            );
          })}
          <div style={{ fontSize: 10, color: "#94a3b8", marginTop: 4 }}>滑杆移动剖面位置；⇋ 换向</div>
        </div>
      ) : null}
      {treeOpen ? (
        <div style={{ ...treePanelStyle, width: 240 }}>
          <div style={treeTabRowStyle}>
            <button type="button" style={treeTabBtnStyle(true)}>模型树 {snapshot?.components.length || 0}</button>
            <span style={{ flex: 1 }} />
            {foldableIds.length ? (
              <button
                type="button"
                style={{ ...treeTabBtnStyle(false), fontSize: 11 }}
                title={foldedToTop ? "展开全部装配体" : "把每个装配体收成一行，树只剩顶层装配体"}
                onClick={() => setCollapsed(foldedToTop ? new Set() : new Set(foldableIds))}
              >{foldedToTop ? "全部展开" : "收到顶层"}</button>
            ) : null}
            <button type="button" style={{ ...treeTabBtnStyle(false), fontSize: 11 }} onClick={() => setTreeOpen(false)}>收起</button>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <input
              type="search"
              aria-label="按零件名称搜索"
              placeholder="按零件名称搜索"
              value={componentQuery}
              onChange={e => setComponentQuery(e.target.value)}
              style={{ flex: 1, minWidth: 0, boxSizing: "border-box", padding: "6px 8px", border: "1px solid #cbd5e1", borderRadius: 6, fontSize: 12, outlineColor: "#2563eb" }}
            />
            {componentQuery ? <>
              <span style={{ color: "#64748b", fontSize: 11, whiteSpace: "nowrap" }}>匹配 {componentSearchCount}</span>
              <button type="button" aria-label="清除零件名称搜索" title="清除搜索" style={{ ...treeTabBtnStyle(false), padding: "3px 7px" }} onClick={() => setComponentQuery("")}>清除</button>
            </> : null}
          </div>
          <div ref={treeListRef} style={treeListStyle}>
            {snapshot?.components.length
              ? componentSearch && componentSearchCount === 0
                ? <div style={{ fontSize: 12, color: "#909399", padding: 6 }}>没有匹配的零件</div>
                : tree("")
              : <div style={{ fontSize: 12, color: "#909399" }}>空项目，可新建普通模型</div>}
          </div>
        </div>
      ) : null}
      {modelsOpen ? (
        <div style={{ ...treePanelStyle, width: 240, maxHeight: "min(52vh, 480px)" }}>
          <div style={treeTabRowStyle}>
            <button type="button" style={treeTabBtnStyle(true)}>项目模型 {projectModels.length}</button>
            <span style={{ flex: 1 }} />
            <button type="button" style={{ ...treeTabBtnStyle(false), fontSize: 11 }} onClick={() => setModelsOpen(false)}>收起</button>
          </div>
          <div style={{ fontSize: 11, color: "#64748b", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={projectFilePath || snapshot?.name || ""}>
            {snapshot?.name || "未打开项目"}{projectFilePath ? ` · ${projectFilePath}` : ""}
          </div>
          <div style={treeListStyle}>
            {projectModels.length ? projectModels.map(c => {
              const parent = c.parentId ? snapshot?.components.find(x => x.id === c.parentId) : undefined;
              const tags = [parent ? `子装配「${parent.name}」内` : "顶层", c.fixed ? "固定" : "", c.suppressed ? "压缩" : "", hidden.has(c.id) ? "隐藏" : "", componentIsGhost(c.id) ? "透明" : ""].filter(Boolean).join(" · ");
              return <button type="button" key={c.id} style={{ ...(selected === c.id || multiSelectedIds.has(c.id) ? treeItemSelectedStyle : treeItemStyle), boxSizing: "border-box" }} title={`选中「${c.name}」（编辑模型 / 透明 / 隐藏 / 删除在「零件栏」里）；Ctrl+点击加选/取消多选`} onClick={e => { const additive = e.ctrlKey || e.metaKey; pickComponent(c.id, additive); }}>
                <span style={{ minWidth: 0, flex: 1, display: "flex", flexDirection: "column", alignItems: "stretch" }}>
                  <span style={treeItemNameStyle}>◇ {c.name}</span>
                  <span style={{ fontSize: 10.5, color: "#909399", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{tags}</span>
                </span>
              </button>;
            }) : <div style={{ fontSize: 12, color: "#909399" }}>{snapshot ? "项目里还没有模型，点下面的「新建普通模型」加一个" : "先打开或新建项目"}</div>}
          </div>
          <div style={treeTabRowStyle}>
            <button type="button" style={miniPrimaryBtnStyle} disabled={busy} onClick={() => { void createOrdinary(); }}>新建普通模型</button>
            <span style={{ flex: 1 }} />
            <button type="button" style={treeTabBtnStyle(false)} onClick={() => setTreeOpen(open => !open)}>{treeOpen ? "收起模型树" : "模型树"}</button>
          </div>
        </div>
      ) : null}
    </div>
    {mateDraft || chosenMate || component || mateListComponent || measurePlanes ? (
      <div style={{ position: "absolute", right: 12, top: 12, width: 268, maxWidth: "min(268px, calc(100% - 24px))", maxHeight: "calc(100% - 24px)", overflowY: "auto", zIndex: 40, display: "flex", flexDirection: "column", gap: 8, pointerEvents: "none" }}>
        {measurePlanes ? (
          <div style={{ ...cardStyle, padding: "8px 10px", fontSize: 12 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <div style={{ fontWeight: 700, fontSize: 12.5 }}>测量</div>
              <button type="button" style={{ ...treeTabBtnStyle(measurePickLines), fontSize: 11, padding: "2px 8px" }} title={measurePickLines ? "选线已开：点击选择边线。再点改回选面" : "当前选择面。打开后点击改为选择边线"} onClick={() => setMeasurePickLines(on => { const next = !on; setMessage(next ? "选线已开：点模型会选最近的边线" : "选线已关：点模型会选面，圆柱面显示直径"); return next; })}>选线</button>
              <span style={{ flex: 1 }} />
              <button type="button" style={compactBtn} onClick={() => { setMeasurePlanes(false); setMeasureItems([]); setMessage("已退出测量"); }}>完成</button>
            </div>
            <div style={{ color: "#64748b", marginTop: 4 }}>{measurePickLines ? "选线已开：点模型选边线。再点一次可取消。" : "点面测量。单个圆柱面显示直径；两个面量距离。打开「选线」改为选边线。"}</div>
            {measureItems.map((item, i) => (
              <div key={item.kind === "line" ? `line-${item.line.componentId}-${item.line.key}` : `face-${item.face.componentId}-${item.face.bodyIndex}-${item.face.faceId}`} style={{ display: "flex", alignItems: "center", gap: 6, marginTop: 4 }}>
                <span style={{ width: 10, height: 10, borderRadius: 2, flexShrink: 0, background: MATE_FACE_COLORS[i] ?? "#94a3b8" }} />
                <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{i === 0 ? "第一项" : "第二项"} · {item.kind === "line" ? "边线" : item.face.kind === "cylinder" ? `圆柱面${cylinderDiameterText(item.face) ? ` ${cylinderDiameterText(item.face)}` : ""}` : "平面"} · {snapshot?.components.find(c => c.id === (item.kind === "line" ? item.line.componentId : item.face.componentId))?.name ?? ""}{item.kind === "face" ? (() => { const b = faceBodyName(item.face); return b ? ` · ${b}` : ""; })() : ""}</span>
                <button type="button" style={compactBtn} onClick={() => { const next = measureItems.filter((_, index) => index !== i); setMeasureItems(next); setMessage(describeMeasure(next)); }}>清空</button>
              </div>
            ))}
            <div style={{ marginTop: 6, fontWeight: 600 }}>{measureReadout(measureItems)}</div>
            <button type="button" style={{ ...compactBtn, marginTop: 6 }} disabled={!measureItems.length} onClick={() => { setMeasureItems([]); setMessage(measurePickLines ? "已清空，请点边线" : "已清空，请点平面或圆柱面"); }}>全部清空</button>
          </div>
        ) : null}
        {mateDraft ? (
          <div style={{ ...cardStyle, padding: "8px 10px", fontSize: 12 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <div style={{ fontWeight: 700, fontSize: 12.5 }}>新建配合</div>
              <span style={{ flex: 1 }} />
              <button type="button" style={compactBtn} onClick={cancelCreateMate}>关闭</button>
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 4, marginTop: 6 }}>
              {MATE_TYPE_OPTIONS.map(opt => (
                <button key={opt.type} type="button" style={treeTabBtnStyle(mateDraft.type === opt.type)} onClick={() => chooseMateType(opt)}>{opt.label}</button>
              ))}
            </div>
            {mateDraft.type === "swMateDISTANCE" ? (
              <label style={{ fontSize: 12, display: "flex", alignItems: "center", gap: 4, marginTop: 6 }}>
                距离 mm
                <input type="number" step="0.1" value={mateDraft.dimensionMm ?? 0} onChange={e => setMateDraft(d => d ? { ...d, dimensionMm: Number(e.target.value) || 0 } : d)} style={{ width: 64, font: "inherit", fontSize: 12, padding: "2px 6px" }} />
              </label>
            ) : null}
            {mateDraft.type === "swMateCOINCIDENT" || mateDraft.type === "feudal3dCENTER" ? (
              <div style={{ display: "flex", flexDirection: "column", gap: 4, marginTop: 6 }}>
                {Array.from({ length: mateDraft.type === "feudal3dCENTER" ? 4 : 2 }, (_, i) => i).map(i => (
                  <div key={i} style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12 }}>
                    <span style={{ width: 10, height: 10, borderRadius: 2, flexShrink: 0, background: MATE_FACE_COLORS[i % MATE_FACE_COLORS.length] }} />
                    <span style={{ width: 42, color: "#64748b", flexShrink: 0 }}>{mateDraft.type === "feudal3dCENTER" ? `第${i < 2 ? "一组" : "二组"}${i % 2 + 1}` : i === 0 ? "第一面" : "第二面"}</span>
                    <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", fontWeight: mateDraft.faces[i] ? 600 : 400, color: mateDraft.faces[i] ? "#303133" : "#94a3b8" }} title={faceSlotText(mateDraft.faces[i])}>{faceSlotText(mateDraft.faces[i])}</span>
                    <button type="button" style={compactBtn} disabled={!mateDraft.faces[i]} onClick={() => clearMateFace(i)}>清空</button>
                  </div>
                ))}
                <div style={{ display: "flex", gap: 6, marginTop: 2 }}>
                  <button type="button" style={compactBtn} disabled={!mateDraft.faces.length} onClick={() => clearMateFace("all")}>全部清空</button>
                  <button type="button" style={compactPrimaryBtn} disabled={mateDraft.faces.length < (mateDraft.type === "feudal3dCENTER" ? 4 : 2)} onClick={() => { const center = mateDraft.type === "feudal3dCENTER"; void finishCreateMate(mateDraft.faces[0].componentId, mateDraft.faces[center ? 2 : 1].componentId, mateDraft); }}>{mateDraft.type === "feudal3dCENTER" ? "确定居中" : "确定配合"}</button>
                </div>
              </div>
            ) : mateDraft.type ? <div style={{ marginTop: 6, color: "#64748b" }}>在模型上依次点两个零件</div> : <div style={{ marginTop: 6, color: "#64748b" }}>先选择配合类型</div>}
          </div>
        ) : null}
        {chosenMate && !mateDraft ? (
          <div style={{ ...cardStyle, padding: "6px 8px", fontSize: 12 }}>
            <div style={{ fontWeight: 700, fontSize: 12.5, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={chosenMate.name}>{chosenMate.name}</div>
            <div style={{ fontSize: 10.5, color: "#64748b", marginTop: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {mateTypeLabel(chosenMate.type)}
              {chosenMate.suppressed ? " · 压缩" : ""}
              {chosenMate.dimensionSI != null ? ` · ${Math.round(chosenMate.dimensionSI * 10000) / 10} mm` : ""}
            </div>
            <div style={{ marginTop: 6, display: "flex", flexDirection: "column", gap: 2 }}>
              {chosenMate.entities.map((e, i) => {
                const name = e.componentId ? (snapshot?.components.find(c => c.id === e.componentId)?.name ?? e.componentId) : e.referenceUnavailable ? "未解析配合对象" : "原点";
                const kind = e.surfaceType === 4001 || (e.type === "face" && e.surfaceType == null) ? "面" : e.type === "edge" ? "边" : e.type === "vertex" ? "点" : e.type === "face" ? "面" : "参考";
                return <div key={`${e.componentId}-${i}`} style={{ fontSize: 11, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", display: "flex", alignItems: "center", gap: 6 }} title={name}><span style={{ width: 10, height: 10, borderRadius: 2, flexShrink: 0, background: MATE_FACE_COLORS[i] ?? "#94a3b8" }} />{i === 0 ? "第一面" : i === 1 ? "第二面" : `第${i + 1}`} · {name} · {kind}</div>;
              })}
            </div>
            <div style={{ display: "flex", gap: 4, flexWrap: "wrap", marginTop: 6 }}>
              <button type="button" style={chosenMate.alignment.includes("ANTI") ? compactBtn : compactPrimaryBtn} title={mateCanReverse(chosenMate) ? "未固定的一侧翻回法向同向" : "需要两个平面才能反向"} disabled={busy || !mateCanReverse(chosenMate)} onClick={() => { if (chosenMate.alignment.includes("ANTI")) void reverseSelectedMate(); }}>同向</button>
              <button type="button" style={chosenMate.alignment.includes("ANTI") ? compactPrimaryBtn : compactBtn} title={mateCanReverse(chosenMate) ? "未固定的一侧绕接触点翻到贴合面另一侧" : "需要两个平面才能反向"} disabled={busy || !mateCanReverse(chosenMate)} onClick={() => { void reverseSelectedMate(); }}>反向</button>
              <button type="button" style={compactDangerBtn} title={`删除配合「${chosenMate.name}」`} disabled={busy} onClick={() => { void deleteSelectedMate(chosenMate.id); }}>删除配合</button>
              <button type="button" style={compactBtn} onClick={() => setMateId("")}>关闭</button>
            </div>
          </div>
        ) : null}
        {mateListComponent && !mateDraft ? (
          <div style={{ ...cardStyle, padding: "6px 8px", fontSize: 12, pointerEvents: "auto" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 5 }}>
              <div style={{ fontWeight: 700, flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={`${mateListComponent.name} 的相关配合`}>{mateListComponent.name} · 相关配合（{componentMates.length}）</div>
              <button type="button" style={compactBtn} onClick={() => { setMateListComponentId(""); setComponentMateQuery(""); setSelectedMateIds(new Set()); }}>关闭</button>
            </div>
            <input placeholder="搜索此零件的配合" value={componentMateQuery} onChange={e => setComponentMateQuery(e.target.value)} style={{ boxSizing: "border-box", width: "100%", marginTop: 5, font: "inherit", fontSize: 11, padding: "4px 6px", borderRadius: 6, border: "1px solid #c9d2de" }} />
            <div style={{ display: "flex", gap: 4, flexWrap: "wrap", marginTop: 4 }}>
              <button type="button" style={compactBtn} disabled={!filteredComponentMates.length} onClick={() => setSelectedMateIds(old => new Set([...old, ...filteredComponentMates.map(m => m.id)]))}>全选当前</button>
              <button type="button" style={compactBtn} disabled={!selectedMateIds.size} onClick={() => setSelectedMateIds(new Set())}>清空选择</button>
              <button type="button" style={compactDangerBtn} disabled={busy || !selectedMateIds.size} onClick={() => { void deleteCheckedMates(); }}>删除所选（{selectedMateIds.size}）</button>
            </div>
            <div style={{ marginTop: 4, maxHeight: 180, overflowY: "auto", display: "flex", flexDirection: "column", gap: 3 }}>
              {filteredComponentMates.length ? filteredComponentMates.map(m => {
                const scopeName = m.scope ? snapshot?.components.find(c => c.id === m.scope)?.name ?? m.scope : snapshot?.name ?? "顶层装配";
                const relatedNames = [...new Set(m.entities.map(e => e.componentId ? snapshot?.components.find(c => c.id === e.componentId)?.name ?? e.componentId : e.referenceUnavailable ? "未解析对象" : "原点") )].join(" ↔ ");
                return <div key={m.id} style={{ display: "flex", alignItems: "center", gap: 4 }}>
                  <input type="checkbox" aria-label={`选择配合 ${m.name}`} checked={selectedMateIds.has(m.id)} onChange={e => setSelectedMateIds(old => { const next = new Set(old); if (e.target.checked) next.add(m.id); else next.delete(m.id); return next; })} style={{ width: 20, height: 20, flexShrink: 0, accentColor: "#2563eb" }} />
                  <button type="button" style={{ ...(mateId === m.id ? treeItemSelectedStyle : treeItemStyle), flex: 1, minWidth: 0, flexDirection: "column", alignItems: "stretch" }} title={`${m.name} · ${scopeName} · ${relatedNames}`} onClick={() => { setMateId(m.id); setIsolated(null); }}>
                    <span style={{ display: "flex", justifyContent: "space-between", gap: 6, minWidth: 0 }}><span style={treeItemNameStyle}>{m.name}</span><span style={treeItemTypeStyle}>{mateTypeLabel(m.type)}{m.suppressed ? " · 压缩" : ""}</span></span>
                    <span style={{ fontSize: 10, color: "#64748b", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{scopeName} · {relatedNames}</span>
                  </button>
                </div>;
              }) : <div style={{ fontSize: 11, color: "#64748b", padding: 4 }}>{componentMates.length ? "没有符合搜索条件的配合" : "没有关联配合"}</div>}
            </div>
          </div>
        ) : null}
        {component && !mateDraft ? (
      <div style={{ ...cardStyle, padding: "6px 8px", fontSize: 12 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
          <span style={panelTagStyle}>{component.assembly ? "子装配栏" : "零件栏"}</span>
          <div style={{ fontWeight: 700, fontSize: 12.5, flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={`${component.name} · ${component.fixed ? "固定" : "浮动"}`}>{component.name} · {component.fixed ? "固定" : "浮动"}</div>
          <button type="button" style={component.fixed ? compactPrimaryBtn : compactBtn} title={component.fixed ? "改回浮动后，在所属装配里可以被配合带动" : "只在所属装配内钉住。上级子装配仍可整组被配合或拖动带走；它自己不会相对上级单独挪动"} disabled={busy} onClick={() => { void setComponentFixed(component.id, !component.fixed); }}>{component.fixed ? "设为浮动" : "设为固定"}</button>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 4, marginTop: 4, flexWrap: "wrap" }}>
          <button type="button" style={componentIsGhost(component.id) ? compactPrimaryBtn : compactBtn} title={componentIsGhost(component.id) ? "取消透明。指针放在零件上按 Shift+Tab 同样可还原" : "透明化该零件，方便看内部；再点一次恢复。指针放在零件上按住 Caps 再按 Tab 同样有效"} disabled={component.suppressed} onClick={() => toggleGhostIds([component.id])}>{componentIsGhost(component.id) ? "取消透明" : "透明"}</button>
          <button type="button" style={compactBtn} title={hidden.has(component.id) ? "重新显示这个零件" : "暂时隐藏这个零件（不删除）。指针放在零件上按 Tab 同样有效，Shift+Tab 在原处显示"} disabled={component.suppressed} onClick={() => setHidden(old => { const next = new Set(old); if (next.has(component.id)) next.delete(component.id); else next.add(component.id); return next; })}>{hidden.has(component.id) ? "显示" : "隐藏"}</button>
          {!component.assembly ? <button type="button" style={featureTreeIds.has(component.id) ? compactPrimaryBtn : compactBtn} title="展开该零件的特征树，看模型里有哪些特征；特征行挂在模型树该零件行下" onClick={() => toggleFeatureTree(component.id)}>{featureTreeIds.has(component.id) ? "收起特征" : "展开特征"}</button> : null}
          {!component.assembly ? <button type="button" style={compactBtn} title={fitted ? "去建模页编辑这个零件（草图 / 特征 / 钣金）" : "此零件还没有拟合出可编辑的建模数据"} onClick={() => {
            if (!snapshot) { setMessage("装配快照还没有加载完，等一下再点"); return; }
            if (!fitted) { setMessage(`零件还没有拟合出可编辑的建模数据（键 ${docKeyOf(component)}，已拟合 ${fittedCache.current.size} 个），等重建完成再点`); return; }
            if (!onOpenPart) { setMessage("这个窗口没有接「编辑模型」入口"); return; }
            try {
              if (fitted.error) { setMessage(`零件拟合失败：${fitted.error}`); return; }
              if (fitted.sheet) { onOpenPart({ name: component.name, features: [], sheet: fitted.sheet, partKey: docKeyOf(component), sourcePath: snapshot.sourcePath, capturedAt: snapshot.capturedAt }); return; }
              if (fitted.nativeBodies) { onOpenPart({ name: component.name, features: [], nativeBodies: fitted.nativeBodies.map(copyNativeBody), partKey: docKeyOf(component), sourcePath: snapshot.sourcePath, capturedAt: snapshot.capturedAt }); return; }
              onOpenPart({ name: component.name, features: fitted.features });
            } catch (e) {
              setMessage(`打开零件编辑失败：${e instanceof Error ? e.message : String(e)}`);
            }
          }}>编辑模型</button> : null}
          <button type="button" style={compactBtn} title={`复制名称：${component.name}`} onClick={() => { void copyFeudal3dText(component.name).then(ok => setMessage(ok ? `已复制实体名称：${component.name}` : "复制实体名称失败")); }}>复制名称</button>
          <button type="button" style={compactDangerBtn} title="从项目中删除；子装配连子件、相关配合一并移除（确认后删除）" disabled={busy} onClick={() => { void deleteSelected(); }}>{component.assembly ? "删除子装配" : "删除零件"}</button>
          <button type="button" style={compactBtn} title="把选中件导成 STL 交给 ElegooSlicer 切片，读回预计打印时间和用料" disabled={printEstimateBusy} onClick={() => { void estimatePrintTime(component); }}>{printEstimateBusy ? "切片中…" : "打印时间"}</button>
        </div>
        {printEstimate?.id === component.id ? <div style={{ fontSize: 10.5, color: "#475569", marginTop: 3 }}>打印估算：{printEstimate.text}</div> : null}
        <div style={{ fontSize: 10.5, color: "#64748b", marginTop: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={component.path}>{component.path}</div>
        {selectedPosition ? <div style={{ fontSize: 10.5, color: "#475569", marginTop: 3 }} title="该组件在装配坐标系中的当前位置">
          当前坐标 mm：X {coordinate(selectedPosition.x)} · Y {coordinate(selectedPosition.y)} · Z {coordinate(selectedPosition.z)}
        </div> : null}
        {(() => {
          const partMotors = (snapshot?.motors ?? []).filter(m => m.componentId === component.id);
          return <div style={{ marginTop: 7, paddingTop: 6, borderTop: "1px solid #e5eaf1" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 4, marginBottom: 4 }}>
              <span style={{ fontSize: 11, fontWeight: 700, flex: 1 }}>电机</span>
              {(snapshot?.motors?.length ?? 0) ? <>
                {motorPlaying ? <>
                  <button type="button" style={compactPrimaryBtn} disabled={busy} title="停在当前位姿，可继续" onClick={() => pauseMotorSim()}>暂停</button>
                  <button type="button" style={compactBtn} disabled={busy} title="停止并把零件弹回原姿态" onClick={() => stopMotorSim()}>停止</button>
                </> : motorPaused ? <>
                  <button type="button" style={compactPrimaryBtn} disabled={busy} title="从暂停位姿接着转" onClick={() => resumeMotorSim()}>继续</button>
                  <button type="button" style={compactBtn} disabled={busy} title="停止并把零件弹回原姿态" onClick={() => stopMotorSim()}>复位</button>
                </> : <button type="button" style={compactBtn} disabled={busy} title="只动选中零件对应的电机（它的主件/随动件或同子装配）；停止后零件回到原姿态" onClick={() => { const own = motorsForSelected(); if (!own.length) { setMessage("该零件没有动作：点带电机的零件（髋桥偏航/大腿髋俯仰/小腿膝俯仰）或整条腿总成再仿真"); return; } startMotorSim(own.map(m => m.id)); }}>运行仿真</button>}
              </> : null}
              {partMotors.length ? null : <button type="button" style={compactPrimaryBtn} disabled={busy || component.fixed} title="把这个零件绑到一个旋转变量上。0° 是当前姿态，之后改这个角度就会绕选定轴转；在铰链里会带动整套机构。" onClick={() => { void bindMotor(component.id); }}>绑定旋转变量</button>}
            </div>
            {component.fixed ? <div style={{ fontSize: 10.5, color: "#64748b" }}>固定件不能绑电机。</div> : null}
            {partMotors.map(motor => <div key={motor.id} style={{ display: "flex", flexDirection: "column", gap: 4, marginTop: 4 }}>
              <div style={{ fontSize: 10.5, color: "#334155" }}>旋转变量「{motor.name}」</div>
              <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
                <span style={{ fontSize: 10.5 }}>轴</span>
                <select aria-label="电机旋转轴" value={motor.axisVecSI ? "custom" : motor.axis} disabled={busy} onChange={e => { if (e.target.value !== "custom") void retargetMotorAxis(motor, e.target.value as MotorAxis); }} style={{ height: 28, font: "inherit", fontSize: 11 }}>
                  {motor.axisVecSI ? <option value="custom">自定义</option> : null}
                  <option value="x">X</option>
                  <option value="y">Y</option>
                  <option value="z">Z</option>
                </select>
                <button type="button" style={compactBtn} disabled={busy} title="点选一个圆柱面（销孔/圆盘/凸台），其轴心线作为转轴、圆心作为支点——斜置关节轴也能绑" onClick={() => { setMotorAxisPick(motor.id); setMessage(`拾取转轴：点「${component.name}」或相邻件上的圆柱面（销孔/圆盘），其轴心线作转轴、圆心作支点；Esc 取消`); }}>拾取轴</button>
                <input type="number" step="1" aria-label="电机转角" defaultValue={motor.angleDeg} key={`${motor.id}:${motor.axis}:${motor.angleDeg}`} style={{ width: 72, height: 28, font: "inherit", fontSize: 11 }} onKeyDown={e => { if (e.key === "Enter") { void setMotorAngle(motor, Number((e.target as HTMLInputElement).value)); } }} />
                <span style={{ fontSize: 10.5 }}>°</span>
                <button type="button" style={compactPrimaryBtn} disabled={busy} onClick={e => { const input = (e.currentTarget.parentElement?.querySelector("input[type=number]") as HTMLInputElement | null); void setMotorAngle(motor, Number(input?.value)); }}>应用角度</button>
                <button type="button" style={compactBtn} disabled={busy} onClick={() => { void unbindMotor(motor.id); }}>解除</button>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
                <span style={{ fontSize: 10.5 }}>速度</span>
                <input type="number" step="10" aria-label="电机速度" defaultValue={motor.speedDegPerSec ?? 60} key={`speed:${motor.id}:${motor.speedDegPerSec ?? 60}`} style={{ width: 72, height: 28, font: "inherit", fontSize: 11 }} onKeyDown={e => { if (e.key === "Enter") { void setMotorSpeed(motor, Number((e.target as HTMLInputElement).value)); } }} />
                <span style={{ fontSize: 10.5 }}>°/s</span>
                <button type="button" style={compactBtn} disabled={busy} onClick={e => { const row = e.currentTarget.parentElement; const input = (row?.querySelector("input[type=number]") as HTMLInputElement | null); void setMotorSpeed(motor, Number(input?.value)); }}>应用速度</button>
              </div>
              <input type="range" min={Number.isFinite(motorLimitOf(motor).lo) ? motorLimitOf(motor).lo : -90} max={Number.isFinite(motorLimitOf(motor).hi) ? motorLimitOf(motor).hi : 90} step={1} aria-label="电机转角滑块" defaultValue={motor.angleDeg} key={`range:${motor.id}:${motor.angleDeg}`} onPointerUp={e => { void setMotorAngle(motor, Number((e.target as HTMLInputElement).value)); }} />
            </div>)}
          </div>;
        })()}
        <div style={{ marginTop: 7, paddingTop: 6, borderTop: "1px solid #e5eaf1" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 4, marginBottom: 4 }}>
            <span style={{ fontSize: 11, fontWeight: 700, flex: 1 }}>选择控制轴</span>
            <button type="button" style={{ ...(ignoreMateConstraints ? compactPrimaryBtn : compactBtn), minHeight: 34 }} title="自由移动可越过配合限制，但配合两侧可能暂时分开" onClick={() => setIgnoreMateConstraints(v => !v)}>{ignoreMateConstraints ? "自由移动 ✓" : "按配合限制"}</button>
          </div>
          <DirectionSphere orientation={cameraOrientation} selected={moveChannel} locked={lockedAxes} onSelect={channel => {
            if (lockedAxes.has(channel)) return;
            setMoveChannel(channel);
            setManualOffset(String(Math.round(currentOffsets[channel] * 100) / 100));
          }} />
          <div style={{ fontSize: 10.5, color: "#64748b", marginBottom: 2 }}>{axisLocked ? "这个方向已被约束锁住。" : "按住滑块连续调整，越靠两端越快，回中停止；松手保存并重建。"}</div>
          <ContinuousAxisSlider
            key={moveChannel}
            axis={`${moveChannel.startsWith("r") ? "绕全局" : "沿全局"} ${moveChannel.slice(1).toUpperCase()} 轴`}
            unit={moveChannel.startsWith("r") ? "°" : "mm"}
            maxRate={moveChannel.startsWith("r") ? 60 : 300}
            disabled={busy || !root || axisLocked}
            onStep={amount => moveChannel.startsWith("r")
              ? rotationStep(component.id, moveChannel.slice(1) as "x" | "y" | "z", amount)
              : translationStep(component.id, moveChannel.slice(1) as "x" | "y" | "z", amount)}
            onCommit={delta => finishContinuousMove(component.id, delta, moveChannel.startsWith("r") ? `绕全局 ${moveChannel.slice(1).toUpperCase()} 轴连续旋转` : `沿全局 ${moveChannel.slice(1).toUpperCase()} 轴连续平移`, moveChannel)}
          />
          <div style={{ display: "flex", alignItems: "center", gap: 5, marginTop: 4 }}>
            <span style={{ fontSize: 10.5, flex: 1 }}>相对原位姿 {moveChannel.slice(1).toUpperCase()}：{coordinate(currentOffsets[moveChannel])}{moveChannel.startsWith("r") ? "°" : " mm"}</span>
            <input type="number" step="0.1" value={manualOffset} onChange={e => setManualOffset(e.target.value)} aria-label="相对原位姿偏移量" style={{ width: 74, minHeight: 30, font: "inherit", fontSize: 12, padding: "2px 5px" }} />
            <button type="button" style={compactPrimaryBtn} disabled={busy || !root || axisLocked} onClick={() => { void applyManualOffset(component.id); }}>应用</button>
          </div>
        </div>
        {fitted?.error ? <div style={{ ...msgStyle, marginTop: 4, fontSize: 11 }}>{fitted.error}</div> : null}
      </div>
        ) : null}
      </div>
    ) : null}
  </div>;
}
