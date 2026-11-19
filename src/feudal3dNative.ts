import * as THREE from "three";
import { sprocketGeometry } from "./feudal3dSprocket";

export type SourceMesh = { qMm:number; minMm:number[]; pos:number[]; idx:number[] };
export type NativeSketchPrim = {kind:"rect";cx:number;cy:number;w:number;h:number}|{kind:"circle";cx:number;cy:number;r:number}|{kind:"tube";cx:number;cy:number;w:number;h:number;wall:number}|{kind:"hex";cx:number;cy:number;r:number}|{kind:"sprocket";cx:number;cy:number;r:number;teeth:number;chamfer:number};
export type NativeOperation = {
  id:string; name:string; type:"cutCylinder"|"addCylinder"|"cutBox"|"addBox"|"cutSketch"|"addSketch"|"cutRevolve"|"addRevolve";
  sketchPrim?:NativeSketchPrim;
  profile?:{x:number[];y:number[];loops:number[][][]};
  origin:number[]; axis:number[]; depth:number; diameter:number; width:number; height:number;
  /** 端面相对上视基准面的偏移（mm）。有值时深度由它算出。 */
  planeOffset?: number;
};

const oppositeKind: Record<NativeOperation["type"], NativeOperation["type"]> = {
  cutCylinder: "addCylinder", addCylinder: "cutCylinder",
  cutBox: "addBox", addBox: "cutBox",
  cutSketch: "addSketch", addSketch: "cutSketch",
  cutRevolve: "addRevolve", addRevolve: "cutRevolve",
};
export const kindName: Record<NativeOperation["type"], string> = {
  cutCylinder: "圆孔切除", addCylinder: "圆柱凸台",
  cutBox: "矩形切槽", addBox: "矩形凸台",
  cutSketch: "草图切除", addSketch: "草图凸台",
  cutRevolve: "旋转切除", addRevolve: "旋转凸台",
};

/** 拉伸和切除互换：草图、深度、方向都不变，只改加料或切除。 */
export function toggleNativeOperationKind(op: NativeOperation): NativeOperation {
  const type = oppositeKind[op.type];
  return {
    ...op,
    type,
    name: op.name === kindName[op.type] ? kindName[type] : op.name,
    origin: [...op.origin],
    axis: [...op.axis],
    sketchPrim: op.sketchPrim ? { ...op.sketchPrim } : undefined,
    profile: op.profile
      ? { x: [...op.profile.x], y: [...op.profile.y], loops: op.profile.loops.map((loop) => loop.map((p) => [...p])) }
      : undefined,
  };
}
export type EvaluatedBody = {positions:number[];indices:number[];volumeMm3:number};
export type NativeBody = (
  | { type:"extrusion"; name:string; origin:number[]; x:number[]; y:number[]; axis:number[]; depth:number; loops:number[][][]; suppressedLoops?:number[] }
  | { type:"revolve"; name:string; origin:number[]; x:number[]; axis:number[]; profile:number[][]; segments?:number }
  | { type:"sprocket"; name:string; origin:number[]; x:number[]; y:number[]; axis:number[]; depth:number; teeth:number; chamfer?:number; tipR?:number; cx?:number; cy?:number; pitch?:number }
  | { type:"importedBody"; name:string; positions:number[]; indices:number[]; scale:number[];
      /** glTF 约定的 UV（v 原点在上，纹理按 flipY=false 加载）；与 positions 一一对应 */
      uvs?:number[];
      /** 每顶点 RGB（0..1），与 positions 一一对应；有贴图时不需要 */
      colors?:number[];
      /** data URL 贴图（data:image/...;base64,...），配合 uvs 生效 */
      texture?:string }
) & { operations?:NativeOperation[]; evaluated?:EvaluatedBody; planeOffset?: number; color?: string; opacity?: number };

