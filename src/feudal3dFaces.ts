import * as THREE from "three";
export type CadSurface={kind:"plane"|"curved"}|{kind:"cylinder";axis:number[];origin:number[];radius:number};

/** Connected smooth patches, with analytic cylinder recognition; triangles are display data, not selectable faces. */
export function groupCadFaces(geo:THREE.BufferGeometry){
  const p=geo.getAttribute("position"),count=Math.floor(p.count/3),parent=Int32Array.from({length:count},(_,i)=>i),normals:THREE.Vector3[]=[],edges=new Map<string,number[]>();
  const point=(i:number)=>new THREE.Vector3().fromBufferAttribute(p,i);
  const key=(v:THREE.Vector3)=>v.toArray().map(n=>Math.round(n*10000)).join(",");
  const find=(n:number):number=>{let r=n;while(parent[r]!==r)r=parent[r];while(parent[n]!==n){const next=parent[n];parent[n]=r;n=next;}return r;};
  for(let t=0;t<count;t++){const v=[point(t*3),point(t*3+1),point(t*3+2)];normals.push(v[1].clone().sub(v[0]).cross(v[2].clone().sub(v[0])).normalize());const k=v.map(key);for(let j=0;j<3;j++){const a=k[j],b=k[(j+1)%3],edge=a<b?`${a}|${b}`:`${b}|${a}`;const adjacent=edges.get(edge)??[];for(const other of adjacent)if(normals[t].dot(normals[other])>Math.cos(Math.PI/18))parent[find(t)]=find(other);adjacent.push(t);edges.set(edge,adjacent);}}
  const triFace=new Int32Array(count),faceTris=new Map<number,number[]>(),surfaces=new Map<number,CadSurface>();
  for(let t=0;t<count;t++){const f=find(t);triFace[t]=f;const list=faceTris.get(f)??[];list.push(t);faceTris.set(f,list);}
  const smooth=new Float32Array(p.count*3);
  for(const [id,tris] of faceTris){
    const first=normals[tris[0]],vertices=tris.flatMap(t=>[point(t*3),point(t*3+1),point(t*3+2)]),base=vertices[0];
    let surface:CadSurface={kind:"curved"};
    let minX=Infinity,minY=Infinity,minZ=Infinity,maxX=-Infinity,maxY=-Infinity,maxZ=-Infinity;
    for(const v of vertices){minX=Math.min(minX,v.x);minY=Math.min(minY,v.y);minZ=Math.min(minZ,v.z);maxX=Math.max(maxX,v.x);maxY=Math.max(maxY,v.y);maxZ=Math.max(maxZ,v.z);}
    const extent=Math.hypot(maxX-minX,maxY-minY,maxZ-minZ);
    const planeTol=Math.max(.05,extent*1e-4);
    if(tris.every(t=>normals[t].dot(first)>.995)&&vertices.every(v=>Math.abs(v.clone().sub(base).dot(first))<planeTol))surface={kind:"plane"};
    else{
      const other=tris.find(t=>Math.abs(first.dot(normals[t]))<.8);
      if(other!==undefined){const axis=first.clone().cross(normals[other]).normalize();
        if(tris.every(t=>Math.abs(normals[t].dot(axis))<.003)){
          const x=first.clone(),y=axis.clone().cross(x).normalize(),mean=vertices.reduce((s,v)=>s.add(v),new THREE.Vector3()).multiplyScalar(1/vertices.length);
          let xx=0,xy=0,yy=0,bx=0,by=0;
          for(const v of vertices){const d=v.clone().sub(mean),u=d.dot(x),w=d.dot(y),r=u*u+w*w;xx+=u*u;xy+=u*w;yy+=w*w;bx+=u*r/2;by+=w*r/2;}
          const det=xx*yy-xy*xy;if(Math.abs(det)>1e-12){const cx=(bx*yy-by*xy)/det,cy=(by*xx-bx*xy)/det,origin=mean.clone().addScaledVector(x,cx).addScaledVector(y,cy);const rs=vertices.map(v=>{const d=v.clone().sub(origin);return d.addScaledVector(axis,-d.dot(axis)).length();}),radius=rs.reduce((a,b)=>a+b,0)/rs.length;
            if(radius>0&&rs.every(r=>Math.abs(r-radius)<Math.max(.003,radius*.0001)))surface={kind:"cylinder",axis:axis.toArray(),origin:origin.toArray(),radius};
          }
        }
      }
    }
    surfaces.set(id,surface);
    const sums=new Map<string,THREE.Vector3>();for(const t of tris)for(let j=0;j<3;j++){const k=key(point(t*3+j));sums.set(k,(sums.get(k)??new THREE.Vector3()).add(normals[t]));}
    for(const t of tris)for(let j=0;j<3;j++){const n=sums.get(key(point(t*3+j)))!.clone().normalize();smooth.set(n.toArray(),(t*3+j)*3);}
  }
  geo.setAttribute("normal",new THREE.BufferAttribute(smooth,3));
  geo.userData.cadFaces={triFace,faceTris,surfaces};
  return {triFace,faceTris,surfaces};
}

