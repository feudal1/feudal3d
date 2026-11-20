import * as THREE from "three";
import type { Manifold, ManifoldToplevel, Mat4 } from "manifold-3d";
import { bodyGeometry, type NativeBody, type NativeOperation, type EvaluatedBody } from "./feudal3dNative";
import { sprocketTipRadius } from "./feudal3dSprocket";

function positive(value:number,label:string){if(!Number.isFinite(value)||value<=0||value>100000)throw new Error(`${label}必须大于 0 且不超过 100000 mm`);return value;}
function vector(values:number[],label:string){if(values.length!==3||values.some(v=>!Number.isFinite(v)))throw new Error(`${label}必须是三个有效数值`);return new THREE.Vector3().fromArray(values);}

/** 链轮齿顶 45° 倒角量：与 sprocketGeometry 旧口径一致（0～0.45×厚度），过小视为无倒角 */
export function sprocketChamferAmount(depth:number,chamfer?:number):number{
  const csk=Math.min(Math.max(chamfer??0,0),Math.min(depth*0.45,depth/2-1e-6));
  return csk>0.02?csk:0;
}

/** 上/下两个 45° 锥环切除工具：削掉 r>rCut 且在锥面之外的齿顶材料，得到真倒角（平面端面 + 锥面 + 竖直齿侧） */
function sprocketChamferWedges(kernel:ManifoldToplevel,frame:{origin:number[];x:number[];axis:number[]},depth:number,tipR:number,csk:number):Manifold[]{
  const rCut=tipR-csk,rBig=tipR+Math.max(1,csk),pad=Math.max(1,csk);
  const wedge=(zBase:number,dir:1|-1)=>toolSolid(kernel,{
    id:`chamfer-${dir>0?"top":"bottom"}`,name:`齿顶倒角${dir>0?"（上）":"（下）"}`,type:"cutRevolve",
    origin:frame.origin,axis:frame.axis,depth:1,diameter:0,width:0,height:0,
    profile:{x:frame.x,y:[0,0,1],loops:[[[rCut,zBase],[rBig,zBase-dir*(rBig-rCut)],[rBig,zBase+dir*pad],[rCut,zBase+dir*pad]]]},
  });
  return [wedge(depth,1),wedge(0,-1)];
}

/** 对已建好的链轮实体执行锥环倒角切除，返回倒角后的新实体（失败抛错并中止求值） */
function applySprocketChamfer(kernel:ManifoldToplevel,shape:Manifold,frame:{origin:number[];x:number[];axis:number[]},depth:number,tipR:number,csk:number):Manifold{
  for(const w of sprocketChamferWedges(kernel,frame,depth,tipR,csk)){
    let next:Manifold|undefined;
    try{
      next=shape.subtract(w);
      if(next.status()!=="NoError"||next.isEmpty())throw new Error("齿顶倒角未生成有效实体，原几何已保留");
      shape.delete();
      shape=next;next=undefined;
    }finally{w.delete();next?.delete();}
  }
  return shape;
}