/** Source boundary and evaluated arrays are immutable; copying history must not duplicate them. */
/** 刚体平移（mm，世界坐标）。导入体顶点要按比例反算，求值网格按世界坐标平移。 */
export function translateNativeBody(body:NativeBody, delta:readonly number[]):NativeBody{
  if(delta.length<3||delta.slice(0,3).some(v=>!Number.isFinite(v)))throw new Error("平移量无效");
  const shift=(o:number[])=>[o[0]+delta[0],o[1]+delta[1],o[2]+delta[2]];
  const shiftFlat=(arr:number[],scale?:number[])=>{const out=arr.slice();for(let i=0;i<out.length;i++)out[i]+=delta[i%3]/(scale?.[i%3]||1);return out;};
  const operations=body.operations?.map(o=>({...o,origin:shift(o.origin)}));
  const evaluated=body.evaluated?{...body.evaluated,positions:shiftFlat(body.evaluated.positions)}:undefined;
  if(body.type==="importedBody")return {...body,operations,evaluated,positions:shiftFlat(body.positions,body.scale)};
  return {...body,operations,evaluated,origin:shift(body.origin)};
}

/** 兜底归一：有的数据把轮廓点直接平铺进 loops 顶层（裸 [x,y] 和嵌套 loop 混排），把连续裸点段并回一个 loop。 */
function normalizeLoops(loops:number[][][]):number[][][]{
  const out:number[][][]=[];let run:number[][]=[];
  for(const l of loops){
    if(Array.isArray(l?.[0])){if(run.length){out.push(run);run=[];}out.push(l);}
    else run.push(l as unknown as number[]);
  }
  if(run.length)out.push(run);
  return out;
}

export function copyNativeBody(body:NativeBody):NativeBody{
  const operations=body.operations?.map(o=>({...o,origin:[...o.origin],axis:[...o.axis],sketchPrim:o.sketchPrim?{...o.sketchPrim}:undefined,profile:o.profile?{x:[...o.profile.x],y:[...o.profile.y],loops:o.profile.loops.map(l=>l.map(p=>[...p]))}:undefined}));
  if(body.type==="extrusion")return {...body,operations,origin:[...body.origin],axis:[...body.axis],x:[...body.x],y:[...body.y],suppressedLoops:body.suppressedLoops?.slice(),loops:normalizeLoops(body.loops).map(l=>l.map(p=>[...p]))};
  if(body.type==="revolve")return {...body,operations,origin:[...body.origin],axis:[...body.axis],x:[...body.x],profile:body.profile.map(p=>[...p])};
  if(body.type==="sprocket")return {...body,operations,origin:[...body.origin],axis:[...body.axis],x:[...body.x],y:[...body.y]};
  return {...body,operations,scale:[...body.scale]};
}

export function decodeMesh(mesh:SourceMesh) {
  if (!(mesh.qMm>0) || mesh.minMm.length!==3 || mesh.pos.length%3 || mesh.idx.length%3) throw new Error("零件网格格式无效");
  const positions=mesh.pos.map((v,i)=>v*mesh.qMm+mesh.minMm[i%3]);
  if (positions.some(v=>!Number.isFinite(v)) || mesh.idx.some(v=>!Number.isInteger(v)||v<0||v>=positions.length/3)) throw new Error("零件网格坐标或索引无效");
  return {positions,indices:mesh.idx.slice()};
}

