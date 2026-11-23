import Module from "manifold-3d";
import * as fs from "node:fs";
import { evaluateNativeBody } from "../src/feudal3dSolidKernel.ts";
const kernel = await Module(); kernel.setup();
const doc = JSON.parse(fs.readFileSync("examples/quadruped/quadruped.f3d.json","utf8"));
const key = Object.keys(doc.parts).find(k=>k.includes("/底盘|"));
let gmin=1e9; const per=[];
for (const b of doc.parts[key].nativeBodies){
  const m=evaluateNativeBody(kernel,b); let mn=1e9,mx=-1e9;
  for(let i=2;i<m.positions.length;i+=3){mn=Math.min(mn,m.positions[i]);mx=Math.max(mx,m.positions[i]);}
  per.push([b.name,mn,mx]); gmin=Math.min(gmin,mn);
}
console.log("各实体z范围(局部):");
for(const [n,mn,mx] of per) console.log(`  ${n}: ${mn.toFixed(2)}..${mx.toFixed(2)}`);
// 底面三角：法向z<-0.9 且顶点在 gmin±0.01 内 → 贴床面面积
let flatArea=0,lowArea=0;
for (const b of doc.parts[key].nativeBodies){
  const m=evaluateNativeBody(kernel,b); const p=m.positions,ix=m.indices;
  for(let t=0;t<ix.length;t+=3){
    const a=ix[t]*3,b2=ix[t+1]*3,c=ix[t+2]*3;
    const ux=p[b2]-p[a],uy=p[b2+1]-p[a+1],uz=p[b2+2]-p[a+2];
    const vx=p[c]-p[a],vy=p[c+1]-p[a+1],vz=p[c+2]-p[a+2];
    const nx=uy*vz-uz*vy,ny=uz*vx-ux*vz,nz=ux*vy-uy*vx;
    const len=Math.hypot(nx,ny,nz)||1; if(nz/len>-0.9)continue;
    const area=len/2;
    if(Math.abs(p[a+2]-gmin)<0.01&&Math.abs(p[b2+2]-gmin)<0.01&&Math.abs(p[c+2]-gmin)<0.01)flatArea+=area;
    if(p[a+2]<gmin+0.6&&p[b2+2]<gmin+0.6&&p[c+2]<gmin+0.6)lowArea+=area;
  }
}
console.log(`全局minZ=${gmin.toFixed(3)}  贴床朝下面面积=${flatArea.toFixed(0)}mm²  (低0.6mm内朝下=${lowArea.toFixed(0)}mm²)`);