function toolSolid(kernel:ManifoldToplevel,op:NativeOperation):Manifold{
  const origin=vector(op.origin,"位置"),axis=vector(op.axis,"方向");
  if(axis.lengthSq()<1e-12)throw new Error("方向不能为零");axis.normalize();
  if(op.type.endsWith("Revolve")){
    if(!op.profile?.loops[0])throw new Error("缺少旋转轮廓");
    const g=bodyGeometry({type:"revolve",name:op.name,origin:op.origin,x:op.profile.x,axis:axis.toArray(),profile:op.profile.loops[0],segments:96});
    try{const p=g.getAttribute("position");const m=new kernel.Mesh({numProp:3,vertProperties:new Float32Array(p.array),triVerts:g.index?new Uint32Array(g.index.array):Uint32Array.from({length:p.count},(_,i)=>i),tolerance:.00001});m.merge();return new kernel.Manifold(m);}finally{g.dispose();}
  }
  const depth=positive(op.depth,"深度");
  if(op.type.endsWith("Sketch")){
    if(!op.profile)throw new Error("缺少草图轮廓");
    const sprocket=op.sketchPrim?.kind==="sprocket"?op.sketchPrim:undefined;
    const g=sprocket
      ?bodyGeometry({type:"sprocket",name:op.name,origin:op.origin,x:op.profile.x,y:op.profile.y,axis:axis.toArray(),depth,teeth:sprocket.teeth,tipR:sprocket.r,cx:sprocket.cx,cy:sprocket.cy})
      :bodyGeometry({type:"extrusion",name:op.name,origin:op.origin,x:op.profile.x,y:op.profile.y,axis:axis.toArray(),depth,loops:op.profile.loops});
    try{
      const p=g.getAttribute("position");const m=new kernel.Mesh({numProp:3,vertProperties:new Float32Array(p.array),triVerts:g.index?new Uint32Array(g.index.array):Uint32Array.from({length:p.count},(_,i)=>i),tolerance:.00001});m.merge();
      let prism=new kernel.Manifold(m);
      const csk=sprocket?sprocketChamferAmount(depth,sprocket.chamfer):0;
      if(csk>0)prism=applySprocketChamfer(kernel,prism,{origin:op.origin,x:op.profile.x,axis:axis.toArray()},depth,sprocket!.r,csk);
      return prism;
    }finally{g.dispose();}
  }
  let primitive:Manifold;
  if(op.type.endsWith("Cylinder")){
    const r=positive(op.diameter,"直径")/2;
    // Chord error <= 0.01 mm, subject to a bounded tessellation budget.
    const segments=Math.min(4096,Math.max(48,Math.ceil(Math.PI/Math.acos(Math.max(-1,1-.01/r)))));
    primitive=kernel.Manifold.cylinder(depth,r,r,segments);
  }else if(op.type.endsWith("Box")){
    const w=positive(op.width,"宽"),h=positive(op.height,"高");
    const cube=kernel.Manifold.cube([w,h,depth]);
    try{primitive=cube.translate([-w/2,-h/2,0]);}finally{cube.delete();}
  }else throw new Error("不支持的实体特征");
  const matrix=new THREE.Matrix4().makeRotationFromQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,0,1),axis));matrix.setPosition(origin);
  try{return primitive.transform(matrix.elements as Mat4);}finally{primitive.delete();}
}

/** Run in a worker: exact triangle-mesh booleans, with no SolidWorks/FreeCAD calls. */
export type InterferenceMesh = { componentId: string; componentName: string; bodyIndex: number; positions: number[]; indices: number[]; matrix: number[]; source: "native" | "mesh" | "sheet" | "legacy"; note?: string };
export type InterferencePairResult = { componentA: string; componentB: string; volumeMm3: number };
export type InterferenceCheckResult = { pairs: InterferencePairResult[]; uncheckable: { componentId: string; bodyIndex: number; reason: string }[] };

function manifoldFromGeometry(kernel:ManifoldToplevel,positions:number[],indices:number[],matrix:number[]):Manifold{
  const mesh=new kernel.Mesh({numProp:3,vertProperties:new Float32Array(positions),triVerts:new Uint32Array(indices),tolerance:.00001});
  mesh.merge();
  const source=new kernel.Manifold(mesh);
  if(source.status()!=="NoError"||source.volume()<=0){source.delete();throw new Error("网格不是有效闭合实体");}
  try{return source.transform(matrix as Mat4);}finally{source.delete();}
}



export function checkInterferences(kernel:ManifoldToplevel, meshes:InterferenceMesh[]):InterferenceCheckResult{
  const uncheckable:InterferenceCheckResult["uncheckable"]=[];
  const byComponent=new Map<string,{name:string;solids:Manifold[]}>();
  for(const item of meshes){
    let entries=byComponent.get(item.componentId);
    if(!entries){entries={name:item.componentName,solids:[]};byComponent.set(item.componentId,entries);}
    try{
      if(item.source==="legacy"||item.source==="sheet")throw new Error(item.note??`${item.source==="legacy"?"旧式特征代理几何":"钣金显示网格"}不是可靠的最终闭合实体`);
      if(item.positions.length<9||item.indices.length<3)throw new Error(item.note??"没有可检查的最终闭合网格");
      const solid=manifoldFromGeometry(kernel,item.positions,item.indices,item.matrix);
      entries.solids.push(solid);
    }catch(error){uncheckable.push({componentId:item.componentId,bodyIndex:item.bodyIndex,reason:error instanceof Error?error.message:String(error)});}
  }
  const components:{id:string;name:string;solid:Manifold;bounds:{min:[number,number,number];max:[number,number,number]}}[]=[];
  for(const [id,entry] of byComponent){
    if(!entry.solids.length)continue;
    const pending=entry.solids.splice(0);
    let solid=pending.shift()!;
    try{
      while(pending.length){
        const next=pending.shift()!;
        let union:Manifold|undefined;
        try{
          union=solid.add(next);
          if(union.status()!=="NoError"||union.isEmpty())throw new Error("同一组件的多个实体无法合并");
          solid.delete();next.delete();solid=union;union=undefined;
        }finally{union?.delete();}
      }
      components.push({id,name:entry.name,solid,bounds:solid.boundingBox() as {min:[number,number,number];max:[number,number,number]}});
    }catch(error){
      solid.delete();for(const rest of pending)rest.delete();
      uncheckable.push({componentId:id,bodyIndex:-1,reason:error instanceof Error?error.message:String(error)});
    }
  }
  const pairs:InterferencePairResult[]=[];
  try{
    for(let i=0;i<components.length;i++)for(let j=i+1;j<components.length;j++){
      const a=components[i]!,b=components[j]!,ab=a.bounds,bb=b.bounds;
      if(ab.min[0]>=bb.max[0]||ab.max[0]<=bb.min[0]||ab.min[1]>=bb.max[1]||ab.max[1]<=bb.min[1]||ab.min[2]>=bb.max[2]||ab.max[2]<=bb.min[2])continue;
      let overlap:Manifold|undefined;
      try{
        overlap=a.solid.intersect(b.solid);
        if(overlap.status()!=="NoError")throw new Error("布尔交集计算失败");
        const volumeMm3=overlap.volume();
        if(volumeMm3>1e-5)pairs.push({componentA:a.id,componentB:b.id,volumeMm3});
      }catch(error){uncheckable.push({componentId:a.id,bodyIndex:-1,reason:`与 ${b.name} 求交失败：${error instanceof Error?error.message:String(error)}`});}
      finally{overlap?.delete();}
    }
  }finally{for(const component of components)component.solid.delete();for(const entry of byComponent.values())for(const solid of entry.solids)solid.delete();}
  return {pairs,uncheckable};
}

