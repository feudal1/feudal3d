import {useEffect,useRef,useState,type MutableRefObject} from "react";
import type {BufferGeometry} from "three";
import {type Feudal3dEngine,type Feudal3dMode,type Feudal3dSolidSize,type Feudal3dTool} from "./feudal3dEngine";
import {aabbSizeMm, formatAabbMm} from "./feudal3d3mf";
import {operationHighlightGeometry} from "./feudal3dFeatureHighlight";
import {loadCurrentProject,save,type Feudal3dPartHandoff} from "./Feudal3dAssembly";
import {getFeudal3dProjectFilePath,publishOpenFeudal3dProject} from "./feudal3dProjectFile";
import {bodyGeometry,copyNativeBody,extrudeDepthSign,frameNormal,offsetExtrudeStart,signedExtrudeDepth,toggleNativeOperationKind,translateNativeBody,type NativeBody,type NativeOperation,type NativeSketchPrim} from "./feudal3dNative";
import {copyFeudal3dText,feudal3dPartNameOf} from "./feudal3dLog";
import {abortOpenPerf,activeOpenPerfId,finishOpenPerf,markOpenPerf} from "./feudal3dOpenPerf";
import {FEUDAL3D_OPEN_VIEWS} from "./Feudal3dViewOrientation";
import {registerFeudal3dGamepadMenu,type Feudal3dGamepadMenuAction} from "./feudal3dGamepad";

import {type Feudal3dBodyPick} from "./Feudal3dBodyEditor";
import {Feudal3dSolidClient} from "./feudal3dSolidClient";

export type NativePartNodeSnap = { id: string; body: number; name: string; type: string; hasOp: boolean; size?: string; depth?: number; lengthMm?: number; depthSign?: 1 | -1; planeOffset?: number; sketch?: boolean; detail?: string };

function trimMm(v: number) { return String(Math.round(v * 10) / 10); }
function loopRangeText(loops: number[][][] | undefined): string {
  const loop = loops?.[0];
  if (!loop || loop.length < 3) return "";
  const xs = loop.map((p) => p[0]);
  const ys = loop.map((p) => p[1]);
  const x0 = Math.min(...xs);
  const x1 = Math.max(...xs);
  const y0 = Math.min(...ys);
  const y1 = Math.max(...ys);
  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2;
  const radii = loop.map((p) => Math.hypot(p[0] - cx, p[1] - cy));
  const r = radii.reduce((a, b) => a + b, 0) / radii.length;
  const circle = loop.length >= 12 && Math.max(...radii) - Math.min(...radii) < Math.max(0.004, r * 0.001);
  return circle ? `圆 ⌀${trimMm(r * 2)}` : `${trimMm(x1 - x0)} × ${trimMm(y1 - y0)}`;
}
function geometryExtent(geometry: BufferGeometry | null): [number, number, number] | null {
  if (!geometry) return null;
  try { return aabbSizeMm(geometry); }
  finally { geometry.dispose(); }
}
function operationExtent(op: NativeOperation): [number, number, number] | null {
  try { return geometryExtent(operationHighlightGeometry(op)); }
  catch { return null; }
}
function sketchPrimDetail(prim: NativeSketchPrim): string {
  if (prim.kind === "rect") return `矩形 ${trimMm(prim.w)} × ${trimMm(prim.h)}`;
  if (prim.kind === "circle") return `圆 ⌀${trimMm(prim.r * 2)}`;
  if (prim.kind === "tube") return `方管 ${trimMm(prim.w)} × ${trimMm(prim.h)}`;
  if (prim.kind === "hex") return `六角 对边 ${trimMm(prim.r * Math.sqrt(3))}`;
  return `链轮 ${prim.teeth} 齿`;
}
function baseHasSketch(body: NativeBody) { return body.type === "extrusion" || body.type === "sprocket" || body.type === "revolve"; }
function opHasSketch(op: NativeOperation) { return !!(op.profile || op.sketchPrim) || op.type.endsWith("Sketch") || op.type.endsWith("Revolve"); }
function sketchDetail(body: NativeBody, op?: NativeOperation): string {
  if (op?.sketchPrim) return sketchPrimDetail(op.sketchPrim);
  if (!op && body.type === "sprocket") return `链轮 ${body.teeth} 齿`;
  const loops = op?.profile?.loops ?? (body.type === "extrusion" ? body.loops : body.type === "revolve" ? [body.profile] : undefined);
  const span = loopRangeText(loops);
  const count = loops?.length ?? 0;
  if (count > 1) return span ? `${count} 个轮廓 · ${span}` : `${count} 个轮廓`;
  return span || "轮廓";
}
type PartTreeNode = { id: string; body: number; name: string; type: string; hasOp: boolean; op?: string; sketch?: boolean; depth?: number; lengthMm?: number; depthSign?: 1 | -1; planeOffset?: number; detail?: string };
function bodyLengthMm(body: NativeBody): number | undefined {
  return body.type === "extrusion" || body.type === "sprocket" ? body.depth : undefined;
}
export type NativePartSnap = {
  message: string;
  busy: boolean;
  blocked: boolean;
  nodes: NativePartNodeSnap[];
  selected: string;
  canUndo: boolean;
  canRedo: boolean;
  code: string;
};
export type NativePartActions = {
  persist: (close?: boolean) => void;
  travel: (dir: "undo" | "redo") => void;
  select: (id: string) => void;
  closeNode: () => void;
  deleteSelectedOp: () => void;
  toggleSelectedKind: () => void;
  setLength: (mm: number) => void;
  setPlaneOffset: (mm: number) => void;
  deleteBodies: (indexes: number[]) => void;
  cancelCalc: () => void;
};