/** Recognize only constant sections; ambiguous/complex bodies retain their actual boundary. */
export function reconstructBody(mesh:SourceMesh,name:string):NativeBody {
  const {positions,indices}=decodeMesh(mesh);
  const vertices=Array.from({length:positions.length/3},(_,i)=>new THREE.Vector3().fromArray(positions,i*3));
  const normalGroups=new Map<string,{axis:THREE.Vector3;area:number}>();
  for(let i=0;i<indices.length;i+=3){
    const a=vertices[indices[i]],b=vertices[indices[i+1]],c=vertices[indices[i+2]];
    const n=b.clone().sub(a).cross(c.clone().sub(a));const area=n.length();if(area<1e-10)continue;n.normalize();
    if(n.x < -1e-6 || (Math.abs(n.x)<1e-6 && n.y < -1e-6) || (Math.abs(n.x)<1e-6 && Math.abs(n.y)<1e-6 && n.z<0))n.negate();
    const groupKey=n.toArray().map(v=>Math.round(v*1000)).join(":");
    const found=normalGroups.get(groupKey);
    if(found){found.axis.multiplyScalar(found.area).addScaledVector(n,area).normalize();found.area+=area;}else normalGroups.set(groupKey,{axis:n,area});
  }
  const tolerance=Math.max(mesh.qMm*4,.002);
  for(const {axis} of [...normalGroups.values()].sort((a,b)=>b.area-a.area).slice(0,12)){
    const projections=vertices.map(v=>v.dot(axis));let low=Infinity,high=-Infinity;
    for(const p of projections){low=Math.min(low,p);high=Math.max(high,p);}
    const depth=high-low;if(depth<tolerance*4)continue;
    if(projections.some(p=>Math.min(Math.abs(p-low),Math.abs(p-high))>tolerance))continue;
    const helper=Math.abs(axis.z)<.9?new THREE.Vector3(0,0,1):new THREE.Vector3(0,1,0);
    const x=helper.cross(axis).normalize(),y=axis.clone().cross(x).normalize();
    const origin=axis.clone().multiplyScalar(low);
    const points:number[][]=[];const buckets=new Map<string,number[]>();
    const key=(v:THREE.Vector3)=>{
      const u=v.dot(x),w=v.dot(y),bx=Math.floor(u/tolerance),by=Math.floor(w/tolerance);
      for(let dx=-1;dx<=1;dx++)for(let dy=-1;dy<=1;dy++)for(const id of buckets.get(`${bx+dx}:${by+dy}`)??[])if(Math.hypot(points[id][0]-u,points[id][1]-w)<=tolerance)return id;
      const id=points.length;points.push([u,w]);const bucket=`${bx}:${by}`;buckets.set(bucket,[...(buckets.get(bucket)??[]),id]);return id;
    };
    const bottom=new Set(vertices.filter((_,i)=>Math.abs(projections[i]-low)<=tolerance).map(key));
    const top=new Set(vertices.filter((_,i)=>Math.abs(projections[i]-high)<=tolerance).map(key));
    if(bottom.size!==top.size || [...bottom].some(k=>!top.has(k)))continue;
    const edges=new Map<string,{a:number;b:number;count:number}>();
    let sidesValid=true,capCount=0;
    for(let i=0;i<indices.length;i+=3){
      const ids=indices.slice(i,i+3);
      if(ids.every(j=>Math.abs(projections[j]-low)<=tolerance)){
        capCount++;
        const mapped=ids.map(j=>key(vertices[j]));
        for(let j=0;j<3;j++){const a=mapped[j],b=mapped[(j+1)%3];if(a===b)continue;const k=a<b?`${a}:${b}`:`${b}:${a}`;const e=edges.get(k);if(e)e.count++;else edges.set(k,{a,b,count:1});}
      }else if(!ids.every(j=>Math.abs(projections[j]-high)<=tolerance)){
        const n=vertices[ids[1]].clone().sub(vertices[ids[0]]).cross(vertices[ids[2]].clone().sub(vertices[ids[0]]));
        if(n.length()>1e-8 && Math.abs(n.normalize().dot(axis))>.001){sidesValid=false;break;}
      }
    }
    if(!sidesValid||!capCount||[...edges.values()].some(e=>e.count>2))continue;
    const adjacency=new Map<number,number[]>();
    for(const e of edges.values())if(e.count===1){adjacency.set(e.a,[...(adjacency.get(e.a)||[]),e.b]);adjacency.set(e.b,[...(adjacency.get(e.b)||[]),e.a]);}
    if(!adjacency.size||[...adjacency.values()].some(v=>v.length!==2))continue;
    const remaining=new Set(adjacency.keys());const loops:number[][][]=[];let valid=true;
    while(remaining.size){const start=remaining.values().next().value!;let previous=-1,current=start;const loop:number[][]=[];
      do{if(!remaining.delete(current)){valid=false;break;}loop.push(points[current]);const next=adjacency.get(current)!.find(v=>v!==previous)!;previous=current;current=next;}while(current!==start);
      if(loop.length<3){valid=false;break;}loops.push(loop);
    }
    if(!valid)continue;
    const body:NativeBody={type:"extrusion",name,origin:origin.toArray(),x:x.toArray(),y:y.toArray(),axis:axis.toArray(),depth,loops};
    // Surface area guards against accepting incomplete caps or lost holes.
    const rebuilt=bodyGeometry(body);const source=new THREE.BufferGeometry();source.setAttribute("position",new THREE.Float32BufferAttribute(positions,3));source.setIndex(indices);
    const expected=surfaceArea(source),actual=surfaceArea(rebuilt);source.dispose();rebuilt.dispose();
    if(Math.abs(expected-actual)>Math.max(.01,expected*.0005))continue;
    return body;
  }
  return {type:"importedBody",name,positions,indices,scale:[1,1,1]};
}

