import fs from "node:fs/promises";
const j = JSON.parse(await fs.readFile("E:/code/feudal3d/examples/quadruped/quadruped.f3d.json","utf8"));
for (const c of j.components) {
  if (c.id.includes("左前髋俯仰")||c.id.includes("右前髋俯仰")||c.id==="左前髋桥"||c.id==="右前髋桥"||c.id==="左前镂空大腿"||c.id==="右前镂空大腿") {
    console.log("\n===",c.id);
    for (const b of (j.parts[c.path+"|"+c.configuration]?.nativeBodies??[])) {
      if (b.evaluated?.positions?.length) {
        const p=b.evaluated.positions; let mn=[1e9,1e9,1e9],mx=[-1e9,-1e9,-1e9];
        for(let i=0;i<p.length;i+=3){for(let k=0;k<3;k++){mn[k]=Math.min(mn[k],p[i+k]);mx[k]=Math.max(mx[k],p[i+k]);}}
        console.log(" ",b.name,"bbox",mn.map(v=>v.toFixed(1)),"→",mx.map(v=>v.toFixed(1)));
      }
    }
  }
}
