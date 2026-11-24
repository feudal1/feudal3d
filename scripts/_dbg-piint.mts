import * as fs from "node:fs";
import Module from "manifold-3d";
import { evaluateNativeBody } from "../src/feudal3dSolidKernel.ts";
import { worldMatrix } from "../src/feudal3dNative.ts";
const kernel = await Module(); kernel.setup();
const doc = JSON.parse(fs.readFileSync("examples/quadruped/quadruped.f3d.json","utf8"));
// NOTE: build failed so json may be stale �?re-eval not needed if json has evaluated meshes? bodies don't store meshes; evaluate here.
const mf = (b:any,e:number[])=>{const mesh=new kernel.Mesh({numProp:3,vertProperties:new Float32Array(b.evaluated.positions),triVerts:new Uint32Array(b.evaluated.indices),tolerance:.00001});
  const m=[e[0],e[4],e[8],e[12],e[1],e[5],e[9],e[13],e[2],e[6],e[10],e[14]]; // col-major→row-major 3x4
  return kernel.Manifold.ofMesh(mesh).transform(m);};
const comp = (name:string)=>doc.components.find((c:any)=>c.name===name||c.name.includes(name));
const bodiesOf=(c:any)=>doc.parts[`${c.path}|${c.configuration}`].nativeBodies.map((b:any)=>{b.evaluated=evaluateNativeBody(kernel,b);return b;});
const A=comp("底盘"), B=comp("转接桥");
for(const b1 of bodiesOf(A)) for(const b2 of bodiesOf(B)){
  const p1=mf(b1,worldMatrix(A.transformSI).elements), p2=mf(b2,worldMatrix(B.transformSI).elements);
  const it=p1.intersect(p2); const v=it.volume();
  if(v>0.01){const bb=it.boundingBox();console.log(`${b1.name} × ${b2.name} = ${v.toFixed(1)}mm³ bbox ${JSON.stringify([bb.min,bb.max].map(a=>a.map(n=>+n.toFixed(1))))}`);}
  p1.delete();p2.delete();it.delete();
}