export type HoleBlockageHit = { bodyIndex:number; bodyName:string; loopIndex:number; blockerIndex:number; blockerName:string; volumeMm3:number; fillPct:number };

/** 安装孔通畅检测：每个拉伸体的小孔（外接≤Ø18、非「已填回」）沿轴 ±2mm 拉成探柱，
 * 被同件任一实体（含自身后续特征）填 >35% 孔道容积即判为被挡。大孔是沉窝/座孔/槽不检。 */
export function checkHoleBlockage(kernel:ManifoldToplevel,bodies:NativeBody[]):HoleBlockageHit[]{
  const toManifold=(positions:number[],indices:number[])=>{
    const mesh=new kernel.Mesh({numProp:3,vertProperties:new Float32Array(positions),triVerts:new Uint32Array(indices),tolerance:.00001});
    mesh.merge();
    const m=new kernel.Manifold(mesh);
    if(m.status()!=="NoError"||m.volume()<=0){m.delete();return undefined;}
    return m;
  };
  const solids:(Manifold|undefined)[]=bodies.map(b=>{
    try{
      const ev=b.evaluated??evaluateNativeBody(kernel,b);
      return toManifold(ev.positions,ev.indices);
    }catch{return undefined;}
  });
  const hits:HoleBlockageHit[]=[];
  try{
    bodies.forEach((body,bi)=>{
      if(body.type!=="extrusion"||!body.loops||body.loops.length<2||!body.axis||body.depth==null)return;
      const ax=new THREE.Vector3().fromArray(body.axis);
      if(ax.lengthSq()<1e-12)return;
      ax.normalize();
      for(let li=1;li<body.loops.length;li++){
        if(body.suppressedLoops?.includes(li))continue;
        const lp=body.loops[li];
        if(!lp||lp.length<3)continue;
        const xs=lp.map(p=>p[0]),ys=lp.map(p=>p[1]);
        if(Math.max(Math.max(...xs)-Math.min(...xs),Math.max(...ys)-Math.min(...ys))>18)continue;
        const probe:NativeBody={type:"extrusion",name:"孔道探柱",origin:[body.origin[0]-ax.x*2,body.origin[1]-ax.y*2,body.origin[2]-ax.z*2],x:[...body.x],y:[...body.y],axis:[...body.axis],depth:body.depth+4,loops:[lp.map(p=>[...p])]};
        const g=bodyGeometry(probe,true);
        let pm:Manifold|undefined;
        try{pm=toManifold(Array.from(g.getAttribute("position").array),Array.from(g.index?g.index.array:Uint32Array.from({length:g.getAttribute("position").count},(_,i)=>i)));}finally{g.dispose();}
        if(!pm)continue;
        try{
          const pv=pm.volume();
          solids.forEach((s,si)=>{
            if(!s)return;
            const o=pm.intersect(s);
            try{
              const v=o.status()==="NoError"?o.volume():0;
              if(v>Math.max(.05,.35*pv))hits.push({bodyIndex:bi,bodyName:body.name,loopIndex:li,blockerIndex:si,blockerName:bodies[si].name,volumeMm3:v,fillPct:100*v/pv});
            }finally{o.delete();}
          });
        }finally{pm.delete();}
      }
    });
  }finally{for(const s of solids)s?.delete();}
  return hits;
}

