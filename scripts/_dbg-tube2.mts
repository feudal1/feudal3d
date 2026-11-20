import Module from "manifold-3d";
import { evaluateNativeBody } from "../src/feudal3dSolidKernel.ts";
const kernel = await (Module as any)();
kernel.setup();
const circle = (r,cx=0,cy=0,n=32)=>Array.from({length:n},(_,i)=>[cx+r*Math.cos(i*2*Math.PI/n),cy+r*Math.sin(i*2*Math.PI/n)]);
for (const [x,y] of [[-29,16],[-29,64],[29,16],[29,64],[-17,-49],[-17,-1],[17,-49],[17,-1]]) {
  const body = {type:"extrusion",name:`post${x},${y}`,loops:[circle(4,0,0,40),circle(1.25,0,0,40)],depth:5.5,origin:[x,y,2.5],color:"#fff",x:[1,0,0],y:[0,1,0],axis:[0,0,1]};
  try { const ev = evaluateNativeBody(kernel, body); console.log(`${x},${y} ok vol=${ev.volumeMm3.toFixed(1)}`); }
  catch(e){ console.log(`${x},${y} FAIL ${String(e).slice(0,60)}`); }
}