export default function Feudal3dNativePartEditor({part,engine,onClose,mode,tool,sprocketTeeth,moveMode,hasSelection,selectedGhost,ghostCount,solidSizes,actionsRef,onSnap,partSync=0}:{mode:Feudal3dMode;part:Feudal3dPartHandoff;engine:Feudal3dEngine;onClose:()=>void;tool:Feudal3dTool;sprocketTeeth:number;moveMode:boolean;hasSelection:boolean;selectedGhost:boolean;ghostCount:number;solidSizes:Feudal3dSolidSize[];actionsRef:MutableRefObject<NativePartActions|null>;onSnap:(snap:NativePartSnap|null)=>void;partSync?:number}){
  const [bodies,setBodies]=useState(part.nativeBodies!),[bodiesReady,setBodiesReady]=useState(false),[_pick,setPick]=useState<Feudal3dBodyPick|null>(null),[busy,setBusy]=useState(true),[message,setMessage]=useState("正在准备零件模型…"),[selected,setSelected]=useState(""),[nameCopied,setNameCopied]=useState(false),[holeWarn,setHoleWarn]=useState("");
  const history=useRef<{undo:NativeBody[][];redo:NativeBody[][]}>({undo:[],redo:[]}),client=useRef(new Feudal3dSolidClient()),lock=useRef(false),alive=useRef(true),prevCount=useRef(-1),dirty=useRef(false),pendingRemote=useRef(false);
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;client.current.dispose();engine.setNativeCommit(null);engine.hideNativeBodies();};},[engine]);
  // Ctrl+Z 撤销、Ctrl+Y / Ctrl+Shift+Z 重做（输入框内交给原生撤销；草图模式由引擎的草图撤销接管）
  useEffect(()=>{const onKey=(e:KeyboardEvent)=>{if(mode==="sketch"||!e.ctrlKey||e.metaKey||e.altKey||e.repeat)return;const key=e.key.toLowerCase();const dir=key==="z"&&!e.shiftKey?"undo":key==="y"||(key==="z"&&e.shiftKey)?"redo":null;if(!dir)return;const t=e.target as HTMLElement|null;if(t&&(t.tagName==="INPUT"||t.tagName==="TEXTAREA"||t.isContentEditable))return;if(busy||lock.current||!history.current[dir].length)return;e.preventDefault();travel(dir);};window.addEventListener("keydown",onKey);return()=>window.removeEventListener("keydown",onKey);});
  useEffect(()=>{
    let go=true;
    const perfId=activeOpenPerfId();
    markOpenPerf(perfId,"零件编辑器接收");
    engine.clearGhost(true);
    setBodiesReady(false);setBusy(true);setMessage("正在计算零件特征并准备模型…");
    void (async()=>{
      let sourceBodies=part.nativeBodies??[];
      // 手上已有零件实体（从装配页/深链直接带过来）就不再重读整份项目文件：
      // 平板局域网读 10MB + JSON.parse 每次开零件都要多等几秒，而这份定义刚刚才用过。
      if (!Array.isArray(part.nativeBodies)) {
        try{
          const s=await loadCurrentProject();
          const loaded=part.partKey?s?.parts[part.partKey]?.nativeBodies:undefined;
          if(loaded?.length)sourceBodies=loaded;
        }catch{}
      }
      markOpenPerf(perfId,"读取项目/取零件定义",`${sourceBodies.length} 个实体`);
      const prepared=await Promise.all(sourceBodies.map(async source=>{
        const body=copyNativeBody(source);
        if((body.operations?.length??0)>0&&!body.evaluated)body.evaluated=await client.current.evaluate(body);
        return body;
      }));
      markOpenPerf(perfId,"实体求值（有追加特征的才进 worker）");
      if(!go||!alive.current)return;
      dirty.current=false;
      setBodies(prepared);setBodiesReady(true);setBusy(false);setMessage("零件模型已载入");
      markOpenPerf(perfId,"设置零件模型（等待渲染）");
    })().catch(error=>{
      if(go&&alive.current){setBusy(false);setMessage(`零件模型计算失败：${String(error)}`);}
      abortOpenPerf(perfId,`零件模型计算失败：${String(error)}`);
    });
    return()=>{go=false;};
  },[part.partKey]);
  useEffect(()=>{
    if(!bodiesReady)return;
    const perfId=activeOpenPerfId();
    engine.showNativeBodies(bodies,setPick,prevCount.current<=0);
    prevCount.current=bodies.length;
    markOpenPerf(perfId,"构建建模场景（实体/面/棱线）",`${bodies.length} 个实体`);
    if(perfId)requestAnimationFrame(()=>requestAnimationFrame(()=>{
      markOpenPerf(perfId,"首帧绘制");
      finishOpenPerf(perfId);
    }));
  },[bodies,bodiesReady,engine]);
  // 安装孔通畅检测：孔道被同件实体填堵 >35% 时在状态栏告警（画图时即时发现，不用等装配检查）
  useEffect(()=>{
    if(!bodiesReady)return;
    let stale=false;
    void client.current.checkHoles(bodies).then(hits=>{
      if(stale||!alive.current)return;
      setHoleWarn(hits.length?`⚠ 安装孔道被挡 ${hits.length} 处：`+hits.slice(0,5).map(h=>`${h.bodyName||`实体${h.bodyIndex+1}`} 孔#${h.loopIndex} 被「${h.blockerName||`实体${h.blockerIndex+1}`}」填 ${Math.round(h.fillPct)}%`).join("；")+(hits.length>5?` 等${hits.length}处`:""):"");
    }).catch(()=>{if(!stale&&alive.current)setHoleWarn("");});
    return()=>{stale=true;};
  },[bodies,bodiesReady]);
  async function change(index:number,mutate:(b:NativeBody)=>void){
    if(lock.current)return;lock.current=true;setBusy(true);
    try{const next=bodies.map(copyNativeBody);mutate(next[index]);delete next[index].evaluated;if(next[index].operations?.length)next[index].evaluated=await client.current.evaluate(next[index]);const g=bodyGeometry(next[index]);g.dispose();if(!alive.current)return;history.current.undo.push(bodies);if(history.current.undo.length>10)history.current.undo.shift();history.current.redo=[];dirty.current=true;setBodies(next);setPick(null);setMessage("修改尚未保存到项目");}
    catch(e){if(alive.current)setMessage(`修改失败：${String(e)}`);}finally{lock.current=false;if(alive.current)setBusy(false);}
  }
  async function applyNative(index:number,op:NativeOperation){
    if(lock.current)return;lock.current=true;setBusy(true);
    try{
      const next=bodies.map(copyNativeBody);
      if(index<0){
        if(!op.profile)throw new Error("没有草图轮廓，无法生成基体");
        const sprocket=op.sketchPrim?.kind==="sprocket"?op.sketchPrim:undefined;
        next.push(sprocket
          ?{type:"sprocket",name:`链轮 ${next.length+1}`,origin:[...op.origin],x:[...op.profile.x],y:[...op.profile.y],axis:[...op.axis],depth:op.depth,teeth:sprocket.teeth,chamfer:sprocket.chamfer,tipR:sprocket.r,cx:sprocket.cx,cy:sprocket.cy}
          :{type:"extrusion",name:`实体 ${next.length+1}`,origin:[...op.origin],x:[...op.profile.x],y:[...op.profile.y],axis:[...op.axis],depth:op.depth,loops:op.profile.loops.map(l=>l.map(p=>[...p]))});
        const g=bodyGeometry(next[next.length-1]);g.dispose();
      }else{
        const b=next[index];
        if(op.id===`base:${index}`&&b.type==="extrusion"&&op.profile){b.origin=op.origin;b.axis=op.axis;b.x=op.profile.x;b.y=op.profile.y;b.depth=op.depth;b.loops=op.profile.loops;if(op.planeOffset!=null)b.planeOffset=op.planeOffset;else delete b.planeOffset;}
        else if(op.id===`base:${index}`&&b.type==="sprocket"&&op.profile){b.origin=op.origin;b.axis=op.axis;b.x=op.profile.x;b.y=op.profile.y;b.depth=op.depth;if(op.sketchPrim?.kind==="sprocket"){b.teeth=op.sketchPrim.teeth;b.chamfer=op.sketchPrim.chamfer;b.tipR=op.sketchPrim.r;b.cx=op.sketchPrim.cx;b.cy=op.sketchPrim.cy;}}
        else{const existing=b.operations?.some(o=>o.id===op.id);b.operations=existing?b.operations!.map(o=>o.id===op.id?op:o):[...(b.operations??[]),op];}
        delete next[index].evaluated;
        if(next[index].operations?.length)next[index].evaluated=await client.current.evaluate(next[index]);
        const g=bodyGeometry(next[index]);g.dispose();
      }
      if(!alive.current)return;
      history.current.undo.push(bodies);if(history.current.undo.length>10)history.current.undo.shift();history.current.redo=[];
      dirty.current=true;setBodies(next);setPick(null);setMessage(index<0?"已生成基体，尚未保存到项目":"修改尚未保存到项目");
    }catch(e){if(alive.current)setMessage(`修改失败：${String(e)}`);}finally{lock.current=false;if(alive.current)setBusy(false);}
  }
  useEffect(()=>{engine.setNativeCommit((index,op)=>{void applyNative(index,op);});return()=>engine.setNativeCommit(null);},[bodies,engine]);
  useEffect(()=>{engine.setNativeFeatureEdit((pick)=>{setSelected(pick.opId??`base:${pick.body}`);});return()=>engine.setNativeFeatureEdit(null);},[engine]);
  useEffect(()=>{
    engine.setNativeMove((index,delta)=>{
      if(lock.current||index<0||index>=bodies.length)return false;
      const next=bodies.map(copyNativeBody);
      next[index]=translateNativeBody(next[index],delta);
      history.current.undo.push(bodies);
      if(history.current.undo.length>10)history.current.undo.shift();
      history.current.redo=[];
      dirty.current=true;
      setBodies(next);
      setMessage("已移动实体，尚未保存到项目（视角未变）");
      return true;
    });
    return()=>engine.setNativeMove(null);
  },[bodies,engine]);
  function travel(dir:"undo"|"redo"){const next=history.current[dir].pop();if(!next)return;history.current[dir==="undo"?"redo":"undo"].push(bodies);dirty.current=true;setBodies(next);setPick(null);setMessage("修改尚未保存到项目");}
  async function pullRemote(){
    if(!part.partKey)return;
    if(lock.current||dirty.current||mode!=="select"){pendingRemote.current=true;if(dirty.current&&alive.current)setMessage("另一窗口改了同一份模型。这边还有未保存的修改，没有覆盖");return;}
    pendingRemote.current=false;
    try{
      const s=await loadCurrentProject();
      const loaded=s?.parts[part.partKey]?.nativeBodies;
      if(!loaded||!alive.current||dirty.current)return;
      const prepared=await Promise.all(loaded.map(async source=>{const body=copyNativeBody(source);if((body.operations?.length??0)>0&&!body.evaluated)body.evaluated=await client.current.evaluate(body);return body;}));
      if(!alive.current||dirty.current)return;
      setBodies(prepared);setMessage("另一窗口改了这份模型，已同步");
    }catch(e){if(alive.current)setMessage(`同步另一窗口的模型失败：${e instanceof Error?e.message:String(e)}`);}
  }
  useEffect(()=>{if(!partSync)return;void pullRemote();},[partSync]);
  useEffect(()=>{if(mode==="select"&&pendingRemote.current)void pullRemote();},[mode]);
  async function persist(close=false){if(lock.current)return;lock.current=true;setBusy(true);try{const s=await loadCurrentProject();if(!s||!part.partKey||!s.parts[part.partKey])throw new Error("找不到对应项目零件，请从装配页重新打开");if(s.readOnly)throw new Error(`只读项目（${s.readOnlyNote||"打印件已按此版加工"}），不能写回零件`);const next={...s,parts:{...s.parts,[part.partKey]:{...s.parts[part.partKey],nativeBodies:bodies}}};await save(next);const p=getFeudal3dProjectFilePath();if(/\.f3d\.json$/i.test(p))await publishOpenFeudal3dProject(next);dirty.current=false;if(alive.current){setMessage(/\.f3d\.json$/i.test(p)?"已保存。同一份模型在其它窗口会一起变。":"已记在本窗口。还没有项目文件，其它窗口不会一起变。");if(close)onClose();}}catch(e){if(alive.current)setMessage(`保存失败：${e instanceof Error?e.message:String(e)}`);}finally{lock.current=false;if(alive.current)setBusy(false);}}
  const nodes: PartTreeNode[] = [];
  {
    let sketchNo = 1;
    bodies.forEach((b, i) => {
      nodes.push({ id: `base:${i}`, body: i, name: b.name?.trim() || (b.type === "extrusion" ? `拉伸 ${i + 1}` : b.type === "revolve" ? `旋转 ${i + 1}` : b.type === "sprocket" ? `链轮 ${i + 1}` : `导入实体 ${i + 1}`), type: b.type === "extrusion" ? "拉伸" : b.type === "revolve" ? "旋转" : b.type === "sprocket" ? "链轮" : "基体", hasOp: false, lengthMm: bodyLengthMm(b), depthSign: b.type === "extrusion" || b.type === "sprocket" ? extrudeDepthSign(b.x, b.y, b.axis) : 1, planeOffset: b.planeOffset });
      if (baseHasSketch(b)) nodes.push({ id: `sketch:base:${i}`, body: i, name: `草图${sketchNo++}`, type: "草图", hasOp: false, sketch: true, depth: 1, detail: sketchDetail(b) });
      for (const op of b.operations ?? []) {
        nodes.push({ id: op.id, body: i, name: op.name, type: op.type.startsWith("cut") ? "切除" : "拉伸", op: op.id, hasOp: true, lengthMm: op.depth, depthSign: extrudeDepthSign(op.profile?.x, op.profile?.y, op.axis), planeOffset: op.planeOffset });
        if (opHasSketch(op)) nodes.push({ id: `sketch:${op.id}`, body: i, name: `草图${sketchNo++}`, type: "草图", op: op.id, hasOp: false, sketch: true, depth: 1, detail: sketchDetail(b, op) });
      }
    });
    const loose = engine.looseSketchNode();
    if (loose) nodes.push({ id: `sketch:${loose.id}`, body: -1, name: `草图${sketchNo++}`, type: "草图", hasOp: false, sketch: true, detail: loose.summary });
  }
  const node=nodes.find(n=>n.id===selected);
  useEffect(() => {
    if (mode !== "select" || !node || node.sketch || node.body < 0) return;
    if (node.type !== "拉伸" && node.type !== "切除") return;
    engine.showNativeFeatureDim(node.body, node.op);
  }, [engine, mode, node]);
  function pickNode(id: string) {
    const picked = nodes.find((n) => n.id === id);
    setSelected(id);
    if (!picked || picked.body < 0) {
      if (picked?.id === "sketch:pending") engine.openPendingSketch();
      return;
    }
    if (picked.id === "sketch:active") return;
    engine.editNativeFeature(picked.body, picked.op);
  }
  const blocked=busy||mode!=="select";
  useEffect(()=>{
    const actions:Feudal3dGamepadMenuAction[]=[
      {id:"save",label:"保存到项目",group:"文件",disabled:blocked,run:()=>{void persist();}},
      {id:"3mf",label:"导出 3MF",group:"文件",disabled:!bodies.length,run:()=>engine.download3mf()},
      {id:"stl",label:"导出 STL",group:"文件",disabled:!bodies.length,run:()=>engine.downloadStl()},
      {id:"back",label:"返回装配",group:"文件",disabled:blocked,run:()=>{void persist(true);}},
      {id:"name",label:nameCopied?"已复制零件名":"复制零件名",group:"文件",run:()=>{void copyFeudal3dText(feudal3dPartNameOf(part.name)).then(ok=>{setNameCopied(ok);if(ok)window.setTimeout(()=>setNameCopied(false),1500);});}},
      {id:"undo",label:"撤销",group:"编辑",disabled:blocked||!history.current.undo.length,run:()=>travel("undo")},
      {id:"redo",label:"重做",group:"编辑",disabled:blocked||!history.current.redo.length,run:()=>travel("redo")},
      {id:"measure",label:mode==="measure"?"完成测量":"测量",group:"创建",run:()=>mode==="measure"?engine.exitMeasure():engine.enterMeasure()},
      {id:"move",label:moveMode?"退出移动":"移动零件",group:"视图",disabled:busy||mode!=="select",run:()=>engine.setMoveMode(!moveMode)},
      {id:"ghost",label:selectedGhost?"取消透明":"透明所选",group:"视图",disabled:busy||mode!=="select"||!hasSelection,run:()=>engine.toggleSelectedGhost()},
      {id:"ghost-clear",label:"恢复全部",group:"视图",disabled:busy||ghostCount===0,run:()=>engine.clearGhost()},
      {id:"fit",label:"适应窗口",group:"视图",run:()=>engine.fitView()},
      {id:"views",label:"视图定向",group:"视图",run:()=>window.dispatchEvent(new Event(FEUDAL3D_OPEN_VIEWS))},
    ];
    if(mode==="sketch") actions.push({id:"confirm-edit",label:"确认修改",group:"完成",run:()=>engine.confirmSketchEdit()});
    if(mode==="sketch"||mode==="extrude"){
      const tools:[Feudal3dTool,string][]=[["free","自由"],["polyline","多段线"],["rect","矩形"],["circle","圆形"],["sprocket","链轮"],["hex","六角"],["tube","方管"]];
      for(const [id,label] of tools) actions.push({id:`tool-${id}`,label:tool===id?`· ${label}`:label,group:"绘制",run:()=>engine.setTool(id)});
      if(tool==="sprocket"){
        actions.push({id:"teeth-dec",label:`齿数 −（${sprocketTeeth}）`,group:"参数",run:()=>engine.setSprocketTeeth(sprocketTeeth-1)});
        actions.push({id:"teeth-inc",label:"齿数 ＋",group:"参数",run:()=>engine.setSprocketTeeth(sprocketTeeth+1)});
      }
      actions.push(
        {id:"mirror-v",label:"左右镜像",group:"镜像",run:()=>engine.mirrorSketch("vertical")},
        {id:"mirror-h",label:"上下镜像",group:"镜像",run:()=>engine.mirrorSketch("horizontal")},
        {id:"pat-linear",label:"草图阵列",group:"线性阵列",run:()=>engine.beginSketchLinearPattern()},
        {id:"pat-ring",label:"草图圆周阵列",group:"环形阵列",run:()=>engine.beginSketchCircularPattern()},
      );
    }
    if(busy) actions.push({id:"cancel-calc",label:"取消计算",group:"编辑",run:()=>client.current.dispose()});
    for(const n of nodes) actions.push({id:`node-${n.id}`,label:n.id===selected?`· ${n.name}`:n.name,group:"特征",disabled:busy,run:()=>pickNode(n.id)});
    if(node){
      if(node.hasOp && node.op){
        actions.push({id:"toggle-kind",label:node.type==="切除"?"转为拉伸":"转为切除",group:"特征",disabled:busy,run:()=>actionsRef.current?.toggleSelectedKind()});
        actions.push({id:"del-node",label:"删除特征",group:"特征",disabled:blocked,run:()=>{void change(node.body,b=>{b.operations=b.operations?.filter(o=>o.id!==node.op);});setSelected("");}});
      }
      actions.push({id:"close-node",label:"关闭特征",group:"特征",run:()=>{setSelected("");engine.clearSelection();}});
    }
    return registerFeudal3dGamepadMenu("native",actions);
  },[blocked,bodies,nodes,node,mode,tool,sprocketTeeth,moveMode,hasSelection,selectedGhost,ghostCount,busy,selected,nameCopied,part.name,engine]);
  actionsRef.current = {
    persist: (close) => { void persist(close); },
    travel,
    select: (id) => { pickNode(id); },
    closeNode: () => { setSelected(""); engine.clearSelection(); },
    deleteSelectedOp: () => {
      if (!node?.hasOp || !node.op) return;
      void change(node.body, b => { b.operations = b.operations?.filter(o => o.id !== node.op); });
      setSelected("");
    },
    setLength: (mm: number) => {
      if (!Number.isFinite(mm) || mm === 0) return;
      if (mode === "sketch" || mode === "extrude") {
        engine.setDepth(mm);
        return;
      }
      if (!node || node.lengthMm == null) return;
      const cut = node.type === "切除";
      if (node.hasOp && node.op) {
        void change(node.body, (b) => {
          const op = b.operations?.find((item) => item.id === node.op);
          if (!op) return;
          const normal = frameNormal(op.profile?.x, op.profile?.y, op.axis);
          const next = normal ? signedExtrudeDepth(op.origin, op.axis, normal, mm, cut) : null;
          if (!next) return;
          op.depth = next.depth;
          op.origin = next.origin;
          op.axis = next.axis;
        });
        return;
      }
      if (node.id.startsWith("base:")) {
        void change(node.body, (b) => {
          if (b.type !== "extrusion" && b.type !== "sprocket") return;
          const normal = frameNormal(b.x, b.y, b.axis);
          const next = normal ? signedExtrudeDepth(b.origin, b.axis, normal, mm, false) : null;
          if (!next) return;
          b.depth = next.depth;
          b.origin = next.origin;
          b.axis = next.axis;
        });
      }
    },
    setPlaneOffset: (mm: number) => {
      if (mode === "sketch" || mode === "extrude") {
        engine.setPlaneOffset(mm);
        return;
      }
      if (!Number.isFinite(mm) || !node || (node.type !== "拉伸" && node.type !== "切除")) return;
      const offset = Math.max(-2000, Math.min(2000, mm));
      void change(node.body, (b) => {
        if (node.hasOp && node.op) {
          const op = b.operations?.find((item) => item.id === node.op);
          if (!op) return;
          const normal = frameNormal(op.profile?.x, op.profile?.y, op.axis);
          if (!normal) return;
          op.origin = offsetExtrudeStart(op.origin, normal, op.planeOffset ?? 0, offset);
          op.planeOffset = offset;
          return;
        }
        if (b.type !== "extrusion") return;
        const normal = frameNormal(b.x, b.y, b.axis);
        if (!normal) return;
        b.origin = offsetExtrudeStart(b.origin, normal, b.planeOffset ?? 0, offset);
        b.planeOffset = offset;
      });
    },
    toggleSelectedKind: () => {
      if (busy || !node?.hasOp || !node.op) return;
      if (mode !== "select") engine.leaveFeatureEdit();
      const current = bodies[node.body]?.operations?.find((item) => item.id === node.op);
      if (!current) return;
      const next = toggleNativeOperationKind(current);
      void change(node.body, (b) => {
        const index = b.operations?.findIndex((item) => item.id === node.op) ?? -1;
        if (index < 0 || !b.operations) return;
        b.operations[index] = next;
      });
    },
    deleteBodies: (indexes: number[]) => {
      const drop = [...new Set(indexes)].filter((index) => bodies[index]).sort((a, b) => a - b);
      if (!drop.length || lock.current) return;
      const names = drop.map((index) => bodies[index].name || `实体 ${index + 1}`);
      const shown = names.slice(0, 6).join("、");
      const more = names.length > 6 ? ` 等 ${names.length} 个` : "";
      if (!window.confirm(`删除选中的 ${names.length} 个实体：${shown}${more}？`)) return;
      const gone = new Set(drop);
      const next = bodies.filter((_, index) => !gone.has(index));
      history.current.undo.push(bodies);
      if (history.current.undo.length > 10) history.current.undo.shift();
      history.current.redo = [];
      setBodies(next);
      setSelected("");
      setPick(null);
      setMessage("已删除所选实体，尚未保存到项目");
    },
    cancelCalc: () => client.current.dispose(),
  };
  const snapKey = JSON.stringify({
    message: [message, holeWarn].filter(Boolean).join("\n"), busy, blocked, selected,
    canUndo: history.current.undo.length > 0,
    canRedo: history.current.redo.length > 0,
    nodes: nodes.map(n => {
      const body = bodies[n.body];
      const solid = n.id.startsWith("base:") ? solidSizes.find(item => item.index === n.body) : undefined;
      const op = !n.sketch && n.op && body ? body.operations?.find(item => item.id === n.op) : undefined;
      const extent = solid?.size ?? (op ? operationExtent(op) : null);
      return { id: n.id, body: n.body, name: n.name, type: n.type, hasOp: n.hasOp, size: extent ? `包围框 ${formatAabbMm(extent)}` : undefined, depth: n.depth, lengthMm: n.lengthMm, depthSign: n.depthSign, planeOffset: n.planeOffset, sketch: n.sketch, detail: n.detail };
    }),
    code: JSON.stringify(bodies.map(b => b.type === "importedBody" ? { type: b.type, name: b.name, scale: b.scale, operations: b.operations } : b), null, 2),
  } satisfies NativePartSnap);
  useEffect(() => { onSnap(JSON.parse(snapKey) as NativePartSnap); }, [snapKey, onSnap]);
  useEffect(() => () => onSnap(null), [onSnap]);
  return null;
}