export type TravelStaticMesh = { name:string; positions:number[]; indices:number[]; matrix:number[] };
export type TravelRangeRequest = {
  /** 运动件各 body 的零件本地网格（角度 0 的世界姿态由 baseMatrix 给出） */
  moving: { positions:number[]; indices:number[] }[];
  /** 其余参与碰撞的件：matrix 为各自世界矩阵（mm，16 元素列主序） */
  statics: TravelStaticMesh[];
  /** 运动件角度 0 的世界矩阵（mm，16 元素列主序） */
  baseMatrix:number[];
  /** 世界坐标旋转轴（单位向量）与轴上一点（mm） */
  axis:[number,number,number];
  pivot:[number,number,number];
  /** 双向扫掠上限（度），缺省 180 */
  maxDeg?:number;
  /** 粗扫步距（度），缺省 5 */
  stepDeg?:number;
};
export type TravelRangeResult = {
  minDeg:number; maxDeg:number;
  /** 触到行程端点时撞上的件名；没撞到（自由行程到头）则没有 */
  minContact?:string; maxContact?:string;
  /** 静止姿态已与运动件重叠的件（视为装配一体，不算碰撞） */
  attached:string[];
  skipped:{name:string;reason:string}[];
};

/** 实体碰撞扫掠：绕世界轴/轴点旋转运动件，双向找出首个干涉角并对半逼近接触点 */
export function travelRange(kernel:ManifoldToplevel,req:TravelRangeRequest):TravelRangeResult{
  const maxDeg=req.maxDeg??180,stepDeg=req.stepDeg??5;
  const skipped:TravelRangeResult["skipped"]=[];
  const mul=(a:number[],b:number[])=>{const o=new Array(16).fill(0);for(let c=0;c<4;c++)for(let r=0;r<4;r++)for(let k=0;k<4;k++)o[c*4+r]+=a[k*4+r]*b[c*4+k];return o;};
  const rotAt=(deg:number)=>{
    const a=deg*Math.PI/180,c=Math.cos(a),s=Math.sin(a),t=1-c;
    const [x,y,z]=req.axis,[px,py,pz]=req.pivot;
    const r00=c+x*x*t,r01=x*y*t-z*s,r02=x*z*t+y*s;
    const r10=x*y*t+z*s,r11=c+y*y*t,r12=y*z*t-x*s;
    const r20=x*z*t-y*s,r21=y*z*t+x*s,r22=c+z*z*t;
    const tx=px-(r00*px+r01*py+r02*pz),ty=py-(r10*px+r11*py+r12*pz),tz=pz-(r20*px+r21*py+r22*pz);
    return mul([r00,r10,r20,0, r01,r11,r21,0, r02,r12,r22,0, tx,ty,tz,1],req.baseMatrix);
  };
  const build=(positions:number[],indices:number[])=>{
    const mesh=new kernel.Mesh({numProp:3,vertProperties:new Float32Array(positions),triVerts:new Uint32Array(indices),tolerance:.00001});
    mesh.merge();
    const s=new kernel.Manifold(mesh);
    if(s.status()!=="NoError"||s.volume()<=0){s.delete();throw new Error("网格不是有效闭合实体");}
    return s;
  };
  const moving:Manifold[]=[];
  try{
    req.moving.forEach((m,i)=>{try{moving.push(build(m.positions,m.indices));}catch(error){skipped.push({name:`运动件 body#${i}`,reason:error instanceof Error?error.message:String(error)});}});
    const statics:{name:string;solid:Manifold;bounds:{min:number[];max:number[]}}[]=[];
    try{
      for(const item of req.statics){
        try{
          const solid=manifoldFromGeometry(kernel,item.positions,item.indices,item.matrix);
          statics.push({name:item.name,solid,bounds:solid.boundingBox() as {min:number[];max:number[]}});
        }catch(error){skipped.push({name:item.name,reason:error instanceof Error?error.message:String(error)});}
      }
      if(!moving.length)return{minDeg:-maxDeg,maxDeg,attached:[],skipped:[...skipped,{name:"运动件",reason:"没有可检查的闭合实体，行程不限"}]};
      const attached=new Set<string>();
      for(const part of moving){ // 静止姿态已重叠的件视为装配一体（压配/同轴销）
        const rest=part.transform(req.baseMatrix as Mat4);
        try{
          for(const s of statics){
            if(attached.has(s.name))continue;
            const rb=rest.boundingBox() as {min:number[];max:number[]};
            const sb=s.bounds;
            if(rb.min[0]>=sb.max[0]||rb.max[0]<=sb.min[0]||rb.min[1]>=sb.max[1]||rb.max[1]<=sb.min[1]||rb.min[2]>=sb.max[2]||rb.max[2]<=sb.min[2])continue;
            const o=rest.intersect(s.solid);
            try{if(o.volume()>1e-5)attached.add(s.name);}finally{o.delete();}
          }
        }finally{rest.delete();}
      }
      const hit=(deg:number)=>{
        for(const part of moving){
          const w=part.transform(rotAt(deg) as Mat4);
          try{
            const wb=w.boundingBox() as {min:number[];max:number[]};
            for(const s of statics){
              if(attached.has(s.name))continue;
              const sb=s.bounds;
              if(wb.min[0]>=sb.max[0]||wb.max[0]<=sb.min[0]||wb.min[1]>=sb.max[1]||wb.max[1]<=sb.min[1]||wb.min[2]>=sb.max[2]||wb.max[2]<=sb.min[2])continue;
              const o=w.intersect(s.solid);
              try{if(o.volume()>1e-5)return s.name;}finally{o.delete();}
            }
          }finally{w.delete();}
        }
        return undefined;
      };
      const sweep=(dir:1|-1)=>{
        let lo=0;
        for(let d=stepDeg;d<=maxDeg;d+=stepDeg){
          const name=hit(dir*d);
          if(name){ // 对半逼近接触点
            let hi=d;
            for(let i=0;i<10;i++){const mid=(lo+hi)/2;if(hit(dir*mid))hi=mid;else lo=mid;}
            return{deg:dir*lo,contact:name};
          }
          lo=d;
        }
        return{deg:dir*maxDeg,contact:undefined};
      };
      const pos=sweep(1),neg=sweep(-1);
      return{minDeg:neg.deg,maxDeg:pos.deg,minContact:neg.contact,maxContact:pos.contact,attached:[...attached],skipped};
    }finally{for(const s of statics)s.solid.delete();}
  }finally{for(const m of moving)m.delete();}
}