function surfaceArea(g:THREE.BufferGeometry){const p=g.getAttribute("position"),idx=g.index;let area=0;const a=new THREE.Vector3(),b=new THREE.Vector3(),c=new THREE.Vector3();for(let i=0;i<(idx?.count??p.count);i+=3){a.fromBufferAttribute(p,idx?idx.getX(i):i);b.fromBufferAttribute(p,idx?idx.getX(i+1):i+1);c.fromBufferAttribute(p,idx?idx.getX(i+2):i+2);area+=b.sub(a).cross(c.sub(a)).length()/2;}return area;}
export function inside(p:number[],loop:number[][]){let yes=false;for(let i=0,j=loop.length-1;i<loop.length;j=i++){const a=loop[i],b=loop[j];if((a[1]>p[1])!==(b[1]>p[1])&&p[0]<(b[0]-a[0])*(p[1]-a[1])/(b[1]-a[1])+a[0])yes=!yes;}return yes;}

type NativeFaceFeature = { origin: number[]; axis: number[]; depth: number; opId?: string; x?: number[]; y?: number[]; loops?: number[][][] };

function vecLen(v: number[]) { return Math.hypot(v[0] || 0, v[1] || 0, v[2] || 0); }
function vecDot(a: number[], b: number[]) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
function vecUnit(v: number[]): number[] | null {
  const len = vecLen(v);
  return len < 1e-8 ? null : [v[0] / len, v[1] / len, v[2] / len];
}

/** 草图面法线。轮廓的 x×y 不随拉伸反向翻转，所以偏移方向保持稳定。 */
export function frameNormal(x: number[] | undefined, y: number[] | undefined, axis: number[]): THREE.Vector3 | null {
  if (x && y && x.length >= 3 && y.length >= 3) {
    const n = new THREE.Vector3().crossVectors(new THREE.Vector3().fromArray(x), new THREE.Vector3().fromArray(y));
    if (n.lengthSq() > 1e-8) return n.normalize();
  }
  const a = new THREE.Vector3().fromArray(axis);
  return a.lengthSq() > 1e-8 ? a.normalize() : null;
}

export function extrudeDepthSign(x: number[] | undefined, y: number[] | undefined, axis: number[]): 1 | -1 {
  const n = frameNormal(x, y, axis);
  if (!n) return 1;
  return new THREE.Vector3().fromArray(axis).dot(n) >= 0 ? 1 : -1;
}

/** 沿草图法线挪拉伸起点。深度和方向不动。 */
export function offsetExtrudeStart(origin: number[], normal: THREE.Vector3, previous: number, next: number): number[] {
  return new THREE.Vector3().fromArray(origin).addScaledVector(normal, next - previous).toArray();
}

