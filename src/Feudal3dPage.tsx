import {hintChipStyle,cardStyle,treePanelStyle,treeTabRowStyle,treeTabBtnStyle,treeListStyle,treeItemStyle,treeItemSelectedStyle,treeItemNameStyle,treeItemTypeStyle,codePreStyle,miniBtnStyle,miniPrimaryBtnStyle,sketchBarGroupStyle,sketchBarGroupLabelStyle,sketchBarPanelStyle} from "./feudal3dPanelStyles";
import Feudal3dNativePartEditor, { type NativePartActions, type NativePartSnap } from "./Feudal3dNativePartEditor";
import {
  Fragment,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type ChangeEvent,
} from "react";
import { Feudal3dEngine, type Feudal3dFeatureInfo, type Feudal3dState, type Feudal3dTool } from "./feudal3dEngine";
import { formatAabbMm } from "./feudal3d3mf";
import { applyDimKey, evalDimExpr, sanitizeDimExpr } from "./dimExpr";

import { Feudal3dGamepadMenuOverlay, Feudal3dGamepadRadialOverlay, registerFeudal3dGamepadBack, registerFeudal3dGamepadMenu, setFeudal3dGamepadMenuStatus, toggleFeudal3dGamepadLtMenu, type Feudal3dGamepadMenuAction } from "./feudal3dGamepad";
import { buildInSolidWorks, defaultSwDocumentPath } from "./feudal3dSwBuild";
import Feudal3dHarnessReference from "./Feudal3dHarnessReference";
import Feudal3dLazyBrowser from "./Feudal3dLazyBrowser";
import { projectFromModelFile } from "./feudal3dLazyProject";
import { REFERENCE_MODEL_ACCEPT, filesFromDataTransfer } from "./feudal3dReferenceModel";
import Feudal3dLogView from "./Feudal3dLogView";
import Feudal3dDrawingPanel from "./Feudal3dDrawingPanel";
import Feudal3dStepPreview from "./Feudal3dStepPreview";
import Feudal3dRegionScreenshot from "./Feudal3dRegionScreenshot";
import Feudal3dAssembly, { type AssemblySnapshot, type Feudal3dPartHandoff } from "./Feudal3dAssembly";
import Feudal3dViewOrientation, { FEUDAL3D_OPEN_VIEWS } from "./Feudal3dViewOrientation";
import { Feudal3dStandaloneView } from "./endfield/Feudal3dStandaloneView";
import { clearFeudal3dMeshHandoff, FEUDAL3D_EDIT_EVENT, peekFeudal3dMesh, takeFeudal3dEdit, type Feudal3dEditRequest } from "./endfield/showInFeudal3d";
import { getFeudal3dLog, subscribeFeudal3dLog, appendFeudal3dLog, copyFeudal3dText, feudal3dPartNameOf } from "./feudal3dLog";
import { abortOpenPerf, activeOpenPerfId, beginOpenPerf, cancelOpenPerf, finishOpenPerf, markOpenPerf } from "./feudal3dOpenPerf";
import { FEUDAL3D_VIEW_EVENT, setAgentPageState, type Feudal3dView } from "./agentPageApi";
import { FEUDAL3D_DEMO_DOCUMENT, feudal3dDocId, feudal3dDocKey, feudal3dDocKeyFromSessionPath, feudal3dDocSessionPath, loadLastFeudal3dDocument, saveLastFeudal3dDocument, setFeudal3dDocKey } from "./feudal3dDocument";
import { checkFeudal3dUpdate, openFeudal3dUpdateDownload, type Feudal3dUpdate } from "./feudal3dUpdateCheck";
import { installStepIntentHandler } from "./feudal3dStepIntent";
import { claimFeudal3dOpenPending, leaveFeudal3dOpenWindow, openSessionProjectSig, saveFeudal3dOpenSession, touchFeudal3dOpenWindow, type Feudal3dLiveWindow, type Feudal3dOpenSession } from "./feudal3dOpenSession";
import { consumeFreshWindowFlag, getInstanceId, openAnotherFeudal3dWindow } from "./instanceScope";
import { Feudal3dMenuItems, sharedClipboardOverflowItems, sharedDevinChatOverflowItem, sharedMeasureOverflowItem, sharedPurchasedOverflowItem, sharedRecentOverflowItem, sharedRefSitesOverflowItem, sharedLazyBrowserOverflowItem, sharedRevealFolderOverflowItem, sharedSketchTo3dOverflowItem, sharedWindowOverflowItems } from "./feudal3dSharedMenu";
import { reconstructBody, type SourceMesh } from "./feudal3dNative";
import { onDocChanged } from "./docBus";
import { sheetKFactor } from "./feudal3dSheet";
import {
  Feudal3dReferencePanel,
  MODEL_REF_SITES,
  initialModelRefSiteId,
  initialPanelOpen,
  openRefSitePopup,
} from "./Feudal3dReferencePanel";
import Feudal3dDailyPracticePanel from "./Feudal3dDailyPracticePanel";
import Feudal3dSketchTo3dPanel from "./Feudal3dSketchTo3dPanel";
import Feudal3dAiChatPanel from "./Feudal3dAiChatPanel";
import Feudal3dDevinChatPanel from "./Feudal3dDevinChatPanel";
import {
  buildFeudal3dClipboardProject,
  copyFeudal3dModelText,
  encodeFeudal3dClipboard,
  feudal3dClipboardFileStem,
  parseFeudal3dClipboard,
  projectForClipboard,
  readFeudal3dClipboardText,
  shrinkImageDataUrl,
  thumbnailFromProject,
  type Feudal3dClipboardProject,
} from "./feudal3dClipboard";
import { adoptLegacyFeudal3dProjectPath, getFeudal3dProjectFilePath, isSelfProjectMtime, noteFeudal3dFileStat, notedProjectMtime, projectPathKey, readFeudal3dProjectText, revealFeudal3dProjectFolder, savePastedFeudal3dProject, setFeudal3dProjectFilePath } from "./feudal3dProjectFile";

/**
 * Feudal3D：自研三维建模页（面向平板触摸操作）。
 * 建模流程：点选面（或「上视」原点基准面）→ 面上画草图（自由绘制 / 矩形 / 圆形 / 六角形）→ 拉伸成体。
 * 矩形/圆形自动生成尺寸标注与放置位置标注（距面左下角），点击标注可直接改数值/位置。
 * 选中侧面可进入倒圆角：点选平行于拉伸方向的边线，设半径生成圆角（可撤销）。
 * 测量：点选两个平面，显示沿法向的垂直距离（须平行）。
 * 特征编辑：单击实体面只选中（底栏给删除/透明操作）；Ctrl 加选多个面或特征树上的实体，Delete 一起删除；双击实体面显示该特征参数（如拉伸长度），不进入草图；新草图是单击面后再点「草图」。指针放在实体上按 Tab 隐藏，Shift+Tab 在原处显示；按住 Caps 再按 Tab 透明化该实体，Shift+Tab 在透明实体上先还原成实体。特征树里点实体行弹出实体菜单，「编辑模型」进入该实体的修改（草图/深度），另有透明、隐藏、删除。
 * 草图模式左上角「更多」旁有「退出草图」键（Esc 同效）。
 * 名称在编辑面板里改；删除在选中面的底栏里（圆角在树面板删）。
 * 左侧特征树：树形视图（特征，以及画过的草图；没拉伸的草图也在里面）+ AI 可读的代码视图。
 * 日志：建模操作与「生成到 SolidWorks」结果单独一页，左上「日志」按钮打开。
 * 右侧竖排视图按钮：适应窗口（保持视角，把模型整体适配到视口）。
 */

const initialState: Feudal3dState = {
  mode: "select",
  workspace: "solid",
  partName: "",
  ortho: true,
  studio: false,
  thickness: 2,
  kFactor: 0.5,
  bendAngle: 90,
  flangeLength: 40,
  innerRadius: 2,
  sheetFlat: false,
  hasSheetBase: false,
  hasSelection: false,
  selectedFaceCount: 0,
  selectedFaceNos: [],
  selectedBodyCount: 0,
  selectedFeatureIds: [],
  selectedBodyIndexes: [],
  selectedCylinderDiameter: null,
  selectedFaceDistance: null,
  selectedFaceDistanceError: null,
  selectedFeatureName: null,
  sketchPoints: 0,
  tool: "free",
  primKind: "none",
  depth: 20,
  dir: 1,
  extrudeEnd: "blind",
  extrudeOp: "boss",
  planeOffset: 0,
  extrudeTravel: null,
  tubeWall: 4,
  sprocketTeeth: 11,
  solidCount: 0,
  solidSizes: [],
  filletRadius: 1,
  edgeFilletPicked: false,
  features: [],
  sketchNodes: [],
  activeSketchId: null,
  featureVersion: 0,
  selectedFeatureId: null,
  patternPick: false,
  selectedPlaneName: null,
  message: "",
  messageSeq: 0,
  sketchIntent: "",
  sketchLocked: false,
  pendingSketch: false,
  regionCount: 0,
  regionSelCount: 0,
  pendingDepth: null,
  sketchSelCount: 0,
  sketchLineSelCount: 0,
  measureCount: 0,
  measureKind: null,
  measureValue: null,
  measureDelta: null,
  measureError: null,
  moveMode: false,
  moveSnapHasBase: false,
  moveSnapActive: false,
  moveSnapLabel: "",
  selectedGhost: false,
  ghostCount: 0,
  hiddenCount: 0,
  hiddenBodyIndexes: [],
  sketchPattern: null,
  sceneModel: false,
  sceneModelColors: true,
  sceneModelName: "",
};

/** 外层横排：左建模区 + 右侧参考面板（懒石网），面板关闭时与原来单栏一致 */
const pageRowStyle: CSSProperties = {
  display: "flex",
  flex: 1,
  minHeight: 0,
  width: "100%",
  overflow: "hidden",
};

const pageStyle: CSSProperties = {
  position: "relative",
  flex: 1,
  minHeight: 0,
  minWidth: 0,
  overflow: "hidden",
  background: "#f2f4f8",
};

const hostStyle: CSSProperties = {
  position: "absolute",
  inset: 0,
};











const swResultStyle = (ok: boolean): CSSProperties => ({
  color: ok ? "#15803d" : "#b91c1c",
  fontWeight: 600,
  wordBreak: "break-all",
});

const swPathInputStyle: CSSProperties = {
  flex: 1,
  minWidth: 160,
  padding: "6px 8px",
  borderRadius: 8,
  border: "1px solid #c9d2de",
  font: "12px Consolas, Menlo, monospace",
  color: "#303133",
};

/** 「更多」下拉底样式；实际 top/left 用 fixed 避开页面 overflow:hidden 裁切 */
const topMoreMenuStyle: CSSProperties = {
  position: "fixed",
  zIndex: 1200,
  display: "flex",
  flexDirection: "column",
  gap: 4,
  minWidth: 176,
  width: "max-content",
  maxWidth: "min(240px, calc(100vw - 24px))",
  padding: 8,
  background: "#fff",
  border: "1px solid #d9dfe8",
  borderRadius: 10,
  boxShadow: "0 8px 24px rgba(31,41,55,0.14)",
  boxSizing: "border-box",
  overflow: "visible",
};
const topMoreItemStyle: CSSProperties = {
  ...miniBtnStyle,
  display: "block",
  width: "100%",
  boxSizing: "border-box",
  textAlign: "left",
};
const topMoreItemPrimaryStyle: CSSProperties = {
  ...miniPrimaryBtnStyle,
  display: "block",
  width: "100%",
  boxSizing: "border-box",
  textAlign: "left",
};
const menuSectionStyle: CSSProperties = {
  fontSize: 11,
  fontWeight: 600,
  color: "#86909c",
  padding: "6px 4px 0",
};
/** 「更多」菜单里的二级子菜单组（缩进 + 左竖线） */
const moreSubGroupStyle: CSSProperties = {
  display: "flex",
  flexDirection: "column",
  gap: 2,
  padding: "2px 0 4px 8px",
  borderLeft: "2px solid #e5e7eb",
  margin: "0 0 2px 4px",
};
/** 共用按钮（窗口/复制粘贴/参考站点等，见 feudal3dSharedMenu）渲染样式 */
const moreSharedStyles = {
  item: topMoreItemStyle,
  itemPrimary: topMoreItemPrimaryStyle,
  section: menuSectionStyle,
  subGroup: moreSubGroupStyle,
};



















// —— 特征参数编辑面板 ——

const editPanelStyle: CSSProperties = {
  borderTop: "1px solid #e5eaf1",
  paddingTop: 6,
  display: "flex",
  flexDirection: "column",
  gap: 6,
};

const editRowStyle: CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: 6,
  flexWrap: "wrap",
};

const editLabelStyle: CSSProperties = {
  fontSize: 11,
  color: "#6b7280",
};

const editHintStyle: CSSProperties = {
  fontSize: 11,
  color: "#909399",
};

const refBoxStyle: CSSProperties = {
  display: "flex",
  flexWrap: "wrap",
  gap: 6,
  alignItems: "center",
  padding: "4px 8px",
  border: "1px solid #d7dee8",
  borderRadius: 8,
  background: "#f8fafc",
};

const panelTitleStyle: CSSProperties = {
  fontWeight: 700,
  fontSize: 13,
  display: "flex",
  alignItems: "center",
  gap: 8,
};

const renameInputStyle: CSSProperties = {
  flex: 1,
  minWidth: 100,
  padding: "4px 8px",
  borderRadius: 7,
  border: "1px solid #c9d2de",
  font: "inherit",
  fontSize: 12,
  color: "#303133",
};

/** 选中特征的操作面板：拉伸长度等可直接改，橙色标注同样可改 */
function FeatureEditPanel(props: {
  feat: Feudal3dFeatureInfo;
  onRename: (name: string) => void;
  onDir: (dir: 1 | -1) => void;
  onDepth: (depth: number) => void;
  onExtrudeEnd?: (end: "blind" | "planeOffset") => void;
  onPlaneOffset?: (offset: number) => void;
  onBoxSize: (w: number, h: number, d: number) => void;
  onRadius: (radius: number) => void;
  onFlange?: (patch: { length?: number; angleDeg?: number; radius?: number; reverse?: boolean }) => void;
  onSheetFeature?: (patch: {radius?:number;diameter?:number;count?:number;spacing?:number;direction?:number[];seedFeatureId?:number}) => void;
  onFit?: () => void;
  onPickPatternSeed?: () => void;
  onConvert?: () => void;
  features?: Feudal3dFeatureInfo[];
  onDelete: () => void;
  onClose: () => void;
}) {
  const f = props.feat;
  const isBox = f.type === "box";
  const [nameDraft, setNameDraft] = useState(f.name);
  return (
    <div style={editPanelStyle}>
      <div style={panelTitleStyle}>
        编辑 {f.name}
        <span style={{ fontWeight: 400, color: "#909399" }}>
          {isBox ? "基体" : featureTypeLabel(f)}
        </span>
        <button
          type="button"
          style={{ ...treeTabBtnStyle(false), fontSize: 11 }}
          title="取消选中该特征"
          onClick={props.onClose}
        >
          关闭
        </button>
      </div>

      <div style={editRowStyle}>
        <span style={editLabelStyle}>名称</span>
        <input
          type="text"
          style={renameInputStyle}
          value={nameDraft}
          title="修改特征名（同步更新特征树 / 代码视图 / 导出 SolidWorks）"
          onChange={(e) => setNameDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") props.onRename(nameDraft);
          }}
        />
        <button
          type="button"
          style={{ ...treeTabBtnStyle(false), fontSize: 11 }}
          title="应用新名称"
          onClick={() => props.onRename(nameDraft)}
        >
          改名
        </button>
      </div>

      <div style={editHintStyle}>{f.sheetFeature ? (f.sheetFeature.suppressed ? '原件中已压缩，当前不生成几何' : '橙色显示该特征对应区域；点模型对应面也可选中修改') : '点击 3D 模型上的橙色尺寸标注即可直接修改数值'}</div>
      <button type="button" style={{ ...treeTabBtnStyle(false), fontSize: 11, alignSelf: "flex-start" }} title="把视图对准该特征" onClick={props.onFit}>特征居中</button>
      {f.sheetFeature && !f.sheetFeature.suppressed ? <>
        {f.type==='fillet' ? <label>圆角半径 <input type="number" min={0.2} max={9.5} step={0.1} value={f.sheetFeature.radius} onChange={e=>props.onSheetFeature?.({radius:Number(e.target.value)})}/> mm</label> : null}
        {f.type==='cut' ? <div style={editHintStyle}>贯穿板厚 · {f.sheetFeature.holes?.length ?? 0} 个轮廓{f.sheetFeature.diameter!=null ? <label> · 孔径 <input type="number" min={0.2} max={19} step={0.1} value={f.sheetFeature.diameter} onChange={e=>props.onSheetFeature?.({diameter:Number(e.target.value)})}/> mm</label> : null}</div> : null}
        {f.type==='linearPattern' && f.sheetFeature.pattern ? <>
          <div style={editRowStyle}>
            <label>数量 <input style={{width:55}} type="number" min={1} max={100} step={1} value={f.sheetFeature.pattern.count} onChange={e=>props.onSheetFeature?.({count:Number(e.target.value)})}/></label>
            <label>间距 <input style={{width:75}} type="number" min={0.1} step={0.01} value={f.sheetFeature.pattern.spacing} onChange={e=>props.onSheetFeature?.({spacing:Number(e.target.value)})}/> mm</label>
          </div>
          <div style={editRowStyle}>
            <span style={editLabelStyle}>方向</span>
            {([
              [[-1, 0], "X-"],
              [[1, 0], "X+"],
              [[0, -1], "Y-"],
              [[0, 1], "Y+"],
            ] as const).map(([dir, label]) => (
              <button
                key={label}
                type="button"
                style={segBtnStyle(f.sheetFeature!.pattern!.direction[0] === dir[0] && f.sheetFeature!.pattern!.direction[1] === dir[1])}
                onClick={() => props.onSheetFeature?.({ direction: [...dir] })}
              >
                {label}
              </button>
            ))}
          </div>
          <div style={editHintStyle}>阵列对象（点选特征或模型面）</div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
            {(props.features ?? []).filter((c) => (c.type === "edgeFlange" || c.type === "cut") && !c.sheetFeature?.suppressed).map((c) => {
              const p = f.sheetFeature!.pattern!;
              const selected = c.type === "cut"
                ? c.sheetFeature?.holes?.some((h) => h.regionId === p.seedRegionId && h.index === p.seedHoleIndex)
                : (c.sheetFeature?.regions?.[0] ?? c.id) === p.seedRegionId && p.seedHoleIndex == null;
              return (
                <button key={c.id} type="button" style={segBtnStyle(!!selected)} title={`阵列 ${c.name}`} onClick={() => props.onSheetFeature?.({seedFeatureId: c.id})}>{c.name}</button>
              );
            })}
            <button type="button" style={treeTabBtnStyle(false)} onClick={props.onPickPatternSeed}>点选对象</button>
          </div>
        </> : null}
      </> : null}

      {f.type === "extrude" || f.type === "cutExtrude" ? (
        <>
        <div style={refBoxStyle}>
          <span style={editLabelStyle}>参考</span>
          <span style={editLabelStyle}>{f.type === "cutExtrude" ? "切除深度" : "拉伸深度"}</span>
          <KeypadNumberInput
            style={{ ...depthInputStyle, width: 72 }}
            ariaLabel={f.type === "cutExtrude" ? "切除深度" : "拉伸深度"}
            title={f.type === "cutExtrude" ? "切除深度" : "拉伸深度。负号反向"}
            value={f.type === "extrude" && f.extrude?.direction === "向内" ? -(f.extrude?.depth ?? 0) : (f.extrude?.depth ?? 0)}
            onInput={(v) => props.onDepth(v)}
          />
          <span style={editLabelStyle}>偏移</span>
          <KeypadNumberInput
            style={{ ...depthInputStyle, width: 72 }}
            ariaLabel="偏移量"
            title="离开草图面再开始拉伸。负号到另一侧，0 贴着草图面"
            value={f.extrude?.planeOffset ?? 0}
            onInput={(v) => props.onPlaneOffset?.(v)}
          />
        </div>
        <div style={editRowStyle}>
          <button
            type="button"
            style={miniBtnStyle}
            title={f.type === "extrude" ? "改成从草图面向内切除宿主，拉伸实体会去掉" : "改成沿草图面法线向外的拉伸实体，切口会补回"}
            onClick={() => props.onConvert?.()}
          >
            {f.type === "extrude" ? "转为切除" : "转为拉伸"}
          </button>
        </div>
        </>
      ) : null}

      {f.type === "box" && f.size && f.size.length >= 3 ? (
        <div style={editRowStyle}>
          {(["长", "高", "宽"] as const).map((label, i) => (
            <label key={label} style={editRowStyle}>
              <span style={editLabelStyle}>{label}</span>
              <input
                type="number"
                style={{ ...depthInputStyle, width: 64 }}
                aria-label={`基体${label}`}
                value={f.size![i]}
                min={0.5}
                step={1}
                onChange={(e) => {
                  const next = [...f.size!] as [number, number, number];
                  next[i] = Number(e.target.value);
                  props.onBoxSize(next[0], next[1], next[2]);
                }}
              />
            </label>
          ))}
        </div>
      ) : null}

      {f.type === "fillet" && f.radius != null ? (
        <div style={editRowStyle}>
          <span style={editLabelStyle}>圆角半径</span>
          <input
            type="number"
            style={{ ...depthInputStyle, width: 64 }}
            aria-label="圆角半径"
            value={f.radius}
            min={0.2}
            step={0.5}
            onChange={(e) => props.onRadius(Number(e.target.value))}
          />
        </div>
      ) : null}

      {f.type === "edgeFlange" && f.sheetFlange ? (
        <>
          <div style={editHintStyle}>宿主：{f.sheetFlange.parentName}</div>
          <label><input type="checkbox" checked={!!f.sheetFlange.reverse} onChange={(e) => props.onFlange?.({ reverse: e.target.checked })} />反向</label>
          <div style={editRowStyle}>
            <span style={editLabelStyle}>长度</span>
            <input
              type="number"
              style={{ ...depthInputStyle, width: 64 }}
              value={f.sheetFlange.length}
              min={1}
              step={1}
              onChange={(e) => props.onFlange?.({ length: Number(e.target.value) })}
            />
            <span style={editLabelStyle}>折弯°</span>
            <input
              type="number"
              style={{ ...depthInputStyle, width: 64 }}
              value={f.sheetFlange.angleDeg}
              min={1}
              max={179}
              step={1}
              onChange={(e) => props.onFlange?.({ angleDeg: Number(e.target.value) })}
            />
            <span style={editLabelStyle}>内半径</span>
            <input
              type="number"
              style={{ ...depthInputStyle, width: 64 }}
              value={f.sheetFlange.radius}
              min={0.2}
              step={0.5}
              onChange={(e) => props.onFlange?.({ radius: Number(e.target.value) })}
            />
          </div>
        </>
      ) : null}

      {f.type === "fillet" && !f.sheetFeature ? (
        <>
          <div style={editHintStyle}>宿主：{f.hostName}</div>
          <div style={editRowStyle}>
            <button
              type="button"
              style={delBtnStyle}
              title="删除该圆角"
              onClick={() => {
                if (!window.confirm(`删除 ${f.name}？宿主几何将按剩余圆角重建。`)) return;
                props.onDelete();
              }}
            >
              删除圆角
            </button>
            <span style={editHintStyle}>删除后宿主几何按剩余圆角重建</span>
          </div>
        </>
      ) : null}
    </div>
  );
}

