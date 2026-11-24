import * as fs from "node:fs";
import Module from "manifold-3d";
import { evaluateNativeBody } from "../src/feudal3dSolidKernel.ts";
const kernel = await Module(); kernel.setup();
const doc = JSON.parse(fs.readFileSync("examples/quadruped/quadruped.f3d.json","utf8"));
const key = Object.keys(doc.parts).find(k => k.includes("/顶盖|"));
const part = doc.parts[key];
for (const b of part.nativeBodies) {
  const m = evaluateNativeBody(kernel, b);
  let mn=[1e9,1e9,1e9],mx=[-1e9,-1e9,-1e9];
  for(let i=0;i<m.positions.length;i+=3)for(let k=0;k<3;k++){mn[k]=Math.min(mn[k],m.positions[i+k]);mx[k]=Math.max(mx[k],m.positions[i+k]);}
  console.log(b.name, "z", mn[2].toFixed(2),"..",mx[2].toFixed(2));
}