/** 带符号深度。负号只翻拉伸轴，轮廓不翻，起点留在原处。切除深度取绝对值。 */
export function signedExtrudeDepth(
  origin: number[],
  axis: number[],
  sketchNormal: THREE.Vector3,
  mm: number,
  cut: boolean,
): { origin: number[]; axis: number[]; depth: number } | null {
  if (!Number.isFinite(mm) || mm === 0) return null;
  const mag = Math.max(0.5, Math.min(2000, Math.abs(mm)));
  const a = new THREE.Vector3().fromArray(axis);
  if (a.lengthSq() < 1e-12) return null;
  const unit = a.clone().normalize();
  if (cut) return { origin: origin.slice(), axis: axis.slice(), depth: mag };
  const oldSign: 1 | -1 = unit.dot(sketchNormal) >= 0 ? 1 : -1;
  const nextSign: 1 | -1 = mm < 0 ? -1 : 1;
  if (nextSign === oldSign) return { origin: origin.slice(), axis: axis.slice(), depth: mag };
  const newOrigin = new THREE.Vector3().fromArray(origin).addScaledVector(unit, 0.02);
  return { origin: newOrigin.toArray(), axis: a.multiplyScalar(-1).toArray(), depth: mag };
}

/** 面心是否落在该拉伸/凸台的草图轮廓里（端面与草图平行，用轮廓局部坐标判断） */
function profileOwnsPoint(feature: NativeFaceFeature, point: number[]): boolean {
  const x = feature.x ? vecUnit(feature.x) : null;
  const y = feature.y ? vecUnit(feature.y) : null;
  const loop = feature.loops?.[0];
  if (!x || !y || !loop?.length) return false;
  const d = [point[0] - feature.origin[0], point[1] - feature.origin[1], point[2] - feature.origin[2]];
  return inside([vecDot(d, x), vecDot(d, y)], loop);
}

/**
 * 双击到的平面属于哪个特征。
 * 返回 `{ opId }` 为追加凸台/切除；`{}` 为基体。端面按平面重合，多个重合时取轮廓包住点击点的最后一个特征。
 */
export function nativeFeatureOnPlane(body: NativeBody, normal: number[], point: number[]): { opId?: string } | null {
  const features: NativeFaceFeature[] = [];
  if (body.type === "extrusion") features.push({ origin: body.origin, axis: body.axis, depth: body.depth, x: body.x, y: body.y, loops: body.loops });
  else if (body.type === "sprocket") features.push({ origin: body.origin, axis: body.axis, depth: body.depth, x: body.x, y: body.y });
  for (const op of body.operations ?? []) {
    features.push({ opId: op.id, origin: op.origin, axis: op.axis, depth: op.depth, x: op.profile?.x, y: op.profile?.y, loops: op.profile?.loops });
  }
  if (!features.length) return null;
  const n = vecUnit(normal);
  if (!n) return { opId: features[0].opId };
  const caps: NativeFaceFeature[] = [];
  for (const feature of features) {
    const axis = vecUnit(feature.axis);
    if (!axis) continue;
    const along = vecDot(point, axis);
    const start = vecDot(feature.origin, axis);
    const end = start + feature.depth * vecLen(feature.axis);
    const onCap = Math.abs(vecDot(n, axis)) > 0.98 && Math.min(Math.abs(along - start), Math.abs(along - end)) <= 0.75;
    if (onCap) caps.push(feature);
  }
  if (caps.length) {
    const owned = [...caps].reverse().find((feature) => profileOwnsPoint(feature, point));
    const hit = owned ?? caps[caps.length - 1];
    return { opId: hit.opId };
  }
  if (features.some((feature) => feature.opId == null)) return {};
  return { opId: features[features.length - 1].opId };
}