/** 特征树条目的摘要文字 */
function featureSummary(f: Feudal3dFeatureInfo): string {
  if(f.sheetFeature?.suppressed)return '原件中已压缩';
  if(f.type==='cutExtrude')return `切除 · 深 ${f.extrude?.depth ?? "?"} mm${f.sketchOn?` · 画于 ${f.sketchOn.host}`:''}`;
  if(f.type==='cut')return `切除 · ${f.sheetFeature?.holes?.length ?? 0} 个轮廓${f.sheetFeature?.diameter!=null?` · ⌀${f.sheetFeature.diameter}`:''}`;
  if(f.type==='linearPattern')return `线性阵列 · ${f.sheetFeature?.pattern?.count} 件 · 间距 ${f.sheetFeature?.pattern?.spacing} mm`;
  if (f.type === "fillet") return `倒圆角 r=${f.radius} · 宿主 ${f.hostName}`;
  if (f.type === "baseFlange") {
    const s = f.sketch;
    const t = f.thickness ?? f.extrude?.depth;
    if (s?.kind === "rect") return `基体法兰 ${s.width} × ${s.height} · t=${t}`;
    return `基体法兰 板厚 ${t ?? ""}`;
  }
  if (f.type === "edgeFlange" && f.sheetFlange) {
    return `边线法兰 L=${f.sheetFlange.length} · ${f.sheetFlange.angleDeg}° · R=${f.sheetFlange.radius}`;
  }
  if (f.type === "box") {
    return f.size ? `基体长方体 ${f.size.join(" × ")}` : "基体";
  }
  const parts: string[] = [];
  const s = f.sketch;
  if (s?.kind === "rect") parts.push(`矩形草图 ${s.width} × ${s.height}`);
  else if (s?.kind === "tube") parts.push(`方管草图 ${s.width} × ${s.height} · 壁厚 ${s.wall}`);
  else if (s?.kind === "circle") parts.push(`圆形草图 ⌀${s.diameter}`);
  else if (s?.kind === "hex") parts.push(`六角形草图 对边 ${s.acrossFlats}`);
  else if (s?.kind === "sprocket") parts.push(`链轮草图 ${s.teeth}齿 ⌀${s.tipDia}`);
  else if (s?.kind === "polygon") parts.push(`多边形草图 ${s.points.length} 点`);
  if (s && f.sketchOn) parts.push(`画于 ${f.sketchOn.host}`);
  if (f.extrude) parts.push(`拉伸 ${f.extrude.depth} ${f.extrude.direction}`);
  return parts.join(" · ");
}

function featureExtentText(f: Feudal3dFeatureInfo): string | null {
  const size: [number, number, number] = [
    f.bbox.max[0] - f.bbox.min[0],
    f.bbox.max[1] - f.bbox.min[1],
    f.bbox.max[2] - f.bbox.min[2],
  ];
  if (size.some((v) => !Number.isFinite(v))) return null;
  return `包围框 ${formatAabbMm(size)}`;
}

/** 点中特征后，包围框单独占名字下面一行，避免和名称挤在同一行 */
const treeExtentStyle: CSSProperties = {
  fontSize: 10.5,
  color: "#475569",
  lineHeight: 1.35,
  fontWeight: 500,
};

function featureTypeLabel(f:Feudal3dFeatureInfo):string {
  if(f.sheetFeature?.suppressed)return '已压缩';
  return ({box:'基体',extrude:'拉伸',fillet:'圆角',baseFlange:'基体法兰',edgeFlange:'边线法兰',cut:'切除',linearPattern:'线性阵列',cutExtrude:'切除'})[f.type];
}

/** 特征树实体菜单：native = 装配零件特征树的 base: 实体行，feature = 经典特征树的特征行 */
type TreeEntityMenu = { kind: "native"; id: string; x: number; y: number } | { kind: "feature"; id: number; x: number; y: number };

const bottomBarStyle: CSSProperties = {
  position: "absolute",
  left: "50%",
  bottom: 14,
  transform: "translateX(-50%)",
  maxWidth: "min(94%, 780px)",
  display: "flex",
  alignItems: "center",
  gap: 10,
  flexWrap: "wrap",
  justifyContent: "center",
  background: "rgba(255,255,255,0.95)",
  border: "1px solid #d9dfe8",
  borderRadius: 12,
  padding: "10px 14px",
  boxShadow: "0 2px 12px rgba(31,41,55,0.12)",
  fontSize: 13,
  zIndex: 5,
};

/** 底栏栏名标签：钉在栏左端，深色底白字一眼看出栏的用途 */
const bottomBarTitleStyle: CSSProperties = {
  fontSize: 12,
  fontWeight: 700,
  color: "#fff",
  letterSpacing: 1,
  background: "#475569",
  borderRadius: 6,
  padding: "4px 10px",
  whiteSpace: "nowrap",
};

const btnStyle: CSSProperties = {
  padding: "8px 16px",
  borderRadius: 8,
  border: "1px solid #c9d2de",
  background: "#fff",
  color: "#303133",
  font: "inherit",
  fontSize: 13,
  cursor: "pointer",
  whiteSpace: "nowrap",
};

const delBtnStyle: CSSProperties = {
  ...btnStyle,
  padding: "5px 12px",
  borderColor: "#dc2626",
  color: "#dc2626",
  fontWeight: 600,
};

const primaryBtnStyle: CSSProperties = {
  ...btnStyle,
  background: "#2563eb",
  borderColor: "#2563eb",
  color: "#fff",
  fontWeight: 600,
};

const disabledBtnStyle: CSSProperties = {
  opacity: 0.5,
  cursor: "not-allowed",
};

/** 顶部卡片的精简小按钮：路径行 / 日志入口 */




type SketchEngOps = {
  mirrorSketch: (line: "horizontal" | "vertical") => void;
  beginSketchLinearPattern: () => void;
  beginSketchCircularPattern: () => void;
  setSketchPattern: (patch: Partial<NonNullable<Feudal3dState["sketchPattern"]>>) => void;
  confirmSketchPattern: () => void;
  cancelSketchPattern: () => void;
} | null;

type SketchXformKind = "mirror" | "linear" | "circular";


/** 草图 LT/菜单栏「变换」：镜像与阵列始终登记，几何不足时 disabled 而非整组隐藏 */
function sketchTransformMenuActions(
  eng: () => {
    mirrorSketch: (line: "horizontal" | "vertical") => void;
    beginSketchLinearPattern: () => void;
    beginSketchCircularPattern: () => void;
  } | null,
  mirrorDisabled = false,
  patternDisabled = false,
): Feudal3dGamepadMenuAction[] {
  return [
    { id: "mirror-lr", label: "镜像左右", group: "镜像", disabled: mirrorDisabled, run: () => eng()?.mirrorSketch("vertical") },
    { id: "mirror-ud", label: "镜像上下", group: "镜像", disabled: mirrorDisabled, run: () => eng()?.mirrorSketch("horizontal") },
    { id: "pattern-linear", label: "草图阵列", group: "线性阵列", disabled: patternDisabled, run: () => eng()?.beginSketchLinearPattern() },
    { id: "pattern-circular", label: "草图圆周阵列", group: "环形阵列", disabled: patternDisabled, run: () => eng()?.beginSketchCircularPattern() },
  ];
}

function sketchPatternMenuActions(st: Feudal3dState, eng: () => SketchEngOps): Feudal3dGamepadMenuAction[] {
  const p = st.sketchPattern;
  if (!p) return [];
  const group = p.kind === "linear" ? "线性阵列" : "环形阵列";
  const actions: Feudal3dGamepadMenuAction[] = [
    { id: "pat-count-dec", label: `数量 −（${p.count}）`, group, run: () => eng()?.setSketchPattern({ count: p.count - 1 }) },
    { id: "pat-count-inc", label: "数量 ＋", group, run: () => eng()?.setSketchPattern({ count: p.count + 1 }) },
  ];
  if (p.kind === "linear") {
    const alongX = Math.abs(p.dirY) < 1e-6;
    const alongY = Math.abs(p.dirX) < 1e-6;
    actions.push(
      { id: "pat-sp-dec", label: `间距 −（${p.spacing}）`, group, run: () => eng()?.setSketchPattern({ spacing: p.spacing - 5 }) },
      { id: "pat-sp-inc", label: "间距 ＋", group, run: () => eng()?.setSketchPattern({ spacing: p.spacing + 5 }) },
      { id: "pat-axis-x", label: alongX ? "· 沿 X" : "沿 X", group, run: () => eng()?.setSketchPattern({ dirX: 1, dirY: 0 }) },
      { id: "pat-axis-y", label: alongY ? "· 沿 Y" : "沿 Y", group, run: () => eng()?.setSketchPattern({ dirX: 0, dirY: 1 }) },
      { id: "pat-flip", label: "反向", group, run: () => eng()?.setSketchPattern({ spacing: -p.spacing }) },
      { id: "pat-ok", label: "应用草图阵列", group, run: () => eng()?.confirmSketchPattern() },
    );
  } else {
    actions.push(
      { id: "pat-ang-dec", label: `角度 −（${p.angleDeg}°）`, group, run: () => eng()?.setSketchPattern({ angleDeg: p.angleDeg - 15 }) },
      { id: "pat-ang-inc", label: "角度 ＋", group, run: () => eng()?.setSketchPattern({ angleDeg: p.angleDeg + 15 }) },
      { id: "pat-origin", label: p.centerSet && p.cx === 0 && p.cy === 0 ? "· 绕原点" : "绕原点", group, run: () => eng()?.setSketchPattern({ cx: 0, cy: 0, centerSet: true }) },
      { id: "pat-ok", label: "应用圆周阵列", group, run: () => eng()?.confirmSketchPattern() },
    );
  }
  actions.push({ id: "pat-cancel", label: "取消阵列", group, run: () => eng()?.cancelSketchPattern() });
  return actions;
}


/** L3 入口：镜像 / 线性阵列 / 环形阵列各自折叠，一次只展开一组 */
function SketchTransformEntries({
  active,
  onSelect,
}: {
  active: SketchXformKind | null;
  onSelect: (next: SketchXformKind | null) => void;
}) {
  const chip = (kind: SketchXformKind, label: string) => {
    const open = active === kind;
    return (
      <button
        key={kind}
        type="button"
        style={open ? miniPrimaryBtnStyle : miniBtnStyle}
        title={`${label}（展开轴/数量后应用）`}
        aria-expanded={open}
        onClick={() => onSelect(open ? null : kind)}
      >
        {label} {open ? "▴" : "▾"}
      </button>
    );
  };
  return (
    <div style={sketchBarGroupStyle} role="group" aria-label="变换">
      <span style={sketchBarGroupLabelStyle}>变换</span>
      {chip("mirror", "镜像")}
      {chip("linear", "草图阵列")}
      {chip("circular", "草图圆周阵列")}
    </div>
  );
}

/** 镜像参数。阵列改走草图阵列 / 草图圆周阵列命令，参数在命令条上 */
function SketchXformPanel({ eng }: { eng: SketchEngOps }) {
  const [line, setLine] = useState<"horizontal" | "vertical">("vertical");
  return (
    <div style={sketchBarGroupStyle} role="group" aria-label="镜像选项">
      <button type="button" style={segBtnStyle(line === "vertical")} onClick={() => setLine("vertical")}>左右</button>
      <button type="button" style={segBtnStyle(line === "horizontal")} onClick={() => setLine("horizontal")}>上下</button>
      <button type="button" style={miniPrimaryBtnStyle} title="左右关于草图 X=0，上下关于 Y=0。轮廓压在轴上时改为贴着外边界镜像" onClick={() => eng?.mirrorSketch(line)}>应用镜像</button>
    </div>
  );
}

function SketchPatternBar({ st, eng, lift }: { st: Feudal3dState; eng: Feudal3dEngine | null; lift: boolean }) {
  const p = st.sketchPattern;
  if (!p) return null;
  const alongX = p.kind === "linear" && Math.abs(p.dirY) < 1e-6;
  const alongY = p.kind === "linear" && Math.abs(p.dirX) < 1e-6;
  return (
    <div style={{ ...bottomBarStyle, bottom: lift ? 96 : 14, maxWidth: "min(96%, 980px)", zIndex: 6 }} role="group" aria-label={p.kind === "linear" ? "草图阵列" : "草图圆周阵列"}>
      <span style={{ fontWeight: 700 }}>{p.kind === "linear" ? "草图阵列" : "草图圆周阵列"}</span>
      <span>数量</span>
      <input
        type="number"
        style={{ ...depthInputStyle, width: 56 }}
        min={2}
        max={p.kind === "linear" ? 40 : 36}
        step={1}
        value={p.count}
        aria-label="阵列数量"
        onChange={(e) => eng?.setSketchPattern({ count: Number(e.target.value) })}
      />
      {p.kind === "linear" ? (
        <>
          <button type="button" style={segBtnStyle(alongX)} onClick={() => eng?.setSketchPattern({ dirX: 1, dirY: 0 })}>X</button>
          <button type="button" style={segBtnStyle(alongY)} onClick={() => eng?.setSketchPattern({ dirX: 0, dirY: 1 })}>Y</button>
          <button type="button" style={btnStyle} title="间距取反" onClick={() => eng?.setSketchPattern({ spacing: -p.spacing })}>反向</button>
          <span>间距</span>
          <input
            type="number"
            style={{ ...depthInputStyle, width: 72 }}
            step={1}
            value={p.spacing}
            aria-label="阵列间距"
            title="相邻间距（mm），数量含原轮廓"
            onChange={(e) => eng?.setSketchPattern({ spacing: Number(e.target.value) })}
          />
          <span style={{ color: "#6b7280" }}>点边或空白定方向</span>
        </>
      ) : (
        <>
          <span>角度</span>
          <input
            type="number"
            style={{ ...depthInputStyle, width: 64 }}
            min={-360}
            max={360}
            step={15}
            value={p.angleDeg}
            aria-label="圆周阵列角度"
            title="360 为整圆均布；小于 360 时末份落在该角度上"
            onChange={(e) => eng?.setSketchPattern({ angleDeg: Number(e.target.value) })}
          />
          <button type="button" style={segBtnStyle(p.centerSet && p.cx === 0 && p.cy === 0)} onClick={() => eng?.setSketchPattern({ cx: 0, cy: 0, centerSet: true })}>绕原点</button>
          <span style={{ color: "#6b7280" }}>{p.centerSet ? `圆心 ${Math.round(p.cx)}, ${Math.round(p.cy)}` : "点一下定圆心"}</span>
        </>
      )}
      <button type="button" style={btnStyle} onClick={() => eng?.cancelSketchPattern()}>取消</button>
      <button type="button" style={miniPrimaryBtnStyle} onClick={() => eng?.confirmSketchPattern()}>应用</button>
    </div>
  );
}

const depthInputStyle: CSSProperties = {
  width: 72,
  padding: "7px 8px",
  borderRadius: 8,
  border: "1px solid #c9d2de",
  font: "inherit",
  fontSize: 13,
  textAlign: "right",
};

const segBtnStyle = (active: boolean): CSSProperties => ({
  ...btnStyle,
  padding: "7px 12px",
  ...(active ? { background: "#2563eb", borderColor: "#2563eb", color: "#fff", fontWeight: 600 } : null),
});

const numPadStyle: CSSProperties = {
  position: "absolute",
  bottom: "calc(100% + 8px)",
  right: 0,
  display: "grid",
  gridTemplateColumns: "repeat(4, 44px)",
  gap: 5,
  padding: 6,
  borderRadius: 10,
  border: "1px solid #d97706",
  background: "rgba(255,251,235,0.97)",
  boxShadow: "0 4px 14px rgba(0,0,0,0.18)",
  zIndex: 60,
  userSelect: "none",
};

const numPadKeyStyle = (kind?: "ok" | "cancel"): CSSProperties => ({
  height: 36,
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  borderRadius: 7,
  fontSize: 14,
  fontWeight: 600,
  cursor: "pointer",
  touchAction: "manipulation",
  ...(kind === "ok"
    ? { background: "#d97706", color: "#fff" }
    : kind === "cancel"
      ? { background: "#e5e7eb", color: "#374151" }
      : { background: "#fff", color: "#1f2937", border: "1px solid #e5e7eb" }),
});

/** 底栏数字输入框 + 虚拟数字键盘：触屏不弹系统键盘。可输入算式（如 60/2），算出数后实时重建预览。 */
function KeypadNumberInput(props: {
  value: number;
  onInput: (v: number) => void;
  style?: CSSProperties;
  ariaLabel?: string;
  title?: string;
  /** 回车：算式能算出数时调用（拉伸深度用来确认生成） */
  onEnter?: () => void;
}) {
  const [txt, setTxt] = useState<string | null>(null);
  const [padOpen, setPadOpen] = useState(false);
  const freshRef = useRef(true);
  const openValueRef = useRef(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const shown = txt ?? String(Math.round(props.value * 10) / 10);
  const baseW = typeof props.style?.width === "number" ? props.style.width : 72;
  const apply = (t: string) => {
    setTxt(t);
    const v = evalDimExpr(t);
    if (v !== null) props.onInput(v);
  };
  const close = () => {
    setPadOpen(false);
    setTxt(null);
    // 一并失焦：否则输入框仍持有焦点，再点它不触发 onFocus、键盘弹不出来
    inputRef.current?.blur();
  };
  const press = (k: string) => {
    const cur = txt ?? String(Math.round(props.value * 10) / 10);
    const next = applyDimKey(cur, k, freshRef.current);
    freshRef.current = next.fresh;
    apply(next.text);
  };
  return (
    <span style={{ position: "relative", display: "inline-flex" }}>
      <input
        ref={inputRef}
        type="text"
        inputMode="none"
        style={{ ...props.style, width: Math.max(baseW, Math.min(168, shown.length * 8 + 24)) }}
        aria-label={props.ariaLabel}
        title={props.title ? `${props.title}（可输入算式，如 60/2）` : "可输入算式，如 60/2"}
        value={shown}
        onFocus={() => {
          freshRef.current = true;
          openValueRef.current = props.value;
          setPadOpen(true);
        }}
        onChange={(e) => {
          freshRef.current = false;
          const v = sanitizeDimExpr(e.target.value);
          if (v !== e.target.value) e.target.value = v;
          apply(v);
        }}
        onKeyDown={(e) => {
          if (e.key !== "Enter" || !props.onEnter) return;
          e.preventDefault();
          e.stopPropagation();
          if (txt != null && evalDimExpr(txt) === null) return;
          props.onEnter();
        }}
        onBlur={close}
      />
      {padOpen ? (
        <div style={numPadStyle} onPointerDown={(e) => e.preventDefault()}>
          {["÷×−+", "789⌫", "456C", "123.", "±0"].map((row, i) => (
            <div key={i} style={{ display: "contents" }}>
              {[...row].map((k) => (
                <div
                  key={k}
                  style={numPadKeyStyle()}
                  onPointerDown={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    press(k);
                  }}
                  onPointerUp={(e) => e.stopPropagation()}
                  onContextMenu={(e) => e.preventDefault()}
                >
                  {k}
                </div>
              ))}
              {i === 4 ? (
                <>
                  <div
                    style={numPadKeyStyle("cancel")}
                    onPointerDown={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      props.onInput(openValueRef.current);
                      close();
                    }}
                    onPointerUp={(e) => e.stopPropagation()}
                    onContextMenu={(e) => e.preventDefault()}
                  >
                    取消
                  </div>
                  <div
                    style={numPadKeyStyle("ok")}
                    onPointerDown={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      close();
                    }}
                    onPointerUp={(e) => e.stopPropagation()}
                    onContextMenu={(e) => e.preventDefault()}
                  >
                    确定
                  </div>
                </>
              ) : null}
            </div>
          ))}
        </div>
      ) : null}
    </span>
  );
}

/** 选择栏：选中圆柱面时显示直径（mm，保留两位小数） */
function selectedCylinderDiameterText(st: Feudal3dState): string {
  if (st.selectedSurface !== "cylinder" || st.selectedCylinderDiameter == null) return "";
  return `（直径 ⌀${Math.round(st.selectedCylinderDiameter * 100) / 100} mm）`;
}

/** 选择栏：Ctrl 多选两个面时显示距离（mm，保留两位小数）；量不了时显示原因 */
function selectedFaceDistanceText(st: Feudal3dState): string {
  if (st.selectedFaceCount !== 2) return "";
  if (st.selectedFaceDistance) {
    const label = st.selectedFaceDistance.kind === "axisGap" ? "中心距" : st.selectedFaceDistance.kind === "axisPlane" ? "轴面距" : "面距";
    return `（${label} ${Math.round(st.selectedFaceDistance.value * 100) / 100} mm）`;
  }
  return st.selectedFaceDistanceError ? `（${st.selectedFaceDistanceError}）` : "";
}

