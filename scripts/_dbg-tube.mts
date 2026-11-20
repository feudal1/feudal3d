import Module from "manifold-3d";
import { evaluateNativeBody } from "../src/feudal3dSolidKernel.ts";
const kernel = await (Module as any)();
kernel.setup();
const circle = (r,cx=0,cy=0,n=32)=>Array.from({length:n},(_,i)=>[cx+r*Math.cos(i*2*Math.PI/n),cy+r*Math.sin(i*2*Math.PI/n)]);
for (const [r,b,n] of [[4,1.25,40],[4,1.25,32],[4,2.2,40],[5,2.2,40]]) {
  const body = {type:"extrusion",name:`t${r}-${b}-${n}`,loops:[circle(r,0,0,n),circle(b,0,0,n)],depth:5.5,origin:[0,0,0],color:"#fff",x:[1,0,0],y:[0,1,0],axis:[0,0,1]};
  try { const ev = evaluateNativeBody(kernel, body); console.log(`${r}/${b}/n${n} ok vol=${ev.volumeMm3.toFixed(1)}`); }
  catch(e){ console.log(`${r}/${b}/n${n} FAIL ${String(e).slice(0,60)}`); }
}