function latheGeometry(profile:number[][],segments:number){
  if(profile.length<3)throw new Error("旋转轮廓至少 3 个点");
  if(!Number.isInteger(segments)||segments<12||segments>512)throw new Error("旋转分段须在 12～512");
  const pts=profile.map(p=>{
    if(p.length<2||!Number.isFinite(p[0])||!Number.isFinite(p[1])||p[0]<-1e-9)throw new Error("旋转轮廓须为非负半径与有效轴向坐标");
    return [Math.max(0,p[0]),p[1]];
  });
  const a=pts[0],b=pts[pts.length-1];
  if(Math.hypot(a[0]-b[0],a[1]-b[1])<1e-8)pts.pop();
  const n=pts.length;
  if(n<3)throw new Error("旋转轮廓闭合后点数不足");
  const positions=new Float32Array(segments*n*3);
  for(let i=0;i<segments;i++){
    const phi=(i/segments)*Math.PI*2,c=Math.cos(phi),s=Math.sin(phi);
    for(let j=0;j<n;j++){const o=(i*n+j)*3;positions[o]=pts[j][0]*c;positions[o+1]=pts[j][1];positions[o+2]=pts[j][0]*s;}
  }
  const indices:number[]=[];
  for(let i=0;i<segments;i++){
    const i0=i*n,i1=((i+1)%segments)*n;
    for(let j=0;j<n;j++){
      const j1=(j+1)%n;if(Math.hypot(pts[j][0]-pts[j1][0],pts[j][1]-pts[j1][1])<1e-10)continue;
      const p=i0+j,q=i1+j,r=i1+j1,s=i0+j1;
      indices.push(p,s,q,q,s,r);
    }
  }
  const g=new THREE.BufferGeometry();
  g.setAttribute("position",new THREE.BufferAttribute(positions,3));
  g.setIndex(indices);
  return g;
}

function signedVolume(g:THREE.BufferGeometry){
  const p=g.getAttribute("position"),idx=g.index;
  let v=0;const a=new THREE.Vector3(),b=new THREE.Vector3(),c=new THREE.Vector3();
  const n=idx?idx.count:p.count;
  for(let i=0;i<n;i+=3){
    const i0=idx?idx.getX(i):i,i1=idx?idx.getX(i+1):i+1,i2=idx?idx.getX(i+2):i+2;
    a.fromBufferAttribute(p,i0);b.fromBufferAttribute(p,i1);c.fromBufferAttribute(p,i2);
    v+=a.dot(b.clone().cross(c))/6;
  }
  return v;
}