function modeHint(st: Feudal3dState): string {
  if (st.moveMode) return "移动模式：按住零件拖动平移，视角保持不变；空白处拖动平移视图，滚轮缩放；Esc 退出";
  if (st.mode === "sketch" && st.tool === "move") {
    if (st.moveSnapActive) return `移动：吸附到${st.moveSnapLabel || "目标点"}（紫点=原点，粉点=参考点，绿点=当前吸附）`;
    if (st.moveSnapHasBase) return "移动：拖参考点到目标；靠近原点或其它顶点会吸附；Esc 取消参考点；手柄准星+A 确认";
    return "移动：先点参考顶点，再拖到目标；原点(0,0)始终可吸附；手柄准星+A 选点";
  }
  if (st.mode === "baseFlange") return "基体法兰：板厚即钣金厚度，输入后回车确认，或点「生成基体法兰」";
  if (st.mode === "edgeFlange") {
    return st.edgeFilletPicked
      ? "已选边：设法兰长度、折弯角、内半径后确认"
      : "点钣金面上靠近目标边线的位置即可（自动吸附最近边线）";
  }
  if (st.patternPick) return "点选要阵列的法兰或切除，也可直接点模型上的对应面";
  if (st.workspace === "sheet" && st.mode === "select" && st.selectedPlaneName) {
    return `已选中 ${st.selectedPlaneName}：用左侧「创建 → 草图」画封闭轮廓，再按板厚生成基体法兰`;
  }
  if (st.workspace === "sheet" && st.mode === "select" && !st.hasSheetBase) {
    return "钣金：用左侧「创建 → 草图」画封闭轮廓，完成后再生成基体法兰";
  }
  if (st.workspace === "sheet" && st.mode === "select") {
    return st.selectedFeatureId != null
      ? "已选中特征：可改参数，「特征居中」对准该区域；点面也会选中对应特征"
      : "点面即可修改对应特征；用左侧「创建」添加草图、钣金法兰或线性阵列";
  }
  if (st.mode === "select" && st.selectedPlaneName) {
    return `已选中 ${st.selectedPlaneName}：点底栏「草图」开始画，模型为空也能开始建模`;
  }
  if (st.mode === "select" && st.solidCount === 0) {
    return "模型已空：点「上视」基准面画草图重新开始，或用「重置模型」恢复基座";
  }
  if (st.mode === "select" && st.selectedFeatureId != null) {
    return "已选中特征：点模型上的橙色尺寸标注修改数值";
  }
  if (st.mode === "measure") {
    const kindLabel = st.measureKind === "diameter" ? "直径 ⌀" : st.measureKind === "axisGap" ? "中心距" : st.measureKind === "axisPlane" ? "轴面距" : "垂直距离";
    if (st.measureValue != null) {
      const delta = st.measureDelta ? `（Δx ${st.measureDelta[0].toFixed(1)} Δy ${st.measureDelta[1].toFixed(1)} Δz ${st.measureDelta[2].toFixed(1)}）` : "";
      return st.measureCount < 2
        ? `${kindLabel} ${st.measureValue.toFixed(1)} mm${delta}；再点一个面量距离，或点空白退出`
        : `${kindLabel} ${st.measureValue.toFixed(1)} mm${delta}；再点一个面重新开始，或点空白退出`;
    }
    if (st.measureError) return `${st.measureError}；再点一个面重新开始，或点空白退出`;
    return "测量：点平面或圆柱面。单点圆柱面显示直径，两个面量距离；点空白退出";
  }
  if (st.mode === "edgeFillet") {
    return st.edgeFilletPicked
      ? "已选边线（橙色）：调整圆角半径看绿色预览，点「确认倒圆角」生效"
      : "倒圆角：点选一条亮蓝色边线（只支持平行于拉伸方向的侧边）";
  }
  if (st.sketchPattern?.kind === "linear") {
    return "草图阵列：绿色是副本。点一条边，或在空白处点一下定方向；底栏改数量和间距，应用后写入。Esc 取消";
  }
  if (st.sketchPattern?.kind === "circular") {
    return st.sketchPattern.centerSet
      ? "草图圆周阵列：绿色是副本。再点可改圆心；360° 为整圆均布。应用后写入，Esc 取消"
      : "草图圆周阵列：在草图上点一下定圆心（靠近原点或顶点会吸附）";
  }
  if (st.mode === "sketch") {
    if (st.sketchIntent === "edit") {
      return "修改草图：拖动线条，松手后模型跟着变。两条线都会留下来。点「确认修改」或「退出草图」写回。";
    }
    if (st.tool === "rect") {
      return "矩形：按住拖出矩形。手柄：右摇杆移动笔尖，A 定一角，再按 A 定对角，B 取消";
    }
    if (st.tool === "circle") {
      return "圆形：按住从圆心拖出半径。手柄：A 定圆心，右摇杆拉半径，再按 A 确定";
    }
    if (st.tool === "tube") {
      return "方管：按住拖出外框截面，菜单里调壁厚，拉伸即成空心管；生成即带内外圆角（内角默认 R1，外角 = R内 + 壁厚），可在倒圆角面板修改";
    }
    if (st.tool === "hex") {
      return "六角形：按住从中心拖出外接半径，松开自动生成对边距离与中心位置标注（点击标注可改数值/位置）";
    }
    if (st.tool === "sprocket") {
      return "链轮：按住从中心拖出齿顶圆半径；菜单里改齿数。拉伸后齿顶两侧倒角，不是方棱柱";
    }
    return "草图：拖动绘制（任意封闭形状都认，不限于圆/矩形），或用矩形/圆。按住 Shift 上下拖可缩放。手柄进入草图后右摇杆是笔尖，A 落点；靠近起点再按 A 闭合。";
  }
  if (st.mode === "extrude") {
    const end = st.extrudeOp === "cut"
      ? `切除：深度 ${st.depth} mm，偏移 ${st.planeOffset} mm 后再开始`
      : `拉伸：深度 ${st.dir * st.depth} mm（负号反向），偏移 ${st.planeOffset} mm 是离开草图面再开始拉的距离`;
    if (st.regionCount > 1) {
      return st.regionSelCount
        ? `已选 ${st.regionSelCount} / ${st.regionCount} 块。${end}。点其他块可改选，Ctrl 加选`
        : `草图被分成 ${st.regionCount} 块：点一块再设距离；不点就整张一起。${end}`;
    }
    return `${end}。输入尺寸后回车确认，或点「生成实体」；点尺寸标注可直接改数值`;
  }
  if (st.mode === "select" && st.pendingSketch) {
    if (st.regionCount > 1) {
      return `草图被实体分成 ${st.regionCount} 块：点一块弹出拉伸/切除距离，Ctrl 可多选；按住拖也可以直接拉`;
    }
    return "已留草图（紫色），并在特征树里：点闭合面弹出拉伸/切除距离；按住上下拖也可以直接拉（往下是切除）";
  }
  if (st.mode === "select" && st.selectedFaceCount > 1) {
    return `已选中 ${st.selectedFaceCount} 个面${st.selectedBodyCount > 1 ? `、${st.selectedBodyCount} 个实体` : ""}：Ctrl 继续加选，Delete 一起删除`;
  }
  return st.hasSelection
    ? "已选中面（橙色高亮）：双击后在模型上显示尺寸，点橙色数字修改；要画新草图请点底栏「草图」。Ctrl 加选，Delete 一起删除"
    : "单击选中面，双击面在模型上显示尺寸；画新草图是单击面或基准面后再点「草图」。拖动旋转，按住 Shift 上下拖缩放，Ctrl 拖平移。草图中点左上角「退出草图」或按 Esc 退出";
}

/** 模块重载时把已打开的特征树收起一次，页面上只留「更多」 */
let closeModelTreeOnLoad = true;

/**
 * 规范化深链里的 project 参数（本地 .f3d.json 绝对路径）。
 * 聊天/Markdown 自动链接常把 URL 末尾的中文逗号、句号、括号、引号一起带进来，
 * 或把整条路径包在括号里；这里清掉这些包裹，并截到最后一个 .f3d.json 为止。
 */
export function normalizeFeudal3dDeepLinkProject(raw: string | null | undefined): string {
  let v = (raw ?? "").trim();
  if (!v) return "";
  const wrappers: Array<[string, string]> = [
    ["(", ")"], ["（", "）"], ["[", "]"], ["【", "】"], ["《", "》"],
    ["<", ">"], ["“", "”"], ["‘", "’"], ['"', '"'], ["'", "'"],
  ];
  let changed = true;
  while (changed && v) {
    changed = false;
    for (const [l, r] of wrappers) {
      if (v.length > l.length + r.length && v.startsWith(l) && v.endsWith(r)) {
        v = v.slice(l.length, v.length - r.length).trim();
        changed = true;
      }
    }
  }
  const m = /^(.*\.f3d\.json)/i.exec(v);
  if (m) v = m[1];
  return v.trim();
}

