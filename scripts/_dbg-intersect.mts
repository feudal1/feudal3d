import Module from "manifold-3d";
import * as fs from "node:fs";
import { evaluateNativeBody } from "../src/feudal3dSolidKernel.ts";
const kernel = await Module(); kernel.setup();
const doc = JSON.parse(fs.readFileSync("examples/quadruped/quadruped.f3d.json","utf8"));
const man = (m)=>kernel.Manifold(new kernel.Mesh({numProp:3,vertProperties:new Float32Array(m.positions),triVerts:new Uint32Array(m.indices)}));
const sk = Object.keys(doc.parts).find(k=>k.includes("/机身舵机螺丝|"));
const comp = doc.components.find(c=>c.name==="左前偏航舵机（HTD-45H）");
const T = comp.transformSI; // row-major 3x3 + t(m)
const xf = (m)=>{
  const p = new Float32Array(m.positions.length);
  for(let i=0;i<m.positions.length;i+=3){
    const x=m.positions[i],y=m.positions[i+1],z=m.positions[i+2];
    p[i]  = T[0]*x+T[1]*y+T[2]*z+T[9]*1000;
    p[i+1]= T[3]*x+T[4]*y+T[5]*z+T[10]*1000;
    p[i+2]= T[6]*x+T[7]*y+T[8]*z+T[11]*1000;
  }
  return {positions:p, indices:m.indices};
};
const screws = doc.parts[sk].nativeBodies.map(b=>({n:b.name,m:evaluateNativeBody(kernel,b)}));
const servos = doc.parts[comp.path.split("|")[0].replace("feudal3d:quadruped-detail/","feudal3d:quadruped-detail/")+"|默认"]?.nativeBodies ?? [];
const key = Object.keys(doc.parts).find(k=>k.includes("左HTD-45H总线舵机包络"));
const sv = doc.parts[key].nativeBodies.map(b=>({n:b.name,m:xf(evaluateNativeBody(kernel,b))}));
// 只取左前腿附近的栓：x<-50 && y<-50
for(const s of screws){
  const sm=man(s.m);
  for(const v of sv){
    const vm=man(v.m);
    const inter=sm.intersect(vm);
    const vol=inter.volume();
    if(vol>0.001){const bb=inter.boundingBox();console.log(`${s.n} × ${v.n}: ${vol.toFixed(2)}mm³  x${bb.min[0].toFixed(1)}..${bb.max[0].toFixed(1)} y${bb.min[1].toFixed(1)}..${bb.max[1].toFixed(1)} z${bb.min[2].toFixed(2)}..${bb.max[2].toFixed(2)}`);}
    inter.delete();vm.delete();
  }
  sm.delete();
}