export function bodyGeometry(body:NativeBody,baseOnly=false):THREE.BufferGeometry{
  if(!baseOnly&&body.evaluated){const g=new THREE.BufferGeometry();g.setAttribute("position",new THREE.Float32BufferAttribute(body.evaluated.positions,3));g.setIndex(body.evaluated.indices);g.computeVertexNormals();return g;}
  if(!baseOnly&&(body.operations?.length??0)>0)throw new Error(`${body.name||"实体"}有追加特征但缺少求值网格，不能只画基体`);
  if(body.type==="importedBody"){
    if(body.scale.length!==3||body.scale.some(v=>!Number.isFinite(v)||v<=0))throw new Error("实体比例必须是三个正数");
    const g=new THREE.BufferGeometry();g.setAttribute("position",new THREE.Float32BufferAttribute(body.positions,3));g.setIndex(body.indices);g.scale(body.scale[0],body.scale[1],body.scale[2]);
    if(body.uvs?.length===body.positions.length/3*2)g.setAttribute("uv",new THREE.Float32BufferAttribute(body.uvs,2));
    if(body.colors?.length===body.positions.length)g.setAttribute("color",new THREE.Float32BufferAttribute(body.colors,3));
    g.computeVertexNormals();return g;
  }
  if(body.type==="sprocket"){
    const g=sprocketGeometry(body);
    if(signedVolume(g)<0)reverseIndexWinding(g);
    g.computeVertexNormals();return g;
  }
  if(body.type==="revolve"){
    const x=new THREE.Vector3().fromArray(body.x),axis=new THREE.Vector3().fromArray(body.axis);
    if(x.lengthSq()<1e-12||axis.lengthSq()<1e-12)throw new Error("旋转轴与径向不能为零");
    x.normalize();axis.normalize();
    const z=new THREE.Vector3().crossVectors(x,axis);
    if(z.lengthSq()<1e-12)throw new Error("旋转径向须垂直于旋转轴");
    z.normalize();
    const g=latheGeometry(body.profile,body.segments??96);
    if(signedVolume(g)<0)reverseIndexWinding(g);
    const basis=new THREE.Matrix4().makeBasis(x,axis,z);basis.setPosition(new THREE.Vector3().fromArray(body.origin));
    g.applyMatrix4(basis);g.computeVertexNormals();return g;
  }
  if(!(body.depth>0)||!Number.isFinite(body.depth))throw new Error("拉伸深度必须大于零");
  const loops=body.loops.filter((_,i)=>!body.suppressedLoops?.includes(i));
  const depths=loops.map((loop,i)=>loops.filter((other,j)=>j!==i&&inside(loop[0],other)).length);
  const shapes:THREE.Shape[]=[];
  loops.forEach((loop,i)=>{
    if(depths[i]%2)return;
    const holes=loops.filter((hole,j)=>depths[j]===depths[i]+1&&inside(hole[0],loop));
    shapes.push(shapeFromLoops(loop,holes));
  });
  const g=new THREE.ExtrudeGeometry(shapes,{depth:body.depth,bevelEnabled:false,steps:1});
  const basis=new THREE.Matrix4().makeBasis(new THREE.Vector3().fromArray(body.x),new THREE.Vector3().fromArray(body.y),new THREE.Vector3().fromArray(body.axis));basis.setPosition(new THREE.Vector3().fromArray(body.origin));g.applyMatrix4(basis);
  if(signedVolume(g)<0)reverseIndexWinding(g);
  g.computeVertexNormals();return g;
}

/** Earcut fills same-winding holes into a star; outer must be CCW and holes CW. */
function shapeFromLoops(outer:number[][],holes:number[][][]):THREE.Shape{
  const oriented=(loop:number[][],clockwise:boolean)=>{
    const pts=loop.map(p=>new THREE.Vector2(p[0],p[1]));
    if(THREE.ShapeUtils.isClockWise(pts)!==clockwise)pts.reverse();
    return pts;
  };
  const shape=new THREE.Shape(oriented(outer,false));
  for(const hole of holes)shape.holes.push(new THREE.Path(oriented(hole,true)));
  return shape;
}

function reverseIndexWinding(g:THREE.BufferGeometry){
  const idx=g.getIndex();
  if(idx){
    const arr=idx.array as {length:number;[n:number]:number};
    for(let i=0;i<arr.length;i+=3){const t=arr[i];arr[i]=arr[i+1];arr[i+1]=t;}
    idx.needsUpdate=true;
    return;
  }
  const p=g.getAttribute("position");
  for(let i=0;i<p.count;i+=3){
    const x=p.getX(i+1),y=p.getY(i+1),z=p.getZ(i+1);
    p.setXYZ(i+1,p.getX(i+2),p.getY(i+2),p.getZ(i+2));
    p.setXYZ(i+2,x,y,z);
  }
  p.needsUpdate=true;
}

/** SW reports world transforms, even for nested children. */
export function worldMatrix(a?:number[]){if(!a)return new THREE.Matrix4();const s=a[12]??1;return new THREE.Matrix4().set(a[0]*s,a[3]*s,a[6]*s,a[9]*1000,a[1]*s,a[4]*s,a[7]*s,a[10]*1000,a[2]*s,a[5]*s,a[8]*s,a[11]*1000,0,0,0,1);}
export function matrixToTransformSI(m:THREE.Matrix4):number[]{
  const e=m.elements;
  return [e[0],e[1],e[2],e[4],e[5],e[6],e[8],e[9],e[10],e[12]/1000,e[13]/1000,e[14]/1000,1];
}
