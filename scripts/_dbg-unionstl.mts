import Module from "manifold-3d";
import * as fs from "node:fs";
import { evaluateNativeBody } from "../src/feudal3dSolidKernel.ts";
const kernel = await Module(); kernel.setup();
const doc = JSON.parse(fs.readFileSync("examples/quadruped/quadruped.f3d.json","utf8"));
const key = Object.keys(doc.parts).find(k=>k.includes("/底盘|"));
let solid = null;
for (const b of doc.parts[key].nativeBodies){
  const m = evaluateNativeBody(kernel,b);
  const mesh = new kernel.Mesh({numProp:3,vertProperties:new Float32Array(m.positions),triVerts:new Uint32Array(m.indices)});
  const next = kernel.Manifold(mesh);
  if(next.status()!=="NoError"){console.log(`body ${b.name} 非流形: ${next.status()}`);continue;}
  if(!solid){solid=next;continue;}
  const u=solid.add(next); solid.delete(); next.delete();
  if(u.status()!=="NoError"){console.log(`并入 ${b.name} 失败: ${u.status()}`);solid=u;continue;}
  solid=u;
}
const mm = solid.getMesh();
const pos=mm.vertProperties, ix=mm.triVerts;
let minZ=1e9; for(let i=2;i<pos.length;i+=3)minZ=Math.min(minZ,pos[i]);
for(let i=2;i<pos.length;i+=3)pos[i]-=minZ;
let minX=1e9,minY=1e9;
for(let i=0;i<pos.length;i+=3){minX=Math.min(minX,pos[i]);minY=Math.min(minY,pos[i+1]);}
for(let i=0;i<pos.length;i+=3){pos[i]-=minX;pos[i+1]-=minY;}
const tris=ix.length/3;
const buf=Buffer.alloc(84+tris*50);
buf.writeUInt32LE(tris,80);
for(let t=0;t<tris;t++){const o=84+t*50;
  for(let v=0;v<3;v++)for(let k=0;k<3;k++)buf.writeFloatLE(pos[ix[t*3+v]*3+k],o+12+v*12+k*4);}
fs.writeFileSync(process.argv[2]||"union.stl",buf);
console.log(`union STL ${tris}tri`);
