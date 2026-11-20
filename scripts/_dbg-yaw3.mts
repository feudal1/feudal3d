import fs from "node:fs/promises";
import { worldMatrix } from "../src/feudal3dNative.ts";
const j = JSON.parse(await fs.readFile("E:/code/feudal3d/examples/quadruped/quadruped.f3d.json","utf8"));
for (const leg of ["右前","左前"]) {
  const servo=j.components.find((c:any)=>c.id===`${leg}偏航舵机（HTD-45H）`);
  const bracket=j.components.find((c:any)=>c.id===`${leg}舱底固定式偏航支架`);
  const sb=j.parts[`${servo.path}|${servo.configuration}`].nativeBodies;
  console.log("==",leg,"servo transformSI",JSON.stringify(servo.transformSI));
  for(const b of sb)if(/前端面安装孔位/.test(b.name)){
    // 标记tube的evaluated包围盒中心即孔位
    const p=b.evaluated.positions;let mn=[1e9,1e9,1e9],mx=[-1e9,-1e9,-1e9];
    for(let i=0;i<p.length;i+=3){mn=[Math.min(mn[0],p[i]),Math.min(mn[1],p[i+1]),Math.min(mn[2],p[i+2])];mx=[Math.max(mx[0],p[i]),Math.max(mx[1],p[i+1]),Math.max(mx[2],p[i+2])];}
    console.log("  标记local中心",((mn[0]+mx[0])/2).toFixed(2),((mn[1]+mx[1])/2).toFixed(2),((mn[2]+mx[2])/2).toFixed(2));
  }
  console.log("  bracket transformSI",JSON.stringify(bracket.transformSI));
}