export function evaluateNativeBody(kernel:ManifoldToplevel,body:NativeBody):EvaluatedBody{
  if((body.operations?.length??0)>100)throw new Error("单个实体最多保留 100 个追加特征");
  const geometry=bodyGeometry(body,true);
  let shape:Manifold|undefined;
  try{
    const positions=geometry.getAttribute("position"),indices=geometry.index;
    const mesh=new kernel.Mesh({numProp:3,vertProperties:new Float32Array(positions.array),triVerts:indices?new Uint32Array(indices.array):Uint32Array.from({length:positions.count},(_,i)=>i),tolerance:.00001});
    mesh.merge();
    try{shape=new kernel.Manifold(mesh);}catch{throw new Error("源实体边界未闭合，无法进行可靠切除；原几何已保留，请重新读取模型");}
    if(shape.status()!=="NoError"||shape.volume()<=0)throw new Error("源实体不是有效闭合实体，原几何已保留");
    if(body.type==="sprocket"){
      const csk=sprocketChamferAmount(body.depth,body.chamfer);
      if(csk>0)shape=applySprocketChamfer(kernel,shape,{origin:body.origin,x:body.x,axis:body.axis},body.depth,body.tipR??sprocketTipRadius(body.teeth,body.pitch),csk);
    }
    for(const op of body.operations??[]){
      if(!["cutCylinder","addCylinder","cutBox","addBox","cutSketch","addSketch","cutRevolve","addRevolve"].includes(op.type))throw new Error("不支持的实体特征");
      const tool=toolSolid(kernel,op);let next:Manifold|undefined;
      try{
        const before=shape.volume();
        next=op.type.startsWith("cut")?shape.subtract(tool):shape.add(tool);
        if(next.status()!=="NoError"||next.isEmpty())throw new Error(`「${op.name}」未生成有效实体，原几何已保留`);
        const delta=next.volume()-before;
        if(Math.abs(delta)<Math.max(1e-7,Math.abs(before)*1e-10))throw new Error(`「${op.name}」没有改变实体，请检查位置、方向和深度`);
        if(op.type.startsWith("cut")&&delta>=0)throw new Error("切除结果体积异常，未保存");
        shape.delete();shape=next;next=undefined;
      }finally{tool.delete();next?.delete();}
    }
    const result=shape.getMesh();
    return {positions:Array.from(result.vertProperties),indices:Array.from(result.triVerts),volumeMm3:shape.volume()};
  }finally{geometry.dispose();shape?.delete();}
}