export function cadFacesOf(geo:THREE.BufferGeometry){
  return geo.userData.cadFaces as {triFace:Int32Array;faceTris:Map<number,number[]>;surfaces:Map<number,CadSurface>}|undefined;
}

/** 只合并共面相邻三角，供配合点选用。平滑分组会把钣金内外皮经折弯连成一整块曲面。 */
export function groupCoplanarFaces(geo:THREE.BufferGeometry){
  const p=geo.getAttribute("position"),count=Math.floor(p.count/3),parent=Int32Array.from({length:count},(_,i)=>i),normals:THREE.Vector3[]=[],edges=new Map<string,number[]>();
  const point=(i:number)=>new THREE.Vector3().fromBufferAttribute(p,i);
  const key=(v:THREE.Vector3)=>v.toArray().map(n=>Math.round(n*10000)).join(",");
  const find=(n:number):number=>{let r=n;while(parent[r]!==r)r=parent[r];while(parent[n]!==n){const next=parent[n];parent[n]=r;n=next;}return r;};
  for(let t=0;t<count;t++){
    const v=[point(t*3),point(t*3+1),point(t*3+2)];
    const n=v[1].clone().sub(v[0]).cross(v[2].clone().sub(v[0]));
    if(n.lengthSq()<1e-20){normals.push(new THREE.Vector3(0,0,1));continue;}
    n.normalize();normals.push(n);
    const k=v.map(key);
    for(let j=0;j<3;j++){
      const a=k[j],b=k[(j+1)%3],edge=a<b?`${a}|${b}`:`${b}|${a}`;
      const adjacent=edges.get(edge)??[];
      for(const other of adjacent){
        if(normals[t].dot(normals[other])<.999)continue;
        if(Math.abs(v[0].clone().sub(point(other*3)).dot(normals[t]))>.05)continue;
        parent[find(t)]=find(other);
      }
      adjacent.push(t);edges.set(edge,adjacent);
    }
  }
  const triFace=new Int32Array(count),faceTris=new Map<number,number[]>(),surfaces=new Map<number,CadSurface>();
  for(let t=0;t<count;t++){const f=find(t);triFace[t]=f;const list=faceTris.get(f)??[];list.push(t);faceTris.set(f,list);}
  for(const [id,tris] of faceTris){
    const first=normals[tris[0]]??new THREE.Vector3(0,0,1);
    const planar=tris.every(t=>normals[t].dot(first)>.999);
    surfaces.set(id,{kind:planar?"plane":"curved"});
  }
  geo.userData.mateFaces={triFace,faceTris,surfaces};
  return {triFace,faceTris,surfaces};
}

export function mateFacesOf(geo:THREE.BufferGeometry){
  return (geo.userData.mateFaces ?? geo.userData.cadFaces) as {triFace:Int32Array;faceTris:Map<number,number[]>;surfaces:Map<number,CadSurface>}|undefined;
}

/** 装配显示/选面用共面分组；没算过就按需算（第一次点选某零件时补上，不再阻塞打开）。 */
export function displayFacesOf(geo: THREE.BufferGeometry){
  return mateFacesOf(geo) ?? groupCoplanarFaces(geo);
}

/**
 * 只算显示用的平滑法线（等价 groupCadFaces 的法线部分，不做平面/圆柱面识别、不留 cadFaces 元数据）。
 * 装配打开时每个零件都要过一遍，原实现逐三角 new Vector3、字符串边键、按面再数一遍顶点，
 * 四足机器人 236k 三角光这一步就要好几秒；这里改成数字顶点号 + 数字边键 + 扁平累加数组。
 */
