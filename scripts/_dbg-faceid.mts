// 枚举某件的面编号与圆柱半径：npx tsx scripts/_dbg-faceid.mts 雷达台板
import * as fs from "node:fs";
import Module from "manifold-3d";
import { evaluateNativeBody } from "../src/feudal3dSolidKernel.ts";
import { bodyGeometry } from "../src/feudal3dNative.ts";
import { groupCadFaces } from "../src/feudal3dFaces.ts";

const partName = process.argv[2];
const kernel = await Module(); kernel.setup();
const doc = JSON.parse(fs.readFileSync("examples/quadruped/quadruped.f3d.json","utf8"));
const key = Object.keys(doc.parts).find(k => k.includes(`/${partName}|`));
if (!key) throw new Error(`找不到件 ${partName}`);
let no = 0;
for (const body of doc.parts[key].nativeBodies) {
  body.evaluated = evaluateNativeBody(kernel, body);
  const geo = bodyGeometry(body);
  const g2 = geo.index ? geo.toNonIndexed() : geo;
  const { faceTris, surfaces } = groupCadFaces(g2);
  const ids = [...faceTris.keys()].sort((a,b)=>a-b);
  for (const id of ids) {
    no++;
    const s = surfaces.get(id) as any;
    const p = g2.getAttribute("position");
    // 面质心
    let cx=0,cy=0,cz=0,n=0;
    for (const t of faceTris.get(id)!) for (let j=0;j<3;j++){cx+=p.getX(t*3+j);cy+=p.getY(t*3+j);cz+=p.getZ(t*3+j);n++;}
    cx/=n;cy/=n;cz/=n;
    const desc = s?.kind === "cylinder" ? `cylinder Ø${(s.radius*2).toFixed(2)} axis(${s.axis.map((v:number)=>v.toFixed(2))})` : s?.kind ?? "?";
    console.log(`#${no}  ${body.name}  ${desc}  @(${cx.toFixed(1)},${cy.toFixed(1)},${cz.toFixed(1)})`);
  }
}