export default function Feudal3dPage() {
  const [captureAssembly, setCaptureAssembly] = useState(false);
  const [assemblyOpen, setAssemblyOpen] = useState(() => {
    // 默认落在装配页，不是模型页；?view=model 直接进建模页（深链/截图分享可用）
    const q = new URLSearchParams(window.location.search);
    const v = q.get("view");
    if (normalizeFeudal3dDeepLinkProject(q.get("project")) && v !== "part") return true;
    return v !== "model" && v !== "part";
  });
  const [standaloneMesh, setStandaloneMesh] = useState(() => peekFeudal3dMesh());
  const [recentOnAssembly, setRecentOnAssembly] = useState(false);
  const [purchasedOnAssembly, setPurchasedOnAssembly] = useState(false);
  const [clipNote, setClipNote] = useState("");
  const liveProjectRef = useRef<AssemblySnapshot | null>(null);
  const [assemblyIncoming, setAssemblyIncoming] = useState<unknown>(null);
  const [openFocusPartId, setOpenFocusPartId] = useState("");
  const [openBooted, setOpenBooted] = useState(false);
  const [otherWindows, setOtherWindows] = useState<Feudal3dLiveWindow[]>([]);
  const embeddedInEndfield = useMemo(
    () => new URLSearchParams(window.location.search).get("from") === "endfield",
    [],
  );
  const [partSync, setPartSync] = useState(0);
  const selfInstance = useMemo(() => getInstanceId(), []);
  // 本地装配深链：?project=<本地绝对路径>（view=part 时由下面零件深链处理）
  const deepLinkProject = useMemo(() => {
    const q = new URLSearchParams(window.location.search);
    if (q.get("view") === "part") return "";
    return normalizeFeudal3dDeepLinkProject(q.get("project"));
  }, []);
  const deepLinkPendingRef = useRef(!!deepLinkProject);
  const [deepLinkSettled, setDeepLinkSettled] = useState(!deepLinkProject);
  const [deepLinkError, setDeepLinkError] = useState("");
  const appliedOpenSigRef = useRef("");
  const appliedMtimeRef = useRef(0);
  const holdDiskReloadRef = useRef(false);
  const otherWindowsRef = useRef<Feudal3dLiveWindow[]>([]);
  const openListedWindowRef = useRef<(row: Feudal3dLiveWindow) => void>(() => {});
  const nativePartRef = useRef<Feudal3dPartHandoff | null>(null);
  const assemblyOpenRef = useRef(assemblyOpen);
  assemblyOpenRef.current = assemblyOpen;

  const revealProject = useCallback(async (filePath: string) => {
    const perfId = beginOpenPerf("project", filePath.split(/[\\/]/).pop() || filePath);
    try {
      const text = await readFeudal3dProjectText(filePath);
      markOpenPerf(perfId, "读取项目文件", `${(text.length / 1048576).toFixed(2)} MB`);
      await noteFeudal3dFileStat(filePath);
      const project = JSON.parse(text) as { sourcePath?: string };
      markOpenPerf(perfId, "解析 JSON");
      if (!/\.f3d\.json$/i.test(String(project.sourcePath ?? ""))) project.sourcePath = filePath;
      holdDiskReloadRef.current = true;
      setFeudal3dProjectFilePath(filePath);
      setNativePart(null);
      setPendingPart(null);
      setCaptureAssembly(false);
      setRecentOnAssembly(false);
      setDeepLinkError("");
      setAssemblyIncoming(project);
      markOpenPerf(perfId, "界面切换/快照入队");
      setAssemblyOpen(true);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      abortOpenPerf(perfId, message);
      setClipNote(`打不开：${message}`);
      setDeepLinkError(`${filePath}\n${message}`);
    }
  }, []);
  openListedWindowRef.current = (row) => {
    if (row.instance === selfInstance) return;
    const own = getFeudal3dProjectFilePath();
    const same = !!own && row.path !== "feudal3d:last" && !row.path.startsWith("feudal3d:doc/") && projectPathKey(row.path) === projectPathKey(own);
    const rowDoc = feudal3dDocKeyFromSessionPath(row.path);
    if (rowDoc !== null) {
      // 模型文档行：点过去 = 开同一份（docBus + CAS 实时同步），用于看对方进度/一起改
      const wasPart = !!nativePartRef.current;
      const sameDoc = rowDoc === feudal3dDocKey();
      setNativePart(null);
      setPendingPart(null);
      setAssemblyOpen(false);
      if (!sameDoc || wasPart) {
        if (!sameDoc) {
          setFeudal3dDocKey(rowDoc);
          setDocKeyState(rowDoc);
        }
        void loadLastFeudal3dDocument().then((last) => {
          if (!last?.fromServer) return;
          suppressNextAutosaveRef.current = true;
          engineRef.current?.applyDocument(last.doc, "已打开模型文档");
        });
      }
      setClipNote(sameDoc ? "同一份模型文档，改动会一起变" : "已打开对方窗口的模型文档，改动互相同步");
      return;
    }
    if (same) {
      if (row.kind === "part" && row.activePartId && assemblyOpenRef.current) setOpenFocusPartId(row.activePartId);
      setClipNote(row.kind === "part" ? "同一份模型文档，改动会一起变" : "同一份装配文档，改动会一起变");
      return;
    }
    void revealProject(row.path);
  };
  const [nativePart,setNativePart]=useState<Feudal3dPartHandoff|null>(null);
  nativePartRef.current = nativePart;
  // 本窗口的模型文档档（?doc=）：切换后重发打开记录/重算「同一文档」
  const [docKey, setDocKeyState] = useState(() => feudal3dDocKey());
  const nativeActions = useRef<NativePartActions | null>(null);
  const [nativeSnap, setNativeSnap] = useState<NativePartSnap | null>(null);
  const onNativeSnap = useCallback((snap: NativePartSnap | null) => setNativeSnap(snap), []);
  const [pendingPart, setPendingPart] = useState<Feudal3dPartHandoff | null>(null);
  const hostRef = useRef<HTMLDivElement | null>(null);
  const sceneFileRef = useRef<HTMLInputElement | null>(null);
  const engineRef = useRef<Feudal3dEngine | null>(null);
  const [st, setSt] = useState<Feudal3dState>(initialState);
  const openPath = getFeudal3dProjectFilePath();
  const listedWindows = useMemo(() => {
    if (otherWindows.some((row) => row.instance === selfInstance)) return otherWindows;
    const selfRow: Feudal3dLiveWindow = {
      instance: selfInstance,
      rev: 0,
      openedAt: 0,
      seenAt: 0,
      focused: true,
      kind: nativePart || !assemblyOpen ? "part" : "assembly",
      name: nativePart?.name || st.partName || (assemblyOpen ? "装配" : "模型"),
      path: /\.f3d\.json$/i.test(openPath) ? openPath : feudal3dDocSessionPath(),
      activePartId: nativePart?.partKey || "",
      parts: [],
    };
    return [selfRow, ...otherWindows];
  }, [otherWindows, selfInstance, nativePart, assemblyOpen, st.partName, openPath, docKey]);
  otherWindowsRef.current = listedWindows;
  const [sketchXform, setSketchXform] = useState<SketchXformKind | null>(null);
  /** 特征树默认收起，入口在「更多」菜单 */
  const [treeOpen, setTreeOpen] = useState(false);
  if (closeModelTreeOnLoad) {
    closeModelTreeOnLoad = false;
    if (treeOpen) setTreeOpen(false);
  }
  const [treeTab, setTreeTab] = useState<"tree" | "code">("tree");
  /** 特征树点实体弹出的实体菜单（编辑模型 / 透明 / 删除）；Ctrl 加选仍是原行为 */
  const [entityMenu, setEntityMenu] = useState<TreeEntityMenu | null>(null);
  /** 点过的特征行：包围框留在名字下面，直到点到别的行 */
  const [treeSizeKey, setTreeSizeKey] = useState<string | null>(null);
  const entityMenuRef = useRef<HTMLDivElement | null>(null);
  /** 长说明默认隐藏，在「更多 → 操作说明」里展开 */
  const [hintOpen, setHintOpen] = useState(false);
  /** 顶栏低频入口：复刻SW/装配/最近/工程图/截图/日志 */
  const [topMoreOpen, setTopMoreOpen] = useState(false);
  const [topMorePos, setTopMorePos] = useState<{ top: number; left: number } | null>(null);
  const topMoreRef = useRef<HTMLDivElement | null>(null);
  const [copied, setCopied] = useState(false);
  const [nameCopied, setNameCopied] = useState(false);
  const [swBusy, setSwBusy] = useState(false);
  const [swResult, setSwResult] = useState<{ ok: boolean; text: string; detail?: string } | null>(
    null,
  );
  const [swPath, setSwPath] = useState(() => defaultSwDocumentPath());
  const [showLog, setShowLog] = useState(false);
  const [showDrawing, setShowDrawing] = useState(false);
  /** ?step=<本机STEP路径> 深链：打开页面直接进 STEP 预览并自动加载该文件（下载后用 Feudal3D 打开） */
  const [stepLink] = useState(() => new URLSearchParams(window.location.search).get("step")?.trim() ?? "");
  const [showStep, setShowStep] = useState(!!stepLink);
  /** APK 里「打开方式 → Feudal3D」带进来的 STEP 文件；seq 让同预览中再来新文件能重载 */
  const [stepIntent, setStepIntent] = useState<{ file: File; seq: number } | null>(null);
  useEffect(
    () =>
      installStepIntentHandler((file) => {
        setStepIntent((s) => ({ file, seq: (s?.seq ?? 0) + 1 }));
        setShowStep(true);
      }),
    [],
  );
  const [shotActive, setShotActive] = useState(false);
  /** 右侧模型参考面板（懒石网可内嵌，其它站右半屏打开） */
  const [refPanelOpen, setRefPanelOpen] = useState(initialPanelOpen);
  const [refSiteId, setRefSiteId] = useState(initialModelRefSiteId);
  /** 「更多」菜单里展开的二级子菜单（编辑/创建/导出/参考站点）；整个菜单收起时复位 */
  const [moreSub, setMoreSub] = useState<null | "edit" | "create" | "export" | "sites">(null);
  /** 右侧每日练习面板（参考图 + 分步计时） */
  const [practiceOpen, setPracticeOpen] = useState(false);
  /** 右侧手绘转 3D 面板 */
  const [sketchTo3dOpen, setSketchTo3dOpen] = useState(false);
  /** 右侧 AI 对话改模型面板 */
  const [aiChatOpen, setAiChatOpen] = useState(false);
  /** 右侧 Devin 对话面板 */
  const [devinChatOpen, setDevinChatOpen] = useState(false);
  /** App 内新版提示（Gitee 发行版 apks.json 对比 versionCode） */
  const [apkUpdate, setApkUpdate] = useState<Feudal3dUpdate | null>(null);
  useEffect(() => {
    void checkFeudal3dUpdate().then(setApkUpdate);
  }, []);
  /** 关闭/打开面板时持久化，刷新后保持状态 */
  useEffect(() => {
    try {
      window.localStorage.setItem("feudal3d.modelRef.panelOpen", String(refPanelOpen));
    } catch {
      /* ignore */
    }
  }, [refPanelOpen]);
  useEffect(() => {
    if (!topMoreOpen) setMoreSub(null);
  }, [topMoreOpen]);
  const sheetMode = st.workspace === "sheet";
  useEffect(() => {
    setSketchXform(null);
  }, [st.mode, st.sketchIntent]);
  useEffect(() => {
    // 进草图时收起长说明，避免挡画面；引擎短消息仍显示
    setHintOpen(false);
  }, [st.mode, st.sketchIntent, st.tool]);
  useEffect(() => {
    if (!topMoreOpen) {
      setTopMorePos(null);
      return;
    }
    const place = () => {
      const el = topMoreRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const menuWidth = 176;
      const pad = 8;
      let left = rect.left;
      if (left + menuWidth > window.innerWidth - pad) {
        left = Math.max(pad, rect.right - menuWidth);
      }
      if (left < pad) left = pad;
      setTopMorePos({ top: rect.bottom + 4, left });
    };
    place();
    let armed = false;
    const arm = window.setTimeout(() => { armed = true; }, 120);
    const onDoc = (event: PointerEvent) => {
      if (!armed) return;
      if (topMoreRef.current && event.target instanceof Node && topMoreRef.current.contains(event.target)) return;
      setTopMoreOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setTopMoreOpen(false);
    };
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    document.addEventListener("pointerdown", onDoc);
    window.addEventListener("keydown", onKey);
    return () => {
      window.clearTimeout(arm);
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
      document.removeEventListener("pointerdown", onDoc);
      window.removeEventListener("keydown", onKey);
    };
  }, [topMoreOpen]);

  // 实体菜单：点外面 / Escape 收起（armed 避开刚弹出的这一次按下）；特征树收起时一并收起
  useEffect(() => {
    if (!entityMenu) return;
    let armed = false;
    const arm = window.setTimeout(() => { armed = true; }, 120);
    const onDoc = (event: PointerEvent) => {
      if (armed && !(entityMenuRef.current && event.target instanceof Node && entityMenuRef.current.contains(event.target))) setEntityMenu(null);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setEntityMenu(null);
    };
    document.addEventListener("pointerdown", onDoc);
    window.addEventListener("keydown", onKey);
    return () => {
      window.clearTimeout(arm);
      document.removeEventListener("pointerdown", onDoc);
      window.removeEventListener("keydown", onKey);
    };
  }, [entityMenu]);
  useEffect(() => { if (!treeOpen) setEntityMenu(null); }, [treeOpen]);
  // 打开零件自动展开特征树：实体/草图节点是原生零件的编辑入口，树收起时看起来像不能编辑
  useEffect(() => { if (nativePart || pendingPart) setTreeOpen(true); }, [nativePart, pendingPart]);

  // F9：展开/收起特征树（同 SolidWorks 设计树快捷键）
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "F9") return;
      const el = event.target as HTMLElement | null;
      if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable)) return;
      event.preventDefault();
      setTreeOpen((open) => !open);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // K：进入/退出测量（enterMeasure 自带切换）。草图里不生效，避免误按键丢掉进行中的草图
  useEffect(() => {
    if (assemblyOpen || st.mode === "sketch") return;
    const onKey = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey || event.repeat) return;
      if (event.key.toLowerCase() !== "k") return;
      const el = event.target as HTMLElement | null;
      if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable)) return;
      event.preventDefault();
      eng()?.enterMeasure();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [assemblyOpen, st.mode]);

  // Ctrl+Z 撤销，Ctrl+Y / Ctrl+Shift+Z 恢复。草图由引擎接管；装配和 native 零件各自有历史
  useEffect(() => {
    if (assemblyOpen || nativePart || st.mode === "sketch") return;
    const onKey = (event: KeyboardEvent) => {
      if (!event.ctrlKey || event.metaKey || event.altKey || event.repeat) return;
      const key = event.key.toLowerCase();
      const undo = key === "z" && !event.shiftKey;
      const redo = key === "y" || (key === "z" && event.shiftKey);
      if (!undo && !redo) return;
      const el = event.target as HTMLElement | null;
      if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable)) return;
      event.preventDefault();
      if (redo) eng()?.redo();
      else eng()?.undo();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [assemblyOpen, nativePart, st.mode]);

  // Delete：删除当前选中的面所属实体，以及 Ctrl 加选的特征/实体
  useEffect(() => {
    if (assemblyOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Delete" || event.ctrlKey || event.altKey || event.metaKey || event.repeat) return;
      const el = event.target as HTMLElement | null;
      if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable)) return;
      if (st.mode !== "select") return;
      const engine = eng();
      if (!engine) return;
      const has = nativePart ? engine.selectedNativeBodies().length > 0 : engine.deleteTargetFeatureIds().length > 0;
      if (!has) return;
      event.preventDefault();
      deleteSelection();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
  const logRecords = useSyncExternalStore(subscribeFeudal3dLog, getFeudal3dLog);

  const hydratedRef = useRef(false);
  /** 挂载时若只拿到 localStorage 旧快照，跳过随后的首次自动保存，防止把旧文档回写覆盖服务器 */
  const suppressNextAutosaveRef = useRef(false);


  useEffect(() => {
    const onImport = () => sceneFileRef.current?.click();
    const onFiles = (event: Event) => {
      const files = ((event as CustomEvent<{ files?: File[] }>).detail?.files) ?? [];
      if (files.length) void engineRef.current?.importModelFiles(files);
    };
    window.addEventListener("feudal3d-reference-import", onImport);
    window.addEventListener("feudal3d-scene-model-files", onFiles);
    return () => {
      window.removeEventListener("feudal3d-reference-import", onImport);
      window.removeEventListener("feudal3d-scene-model-files", onFiles);
    };
  }, []);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const engine = new Feudal3dEngine(host, setSt);
    engineRef.current = engine;
    let cancelled = false;
    void (async () => {
      try {
        const wantDemo = new URLSearchParams(window.location.search).get("demoSheet") === "1";
        if (wantDemo) {
          engine.loadSheetDemo();
        } else {
          const last = await loadLastFeudal3dDocument();
          if (cancelled) return;
          if (last) {
            if (!last.fromServer) suppressNextAutosaveRef.current = true;
            engine.applyDocument(last.doc);
          }
          // 挂载即回存仅限「刚从服务器读到」的文档；localStorage 旧快照不回存，避免覆盖服务端新版本
          if (last?.fromServer) {
            const snap = engine.exportDocument();
            if (snap.sheet || snap.solid) void saveLastFeudal3dDocument(snap);
          }
        }
      } catch {
        /* ignore */
      } finally {
        if (!cancelled) hydratedRef.current = true;
      }
    })();
    return () => {
      cancelled = true;
      hydratedRef.current = false;
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!hydratedRef.current) return;
    const engine = engineRef.current;
    if (!engine) return;
    const timer = window.setTimeout(() => {
      if (suppressNextAutosaveRef.current) {
        suppressNextAutosaveRef.current = false;
        return;
      }
      const doc = engine.exportDocument();
      if (doc.sheet || doc.solid) {
        void saveLastFeudal3dDocument(doc).then((result) => {
          if (result.stale && result.doc) {
            suppressNextAutosaveRef.current = true;
            engineRef.current?.applyDocument(result.doc);
          }
        });
      }
    }, 400);
    return () => window.clearTimeout(timer);
  }, [st.featureVersion, st.workspace, st.thickness, st.kFactor, st.bendAngle, st.flangeLength, st.innerRadius, st.sheetFlat]);

  useEffect(() => {
    const view: Feudal3dView = assemblyOpen
      ? captureAssembly
        ? "capture"
        : "assembly"
      : sheetMode
        ? "sheet"
        : "model";
    setAgentPageState(window.__pageState?.tab ?? "feudal3d", nativePart ? "part" : view);
    const onView = (event: Event) => {
      const next = (event as CustomEvent).detail as Feudal3dView;
      if (next === "model") {
        setAssemblyOpen(false);
        setNativePart(null);
        setCaptureAssembly(false);
        engineRef.current?.setWorkspace("solid");
      } else if (next === "sheet") {
        setAssemblyOpen(false);
        setNativePart(null);
        setCaptureAssembly(false);
        engineRef.current?.setWorkspace("sheet");
      } else if (next === "assembly") {
        setCaptureAssembly(false);
        setNativePart(null);
        setAssemblyOpen(true);
      } else if (next === "capture") {
        setNativePart(null);
        setCaptureAssembly(true);
        setAssemblyOpen(true);
      }
    };
    window.addEventListener(FEUDAL3D_VIEW_EVENT, onView);
    return () => window.removeEventListener(FEUDAL3D_VIEW_EVENT, onView);
  }, [assemblyOpen, captureAssembly, nativePart, sheetMode]);

  const eng = () => engineRef.current;

  useEffect(() => {
    const apply = (req: Feudal3dEditRequest) => {
      clearFeudal3dMeshHandoff();
      setStandaloneMesh(null);
      setFeudal3dProjectFilePath(req.path);
      setCaptureAssembly(false);
      setRecentOnAssembly(false);
      setAssemblyIncoming(req.snapshot);
      const part = req.part as Feudal3dPartHandoff | undefined;
      if (!part) {
        setNativePart(null);
        setPendingPart(null);
        setAssemblyOpen(true);
        return;
      }
      // 嵌在 FeudalWorld 里编辑时先开装配页（「就当是装配页面」），
      // 把选中的零件聚焦出来；要改单体从装配页里再进零件编辑器。
      if (embeddedInEndfield) {
        setNativePart(null);
        setPendingPart(null);
        setOpenFocusPartId(part.partKey || "");
        setAssemblyOpen(true);
        return;
      }
      const handoffName = feudal3dPartNameOf(part.name);
      if (part.sheet && engineRef.current) {
        setNativePart(null);
        setPendingPart(null);
        setAssemblyOpen(false);
        engineRef.current.applyDocument({
          ...FEUDAL3D_DEMO_DOCUMENT,
          savedAt: Date.now(),
          workspace: "sheet",
          partName: handoffName,
          thickness: part.sheet.thickness,
          kFactor: part.sheet.kFactor,
          dir: part.sheet.dir,
          sheet: part.sheet,
        }, `已载入钣金零件：${part.name}`);
        return;
      }
      if (part.nativeBodies?.length) {
        engineRef.current?.setWorkspace("solid");
        engineRef.current?.setPartName(handoffName);
        setPendingPart(null);
        setNativePart(part);
        setAssemblyOpen(false);
        return;
      }
      setNativePart(null);
      setPendingPart(null);
      setAssemblyOpen(true);
    };
    const consume = () => {
      const req = takeFeudal3dEdit();
      if (req) apply(req);
    };
    consume();
    window.addEventListener(FEUDAL3D_EDIT_EVENT, consume);
    // 嵌在 Endfield 覆盖层 iframe 里时，编辑请求走 postMessage；
    // 就绪后回执一次，父级收到 ready 才把请求发过来（防 load 竞态丢消息）。
    const onMessage = (ev: MessageEvent) => {
      const data = ev.data as { type?: string; req?: Feudal3dEditRequest } | null;
      if (data?.type === "feudal3d-edit-request" && data.req) apply(data.req);
    };
    window.addEventListener("message", onMessage);
    if (new URLSearchParams(window.location.search).get("from") === "endfield") {
      window.parent?.postMessage({ type: "feudal3d-ready" }, window.location.origin);
    }
    return () => {
      window.removeEventListener(FEUDAL3D_EDIT_EVENT, consume);
      window.removeEventListener("message", onMessage);
    };
  }, []);

  // ZCode 等外部工具「打开装配项目」：server 收 POST 快照，这里轮询弹出并切到装配页打开
  useEffect(() => {
    return onDocChanged((id) => {
      if (id === feudal3dDocId()) {
        if (nativePartRef.current) return;
        void loadLastFeudal3dDocument().then((last) => {
          if (!last?.fromServer) return;
          suppressNextAutosaveRef.current = true;
          engineRef.current?.applyDocument(last.doc);
        });
        return;
      }
      const own = getFeudal3dProjectFilePath();
      if (!own || projectPathKey(id) !== projectPathKey(own)) return;
      if (nativePartRef.current) {
        setPartSync((n) => n + 1);
        return;
      }
      if (!assemblyOpenRef.current || holdDiskReloadRef.current) return;
      void revealProject(own);
    });
  }, [revealProject]);

  const assemblyOpenSeenRef = useRef("");
  useEffect(() => {
    const onOpen = (event: Event) => {
      const data = (event as CustomEvent<{ snapshot?: unknown; requestId?: string }>).detail;
      if (!data?.snapshot) return;
      if (data.requestId && assemblyOpenSeenRef.current === data.requestId) return;
      if (data.requestId) assemblyOpenSeenRef.current = data.requestId;
      // 推送的装配要换掉零件页里的旧实体，否则从装配返回会把旧模型写回去。
      setNativePart(null);
      setPendingPart(null);
      setCaptureAssembly(false);
      setAssemblyOpen(true);
      setAssemblyIncoming(data.snapshot);
    };
    window.addEventListener("feudal3d-open-assembly", onOpen);
    return () => window.removeEventListener("feudal3d-open-assembly", onOpen);
  }, []);

  useEffect(() => {
    let alive = true;
    let pulling = false;
    const instance = getInstanceId();
    const fresh = consumeFreshWindowFlag();
    const samePath = (a: string, b: string) => a.replace(/\//g, "\\").replace(/\\+/g, "\\").toLowerCase() === b.replace(/\//g, "\\").replace(/\\+/g, "\\").toLowerCase();
    const pull = async (boot: boolean) => {
      if (pulling) return;
      pulling = true;
      try {
        const index = await touchFeudal3dOpenWindow(instance, document.hasFocus() && document.visibilityState === "visible");
        if (!alive) return;
        const opened = index.windows.filter((row) => row.path && row.kind !== "empty");
        setOtherWindows((current) => {
          const sig = (rows: Feudal3dLiveWindow[]) => rows.map((row) => `${row.instance}\n${row.kind}\n${row.path}\n${row.name}\n${row.activePartId}`).join("|");
          return sig(current) === sig(opened) ? current : opened;
        });
        if (boot) {
          let own = getFeudal3dProjectFilePath();
          if (!own && !fresh) own = adoptLegacyFeudal3dProjectPath();
          // view=part 零件窗深链：留在建模页编辑零件，不弹装配页（项目路径由深链效果写入）
          const partLink = new URLSearchParams(window.location.search).get("view") === "part";
          if (own && !partLink) setAssemblyOpen(true);
          setOpenBooted(true);
        } else if (index.pending && !deepLinkPendingRef.current && document.hasFocus() && document.visibilityState === "visible") {
          const claim = await claimFeudal3dOpenPending(instance, index.pending.requestId);
          if (alive && claim.claimed && claim.claimedPath) await revealProject(claim.claimedPath);
        }
        const session = index.session;
        const own = getFeudal3dProjectFilePath();
        const mtime = session?.sourceMtime || 0;
        if (!boot && session?.path && own && samePath(session.path, own) && /\.f3d\.json$/i.test(own) && mtime && !holdDiskReloadRef.current) {
          const noted = notedProjectMtime(own);
          const remote = !isSelfProjectMtime(own, mtime) && (!appliedMtimeRef.current ? !!noted && Math.abs(mtime - noted) >= 5 : mtime !== appliedMtimeRef.current);
          if (!appliedMtimeRef.current) appliedMtimeRef.current = noted || mtime;
          if (remote) {
            appliedMtimeRef.current = mtime;
            if (nativePartRef.current) setPartSync((n) => n + 1);
            else if (assemblyOpenRef.current) await revealProject(own);
          } else if (isSelfProjectMtime(own, mtime)) {
            appliedMtimeRef.current = mtime;
          }
        }
        if (session?.path && samePath(session.path, own) && session.activePartId !== undefined) {
          const nextFocus = session.activePartId || "";
          setOpenFocusPartId((current) => (current === nextFocus ? current : nextFocus));
        }
      } catch {
        /* 打开记录暂时读不到时保持当前画面 */
      } finally {
        pulling = false;
        if (alive && boot) setOpenBooted(true);
      }
    };
    void pull(true);
    const timer = window.setInterval(() => { void pull(false); }, 2000);
    const onHide = () => leaveFeudal3dOpenWindow(instance);
    window.addEventListener("pagehide", onHide);
    return () => {
      alive = false;
      window.clearInterval(timer);
      window.removeEventListener("pagehide", onHide);
    };
  }, [revealProject]);

  // 本地装配深链：?project=<本地路径> → 打开本地 .f3d.json（网页版经接口读盘）
  useEffect(() => {
    const project = deepLinkProject;
    if (!project) return;
    let cancelled = false;
    void (async () => {
      try {
        // 等页面把上次打开记录拉完，避免被上次记住的项目盖回去
        for (let i = 0; i < 100 && !cancelled && !openBooted; i += 1) {
          await new Promise((r) => window.setTimeout(r, 50));
        }
        if (cancelled) return;
        await revealProject(project);
      } finally {
        if (!cancelled) {
          deepLinkPendingRef.current = false;
          setDeepLinkSettled(true);
        }
      }
    })();
    return () => { cancelled = true; };
  }, [deepLinkProject, openBooted, revealProject]);

  useEffect(() => {
    if (assemblyOpen) return;
    const path = getFeudal3dProjectFilePath();
    const filePath = /\.f3d\.json$/i.test(path) ? path : feudal3dDocSessionPath();
    const name = nativePart?.name || st.partName || "模型";
    const timer = window.setTimeout(() => {
      void saveFeudal3dOpenSession({
        instance: selfInstance,
        kind: "part",
        name,
        path: filePath,
        activePartId: nativePart?.partKey || "",
        parts: [],
      }).catch(() => undefined);
    }, 400);
    return () => window.clearTimeout(timer);
  }, [assemblyOpen, nativePart, st.partName, selfInstance, docKey]);

  // 装配页反向建模的零件 → 载入特征树，保存路径预填为零件名
  useEffect(() => {
    if (!pendingPart) return;
    const engine = engineRef.current;
    if (!engine) return;
    const perfId = activeOpenPerfId();
    engine.loadFeatures(pendingPart.features);
    markOpenPerf(perfId, "载入特征树");
    const stamp = defaultSwDocumentPath().match(/F3D-(\d+-\d+)/)?.[1] ?? "";
    const safeName = pendingPart.name.replace(/[\\/:*?"<>|\s]+/g, "-").slice(0, 40) || "零件";
    setSwPath(`C:\\my_data\\feudal3d_models\\F3D-${safeName}-${stamp}.sldprt`);
    setPendingPart(null);
    if (perfId) requestAnimationFrame(() => requestAnimationFrame(() => {
      markOpenPerf(perfId, "首帧绘制");
      finishOpenPerf(perfId);
    }));
  }, [pendingPart]);

  // 深链参数在挂载渲染时抓一次：写回 effect 会把 project/part 从地址栏删掉，StrictMode 双挂载后第二遍再读就空了
  const [deepLinkPart] = useState(() => {
    const q = new URLSearchParams(window.location.search);
    if (q.get("view") !== "part") return null;
    const project = normalizeFeudal3dDeepLinkProject(q.get("project"));
    const part = (q.get("part") ?? "").trim();
    return project && part ? { project, part } : null;
  });
  const [partLinkSettled, setPartLinkSettled] = useState(!deepLinkPart);
  // ?view=part&project=<项目路径>&part=<零件 key> 深链：新窗口建模页直接编辑装配里的零件，写回共享项目文件
  useEffect(() => {
    const project = deepLinkPart?.project ?? "";
    const partKey = deepLinkPart?.part ?? "";
    if (!project || !partKey) return;
    let cancelled = false;
    const perfId = beginOpenPerf("part", partKey);
    void (async () => {
      try {
        // 等建模引擎挂好（含文档档恢复）再覆盖成零件
        for (let i = 0; i < 200 && !cancelled && !hydratedRef.current; i += 1) {
          await new Promise((r) => window.setTimeout(r, 100));
        }
        const engine = engineRef.current;
        if (cancelled || !engine) return;
        const text = await readFeudal3dProjectText(project);
        markOpenPerf(perfId, "读取项目文件", `${(text.length / 1048576).toFixed(2)} MB`);
        if (cancelled) return;
        const snap = JSON.parse(text) as AssemblySnapshot;
        markOpenPerf(perfId, "解析 JSON");
        const row = (snap.parts ?? {})[partKey] as {
          nativeBodies?: Feudal3dPartHandoff["nativeBodies"];
          sheet?: Feudal3dPartHandoff["sheet"];
          mesh?: SourceMesh;
          bodyMeshes?: SourceMesh[];
        } | undefined;
        const comp = (snap.components ?? []).find((c) => `${c.path}|${c.configuration}` === partKey);
        if (!row) {
          abortOpenPerf(perfId, "项目里找不到这个零件，可能改名或删掉了");
          setClipNote("项目里找不到这个零件，可能改名或删掉了");
          setDeepLinkError(`${project}\n项目里找不到这个零件，可能改名或删掉了`);
          return;
        }
        holdDiskReloadRef.current = true;
        setFeudal3dProjectFilePath(project);
        setDeepLinkError("");
        const handoffName = feudal3dPartNameOf(comp?.name || partKey.split("|")[0]?.split(/[\\/]/).pop()?.replace(/\.[^.]+$/, "") || "零件");
        // 与装配页同款还原：原生体直接用，网格零件重建成原生体进编辑器
        const nativeBodies = Array.isArray(row.nativeBodies)
          ? row.nativeBodies
          : row.mesh
            ? (row.bodyMeshes?.length ? row.bodyMeshes : [row.mesh]).map((m, i) => reconstructBody(m, `实体 ${i + 1}`))
            : undefined;
        const part: Feudal3dPartHandoff = {
          name: comp?.name || handoffName,
          features: [],
          nativeBodies,
          sheet: row.sheet,
          partKey,
          sourcePath: snap.sourcePath,
          capturedAt: snap.capturedAt,
        };
        setAssemblyOpen(false);
        if (part.sheet && engineRef.current) {
          // 钣金件：与装配页「钣金编辑」同款装载
          engineRef.current.applyDocument({
            ...FEUDAL3D_DEMO_DOCUMENT,
            savedAt: Date.now(),
            workspace: "sheet",
            partName: handoffName,
            thickness: part.sheet.thickness,
            kFactor: part.sheet.kFactor,
            dir: part.sheet.dir,
            sheet: part.sheet,
          }, `已载入钣金零件：${part.name}`);
          markOpenPerf(perfId, "载入钣金定义");
          requestAnimationFrame(() => requestAnimationFrame(() => {
            markOpenPerf(perfId, "首帧绘制");
            finishOpenPerf(perfId);
          }));
          return;
        }
        engine.setWorkspace("solid");
        engine.setPartName(handoffName);
        if (part.nativeBodies) setNativePart(part); else setPendingPart(part);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        abortOpenPerf(perfId, message);
        setClipNote(`打不开零件：${message}`);
        setDeepLinkError(`${project}\n${message}`);
      } finally {
        if (!cancelled) setPartLinkSettled(true);
      }
    })();
    return () => { cancelled = true; cancelOpenPerf(perfId); };
  }, [deepLinkPart]);

  // 当前视图+打开的零件写回地址栏：?view=assembly|part&project=项目&part=partKey，刷新按上面深链恢复。
  // 声明在深链恢复 effect 之后：挂载时先让上面读到 project/part，恢复完成后 setNativePart 再触发本 effect 写回。
  // 深链还没打开完时保留 project/part 参数，避免中途刷新/重试丢失目标。
  useEffect(() => {
    const url = new URL(window.location.href);
    const next = assemblyOpen ? "assembly" : "part";
    if (url.searchParams.get("view") !== next) url.searchParams.set("view", next);
    const keepDeepLink =
      (!!deepLinkProject && !deepLinkSettled) || (!!deepLinkPart && !partLinkSettled);
    if (!keepDeepLink) {
      const opened = nativePart ?? pendingPart;
      if (!assemblyOpen && opened?.partKey && opened.sourcePath) {
        url.searchParams.set("project", opened.sourcePath);
        url.searchParams.set("part", opened.partKey);
      } else {
        url.searchParams.delete("project");
        url.searchParams.delete("part");
      }
    }
    window.history.replaceState(null, "", url.toString());
  }, [assemblyOpen, nativePart, pendingPart, deepLinkProject, deepLinkSettled, deepLinkPart, partLinkSettled]);

  // 当前选中待编辑的特征（随特征树快照刷新，删除后自动消失）
  const selFeat =
    st.selectedFeatureIds.length > 1 || st.selectedFeatureId == null
      ? null
      : (st.features.find((f) => f.id === st.selectedFeatureId) ?? null);

  // 代码视图：特征树变化或切到代码页时重新生成
  const sketchCodeKey = st.sketchNodes.map((s) => `${s.id}:${s.parentId ?? ""}:${s.summary}`).join("|");
  const featureCode = useMemo(
    () => (treeTab === "code" ? (engineRef.current?.getFeatureTreeCode() ?? "") : ""),
    [treeTab, st.featureVersion, sketchCodeKey],
  );

  const copyFeatureCode = async () => {
    const text = engineRef.current?.getFeatureTreeCode() ?? "";
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1500);
  };

  /** 复制当前零件名（装配页反向建模带过来的名字，去掉 -N 实例号） */
  const copyPartName = async () => {
    const name = st.partName;
    if (!name) return;
    const ok = await copyFeudal3dText(name);
    setNameCopied(ok);
    if (ok) window.setTimeout(() => setNameCopied(false), 1500);
    appendFeudal3dLog(ok ? "ok" : "error", ok ? `已复制零件名：${name}` : "复制零件名失败", name);
  };

  /** 把当前特征树发到 SolidWorks：新建零件 → 基准面+草图+拉伸 → 保存并核对包围盒 */
  const generateInSolidWorks = async () => {
    if (swBusy) return;
    setSwBusy(true);
    setSwResult({ ok: true, text: "正在生成…" });
    try {
      const msg = await buildInSolidWorks(st.features, swPath.trim());
      setSwResult({ ok: true, text: `✓ ${msg.text}`, detail: msg.detail });
    } catch (err) {
      setSwResult({ ok: false, text: `✕ ${err instanceof Error ? err.message : String(err)}` });
    } finally {
      setSwBusy(false);
    }
  };

  useEffect(() => {
    if (assemblyOpen) return;
    return registerFeudal3dGamepadBack(() => {
      if (showStep) { setShowStep(false); return true; }
      if (showDrawing) { setShowDrawing(false); return true; }
      if (showLog) { setShowLog(false); return true; }
      if (shotActive) { setShotActive(false); return true; }
      if (sketchTo3dOpen) { setSketchTo3dOpen(false); return true; }
      if (aiChatOpen) { setAiChatOpen(false); return true; }
      if (devinChatOpen) { setDevinChatOpen(false); return true; }
      if (practiceOpen) { setPracticeOpen(false); return true; }
      if (refPanelOpen) { setRefPanelOpen(false); return true; }
      if (topMoreOpen) { setTopMoreOpen(false); return true; }
      return false;
    });
  }, [assemblyOpen, showStep, showDrawing, showLog, shotActive, sketchTo3dOpen, aiChatOpen, devinChatOpen, practiceOpen, refPanelOpen, topMoreOpen]);

  useEffect(() => {
    if (assemblyOpen || nativePart) return;
    const eng = () => engineRef.current;
    const actions: Feudal3dGamepadMenuAction[] = [];
    if (st.mode === "sketch") {
      if (st.sketchIntent === "edit") {
        const canMoveEdit = st.sketchPoints > 0 || st.sketchSelCount > 0 || st.sketchLineSelCount > 0;
        actions.push(
          {
            id: "sketch-move",
            label: st.tool === "move" ? "· 移动" : "移动",
            group: "编辑",
            disabled: !canMoveEdit,
            run: () => eng()?.setTool("move"),
          },
          {
            id: "del-lines",
            label: "删除所选线条",
            group: "编辑",
            disabled: !st.sketchLineSelCount,
            run: () => eng()?.deleteSelectedSketchLines(),
          },
          ...sketchTransformMenuActions(eng),
          { id: "confirm-edit", label: "确认修改", group: "完成", run: () => eng()?.confirmSketchEdit() },
          { id: "exit-sketch", label: "退出草图", group: "编辑", run: () => eng()?.cancelSketch() },
        );
        setFeudal3dGamepadMenuStatus(`已选 ${st.sketchSelCount} 点` + (st.sketchLineSelCount ? ` · ${st.sketchLineSelCount} 条线` : ""));
      } else {
        const toolLabels: Record<string, string> = {
          free: "自由绘制",
          polyline: "多段线",
          rect: "矩形",
          circle: "圆形",
          sprocket: "链轮",
          hex: "六角形",
          tube: "方管",
          move: "移动",
        };
        const tools: [Feudal3dTool, string][] = [
          ["free", "自由绘制"],
          ["polyline", "多段线"],
          ["rect", "矩形"],
          ["circle", "圆形"],
          ["sprocket", "链轮"],
          ["hex", "六角形"],
        ];
        if (!sheetMode) tools.push(["tube", "方管"]);
        for (const [tool, label] of tools) {
          actions.push({
            id: `tool-${tool}`,
            label: st.tool === tool ? `· ${label}` : label,
            group: "绘制",
            run: () => eng()?.setTool(tool),
          });
        }
        if (st.tool === "tube") {
          actions.push(
            { id: "tube-wall-dec", label: `壁厚 −（${Math.round(st.tubeWall * 10) / 10}）`, group: "参数", run: () => eng()?.setTubeWall(st.tubeWall - 1) },
            { id: "tube-wall-inc", label: "壁厚 ＋", group: "参数", run: () => eng()?.setTubeWall(st.tubeWall + 1) },
          );
        }
        if (st.tool === "sprocket") {
          actions.push(
            { id: "sprocket-dec", label: `齿数 −（${st.sprocketTeeth}）`, group: "参数", run: () => eng()?.setSprocketTeeth(st.sprocketTeeth - 1) },
            { id: "sprocket-inc", label: "齿数 ＋", group: "参数", run: () => eng()?.setSprocketTeeth(st.sprocketTeeth + 1) },
          );
        }
        actions.push(
          {
            id: "finish",
            label: st.sketchLocked ? "已固定" : "完成轮廓",
            group: "完成",
            disabled: st.sketchLocked || st.sketchPoints < 3,
            run: () => eng()?.finishSketch(),
          },
          {
            id: "extrude",
            label: sheetMode ? "基体法兰" : "拉伸",
            group: "完成",
            disabled: st.sketchPoints < 3,
            run: () => eng()?.beginExtrudeFromSketch(),
          },
          { id: "exit-sketch", label: "退出草图", group: "完成", run: () => eng()?.cancelSketch() },
          { id: "clear", label: "清空重画", group: "编辑", run: () => eng()?.clearSketch() },
          {
            id: "del-lines",
            label: "删除所选线条",
            group: "编辑",
            disabled: !st.sketchLineSelCount,
            run: () => eng()?.deleteSelectedSketchLines(),
          },
          {
            id: "sketch-move",
            label: st.tool === "move" ? "· 移动" : "移动",
            group: "编辑",
            disabled: st.sketchPoints < 1,
            run: () => eng()?.setTool("move"),
          },
        );
        // 变换分类始终出现；轮廓不足 3 点时芯片禁用（不隐藏整组）
        actions.push(...sketchTransformMenuActions(eng, st.sketchPoints < 3, st.sketchPoints < 2));
        const toolName = toolLabels[st.tool] ?? st.tool;
        if (st.tool === "free") {
          setFeudal3dGamepadMenuStatus(
            `轮廓顶点：${st.sketchPoints}${st.sketchPoints < 3 ? "（至少 3 个）" : ""}`,
          );
        } else if (st.tool === "move") {
          const snapBit = st.moveSnapActive
            ? ` · 吸附${st.moveSnapLabel || "中"}`
            : st.moveSnapHasBase
              ? " · 拖到目标（原点可吸）"
              : " · 先点参考点";
          setFeudal3dGamepadMenuStatus(
            (st.sketchLineSelCount || st.sketchSelCount
              ? `移动 · 已选 ${st.sketchSelCount} 点` + (st.sketchLineSelCount ? ` · ${st.sketchLineSelCount} 条线` : "")
              : "移动") + snapBit,
          );
        } else if (st.tool === "tube") {
          setFeudal3dGamepadMenuStatus(`${toolName} · 壁厚 ${Math.round(st.tubeWall * 10) / 10}`);
        } else if (st.tool === "sprocket") {
          setFeudal3dGamepadMenuStatus(`${toolName} · 齿数 ${st.sprocketTeeth}`);
        } else {
          setFeudal3dGamepadMenuStatus(toolName);
        }
      }
    } else if (st.mode === "extrude" || st.mode === "baseFlange") {
      actions.push(
        { id: "depth-dec", label: `深度 −（${Math.round((st.extrudeOp === "cut" ? st.depth : st.dir * st.depth) * 10) / 10}）`, group: "完成", run: () => eng()?.setDepth((st.extrudeOp === "cut" ? st.depth : st.dir * st.depth) - 5) },
        { id: "depth-inc", label: "深度 ＋", group: "完成", run: () => eng()?.setDepth((st.extrudeOp === "cut" ? st.depth : st.dir * st.depth) + 5) },
        { id: "back-sketch", label: "返回草图", group: "完成", run: () => eng()?.backToSketch() },
        {
          id: "confirm-solid",
          label: st.mode === "baseFlange" ? "生成基体法兰" : "生成实体",
          group: "完成",
          run: () => (st.mode === "baseFlange" ? eng()?.confirmBaseFlange() : eng()?.confirmExtrude()),
        },
      );
      if (st.primKind === "tube" && st.mode === "extrude") {
        actions.push(
          { id: "tube-wall-dec", label: `壁厚 −（${Math.round(st.tubeWall * 10) / 10}）`, group: "参数", run: () => eng()?.setTubeWall(st.tubeWall - 1) },
          { id: "tube-wall-inc", label: "壁厚 ＋", group: "参数", run: () => eng()?.setTubeWall(st.tubeWall + 1) },
        );
      }
      actions.push(...sketchTransformMenuActions(eng));
      setFeudal3dGamepadMenuStatus(st.mode === "baseFlange" ? "基体法兰" : "拉伸");
    } else if (st.mode === "edgeFlange") {
      actions.push(
        { id: "flange-len-dec", label: `长度 −（${Math.round(st.flangeLength * 10) / 10}）`, group: "完成", run: () => eng()?.setFlangeLength(st.flangeLength - 1) },
        { id: "flange-len-inc", label: "长度 ＋", group: "完成", run: () => eng()?.setFlangeLength(st.flangeLength + 1) },
        { id: "flange-ang-dec", label: `折弯 −（${Math.round(st.bendAngle)}°）`, group: "完成", run: () => eng()?.setBendAngle(st.bendAngle - 5) },
        { id: "flange-ang-inc", label: "折弯 ＋", group: "完成", run: () => eng()?.setBendAngle(st.bendAngle + 5) },
        { id: "flange-r-dec", label: `内半径 −（${Math.round(st.innerRadius * 10) / 10}）`, group: "完成", run: () => eng()?.setInnerRadius(st.innerRadius - 0.5) },
        { id: "flange-r-inc", label: "内半径 ＋", group: "完成", run: () => eng()?.setInnerRadius(st.innerRadius + 0.5) },
        { id: "flange-rev", label: st.flangeReverse ? "· 反向" : "反向", group: "完成", run: () => eng()?.setFlangeReverse(!st.flangeReverse) },
        { id: "flange-cancel", label: "取消法兰", group: "完成", run: () => eng()?.exitEdgeFlange() },
        { id: "flange-ok", label: "确认法兰", group: "完成", disabled: !st.edgeFilletPicked, run: () => eng()?.confirmEdgeFlange() },
      );
      setFeudal3dGamepadMenuStatus(st.edgeFilletPicked ? "已选边线" : "边线法兰");
    } else if (st.mode === "edgeFillet") {
      actions.push(
        { id: "fillet-dec", label: `半径 −（${Math.round(st.filletRadius * 10) / 10}）`, group: "完成", run: () => eng()?.setFilletRadius(st.filletRadius - 1) },
        { id: "fillet-inc", label: "半径 ＋", group: "完成", run: () => eng()?.setFilletRadius(st.filletRadius + 1) },
        { id: "fillet-cancel", label: "取消倒圆角", group: "完成", run: () => eng()?.exitEdgeFillet() },
        { id: "fillet-ok", label: "确认倒圆角", group: "完成", disabled: !st.edgeFilletPicked, run: () => eng()?.confirmEdgeFillet() },
      );
      setFeudal3dGamepadMenuStatus(st.edgeFilletPicked ? "已选边线" : "倒圆角");
    } else if (st.mode === "measure") {
      actions.push({ id: "measure-done", label: "完成测量", group: "完成", run: () => eng()?.exitMeasure() });
      setFeudal3dGamepadMenuStatus(st.measureCount === 0 ? "测量：点第一个面" : st.measureCount === 1 ? "测量：再点一个面" : "测量");
    } else {
      setFeudal3dGamepadMenuStatus("");
    }
    actions.push(
      { id: "ws-sheet", label: sheetMode ? "· 钣金" : "切换到钣金", group: "创建", run: () => {
        if (sheetMode) return;
        if (st.solidCount > 0 && !window.confirm("进入钣金会清空当前实体模型，继续？")) return;
        eng()?.setWorkspace("sheet");
      } },
      { id: "ws-solid", label: sheetMode ? "切换到实体" : "· 实体", group: "创建", run: () => {
        if (!sheetMode) return;
        if (st.hasSheetBase && !window.confirm("返回实体会清空当前钣金件，继续？")) return;
        eng()?.setWorkspace("solid");
      } },
      { id: "hint", label: hintOpen ? "收起说明" : "操作说明", group: "文件", run: () => setHintOpen((v) => !v) },
      { id: "more-sketch-to-3d", label: sketchTo3dOpen ? "关闭手绘转 3D" : "手绘转 3D", group: "文件", run: () => { setTopMoreOpen(false); setSketchTo3dOpen((open) => { if (!open) { setPracticeOpen(false); setRefPanelOpen(false); } return !open; }); } },
      { id: "more-devin-chat", label: devinChatOpen ? "关闭 AI 对话 Devin" : "AI 对话 Devin", group: "文件", run: () => { setTopMoreOpen(false); setDevinChatOpen((v) => !v); } },
    );
    if (st.mode === "select" || st.mode === "sketch") {
      actions.push(
        { id: "begin-sketch", label: "新建草图", group: "创建", run: () => eng()?.beginCreateSketch() },
        { id: "begin-measure", label: "测量", group: "创建", run: () => eng()?.enterMeasure() },
      );
      if (sheetMode) {
        actions.push(
          { id: "edge-flange", label: "钣金法兰", group: "创建", disabled: !st.hasSheetBase || st.sheetFlat, run: () => eng()?.enterEdgeFlange() },
          { id: "sheet-pattern", label: "线性阵列", group: "创建", disabled: !st.hasSheetBase, run: () => eng()?.beginCreatePattern() },
        );
      } else {
        actions.push({ id: "fillet", label: "倒圆角", group: "创建", disabled: !st.hasSelection, run: () => eng()?.enterEdgeFillet() });
      }
    }
    if (st.mode === "select") {
      if (sheetMode) {
        actions.push(
          { id: "thick-dec", label: `板厚 −（${st.thickness}）`, group: "创建", run: () => eng()?.setSheetThickness(st.thickness - 0.5) },
          { id: "thick-inc", label: "板厚 ＋", group: "创建", run: () => eng()?.setSheetThickness(st.thickness + 0.5) },
          { id: "sheet-flat", label: st.sheetFlat ? "取消展开" : "展开", group: "创建", run: () => eng()?.setSheetFlat(!st.sheetFlat) },
        );
      } else {
        actions.push({ id: "gen-sw", label: swBusy ? "生成中…" : "生成 SW", group: "文件", disabled: swBusy, run: () => { void generateInSolidWorks(); } });
      }
      actions.push(
        { id: "undo", label: "撤销", group: "编辑", run: () => eng()?.undo() },
        { id: "redo", label: "重做", group: "编辑", run: () => eng()?.redo() },
        { id: "reset", label: sheetMode ? "清空钣金" : "重置模型", group: "编辑", run: () => eng()?.resetAll() },
      );
      if (st.selectedPlaneName || st.hasSelection) {
        actions.push({ id: "clear-sel", label: "取消选择", group: "编辑", run: () => eng()?.clearSelection() });
      }
      if (st.hasSelection) {
        actions.push({ id: "sketch-on-face", label: "草图", group: "创建", run: () => eng()?.enterSketch() });
      }
      if (st.pendingSketch) {
        actions.push({ id: "pending-clear", label: "清除保留草图", group: "编辑", run: () => eng()?.clearPendingSketch() });
      }
      if (st.selectedBodyCount > 0) {
        actions.push({ id: "del-face-feat", label: st.selectedBodyCount > 1 ? `删除所选（${st.selectedBodyCount}）` : nativePart ? "删除实体" : "删除特征", group: "特征", run: () => deleteSelection() });
      }
      actions.push(
        { id: "tree", label: treeOpen ? "收起特征树" : "展开特征树", group: "特征", run: () => setTreeOpen((open) => !open) },
        { id: "tree-tab", label: treeTab === "code" ? "特征树·树形" : "特征树·代码", group: "特征", run: () => setTreeTab((tab) => (tab === "code" ? "tree" : "code")) },
        { id: "tree-copy", label: "复制特征代码", group: "特征", disabled: treeTab !== "code", run: () => { void copyFeatureCode(); } },
      );
      for (const feature of st.features) {
        actions.push({
          id: `feat-${feature.id}`,
          label: st.selectedFeatureIds.includes(feature.id) || st.selectedFeatureId === feature.id ? `· ${feature.name}` : feature.name,
          group: "特征",
          run: () => eng()?.selectFeature(feature.id),
        });
      }
      for (const sk of st.sketchNodes) {
        actions.push({
          id: `sketch-${sk.id}`,
          label: st.activeSketchId === sk.id ? `· ${sk.name}` : sk.name,
          group: "特征",
          run: () => eng()?.openSketchNode(sk.id),
        });
      }
      if (selFeat) {
        actions.push(
          { id: "feat-fit", label: "特征居中", group: "特征", run: () => eng()?.fitFeature(selFeat.id) },
          { id: "feat-close", label: "关闭特征编辑", group: "特征", run: () => eng()?.clearFeatureSelection() },
          { id: "feat-del", label: `删除 ${selFeat.name}`, group: "特征", run: () => eng()?.deleteFeature(selFeat.id) },
        );
        if (selFeat.type === "extrude" || selFeat.type === "cutExtrude") {
          actions.push({
            id: "feat-convert",
            label: selFeat.type === "extrude" ? "转为切除" : "转为拉伸",
            group: "特征",
            run: () => { void eng()?.convertExtrudeCut(selFeat.id); },
          });
        }
        const pattern = selFeat.sheetFeature?.pattern;
        if (selFeat.type === "linearPattern" && pattern) {
          const dirs = [[[-1, 0], "X-"], [[1, 0], "X+"], [[0, -1], "Y-"], [[0, 1], "Y+"]] as const;
          for (const [dir, label] of dirs) {
            actions.push({
              id: `pat-${label}`,
              label: pattern.direction[0] === dir[0] && pattern.direction[1] === dir[1] ? `· 阵列${label}` : `阵列${label}`,
              group: "特征",
              run: () => eng()?.updateSheetFeature(selFeat.id, { direction: [...dir] }),
            });
          }
          actions.push(
            { id: "pat-count-dec", label: `阵列数量 −（${pattern.count}）`, group: "特征", run: () => eng()?.updateSheetFeature(selFeat.id, { count: pattern.count - 1 }) },
            { id: "pat-count-inc", label: "阵列数量 ＋", group: "特征", run: () => eng()?.updateSheetFeature(selFeat.id, { count: pattern.count + 1 }) },
            { id: "pat-gap-dec", label: `阵列间距 −（${pattern.spacing}）`, group: "特征", run: () => eng()?.updateSheetFeature(selFeat.id, { spacing: Math.max(0.1, pattern.spacing - 1) }) },
            { id: "pat-gap-inc", label: "阵列间距 ＋", group: "特征", run: () => eng()?.updateSheetFeature(selFeat.id, { spacing: pattern.spacing + 1 }) },
            { id: "pat-pick", label: "点选阵列对象", group: "特征", run: () => eng()?.beginPatternSeedPick(selFeat.id) },
          );
          for (const candidate of st.features) {
            if ((candidate.type !== "edgeFlange" && candidate.type !== "cut") || candidate.sheetFeature?.suppressed) continue;
            actions.push({
              id: `pat-seed-${candidate.id}`,
              label: `阵列对象 ${candidate.name}`,
              group: "特征",
              run: () => eng()?.updateSheetFeature(selFeat.id, { seedFeatureId: candidate.id }),
            });
          }
        }
        if (selFeat.type === "fillet" && selFeat.sheetFeature && !selFeat.sheetFeature.suppressed) {
          const radius = selFeat.sheetFeature.radius ?? 1;
          actions.push(
            { id: "sheet-fillet-dec", label: `圆角 −（${radius}）`, group: "特征", run: () => eng()?.updateSheetFeature(selFeat.id, { radius: radius - 0.1 }) },
            { id: "sheet-fillet-inc", label: "圆角 ＋", group: "特征", run: () => eng()?.updateSheetFeature(selFeat.id, { radius: radius + 0.1 }) },
          );
        }
        if (selFeat.type === "cut" && selFeat.sheetFeature?.diameter != null) {
          const diameter = selFeat.sheetFeature.diameter;
          actions.push(
            { id: "hole-dec", label: `孔径 −（${diameter}）`, group: "特征", run: () => eng()?.updateSheetFeature(selFeat.id, { diameter: diameter - 0.1 }) },
            { id: "hole-inc", label: "孔径 ＋", group: "特征", run: () => eng()?.updateSheetFeature(selFeat.id, { diameter: diameter + 0.1 }) },
          );
        }
        if (selFeat.type === "edgeFlange" && selFeat.sheetFlange) {
          const flange = selFeat.sheetFlange;
          actions.push(
            { id: "edit-len-dec", label: `法兰长度 −（${flange.length}）`, group: "特征", run: () => eng()?.updateEdgeFlange(selFeat.id, { length: flange.length - 1 }) },
            { id: "edit-len-inc", label: "法兰长度 ＋", group: "特征", run: () => eng()?.updateEdgeFlange(selFeat.id, { length: flange.length + 1 }) },
            { id: "edit-ang-dec", label: `法兰折弯 −（${flange.angleDeg}°）`, group: "特征", run: () => eng()?.updateEdgeFlange(selFeat.id, { angleDeg: flange.angleDeg - 5 }) },
            { id: "edit-ang-inc", label: "法兰折弯 ＋", group: "特征", run: () => eng()?.updateEdgeFlange(selFeat.id, { angleDeg: flange.angleDeg + 5 }) },
            { id: "edit-r-dec", label: `法兰内半径 −（${flange.radius}）`, group: "特征", run: () => eng()?.updateEdgeFlange(selFeat.id, { radius: flange.radius - 0.5 }) },
            { id: "edit-r-inc", label: "法兰内半径 ＋", group: "特征", run: () => eng()?.updateEdgeFlange(selFeat.id, { radius: flange.radius + 0.5 }) },
            { id: "edit-rev", label: flange.reverse ? "· 法兰反向" : "法兰反向", group: "特征", run: () => eng()?.updateEdgeFlange(selFeat.id, { reverse: !flange.reverse }) },
          );
        }
      }
    }
    actions.push(...sketchPatternMenuActions(st, eng));
    if (st.sketchPattern) {
      setFeudal3dGamepadMenuStatus(st.sketchPattern.kind === "linear" ? "草图阵列" : "草图圆周阵列");
    }
    actions.push(
      { id: "fit", label: "适应窗口", group: "视图", run: () => eng()?.fitView() },
      { id: "views", label: "视图定向", group: "视图", run: () => window.dispatchEvent(new Event(FEUDAL3D_OPEN_VIEWS)) },
      { id: "proj", label: st.ortho ? "切换到透视" : "切换到正交", group: "视图", run: () => eng()?.setOrtho(!st.ortho) },
      { id: "studio", label: st.studio ? "关闭影棚渲染" : "影棚渲染", group: "视图", run: () => eng()?.setStudio(!st.studio) },
      { id: "move", label: st.moveMode ? "退出移动" : "移动模式", group: "视图", run: () => eng()?.setMoveMode(!st.moveMode) },
      {
        id: "ghost",
        label: st.selectedGhost ? "取消透明" : "透明所选",
        group: "视图",
        disabled: !st.hasSelection && st.selectedFeatureId == null,
        run: () => eng()?.toggleSelectedGhost(),
      },
      { id: "ghost-clear", label: "恢复全部实体", group: "视图", disabled: st.ghostCount === 0, run: () => eng()?.clearGhost() },
      { id: "show-hidden", label: "显示全部隐藏实体", group: "视图", disabled: st.hiddenCount === 0, run: () => eng()?.showHiddenBodies() },
      { id: "ref-import", label: "导入到模型空间", group: "文件", run: () => window.dispatchEvent(new Event("feudal3d-reference-import")) },
      { id: "scene-color", label: st.sceneModelColors ? "隐藏模型颜色" : "显示模型颜色", group: "视图", disabled: !st.sceneModel, run: () => eng()?.setSceneModelColors(!st.sceneModelColors) },
      { id: "scene-clear", label: "移出导入模型", group: "文件", disabled: !st.sceneModel, run: () => eng()?.clearSceneModel() },
      { id: "export-3mf", label: "导出 3MF", group: "文件", disabled: st.solidCount === 0, run: () => eng()?.download3mf() },
      { id: "export-stl", label: "导出 STL", group: "文件", disabled: st.solidCount === 0, run: () => eng()?.downloadStl() },
      { id: "more-sw", label: "复刻当前 SW", group: "文件", run: () => { setTopMoreOpen(false); setCaptureAssembly(true); setAssemblyOpen(true); } },
      { id: "more-asm", label: "装配", group: "文件", run: () => { setTopMoreOpen(false); setCaptureAssembly(false); setAssemblyOpen(true); } },
      { id: "more-buy", label: "外购清单", group: "文件", run: () => { setTopMoreOpen(false); setCaptureAssembly(false); setPurchasedOnAssembly(true); if (nativePart) nativeActions.current?.persist(true); else setAssemblyOpen(true); } },
      { id: "more-recent", label: "最近项目", group: "文件", run: () => { setTopMoreOpen(false); setCaptureAssembly(false); setRecentOnAssembly(true); setAssemblyOpen(true); } },
      { id: "more-new-window", label: "新窗口", group: "窗口", run: () => { setTopMoreOpen(false); if (!openAnotherFeudal3dWindow()) setClipNote("浏览器拦住了新窗口"); } },
      ...sharedWindowOverflowItems({
        windows: otherWindowsRef.current,
        selfInstance,
        includeNewWindow: false,
        sameDoc: (row) => {
          const own = getFeudal3dProjectFilePath();
          return !!own && row.path !== "feudal3d:last" && projectPathKey(row.path) === projectPathKey(own);
        },
        openWindow: (row) => { setTopMoreOpen(false); openListedWindowRef.current(row); },
      }).map((item) => ({
        id: `more-${item.id}`,
        label: item.label,
        group: "窗口" as const,
        disabled: item.disabled,
        run: item.run,
      })),
      { id: "more-copy", label: "复制模型", group: "文件", run: () => { void copyModel(); } },
      { id: "more-paste", label: "粘贴模型", group: "文件", run: () => { void pasteModel(); } },
      { id: "more-step", label: showStep ? "关闭 STEP 预览" : "STEP 预览", group: "文件", run: () => { setTopMoreOpen(false); setShowStep((open) => !open); } },
      { id: "more-draw", label: showDrawing ? "关闭工程图" : "工程图", group: "文件", run: () => { setTopMoreOpen(false); setShowDrawing((open) => !open); } },
      { id: "more-shot", label: "框选截图", group: "文件", run: () => { setTopMoreOpen(false); setShotActive(true); } },
      { id: "more-practice", label: practiceOpen ? "关闭每日练习" : "每日练习", group: "文件", run: () => { setTopMoreOpen(false); setPracticeOpen((open) => { if (!open) { setRefPanelOpen(false); setSketchTo3dOpen(false); } return !open; }); } },
      { id: "more-log", label: showLog ? "关闭日志" : "日志", group: "文件", run: () => { setTopMoreOpen(false); setShowLog((open) => !open); } },
      { id: "more-ref-close", label: "关闭参考面板", group: "文件", disabled: !refPanelOpen, run: () => setRefPanelOpen(false) },
    );
    if (st.partName) {
      actions.push({ id: "copy-name", label: nameCopied ? "已复制零件名" : "复制零件名", group: "文件", run: () => { void copyPartName(); } });
    }
    for (const site of MODEL_REF_SITES) {
      actions.push({
        id: `ref-${site.id}`,
        label: refPanelOpen && refSiteId === site.id ? `· ${site.label}` : site.label,
        group: "文件",
        run: () => {
          setRefSiteId(site.id);
          try { window.localStorage.setItem("feudal3d.modelRef.siteId", site.id); } catch { /* ignore */ }
          setPracticeOpen(false);
          setRefPanelOpen(true);
          setTopMoreOpen(false);
          if (site.embed === "external") openRefSitePopup(site.url, `feudal3d-ref-${site.id}`);
        },
      });
    }
    return registerFeudal3dGamepadMenu("part", actions);
  }, [
    assemblyOpen,
    nativePart,
    sheetMode,
    st.mode,
    st.sketchIntent,
    st.tool,
    st.ortho,
    st.studio,
    st.moveMode,
    st.hasSelection,
    st.selectedFaceCount,
    st.selectedBodyCount,
    st.selectedFeatureIds,
    st.selectedFeatureId,
    st.selectedGhost,
    st.ghostCount,
    st.hiddenCount,
    st.sketchPattern,
    st.solidCount,
    st.sketchPoints,
    st.sketchSelCount,
    st.sketchLineSelCount,
    st.moveSnapHasBase,
    st.moveSnapActive,
    st.moveSnapLabel,
    st.sketchLocked,
    st.pendingSketch,
    st.tubeWall,
    st.sprocketTeeth,
    st.depth,
    st.dir,
    st.primKind,
    st.flangeLength,
    st.bendAngle,
    st.innerRadius,
    st.flangeReverse,
    st.edgeFilletPicked,
    st.filletRadius,
    st.measureCount,
    st.thickness,
    st.sheetFlat,
    st.hasSheetBase,
    st.selectedPlaneName,
    st.features,
    st.sketchNodes,
    st.activeSketchId,
    st.featureVersion,
    treeOpen,
    treeTab,
    hintOpen,
    swBusy,
    showStep,
    showDrawing,
    showLog,
    sketchTo3dOpen,
    devinChatOpen,
    practiceOpen,
    refPanelOpen,
    refSiteId,
    nameCopied,
    selFeat,
    listedWindows,
  ]);

  const copyModel = async () => {
    setTopMoreOpen(false);
    const engine = engineRef.current;
    let project: Feudal3dClipboardProject | null = null;
    let thumb = "";
    if (assemblyOpen && liveProjectRef.current) {
      project = projectForClipboard(liveProjectRef.current as unknown as Feudal3dClipboardProject);
    } else if (nativePart?.nativeBodies?.length) {
      project = buildFeudal3dClipboardProject({
        name: nativePart.name,
        nativeBodies: nativePart.nativeBodies,
        features: nativePart.features,
      });
      thumb = engine?.clipboardThumbnail() ?? "";
    } else if (engine) {
      project = buildFeudal3dClipboardProject(engine.clipboardModel());
      thumb = engine.clipboardThumbnail();
    }
    if (!project || (!project.components.length && !Object.keys(project.parts).length)) {
      setClipNote("没有可复制的模型");
      return;
    }
    if (thumb) thumb = await shrinkImageDataUrl(thumb);
    if (!thumb) thumb = thumbnailFromProject(project);
    const text = encodeFeudal3dClipboard(project, thumb);
    const how = await copyFeudal3dModelText(text, `${feudal3dClipboardFileStem(project.name)}.f3d.json`);
    const note = how === "clipboard"
      ? `已复制模型「${project.name}」，可在另一台 Feudal3D 粘贴`
      : how === "download"
        ? `剪贴板不可用，已下载「${project.name}」模型文件`
        : "复制模型失败";
    setClipNote(note);
    appendFeudal3dLog(how === "failed" ? "error" : "ok", note);
  };

  const pasteModel = async () => {
    setTopMoreOpen(false);
    const text = await readFeudal3dClipboardText();
    const parsed = text ? parseFeudal3dClipboard(text) : null;
    if (!parsed) {
      setClipNote("剪贴板里不是 Feudal3D 模型");
      appendFeudal3dLog("error", "粘贴模型失败", "剪贴板不是 feudal3dClipboard v1");
      return;
    }
    const thumb = parsed.thumb || thumbnailFromProject(parsed.project);
    try {
      const saved = await savePastedFeudal3dProject(parsed.project, parsed.project.name || "未命名零件", thumb);
      setClipNote(saved.message);
      appendFeudal3dLog("ok", saved.message);
      setNativePart(null);
      setPendingPart(null);
      setCaptureAssembly(false);
      setRecentOnAssembly(false);
      setAssemblyIncoming(parsed.project);
      setAssemblyOpen(true);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      setClipNote(`粘贴失败：${message}`);
      appendFeudal3dLog("error", "粘贴模型失败", message);
    }
  };

  /** 懒石模型库提取完成：拉 GLB 打成 importedBody 项目直接开装配；存盘放后面，存不上项目也照样开 */
  const openLazyProject = async (name: string, url: string) => {
    try {
      setClipNote(`下载 ${name} 中…（大模型要点时间）`);
      const res = await fetch(url);
      if (!res.ok) throw new Error(`下载失败 HTTP ${res.status}`);
      const buf = await res.arrayBuffer();
      setClipNote("正在打包成项目…");
      const stem = name.replace(/\.glb$/i, "").trim() || "参考模型";
      const project = await projectFromModelFile(new File([buf], name, { type: "model/gltf-binary" }), stem);
      setNativePart(null);
      setPendingPart(null);
      setCaptureAssembly(false);
      setRecentOnAssembly(false);
      setAssemblyIncoming(project);
      setAssemblyOpen(true);
      try {
        const saved = await savePastedFeudal3dProject(project, stem, "");
        setClipNote(saved.message);
        appendFeudal3dLog("ok", saved.message);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        setClipNote(`项目已打开但保存失败：${message}`);
        appendFeudal3dLog("error", "整机参考项目保存失败", message);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      setClipNote(`打开整机参考模型失败：${message}`);
      appendFeudal3dLog("error", "整机参考模型开新项目失败", message);
    }
  };

  /** 删除 Ctrl 加选的面所属实体，以及特征树上加选的特征 */
  const deleteSelection = () => {
    const engine = eng();
    if (!engine) return;
    if (nativePart) {
      const indexes = engine.selectedNativeBodies();
      if (!indexes.length) return;
      nativeActions.current?.deleteBodies(indexes);
      return;
    }
    const ids = engine.deleteTargetFeatureIds();
    if (!ids.length) return;
    const names = ids.map((id) => st.features.find((feature) => feature.id === id)?.name ?? `#${id}`);
    const shown = names.slice(0, 6).join("、");
    const more = names.length > 6 ? ` 等 ${names.length} 个` : "";
    const hosts = st.features.filter((feature) => feature.type === "box" || feature.type === "extrude" || feature.type === "baseFlange");
    const removesAll = hosts.length > 0 && hosts.every((feature) => ids.includes(feature.id));
    const msg = names.length > 1
      ? `删除选中的 ${names.length} 个：${shown}${more}？${removesAll ? "模型将没有任何实体。" : "相关圆角会一并删除。"}`
      : removesAll
        ? `删除 ${names[0]}？模型将没有任何实体，之后可在上视基准面上重新画草图，或用「重置模型」恢复基座。`
        : `删除 ${names[0]}？其上的圆角特征将一并删除。`;
    if (!window.confirm(msg)) return;
    for (const id of ids) engine.deleteFeature(id);
  };

  return (
    <div style={pageRowStyle} id="feudal3d-page-row">
    <div className="feudal3d-page" style={pageStyle}>
      {deepLinkError ? (
        <div
          role="alert"
          style={{
            position: "fixed",
            top: 46,
            left: "50%",
            transform: "translateX(-50%)",
            zIndex: 600,
            maxWidth: "min(680px, calc(100vw - 32px))",
            padding: "10px 14px",
            borderRadius: 8,
            border: "1px solid #d97706",
            background: "#fffbeb",
            color: "#92400e",
            font: "600 13px/1.5 system-ui, sans-serif",
            whiteSpace: "pre-wrap",
            wordBreak: "break-all",
            boxShadow: "0 4px 16px rgba(0,0,0,0.18)",
          }}
        >
          <div style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
            <div style={{ flex: 1 }}>链接项目打不开\n{deepLinkError}</div>
            <button
              type="button"
              title="关闭提示"
              onClick={() => setDeepLinkError("")}
              style={{ border: "none", background: "transparent", color: "#92400e", cursor: "pointer", fontSize: 16, lineHeight: 1, padding: 0 }}
            >
              ×
            </button>
          </div>
        </div>
      ) : null}
      {embeddedInEndfield ? (
        <button
          type="button"
          style={{
            position: "fixed",
            top: 10,
            left: 12,
            zIndex: 400,
            padding: "6px 14px",
            borderRadius: 8,
            border: "1px solid #2a7a5c",
            background: "#fff",
            color: "#2a7a5c",
            font: "600 0.85rem system-ui, sans-serif",
            cursor: "pointer",
            boxShadow: "0 1px 4px rgba(0,0,0,0.15)",
          }}
          onClick={() => window.parent?.postMessage({ type: "endfield-close-feudal3d" }, window.location.origin)}
        >
          ← 返回小镇
        </button>
      ) : null}
      {standaloneMesh ? (
        <Feudal3dStandaloneView
          handoff={standaloneMesh}
          onClose={() => {
            clearFeudal3dMeshHandoff();
            setStandaloneMesh(null);
          }}
        />
      ) : null}
      {openBooted && assemblyOpen && (
        <Feudal3dAssembly
          captureOnOpen={captureAssembly}
          incomingSnapshot={assemblyIncoming}
          onIncomingConsumed={() => setAssemblyIncoming(null)}
          initialRecentOpen={recentOnAssembly}
          initialPurchasedOpen={purchasedOnAssembly}
          focusPartId={openFocusPartId}
          otherWindows={listedWindows}
          selfInstance={selfInstance}
          sketchTo3dOpen={sketchTo3dOpen}
          onToggleSketchTo3d={() => {
            setSketchTo3dOpen((v) => {
              const next = !v;
              if (next) { setPracticeOpen(false); setRefPanelOpen(false); }
              return next;
            });
          }}
          devinChatOpen={devinChatOpen}
          onToggleDevinChat={() => setDevinChatOpen((v) => !v)}
          onOpenRecorded={(session: Feudal3dOpenSession) => {
            appliedOpenSigRef.current = openSessionProjectSig(session);
            holdDiskReloadRef.current = false;
            setOpenFocusPartId(session.activePartId || "");
          }}
          onLiveSnapshot={(snap) => { liveProjectRef.current = snap; }}
          onCopyModel={() => { void copyModel(); }}
          onPasteModel={() => { void pasteModel(); }}
          onClose={() => { setRecentOnAssembly(false); setPurchasedOnAssembly(false); setAssemblyOpen(false); }}
          onOpenPart={(part) => {
            const perfId = beginOpenPerf("part", part.name);
            setAssemblyOpen(false);
            const handoffName = feudal3dPartNameOf(part.name);
            if (part.sheet && engineRef.current) {
              // 钣金件：直接进钣金工作区，按采集的定义装载（基体法兰 + 边线法兰树）
              engineRef.current.applyDocument({
                ...FEUDAL3D_DEMO_DOCUMENT,
                savedAt: Date.now(),
                workspace: "sheet",
                partName: handoffName,
                thickness: part.sheet.thickness,
                kFactor: part.sheet.kFactor,
                dir: part.sheet.dir,
                sheet: part.sheet,
              }, `已载入钣金零件：${part.name}`);
              markOpenPerf(perfId, "载入钣金定义");
              requestAnimationFrame(() => requestAnimationFrame(() => {
                markOpenPerf(perfId, "首帧绘制");
                finishOpenPerf(perfId);
              }));
              return;
            }
            engineRef.current?.setWorkspace("solid");
            engineRef.current?.setPartName(handoffName);
            if(part.nativeBodies)setNativePart(part);else setPendingPart(part);
          }}
        />
      )}
      <div
        ref={hostRef}
        style={hostStyle}
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => {
          event.preventDefault();
          void filesFromDataTransfer(event.dataTransfer)
            .then((files) => engineRef.current?.importModelFiles(files))
            .catch((err) => console.warn("[Feudal3D 导入]", err));
        }}
      />
      <input
        ref={sceneFileRef}
        type="file"
        accept={REFERENCE_MODEL_ACCEPT}
        multiple
        style={{ display: "none" }}
        onChange={(event: ChangeEvent<HTMLInputElement>) => {
          const files = [...(event.target.files ?? [])];
          event.target.value = "";
          void engineRef.current?.importModelFiles(files);
        }}
      />
      {!assemblyOpen && (
        <Feudal3dViewOrientation
          suspended={showDrawing || showLog || showStep || shotActive || practiceOpen || sketchTo3dOpen}
          onPick={id => engineRef.current?.alignView(id) ?? false}
        />
      )}
      {!assemblyOpen && <Feudal3dGamepadMenuOverlay />}
      {!assemblyOpen && <Feudal3dGamepadRadialOverlay />}

      {nativePart&&engineRef.current&&<Feudal3dNativePartEditor mode={st.mode} tool={st.tool} sprocketTeeth={st.sprocketTeeth} moveMode={st.moveMode} hasSelection={st.hasSelection||st.selectedFeatureId!=null} selectedGhost={st.selectedGhost} ghostCount={st.ghostCount} solidSizes={st.solidSizes} part={nativePart} partSync={partSync} engine={engineRef.current} actionsRef={nativeActions} onSnap={onNativeSnap} onClose={()=>{setNativePart(null);setCaptureAssembly(false);setAssemblyOpen(true);}}/>}
      {/* 左上：状态提示 + 特征树。零件编辑和普通建模共用这一页 */}
      <div style={hintChipStyle}>
        <div style={{ ...cardStyle, width: "max-content", maxWidth: "min(420px, calc(100vw - 24px))", overflow: "visible", padding: "6px 8px" }}>
          {hintOpen ? <div style={{ marginTop: 4, marginBottom: 6, color: "#4b5563" }}>{modeHint(st)}</div> : null}
          <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
            <div ref={topMoreRef} style={{ position: "relative", display: "inline-flex", flexShrink: 0, overflow: "visible" }}>
              <button
                type="button"
                style={topMoreOpen ? miniPrimaryBtnStyle : miniBtnStyle}
                title="更多：说明 / 手绘转3D / AI改模型 / 测量 / 编辑 / 创建 / 导出 / 特征树 / 复刻SW / 装配 / 最近项目 / 工程图 / 日志"
                aria-haspopup="menu"
                aria-expanded={topMoreOpen}
                onClick={() => setTopMoreOpen((v) => !v)}
              >
                更多{topMoreOpen ? "▴" : "▾"}
              </button>
              {nativePart?.name || st.partName ? (
                <span style={{ fontSize: 12, fontWeight: 600, color: "#4b5563", maxWidth: 220, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={nativePart?.name || st.partName}>
                  {nativePart?.name || st.partName}
                </span>
              ) : null}
              {st.sceneModel ? (
                <button
                  type="button"
                  style={st.sceneModelColors ? miniPrimaryBtnStyle : miniBtnStyle}
                  title={st.sceneModelColors ? "关掉导入模型的贴图和材质色，只留浅灰形体" : "显示导入模型的贴图和材质色"}
                  onClick={() => eng()?.setSceneModelColors(!st.sceneModelColors)}
                >
                  显示颜色
                </button>
              ) : null}
              {st.mode === "sketch" && st.sketchIntent === "edit" ? (
                <button
                  type="button"
                  style={primaryBtnStyle}
                  title="把当前草图写回这个拉伸或切除"
                  onClick={() => eng()?.confirmSketchEdit()}
                >
                  确认修改
                </button>
              ) : null}
              {st.mode === "sketch" ? (
                <button
                  type="button"
                  style={miniBtnStyle}
                  title="退出草图。正在修改已有特征时，退出会把草图写回模型"
                  onClick={() => eng()?.cancelSketch()}
                >
                  退出草图
                </button>
              ) : null}
              {topMoreOpen && topMorePos ? (
                <div role="menu" style={{ ...topMoreMenuStyle, top: topMorePos.top, left: topMorePos.left, maxHeight: `calc(100dvh - ${topMorePos.top + 8}px)`, overflowY: "auto" }}>
                  {[nativePart?.name || st.partName || null, st.mode === "select" && st.hasSelection && st.selectedFeatureName ? `选中：${st.selectedFeatureName}` : null, nativeSnap?.message, st.message, clipNote].filter(Boolean).length ? (
                    <div style={{ fontSize: 12, color: "#b45309", fontWeight: 600, whiteSpace: "pre-wrap", padding: "0 2px 4px" }}>{[nativePart?.name || st.partName || null, st.mode === "select" && st.hasSelection && st.selectedFeatureName ? `选中：${st.selectedFeatureName}` : null, nativeSnap?.message, st.message, clipNote].filter(Boolean).join("\n")}</div>
                  ) : null}
                  <div style={menuSectionStyle}>建模</div>
                  {st.mode === "select" || st.mode === "sketch" ? (
                    <button type="button" role="menuitem" style={topMoreItemPrimaryStyle} title="在所选面或上视基准面上新建草图" onClick={() => { setTopMoreOpen(false); eng()?.beginCreateSketch(); }}>草图</button>
                  ) : null}
                  {st.mode === "select" && !sheetMode && !nativePart ? (
                    <button type="button" role="menuitem" style={topMoreItemPrimaryStyle} title="在 SolidWorks 里新建零件，按特征树生成相同模型并保存；结果记入日志" disabled={swBusy} onClick={() => { setTopMoreOpen(false); void generateInSolidWorks(); }}>{swBusy ? "生成中…" : "生成SW"}</button>
                  ) : null}
                  {nativePart ? null : <><div style={menuSectionStyle}>工作区</div>
                  <div role="group" aria-label="工作区切换" style={{ display: "flex", gap: 4, padding: "0 0 2px" }}>
                    <button type="button" role="menuitem" style={sheetMode ? topMoreItemPrimaryStyle : topMoreItemStyle} title="钣金：基体法兰 + 边线折弯" onClick={() => {
                      if (sheetMode) return;
                      if (st.solidCount > 0 && !window.confirm("进入钣金会清空当前实体模型，继续？")) return;
                      setTopMoreOpen(false);
                      eng()?.setWorkspace("sheet");
                    }}>{sheetMode ? "钣金 ✓" : "钣金"}</button>
                    <button type="button" role="menuitem" style={!sheetMode ? topMoreItemPrimaryStyle : topMoreItemStyle} title="实体拉伸建模" onClick={() => {
                      if (!sheetMode) return;
                      if (st.hasSheetBase && !window.confirm("返回实体会清空当前钣金件，继续？")) return;
                      setTopMoreOpen(false);
                      eng()?.setWorkspace("solid");
                    }}>{!sheetMode ? "实体 ✓" : "实体"}</button>
                  </div>
                  {sheetMode ? (
                    <div role="group" aria-label="钣金参数" style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap", padding: "2px 0" }}>
                      <span style={editLabelStyle}>板厚</span>
                      <input type="number" style={{ ...depthInputStyle, width: 56 }} value={st.thickness} min={0.5} step={0.5} onChange={(e) => eng()?.setSheetThickness(Number(e.target.value))} />
                      <span style={editLabelStyle} title="展开按 Type4 外尺寸减扣除；K 仅用于非 90°。内 R≤5 用 0.35，超过 5mm 用 0.5">K {sheetKFactor(st.innerRadius)}</span>
                      <button type="button" style={segBtnStyle(st.sheetFlat)} title="按 K 因子把折弯展开到草图面" onClick={() => eng()?.setSheetFlat(!st.sheetFlat)}>展开</button>
                    </div>
                  ) : null}
                  {st.mode === "select" && !sheetMode ? (
                    <div role="group" aria-label="SolidWorks 保存路径" style={{ display: "flex", padding: "2px 0" }}>
                      <input
                        type="text"
                        style={{ ...swPathInputStyle, minWidth: 140, fontSize: 11 }}
                        title="新零件保存路径（.sldprt，已存在会被拒绝以防覆盖）"
                        value={swPath}
                        onChange={(e) => setSwPath(e.target.value)}
                        placeholder="C:\my_data\feudal3d_models\F3D-xxxx.sldprt"
                      />
                    </div>
                  ) : null}
                  </>}
                  <div style={{ height: 1, background: "#e5eaf1", margin: "2px 0" }} />
                  <button type="button" role="menuitem" style={hintOpen ? topMoreItemPrimaryStyle : topMoreItemStyle} title="展开/收起随模式变化的操作说明" onClick={() => { setTopMoreOpen(false); setHintOpen((v) => !v); }}>{hintOpen ? "说明 ✓" : "操作说明"}</button>
                  <Feudal3dMenuItems
                    styles={moreSharedStyles}
                    onDone={() => setTopMoreOpen(false)}
                    items={[
                      sharedSketchTo3dOverflowItem({
                        open: sketchTo3dOpen,
                        labelOpen: "手绘转 3D ✓",
                        onToggle: () => {
                          setSketchTo3dOpen((v) => {
                            const next = !v;
                            if (next) { setPracticeOpen(false); setRefPanelOpen(false); }
                            return next;
                          });
                        },
                      }),
                      sharedDevinChatOverflowItem({
                        open: devinChatOpen,
                        labelOpen: "AI 对话 Devin ✓",
                        onToggle: () => setDevinChatOpen((v) => !v),
                      }),
                    ]}
                  />
                  <button
                    type="button"
                    role="menuitem"
                    style={aiChatOpen ? topMoreItemPrimaryStyle : topMoreItemStyle}
                    title="AI 对话改模型：右侧弹出对话窗，连续对话让 AI 改当前模型（可查网）"
                    onClick={() => { setTopMoreOpen(false); setAiChatOpen((v) => !v); }}
                  >
                    AI 改模型{aiChatOpen ? " ✓" : ""}
                  </button>
                  <button type="button" role="menuitem" style={moreSub === "edit" ? topMoreItemPrimaryStyle : topMoreItemStyle} aria-expanded={moreSub === "edit"} onClick={() => setMoreSub(moreSub === "edit" ? null : "edit")}>编辑{moreSub === "edit" ? "▴" : "▸"}</button>
                  {moreSub === "edit" ? (
                    <div role="group" aria-label="编辑" style={moreSubGroupStyle}>
                      <button type="button" role="menuitem" style={topMoreItemStyle} title="撤销最近一次操作（Ctrl+Z）" disabled={!!nativePart && !nativeSnap?.canUndo} onClick={() => { setTopMoreOpen(false); if (nativePart) nativeActions.current?.travel("undo"); else eng()?.undo(); }}>撤销</button>
                      <button type="button" role="menuitem" style={topMoreItemStyle} title="恢复刚才撤销的操作（Ctrl+Y）" disabled={!!nativePart && !nativeSnap?.canRedo} onClick={() => { setTopMoreOpen(false); if (nativePart) nativeActions.current?.travel("redo"); else eng()?.redo(); }}>重做</button>
                      {st.mode === "sketch" && st.sketchIntent === "edit" ? (
                        <button type="button" role="menuitem" style={topMoreItemPrimaryStyle} title="把当前草图写回这个拉伸或切除" onClick={() => { setTopMoreOpen(false); eng()?.confirmSketchEdit(); }}>确认修改</button>
                      ) : null}
                      {st.mode === "sketch" ? (
                        <button type="button" role="menuitem" style={topMoreItemStyle} title="删除草图里选中的线条（Delete；矩形/圆整图删除，自由折线按段删除）" disabled={!st.sketchLineSelCount} onClick={() => { setTopMoreOpen(false); eng()?.deleteSelectedSketchLines(); }}>删除所选线条</button>
                      ) : null}
                      {nativePart ? null : <button type="button" role="menuitem" style={topMoreItemStyle} title={sheetMode ? "清空钣金" : "删除全部实体，只留基座"} onClick={() => { setTopMoreOpen(false); eng()?.resetAll(); }}>重置</button>}
                      {nativeSnap?.busy ? <button type="button" role="menuitem" style={topMoreItemStyle} onClick={() => { setTopMoreOpen(false); nativeActions.current?.cancelCalc(); }}>取消计算</button> : null}
                    </div>
                  ) : null}
                  <button type="button" role="menuitem" style={moreSub === "create" ? topMoreItemPrimaryStyle : topMoreItemStyle} aria-expanded={moreSub === "create"} onClick={() => setMoreSub(moreSub === "create" ? null : "create")}>创建{moreSub === "create" ? "▴" : "▸"}</button>
                  {moreSub === "create" ? (
                    <div role="group" aria-label="创建" style={moreSubGroupStyle}>
                      <button type="button" role="menuitem" style={topMoreItemStyle} title="在所选面或上视基准面上新建草图" onClick={() => { setTopMoreOpen(false); eng()?.beginCreateSketch(); }}>草图</button>
                      <button type="button" role="menuitem" style={topMoreItemStyle} title={sheetMode ? "把当前草图做成基体法兰" : "把当前草图拉伸成实体"} disabled={st.mode !== "sketch" || st.sketchIntent === "edit"} onClick={() => { setTopMoreOpen(false); eng()?.beginExtrudeFromSketch(); }}>{sheetMode ? "基体法兰" : "拉伸"}</button>
                      {sheetMode ? null : <button type="button" role="menuitem" style={topMoreItemStyle} title="把当前草图沿法线向内切除" disabled={st.mode !== "sketch" || st.sketchIntent === "edit"} onClick={() => { setTopMoreOpen(false); const e = eng(); if (e?.beginExtrudeFromSketch()) e.setExtrudeOp("cut"); }}>切除</button>}
                      {sheetMode ? (
                        <>
                          <button type="button" role="menuitem" style={st.hasSheetBase ? topMoreItemPrimaryStyle : topMoreItemStyle} title="在钣金边上创建边线法兰" disabled={!st.hasSheetBase || st.sheetFlat} onClick={() => { setTopMoreOpen(false); eng()?.enterEdgeFlange(); }}>钣金法兰</button>
                          <button type="button" role="menuitem" style={st.hasSheetBase ? topMoreItemPrimaryStyle : topMoreItemStyle} title="先选法兰或切除，或点此后再点选对象" disabled={!st.hasSheetBase} onClick={() => { setTopMoreOpen(false); eng()?.beginCreatePattern(); }}>线性阵列</button>
                        </>
                      ) : (
                        <button type="button" role="menuitem" style={topMoreItemStyle} title="点选侧边倒圆角" disabled={!st.hasSelection} onClick={() => { setTopMoreOpen(false); eng()?.enterEdgeFillet(); }}>倒圆角</button>
                      )}
                    </div>
                  ) : null}
                  <button type="button" role="menuitem" style={moreSub === "export" ? topMoreItemPrimaryStyle : topMoreItemStyle} aria-expanded={moreSub === "export"} onClick={() => setMoreSub(moreSub === "export" ? null : "export")}>导出{moreSub === "export" ? "▴" : "▸"}</button>
                  {moreSub === "export" ? (
                    <div role="group" aria-label="导出" style={moreSubGroupStyle}>
                      <button type="button" role="menuitem" style={topMoreItemStyle} title="把当前模型导出为 .3mf（毫米，Z 朝上），可直接用切片软件打开" disabled={st.solidCount === 0} onClick={() => { setTopMoreOpen(false); eng()?.download3mf(); }}>导出 3MF</button>
                      <button type="button" role="menuitem" style={topMoreItemStyle} title="导出 STL（毫米，Z 朝上）。一个实体直接下 .stl；多个实体打成 zip，每个实体一个文件" disabled={st.solidCount === 0} onClick={() => { setTopMoreOpen(false); eng()?.downloadStl(); }}>导出 STL</button>
                    </div>
                  ) : null}
                  <button type="button" role="menuitem" style={treeOpen ? topMoreItemPrimaryStyle : topMoreItemStyle} title="展开/收起特征树（快捷键 F9）" onClick={() => { setTopMoreOpen(false); setTreeOpen((v) => !v); }}>特征树（{nativeSnap ? nativeSnap.nodes.length : st.features.length + st.sketchNodes.length}）</button>
                  <button type="button" role="menuitem" style={topMoreItemStyle} title="打开草图工具/视图菜单栏（适应窗口/正交/移动/透明/绘制工具/导入到模型空间都在里面；手柄可用 LT）" onClick={() => { setTopMoreOpen(false); toggleFeudal3dGamepadLtMenu(); }}>草图菜单 / 工具</button>
                  <Feudal3dMenuItems
                    styles={moreSharedStyles}
                    onDone={() => setTopMoreOpen(false)}
                    items={[
                      sharedMeasureOverflowItem({
                        on: st.mode === "measure",
                        labelOn: "测量 ✓",
                        title: "点平面或圆柱面：圆柱面直接显示直径，两个面量距离（快捷键 K，再按退出）",
                        onToggle: () => eng()?.enterMeasure(),
                      }),
                    ]}
                  />
                  <div style={{ height: 1, background: "#e5eaf1", margin: "2px 0" }} />
                  <div style={menuSectionStyle}>项目</div>
                  {nativePart ? <button type="button" role="menuitem" style={topMoreItemPrimaryStyle} title="把当前零件写回项目" disabled={nativeSnap?.blocked} onClick={() => { setTopMoreOpen(false); nativeActions.current?.persist(); }}>保存到项目</button> : null}
                  {nativePart ? null : <button type="button" role="menuitem" style={topMoreItemPrimaryStyle} onClick={() => { setTopMoreOpen(false); setCaptureAssembly(true); setAssemblyOpen(true); }}>复刻当前 SW</button>}
                  <button type="button" role="menuitem" style={topMoreItemStyle} title={nativePart ? "保存并返回装配" : undefined} disabled={!!nativePart && !!nativeSnap?.blocked} onClick={() => { setTopMoreOpen(false); if (nativePart) nativeActions.current?.persist(true); else { setCaptureAssembly(false); setAssemblyOpen(true); } }}>装配</button>
                  <Feudal3dMenuItems
                    styles={moreSharedStyles}
                    onDone={() => setTopMoreOpen(false)}
                    items={[
                      sharedPurchasedOverflowItem({
                        disabled: !!nativePart && !!nativeSnap?.blocked,
                        title: "打开外购清单，写下螺丝、轴承、电机等不在模型里画的零件",
                        onToggle: () => { setCaptureAssembly(false); setPurchasedOnAssembly(true); if (nativePart) nativeActions.current?.persist(true); else setAssemblyOpen(true); },
                      }),
                      sharedRecentOverflowItem({
                        title: "打开最近打开过的 Feudal3D 项目",
                        onRecent: () => { setCaptureAssembly(false); setRecentOnAssembly(true); setAssemblyOpen(true); },
                      }),
                      sharedRevealFolderOverflowItem({
                        filePath: getFeudal3dProjectFilePath(),
                        keepOpen: true,
                        onReveal: () => {
                          void revealFeudal3dProjectFolder()
                            .then(() => setClipNote("已在文件管理器里打开项目文件夹"))
                            .catch((err) => setClipNote(`打不开项目文件夹：${err instanceof Error ? err.message : String(err)}`));
                        },
                      }),
                      sharedLazyBrowserOverflowItem({ source: "lazystones" }),
                      sharedLazyBrowserOverflowItem({ source: "jlc" }),
                      ...sharedWindowOverflowItems({
                        windows: listedWindows,
                        selfInstance,
                        newWindowTitle: "开一个装配页新窗口（不带当前文档），在本标签页打开",
                        sameDoc: (row) => {
                          const own = getFeudal3dProjectFilePath();
                          return row.path === feudal3dDocSessionPath() || (!!own && !row.path.startsWith("feudal3d:") && projectPathKey(row.path) === projectPathKey(own));
                        },
                        openWindow: (row) => { openListedWindowRef.current(row); },
                      }),
                      ...sharedClipboardOverflowItems({
                        keepOpen: true,
                        copyTitle: "把当前零件或已打开的项目复制到剪贴板，公网和本地可以互相粘贴",
                        pasteTitle: "从剪贴板读入另一台 Feudal3D 复制的模型，保存进最近项目并打开",
                        onCopy: () => { void copyModel(); },
                        onPaste: () => { void pasteModel(); },
                      }),
                    ]}
                  />
                  <div style={menuSectionStyle}>出图</div>
                  <button type="button" role="menuitem" style={topMoreItemStyle} title="打开 STEP/STP 文件预览（本地 OpenCascade 解析，首次使用才加载内核）" onClick={() => { setTopMoreOpen(false); setShowStep(true); }}>STEP 预览</button>
                  <button type="button" role="menuitem" style={topMoreItemStyle} title="按当前模型出 A4 工程图（四视图 + 钣金下料展开），可下载 SVG/PNG" onClick={() => { setTopMoreOpen(false); setShowDrawing(true); }}>工程图</button>
                  <div style={{ display: "grid", width: "100%" }} onClick={() => setTopMoreOpen(false)}>
                    <Feudal3dRegionScreenshot partName={!assemblyOpen ? st.partName || undefined : undefined} buttonStyle={topMoreItemStyle} />
                  </div>
                  <div style={menuSectionStyle}>参考</div>
                  <button
                    type="button"
                    role="menuitem"
                    style={topMoreItemPrimaryStyle}
                    title="把 PMX、STEP、STL、GLB 放进模型空间。PMX 贴图请把整个文件夹拖进视图，或和贴图一起多选"
                    onClick={() => { setTopMoreOpen(false); window.dispatchEvent(new Event("feudal3d-reference-import")); }}
                  >
                    导入到模型空间
                  </button>
                  {st.sceneModel ? (
                    <button
                      type="button"
                      role="menuitem"
                      style={st.sceneModelColors ? topMoreItemPrimaryStyle : topMoreItemStyle}
                      title={st.sceneModelColors ? "关掉导入模型的贴图和材质色" : "显示导入模型的贴图和材质色"}
                      onClick={() => eng()?.setSceneModelColors(!st.sceneModelColors)}
                    >
                      {st.sceneModelColors ? "显示颜色 ✓" : "显示颜色"}
                    </button>
                  ) : null}
                  {st.sceneModel ? (
                    <button type="button" role="menuitem" style={topMoreItemStyle} onClick={() => { setTopMoreOpen(false); eng()?.clearSceneModel(); }}>
                      移出导入模型
                    </button>
                  ) : null}
                  <Feudal3dMenuItems
                    styles={moreSharedStyles}
                    onDone={() => setTopMoreOpen(false)}
                    items={[
                      sharedRefSitesOverflowItem({
                        active: refPanelOpen,
                        activeSiteId: refPanelOpen ? refSiteId : undefined,
                        title: "机械模型/图纸参考站：懒石网可内嵌，其它站在右半屏打开",
                        extraChildren: refPanelOpen
                          ? [{ id: "ref-close", label: "关闭参考面板", title: "关闭右侧参考面板", run: () => setRefPanelOpen(false) }]
                          : [],
                        onOpenSite: (site) => {
                          setRefSiteId(site.id);
                          try { window.localStorage.setItem("feudal3d.modelRef.siteId", site.id); } catch { /* ignore */ }
                          setPracticeOpen(false);
                          setRefPanelOpen(true);
                          if (site.embed === "external") {
                            openRefSitePopup(site.url, `feudal3d-ref-${site.id}`);
                          }
                        },
                      }),
                    ]}
                  />
                  <button
                    type="button"
                    role="menuitem"
                    style={practiceOpen ? topMoreItemPrimaryStyle : topMoreItemStyle}
                    title="每日练习：右侧参考图 + 分步计时，对照图纸手动建模"
                    onClick={() => {
                      setTopMoreOpen(false);
                      setPracticeOpen((v) => {
                        const next = !v;
                        if (next) { setRefPanelOpen(false); setSketchTo3dOpen(false); }
                        return next;
                      });
                    }}
                  >
                    每日练习{practiceOpen ? " ✓" : ""}
                  </button>
                  <button type="button" role="menuitem" style={topMoreItemStyle} title="建模操作与生成到 SolidWorks 的结果日志" onClick={() => { setTopMoreOpen(false); setShowLog(true); }}>日志{logRecords.length > 0 ? ` ${logRecords.length}` : ""}</button>
                  {st.partName ? (
                    <button type="button" role="menuitem" style={topMoreItemStyle} title={`复制当前零件名：${st.partName}`} onClick={() => void copyPartName()}>{nameCopied ? "已复制 ✓" : "复制零件名"}</button>
                  ) : null}
                </div>
              ) : null}
            </div>
          </div>
          {swResult ? (
            <div
              style={{ ...swResultStyle(swResult.ok), marginTop: 6, cursor: "pointer", fontWeight: 500 }}
              title={`${swResult.detail ?? swResult.text}\n点击打开日志看详情`}
              onClick={() => setShowLog(true)}
            >
              {swResult.ok ? "✓ " : "✕ "}
              {swResult.text}
              <span style={{ color: "#909399", fontWeight: 400 }}> · 详情</span>
            </div>
          ) : null}
        </div>

        {apkUpdate ? (
          <div style={{ ...cardStyle, display: "flex", alignItems: "center", gap: 8, padding: "6px 10px" }}>
            <span style={{ fontSize: 12, color: "#b45309", fontWeight: 600 }}>
              新版本 {apkUpdate.versionName ? `v${apkUpdate.versionName}` : `#${apkUpdate.versionCode}`} 可下载{apkUpdate.sizeBytes ? `（${(apkUpdate.sizeBytes / 1048576).toFixed(0)}MB）` : ""}
            </span>
            <button
              type="button"
              style={miniPrimaryBtnStyle}
              title="系统浏览器打开 Gitee 发行版直链下载，下载完安装即可覆盖升级"
              onClick={() => void openFeudal3dUpdateDownload(apkUpdate.url)}
            >
              下载
            </button>
            <button type="button" style={miniBtnStyle} title="这次不提醒" onClick={() => setApkUpdate(null)}>✕</button>
          </div>
        ) : null}

        {treeOpen ? (
          <div style={treePanelStyle}>
            <div style={treeTabRowStyle}>
              <span style={{ fontWeight: 700, fontSize: 13 }}>特征树</span>
              <button
                type="button"
                style={treeTabBtnStyle(treeTab === "tree")}
                onClick={() => setTreeTab("tree")}
              >
                树形
              </button>
              <button
                type="button"
                style={treeTabBtnStyle(treeTab === "code")}
                title="结构化代码（带 3D 包围盒坐标），方便 AI 阅读"
                onClick={() => setTreeTab("code")}
              >
                代码
              </button>
              <span style={{ flex: 1 }} />
              {treeTab === "code" ? (
                <button
                  type="button"
                  style={{ ...treeTabBtnStyle(false), fontSize: 11 }}
                  onClick={() => void copyFeatureCode()}
                >
                  {copied ? "已复制 ✓" : "复制"}
                </button>
              ) : null}
              <button
                type="button"
                style={{ ...treeTabBtnStyle(false), fontSize: 11 }}
                title="收起特征树"
                onClick={() => setTreeOpen(false)}
              >
                收起
              </button>
            </div>

            {treeTab === "tree" ? (
              nativeSnap ? (
                <div style={treeListStyle}>
                  {nativeSnap.nodes.length === 0 ? (
                    <div style={{ fontSize: 12, color: "#909399", padding: "4px 2px" }}>暂无特征</div>
                  ) : null}
                  {nativeSnap.nodes.map((n) => {
                    const sketchLive = n.id === "sketch:active" && (st.mode === "sketch" || st.mode === "extrude");
                    const picked = n.id === nativeSnap.selected || sketchLive || (n.id.startsWith("base:") && st.selectedBodyIndexes.includes(n.body));
                    const menuOpen = entityMenu?.kind === "native" && entityMenu.id === n.id;
                    const bodyRow = n.id.startsWith("base:");
                    const bodyHidden = bodyRow && st.hiddenBodyIndexes.includes(n.body);
                    const showSize = !!n.size && (treeSizeKey === n.id || picked || menuOpen);
                    return (
                    <div key={n.id} style={{ display: "flex", alignItems: "center", gap: 4 }}>
                    {bodyRow ? (
                      <input type="checkbox" aria-label={`显示 ${n.name}`} title={bodyHidden ? "显示这个实体" : "隐藏这个实体。指针放在实体上按 Tab，Shift+Tab 在原处显示"} checked={!bodyHidden} disabled={nativeSnap.busy} onChange={() => eng()?.toggleNativeBodyHidden(n.body)} style={{ flexShrink: 0, margin: 0 }} />
                    ) : <span style={{ width: 16, flexShrink: 0 }} />}
                    <button
                      type="button"
                      disabled={nativeSnap.busy}
                      style={{
                        ...(picked ? treeItemSelectedStyle : treeItemStyle),
                        paddingLeft: n.depth ? 22 : 8,
                        flex: 1,
                        minWidth: 0,
                        width: "auto",
                        flexDirection: "column",
                        alignItems: "stretch",
                        gap: 2,
                        opacity: bodyHidden ? 0.45 : 1,
                      }}
                      title={n.sketch ? `${n.name} · ${n.detail || "草图"}。点它继续编辑` : bodyRow ? "单击弹出实体菜单（编辑模型 / 隐藏 / 删除实体）；Ctrl 加选多个实体，Delete 一起删除。指针放在实体上按 Tab 隐藏" : n.name}
                      onClick={(event) => {
                        setTreeSizeKey(n.size ? n.id : null);
                        if ((event.ctrlKey || event.metaKey) && n.id.startsWith("base:")) {
                          eng()?.toggleNativeBody(n.body);
                          return;
                        }
                        if (n.id.startsWith("base:")) {
                          setEntityMenu({ kind: "native", id: n.id, x: event.clientX, y: event.clientY });
                          return;
                        }
                        nativeActions.current?.select(n.id);
                      }}
                    >
                      <span style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>
                        <span style={{ ...treeItemNameStyle, flex: 1, minWidth: 0 }}>{n.name}</span>
                        {n.detail ? <span style={{ ...treeItemTypeStyle, marginLeft: 0 }}>{n.detail}</span> : null}
                        <span style={treeItemTypeStyle}>{n.type}</span>
                      </span>
                      {showSize ? <span style={treeExtentStyle} title="包围框 X × Y × Z">{n.size}</span> : null}
                    </button>
                    </div>
                    );
                  })}
                </div>
              ) : (
              <div style={treeListStyle}>
                {st.features.length === 0 && st.sketchNodes.length === 0 ? (
                  <div style={{ fontSize: 12, color: "#909399", padding: "4px 2px" }}>
                    暂无特征。画出草图后会出现在这里
                  </div>
                ) : null}
                {st.features.map((f) => {
                  const selected = st.selectedFeatureIds.includes(f.id) || st.selectedFeatureId === f.id;
                  const sketches = st.sketchNodes.filter((s) => s.parentId === f.id);
                  const extent = featureExtentText(f);
                  const showExtent = !!extent && (treeSizeKey === `f:${f.id}` || selected || (entityMenu?.kind === "feature" && entityMenu.id === f.id));
                  const canHide = f.type === "box" || f.type === "extrude" || f.type === "baseFlange";
                  return (
                    <Fragment key={f.id}>
                      <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
                      {canHide ? (
                        <input type="checkbox" aria-label={`显示 ${f.name}`} title={f.hidden ? "显示这个实体" : "隐藏这个实体。指针放在实体上按 Tab，Shift+Tab 在原处显示"} checked={!f.hidden} onChange={() => eng()?.toggleFeatureHidden(f.id)} style={{ flexShrink: 0, margin: 0 }} />
                      ) : <span style={{ width: 16, flexShrink: 0 }} />}
                      <button
                        type="button"
                        style={{ ...(selected ? treeItemSelectedStyle : treeItemStyle), flex: 1, minWidth: 0, width: "auto", flexDirection: "column", alignItems: "stretch", gap: 2, opacity: f.hidden ? 0.45 : 1 }}
                        title={`${featureSummary(f)}\nbbox [${f.bbox.min.join(", ")}] → [${f.bbox.max.join(", ")}]\n单击弹出实体菜单（编辑模型 / 隐藏 / 删除）；Ctrl 加选多个，Delete 一起删除。指针放在实体上按 Tab 隐藏`}
                        onClick={(event) => {
                          setTreeSizeKey(extent ? `f:${f.id}` : null);
                          if (event.ctrlKey || event.metaKey) {
                            eng()?.selectFeature(f.id, true);
                            return;
                          }
                          setEntityMenu({ kind: "feature", id: f.id, x: event.clientX, y: event.clientY });
                        }}
                      >
                        <span style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>
                          <span style={{ ...treeItemNameStyle, flex: 1, minWidth: 0 }}>{f.name}</span>
                          <span style={treeItemTypeStyle}>
                            {featureTypeLabel(f)}
                          </span>
                        </span>
                        {showExtent ? <span style={treeExtentStyle} title="包围框 X × Y × Z">{extent}</span> : null}
                      </button>
                      </div>
                      {sketches.map((s) => (
                        <button
                          key={s.id}
                          type="button"
                          style={{
                            ...(st.activeSketchId === s.id ? treeItemSelectedStyle : treeItemStyle),
                            paddingLeft: 22,
                          }}
                          title={`${s.summary}。点它修改这张草图`}
                          onClick={() => { setTreeSizeKey(null); eng()?.openSketchNode(s.id); }}
                        >
                          <span style={treeItemNameStyle}>{s.name}</span>
                          <span style={{ ...treeItemTypeStyle, marginLeft: 0 }}>{s.summary}</span>
                          <span style={treeItemTypeStyle}>草图</span>
                        </button>
                      ))}
                    </Fragment>
                  );
                })}
                {st.sketchNodes.filter((s) => s.parentId == null).map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    style={st.activeSketchId === s.id ? treeItemSelectedStyle : treeItemStyle}
                    title={`${s.summary}。点它继续画`}
                    onClick={() => { setTreeSizeKey(null); eng()?.openSketchNode(s.id); }}
                  >
                    <span style={treeItemNameStyle}>{s.name}</span>
                    <span style={{ ...treeItemTypeStyle, marginLeft: 0 }}>{s.summary}</span>
                    <span style={treeItemTypeStyle}>草图</span>
                  </button>
                ))}
              </div>
              )
            ) : (
              <pre style={codePreStyle}>{nativeSnap ? nativeSnap.code || "// 暂无特征" : featureCode || "// 暂无特征"}</pre>
            )}

            {nativeSnap && treeTab === "tree" && nativeSnap.selected ? (
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                {(() => {
                  const picked = nativeSnap.nodes.find((n) => n.id === nativeSnap.selected);
                  if (!picked || picked.lengthMm == null || (picked.type !== "切除" && picked.type !== "拉伸" && picked.type !== "链轮")) return null;
                  const editing = st.mode === "sketch" || st.mode === "extrude";
                  const signedDepth = editing
                    ? (st.extrudeOp === "cut" ? st.depth : st.dir * st.depth)
                    : picked.type === "切除" || picked.type === "链轮"
                      ? picked.lengthMm
                      : (picked.depthSign ?? 1) * picked.lengthMm;
                  return (
                    <div style={refBoxStyle}>
                      <span style={editLabelStyle}>参考</span>
                      <span style={editLabelStyle}>{picked.type === "切除" ? "切除深度" : "拉伸深度"}</span>
                      <KeypadNumberInput
                        style={{ ...depthInputStyle, width: 72 }}
                        ariaLabel={picked.type === "切除" ? "切除深度" : "拉伸深度"}
                        title={picked.type === "链轮" || picked.type === "切除" ? "深度" : "拉伸深度。负号反向"}
                        value={Math.round(signedDepth * 10) / 10}
                        onInput={(v) => nativeActions.current?.setLength(v)}
                      />
                      {picked.type !== "链轮" ? (
                        <>
                          <span style={editLabelStyle}>偏移</span>
                          <KeypadNumberInput
                            style={{ ...depthInputStyle, width: 72 }}
                            ariaLabel="偏移量"
                            title="离开草图面再开始拉伸。负号到另一侧，0 贴着草图面"
                            value={editing ? st.planeOffset : (picked.planeOffset ?? 0)}
                            onInput={(v) => nativeActions.current?.setPlaneOffset(v)}
                          />
                        </>
                      ) : null}
                    </div>
                  );
                })()}
                {(() => {
                  const picked = nativeSnap.nodes.find((n) => n.id === nativeSnap.selected);
                  if (!picked?.hasOp || (picked.type !== "切除" && picked.type !== "拉伸")) return null;
                  const toCut = picked.type !== "切除";
                  return (
                    <button
                      type="button"
                      style={miniBtnStyle}
                      disabled={nativeSnap.busy}
                      title={toCut ? "同一草图改为切除，方向不变" : "同一草图改为拉伸，方向不变"}
                      onClick={() => nativeActions.current?.toggleSelectedKind()}
                    >
                      {toCut ? "转为切除" : "转为拉伸"}
                    </button>
                  );
                })()}
                {nativeSnap.nodes.find((n) => n.id === nativeSnap.selected)?.hasOp ? (
                  <button type="button" style={miniBtnStyle} disabled={nativeSnap.blocked} onClick={() => nativeActions.current?.deleteSelectedOp()}>删除特征</button>
                ) : null}
                <button type="button" style={miniBtnStyle} onClick={() => nativeActions.current?.closeNode()}>关闭</button>
              </div>
            ) : selFeat && treeTab === "tree" ? (
              <FeatureEditPanel
                key={selFeat.id}
                feat={selFeat}
                features={st.features}
                onRename={(name) => eng()?.renameFeature(selFeat.id, name)}
                onDir={(dir) => eng()?.setExtrudeDir(selFeat.id, dir)}
                onDepth={(depth) => eng()?.setExtrudeDepth(selFeat.id, depth)}
                onExtrudeEnd={(end) => eng()?.setFeatureExtrudeEnd(selFeat.id, end)}
                onPlaneOffset={(offset) => eng()?.setFeaturePlaneOffset(selFeat.id, offset)}
                onBoxSize={(w, h, d) => eng()?.setBoxSize(selFeat.id, w, h, d)}
                onRadius={(radius) => eng()?.setFilletFeatureRadius(selFeat.id, radius)}
                onFlange={(patch) => eng()?.updateEdgeFlange(selFeat.id, patch)}
                onSheetFeature={(patch) => eng()?.updateSheetFeature(selFeat.id, patch)}
                onFit={() => eng()?.fitFeature(selFeat.id)}
                onPickPatternSeed={() => eng()?.beginPatternSeedPick(selFeat.id)}
                onConvert={() => { void eng()?.convertExtrudeCut(selFeat.id); }}
                onDelete={() => eng()?.deleteFeature(selFeat.id)}
                onClose={() => eng()?.clearFeatureSelection()}
              />
            ) : null}

            {/* 实体菜单：点特征树里的实体行弹出（编辑模型 / 透明 / 删除），点外面或 Escape 收起 */}
            {entityMenu ? (() => {
              const width = 176, pad = 8;
              let left = Math.min(entityMenu.x, window.innerWidth - width - pad);
              if (left < pad) left = pad;
              let top = Math.min(entityMenu.y, window.innerHeight - 180);
              if (top < pad) top = pad;
              const close = () => setEntityMenu(null);
              if (entityMenu.kind === "native") {
                const node = nativeSnap?.nodes.find((item) => item.id === entityMenu.id);
                if (!node) return null;
                return (
                  <div ref={entityMenuRef} role="menu" aria-label={`实体菜单 ${node.name}`} style={{ ...topMoreMenuStyle, top, left }}>
                    <div style={menuSectionStyle}>{node.name} · 实体</div>
                    <button type="button" role="menuitem" style={topMoreItemPrimaryStyle} title="编辑这个实体：回它的草图改尺寸、深度和位置" disabled={nativeSnap?.busy} onClick={() => { close(); nativeActions.current?.select(node.id); }}>编辑模型</button>
                    <button type="button" role="menuitem" style={topMoreItemStyle} title={`复制特征名：${node.name}`} onClick={() => { close(); void copyFeudal3dText(node.name).then((ok) => appendFeudal3dLog(ok ? "ok" : "error", ok ? `已复制特征名：${node.name}` : "复制特征名失败", node.name)); }}>复制名称</button>
                    <button type="button" role="menuitem" style={topMoreItemStyle} title="暂时隐藏这个实体。指针放在实体上按 Tab 同样有效，Shift+Tab 在原处显示" disabled={nativeSnap?.busy} onClick={() => { close(); eng()?.toggleNativeBodyHidden(node.body); }}>{st.hiddenBodyIndexes.includes(node.body) ? "显示" : "隐藏"}</button>
                    <button type="button" role="menuitem" style={topMoreItemStyle} title="删除这个实体（确认后删除，装配零件编辑里可撤销）" disabled={nativeSnap?.busy} onClick={() => { close(); nativeActions.current?.deleteBodies([node.body]); }}>删除实体</button>
                  </div>
                );
              }
              const feat = st.features.find((item) => item.id === entityMenu.id);
              if (!feat) return null;
              return (
                <div ref={entityMenuRef} role="menu" aria-label={`实体菜单 ${feat.name}`} style={{ ...topMoreMenuStyle, top, left }}>
                  <div style={menuSectionStyle}>{feat.name} · {featureTypeLabel(feat)}</div>
                  <button type="button" role="menuitem" style={topMoreItemPrimaryStyle} title="编辑这个实体：改草图、深度、方向，或改名" onClick={() => { close(); eng()?.selectFeature(feat.id); }}>编辑模型</button>
                  <button type="button" role="menuitem" style={topMoreItemStyle} title={`复制特征名：${feat.name}`} onClick={() => { close(); void copyFeudal3dText(feat.name).then((ok) => appendFeudal3dLog(ok ? "ok" : "error", ok ? `已复制特征名：${feat.name}` : "复制特征名失败", feat.name)); }}>复制名称</button>
                  <button type="button" role="menuitem" style={topMoreItemStyle} title="把这个实体画成半透明，方便看被挡住的结构；再点一次恢复" onClick={() => { close(); eng()?.toggleGhostFeature(feat.id); }}>透明 / 取消透明</button>
                  <button type="button" role="menuitem" style={topMoreItemStyle} title="暂时隐藏这个实体。指针放在实体上按 Tab 同样有效，Shift+Tab 在原处显示" onClick={() => { close(); eng()?.toggleFeatureHidden(feat.id); }}>{feat.hidden ? "显示" : "隐藏"}</button>
                  <button type="button" role="menuitem" style={topMoreItemStyle} title="删除这个实体，其上的圆角特征一并删除" onClick={() => {
                    close();
                    const hosts = st.features.filter((feature) => feature.type === "box" || feature.type === "extrude" || feature.type === "baseFlange");
                    const removesAll = hosts.length > 0 && hosts.every((feature) => feature.id === feat.id);
                    const msg = removesAll
                      ? `删除 ${feat.name}？模型将没有任何实体，之后可在上视基准面上重新画草图，或用「重置模型」恢复基座。`
                      : `删除 ${feat.name}？其上的圆角特征将一并删除。`;
                    if (window.confirm(msg)) eng()?.deleteFeature(feat.id);
                  }}>删除实体</button>
                </div>
              );
            })() : null}
          </div>
        ) : null}
      </div>

      {/* 右侧悬浮工具条已并入左上角「更多 → 草图菜单 / 工具」 */}
      {/* 底部：随模式变化的操作面板 */}
      {st.mode === "select" && (st.hasSelection || st.selectedPlaneName || st.pendingSketch || st.selectedBodyCount > 1) ? (
        <div style={bottomBarStyle}>
          <span style={bottomBarTitleStyle}>选择栏</span>
          {st.selectedPlaneName ? (
            <>
              <span>
                已选中 <b>{st.selectedPlaneName}</b>
              </span>
              <button
                type="button"
                style={primaryBtnStyle}
                title="在这个基准面上画草图"
                onClick={() => eng()?.enterSketch()}
              >
                草图
              </button>
              <button type="button" style={btnStyle} onClick={() => eng()?.clearSelection()}>
                取消选择
              </button>
            </>
          ) : (
            <>
              <span>
                {st.selectedFaceCount > 1
                  ? `已选中 ${st.selectedFaceCount} 个面（#${st.selectedFaceNos.join("、#")}）${st.selectedBodyCount > 1 ? `、${st.selectedBodyCount} 个实体` : ""}${selectedFaceDistanceText(st)}`
                  : st.selectedFaceCount === 0 && st.selectedBodyCount > 1
                    ? `已选中 ${st.selectedBodyCount} 个实体`
                  : `已选中${st.selectedFeatureName ? `「${st.selectedFeatureName}」的` : ""}${st.selectedSurface === "cylinder" ? "圆柱面" : st.selectedSurface === "curved" ? "曲面" : "面"}${st.selectedFaceNos[0] ? `#${st.selectedFaceNos[0]}` : ""}${selectedCylinderDiameterText(st)}`}
              </span>
              {st.hasSelection && st.selectedFaceCount <= 1 ? (
                <button
                  type="button"
                  style={primaryBtnStyle}
                  title="在这个面上画草图；画完退出草图不清空，可拖中心手柄拉伸/切除"
                  onClick={() => eng()?.enterSketch()}
                >
                  草图
                </button>
              ) : null}
              {st.selectedBodyCount > 0 ? (
                <button
                  type="button"
                  style={delBtnStyle}
                  title={st.selectedBodyCount > 1 ? "删除选中的面和实体（Delete）" : "删除这个面所属的特征（其上的圆角一并删除，也可按 Delete）"}
                  onClick={() => deleteSelection()}
                >
                  {st.selectedBodyCount > 1 ? `删除所选（${st.selectedBodyCount}）` : nativePart ? "删除实体" : "删除特征"}
                </button>
              ) : null}
              {st.hasSelection ? (
                <button
                  type="button"
                  style={st.selectedGhost ? primaryBtnStyle : btnStyle}
                  title={st.selectedGhost ? "恢复这个实体" : "把这个实体画成半透明，方便看被挡住的结构"}
                  onClick={() => eng()?.toggleSelectedGhost()}
                >
                  {st.selectedGhost ? "取消透明" : "透明"}
                </button>
              ) : null}
              {st.hasSelection ? (
                <button type="button" style={btnStyle} onClick={() => eng()?.clearSelection()}>
                  取消选择
                </button>
              ) : null}
            </>
          )}
          {st.pendingSketch ? (
            <>
              <span style={{ color: "#7c3aed", fontWeight: 600 }}>
                {st.pendingDepth != null
                  ? `拉伸 ${Math.abs(st.pendingDepth)} mm…`
                  : st.regionCount > 1
                    ? st.regionSelCount
                      ? `已选 ${st.regionSelCount} 块：点一下弹出距离，或按住上下拖拉伸`
                      : `已分成 ${st.regionCount} 块：点一块弹出拉伸距离，Ctrl 可多选`
                    : "已留草图：点闭合面弹出拉伸距离，按住上下拖也可以直接拉"}
              </span>
              <button
                type="button"
                style={btnStyle}
                title="清掉保留的草图（模型上紫色线条）"
                onClick={() => eng()?.clearPendingSketch()}
              >
                清除草图
              </button>
            </>
          ) : null}
        </div>
      ) : null}

      {/* 草图模式平时不显示底栏；阵列命令进行时显示参数条 */}
      {st.sketchPattern ? (
        <SketchPatternBar st={st} eng={eng()} lift={st.mode === "extrude" || st.mode === "baseFlange"} />
      ) : null}

      {st.mode === "extrude" || st.mode === "baseFlange" ? (
        <div style={bottomBarStyle}>
          <span style={bottomBarTitleStyle}>{st.mode === "baseFlange" ? "基体法兰栏" : "拉伸栏"}</span>
          {st.mode === "extrude" ? (
            <>
              <button type="button" style={segBtnStyle(st.extrudeOp === "boss")} title="沿草图面生成凸台" onClick={() => eng()?.setExtrudeOp("boss")}>拉伸</button>
              <button type="button" style={segBtnStyle(st.extrudeOp === "cut")} title="沿草图面法线向内切除" onClick={() => eng()?.setExtrudeOp("cut")}>切除</button>
              <span>{st.extrudeOp === "cut" ? "切除深度" : "拉伸深度"}</span>
              <KeypadNumberInput
                key="depth"
                style={depthInputStyle}
                ariaLabel={st.extrudeOp === "cut" ? "切除深度" : "拉伸深度"}
                title={st.extrudeOp === "cut" ? "切除深度，回车确认" : "拉伸深度。负号反向，不用方向按钮。回车确认"}
                value={Math.round((st.extrudeOp === "cut" ? st.depth : st.dir * st.depth) * 10) / 10}
                onInput={(v) => eng()?.setDepth(v)}
                onEnter={() => eng()?.confirmExtrude()}
              />
              <span>偏移</span>
              <KeypadNumberInput
                key="start-offset"
                style={depthInputStyle}
                ariaLabel="偏移量"
                title="离开草图面多少再开始拉伸。负号到草图面另一侧，0 表示贴着草图面。回车确认"
                value={st.planeOffset}
                onInput={(v) => eng()?.setPlaneOffset(v)}
                onEnter={() => eng()?.confirmExtrude()}
              />
            </>
          ) : (
            <>
          <span>板厚</span>
          <button type="button" style={{ ...btnStyle, padding: "7px 12px" }} title="减 5" onClick={() => eng()?.setDepth(st.depth - 5)}>−</button>
          <KeypadNumberInput
            key="flange-depth"
            style={depthInputStyle}
            ariaLabel="板厚"
            title="板厚，回车确认"
            value={Math.round(st.depth * 10) / 10}
            onInput={(v) => eng()?.setDepth(v)}
            onEnter={() => eng()?.confirmBaseFlange()}
          />
          <button type="button" style={{ ...btnStyle, padding: "7px 12px" }} title="加 5" onClick={() => eng()?.setDepth(st.depth + 5)}>＋</button>
          <input type="range" style={{ width: 150 }} min={1} max={200} step={1} value={Math.max(1, Math.min(200, st.depth))} onChange={(e) => eng()?.setDepth(Number(e.target.value))} />
            </>
          )}
          {st.primKind === "tube" && st.mode === "extrude" ? (
            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <span style={editLabelStyle}>壁厚</span>
              <KeypadNumberInput
                style={{ ...depthInputStyle, width: 60 }}
                ariaLabel="壁厚"
                title="壁厚"
                value={Math.round(st.tubeWall * 10) / 10}
                onInput={(v) => eng()?.setTubeWall(v)}
              />
            </div>
          ) : null}
          <button type="button" style={btnStyle} onClick={() => eng()?.backToSketch()}>
            返回草图
          </button>
          <SketchTransformEntries
            active={st.sketchPattern?.kind === "linear" ? "linear" : st.sketchPattern?.kind === "circular" ? "circular" : sketchXform}
            onSelect={(next) => {
              if (next === null) {
                if (st.sketchPattern) eng()?.cancelSketchPattern();
                setSketchXform(null);
                return;
              }
              if (next === "linear") {
                setSketchXform(null);
                eng()?.beginSketchLinearPattern();
                return;
              }
              if (next === "circular") {
                setSketchXform(null);
                eng()?.beginSketchCircularPattern();
                return;
              }
              if (st.sketchPattern) eng()?.cancelSketchPattern();
              setSketchXform("mirror");
            }}
          />
          <button
            type="button"
            style={primaryBtnStyle}
            onClick={() => (st.mode === "baseFlange" ? eng()?.confirmBaseFlange() : eng()?.confirmExtrude())}
          >
            {st.mode === "baseFlange" ? "生成基体法兰" : st.extrudeOp === "cut" ? "确认切除" : "生成实体"}
          </button>
          {sketchXform === "mirror" ? (
            <div style={{ ...sketchBarPanelStyle, flex: "1 1 100%", width: "100%" }}>
              <SketchXformPanel eng={eng() ?? null} />
            </div>
          ) : null}
        </div>
      ) : null}

      {st.mode === "edgeFlange" ? (
        <div style={bottomBarStyle}>
          <span style={bottomBarTitleStyle}>边线法兰栏</span>
          <span>{st.edgeFilletPicked ? "已选边线" : "点击面上靠近目标边的位置（自动吸附）"}</span>
          <span style={editLabelStyle}>长度</span>
          <input type="number" style={{ ...depthInputStyle, width: 64 }} value={st.flangeLength} min={1} step={1} onChange={(e) => eng()?.setFlangeLength(Number(e.target.value))} />
          <span style={editLabelStyle}>折弯°</span>
          <input type="number" style={{ ...depthInputStyle, width: 56 }} value={st.bendAngle} min={1} max={179} step={5} onChange={(e) => eng()?.setBendAngle(Number(e.target.value))} />
          <label><input type="checkbox" checked={!!st.flangeReverse} onChange={(e) => eng()?.setFlangeReverse(e.target.checked)} />反向</label>
          <span style={editLabelStyle}>内半径</span>
          <input type="number" style={{ ...depthInputStyle, width: 56 }} value={st.innerRadius} min={0.2} step={0.5} onChange={(e) => eng()?.setInnerRadius(Number(e.target.value))} />
          <button type="button" style={btnStyle} onClick={() => eng()?.exitEdgeFlange()}>取消</button>
          <button
            type="button"
            style={st.edgeFilletPicked ? primaryBtnStyle : { ...primaryBtnStyle, ...disabledBtnStyle }}
            disabled={!st.edgeFilletPicked}
            onClick={() => eng()?.confirmEdgeFlange()}
          >
            确认法兰
          </button>
        </div>
      ) : null}

      {st.mode === "measure" ? (
        <div style={bottomBarStyle}>
          <span style={bottomBarTitleStyle}>测量栏</span>
          <span>
            {st.measureValue != null
              ? `${st.measureKind === "diameter" ? "直径 ⌀" : st.measureKind === "axisGap" ? "中心距" : st.measureKind === "axisPlane" ? "轴面距" : "垂直距离"} ${st.measureValue.toFixed(1)} mm${st.measureDelta ? `（Δx ${st.measureDelta[0].toFixed(1)} Δy ${st.measureDelta[1].toFixed(1)} Δz ${st.measureDelta[2].toFixed(1)}）` : ""}${st.measureCount === 1 ? "，再点面量距离" : ""}`
              : st.measureError
                ? st.measureError
                : st.measureCount === 0
                  ? "点选平面或圆柱面（圆柱面显示直径）"
                  : "已选 1 个面，再点选第二个面"}
          </span>
          <button type="button" style={btnStyle} onClick={() => eng()?.exitMeasure()}>
            完成
          </button>
        </div>
      ) : null}

      {st.mode === "edgeFillet" ? (
        <div style={bottomBarStyle}>
          <span style={bottomBarTitleStyle}>圆角栏</span>
          <span>{st.edgeFilletPicked ? "已选边线" : "点选一条亮蓝色边线"}</span>
          <span>半径</span>
          <button
            type="button"
            style={{ ...btnStyle, padding: "7px 12px" }}
            title="半径 -1"
            onClick={() => eng()?.setFilletRadius(st.filletRadius - 1)}
          >
            −
          </button>
          <input
            type="number"
            style={depthInputStyle}
            value={Math.round(st.filletRadius * 10) / 10}
            min={0.2}
            step={1}
            onChange={(e) => eng()?.setFilletRadius(Number(e.target.value))}
          />
          <button
            type="button"
            style={{ ...btnStyle, padding: "7px 12px" }}
            title="半径 +1"
            onClick={() => eng()?.setFilletRadius(st.filletRadius + 1)}
          >
            ＋
          </button>
          <button type="button" style={btnStyle} onClick={() => eng()?.exitEdgeFillet()}>
            取消
          </button>
          <button
            type="button"
            style={st.edgeFilletPicked ? primaryBtnStyle : { ...primaryBtnStyle, ...disabledBtnStyle }}
            disabled={!st.edgeFilletPicked}
            onClick={() => eng()?.confirmEdgeFillet()}
          >
            确认倒圆角
          </button>
        </div>
      ) : null}

      {/* 日志页：按钮打开，全页覆盖建模视图 */}
      {showDrawing && engineRef.current ? (
        <Feudal3dDrawingPanel engine={engineRef.current} onClose={() => setShowDrawing(false)} />
      ) : null}
      {showLog ? <Feudal3dLogView onClose={() => setShowLog(false)} /> : null}
      {showStep ? (
        <Feudal3dStepPreview
          key={stepIntent?.seq ?? 0}
          initialPath={stepLink}
          initialFile={stepIntent?.file ?? null}
          onClose={() => {
            setStepIntent(null);
            setShowStep(false);
          }}
        />
      ) : null}
      {shotActive ? (
        <Feudal3dRegionScreenshot
          partName={st.partName || undefined}
          autoStart
          onClosed={() => setShotActive(false)}
        />
      ) : null}
      <Feudal3dHarnessReference suppressThumb={assemblyOpen} />
      <Feudal3dLazyBrowser source="lazystones" onBigModel={openLazyProject} />
      <Feudal3dLazyBrowser source="jlc" onBigModel={openLazyProject} />
    </div>
    {refPanelOpen ? <Feudal3dReferencePanel siteId={refSiteId} onSiteIdChange={setRefSiteId} onClose={() => setRefPanelOpen(false)} /> : null}
    {practiceOpen ? (
      <Feudal3dDailyPracticePanel
        featureVersion={st.featureVersion}
        features={st.features}
        onClose={() => setPracticeOpen(false)}
      />
    ) : null}
    {sketchTo3dOpen ? (
      <Feudal3dSketchTo3dPanel
        engine={engineRef.current}
        onClose={() => setSketchTo3dOpen(false)}
        onGenerated={() => {
          // 装配盖住建模视图：生成后关掉装配，才能看到新实体
          if (assemblyOpen) {
            setRecentOnAssembly(false);
            setPurchasedOnAssembly(false);
            setAssemblyOpen(false);
          }
        }}
      />
    ) : null}
    {aiChatOpen ? (
      <Feudal3dAiChatPanel
        engine={engineRef.current}
        busyHint={nativePart ? "正在编辑装配里的零件：AI 对话改的是建模页文档，不会落到这个零件" : ""}
        onClose={() => setAiChatOpen(false)}
        onApplied={() => {
          // AI 改了文档：关掉装配盖层，露出重建后的模型
          if (assemblyOpen) {
            setRecentOnAssembly(false);
            setPurchasedOnAssembly(false);
            setAssemblyOpen(false);
          }
        }}
      />
    ) : null}
    {devinChatOpen ? (
      <Feudal3dDevinChatPanel onClose={() => setDevinChatOpen(false)} />
    ) : null}
    </div>
  );
}