function smoothCadNormals(geo: THREE.BufferGeometry) {
  const p = geo.getAttribute("position");
  const count = Math.floor(p.count / 3);
  const interleaved = !!(p as unknown as { isInterleavedBufferAttribute?: boolean }).isInterleavedBufferAttribute;
  const raw = interleaved ? null : (p as THREE.BufferAttribute).array as ArrayLike<number>;
  const at = (i: number, axis: number) => (raw ? raw[i * 3 + axis] : axis === 0 ? p.getX(i) : axis === 1 ? p.getY(i) : p.getZ(i));

  // 顶点按 1e-4 量化后合并成数字编号，后面所有边键/法线累加都用数字
  const vids = new Int32Array(p.count);
  const idOf = new Map<string, number>();
  let uniqueVerts = 0;
  for (let i = 0; i < p.count; i++) {
    const key = `${Math.round(at(i, 0) * 10000)}|${Math.round(at(i, 1) * 10000)}|${Math.round(at(i, 2) * 10000)}`;
    let id = idOf.get(key);
    if (id === undefined) { id = uniqueVerts++; idOf.set(key, id); }
    vids[i] = id;
  }

  const parent = new Int32Array(count);
  for (let i = 0; i < count; i++) parent[i] = i;
  const find = (n: number) => {
    let r = n;
    while (parent[r] !== r) r = parent[r];
    while (parent[n] !== n) { const next = parent[n]; parent[n] = r; n = next; }
    return r;
  };

  const normals = new Float32Array(count * 3);
  for (let t = 0; t < count; t++) {
    const ax = at(t * 3 + 1, 0) - at(t * 3, 0), ay = at(t * 3 + 1, 1) - at(t * 3, 1), az = at(t * 3 + 1, 2) - at(t * 3, 2);
    const bx = at(t * 3 + 2, 0) - at(t * 3, 0), by = at(t * 3 + 2, 1) - at(t * 3, 1), bz = at(t * 3 + 2, 2) - at(t * 3, 2);
    const nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
    const len = Math.hypot(nx, ny, nz);
    if (len > 1e-20) { normals[t * 3] = nx / len; normals[t * 3 + 1] = ny / len; normals[t * 3 + 2] = nz / len; }
  }

  const COS10 = Math.cos(Math.PI / 18);
  const edges = new Map<number, number[]>();
  for (let t = 0; t < count; t++) {
    const nx = normals[t * 3], ny = normals[t * 3 + 1], nz = normals[t * 3 + 2];
    for (let j = 0; j < 3; j++) {
      const a = vids[t * 3 + j], b = vids[t * 3 + (j + 1) % 3];
      const key = a < b ? a * uniqueVerts + b : b * uniqueVerts + a;
      const adjacent = edges.get(key);
      if (!adjacent) { edges.set(key, [t]); continue; }
      for (const other of adjacent) {
        if (nx * normals[other * 3] + ny * normals[other * 3 + 1] + nz * normals[other * 3 + 2] > COS10) {
          parent[find(t)] = find(other);
        }
      }
      adjacent.push(t);
    }
  }

  // 同一平滑面内的顶点共享法线：按（面根, 顶点号）累加
  const accIndex = new Map<number, number>();
  const sumX: number[] = [], sumY: number[] = [], sumZ: number[] = [];
  const cornerIndex = new Int32Array(count * 3);
  for (let t = 0; t < count; t++) {
    const root = find(t);
    for (let j = 0; j < 3; j++) {
      const key = root * uniqueVerts + vids[t * 3 + j];
      let idx = accIndex.get(key);
      if (idx === undefined) {
        idx = sumX.length;
        accIndex.set(key, idx);
        sumX.push(0); sumY.push(0); sumZ.push(0);
      }
      sumX[idx] += normals[t * 3];
      sumY[idx] += normals[t * 3 + 1];
      sumZ[idx] += normals[t * 3 + 2];
      cornerIndex[t * 3 + j] = idx;
    }
  }
  const smooth = new Float32Array(p.count * 3);
  for (let t = 0; t < count; t++) {
    for (let j = 0; j < 3; j++) {
      const idx = cornerIndex[t * 3 + j];
      const len = Math.hypot(sumX[idx], sumY[idx], sumZ[idx]);
      const inv = len > 1e-20 ? 1 / len : 0;
      const o = (t * 3 + j) * 3;
      smooth[o] = sumX[idx] * inv;
      smooth[o + 1] = sumY[idx] * inv;
      smooth[o + 2] = sumZ[idx] * inv;
    }
  }
  geo.setAttribute("normal", new THREE.BufferAttribute(smooth, 3));
}

/** Indexed meshes share vertices across 90° edges; computeVertexNormals then bows every planar face. */
export function prepareCadDisplay(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  const out = geo.index ? geo.toNonIndexed() : geo;
  if (out !== geo) geo.dispose();
  // 选面用的共面分组改为第一次点选时再算（displayFacesOf），这里只出平滑法线
  smoothCadNormals(out);
  return out;
}
