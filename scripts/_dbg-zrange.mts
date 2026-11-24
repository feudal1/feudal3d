import Module from "manifold-3d";
import { evaluateNativeBody } from "../src/feudal3dSolidKernel.ts";
import fs from "node:fs";
const k=await Module();k.setup();
const d=JSON.parse(fs.readFileSync("examples/quadruped/quadruped.f3d.json","utf8"));
for(const key of Object.keys(d.parts)){
  if(!key.includes("转接桥"))continue;
  for(const b of d.parts[key].nativeBodies){
    const e=evaluateNativeBody(k,b);let mn=1e9,mx=-1e9;
    for(let i=2;i<e.positions.length;i+=3){mn=Math.min(mn,e.positions[i]);mx=Math.max(mx,e.positions[i]);}
    console.log(key,b.name,"z",mn.toFixed(2),"..",mx.toFixed(2));
  }
}
for(const key of Object.keys(d.parts)){
  if(!key.includes("底盘"))continue;
  let done=0;
  for(const b of d.parts[key].nativeBodies){
    if(!b.name.includes("柱座")&&!b.name.includes("止口"))continue;
    if(done++>4)break;
    const e=evaluateNativeBody(k,b);let mn=1e9,mx=-1e9;
    for(let i=2;i<e.positions.length;i+=3){mn=Math.min(mn,e.positions[i]);mx=Math.max(mx,e.positions[i]);}
    console.log(key,b.name,"z",mn.toFixed(2),"..",mx.toFixed(2));
  }
}
