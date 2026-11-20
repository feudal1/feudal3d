import Module from "manifold-3d";
import fs from "node:fs/promises";
import { worldMatrix } from "../src/feudal3dNative.ts";
const kernel = await Module(); kernel.setup();
const j = JSON.parse(await fs.readFile("E:/code/feudal3d/examples/quadruped/quadruped.f3d.json","utf8"));
const mk=(b:any,m:number[])=>{
  const mesh=new kernel.Mesh({numProp:3,vertProperties:new Float32Array(b.evaluated.positions),triVerts:new Uint32Array(b.evaluated.indices),tolerance:.00001});
  mesh.merge();
  return new kernel.Manifold(mesh).transform(m);
};
const bodies=(name:string)=>{const c=j.components.find((x:any)=>x.id===name);return j.parts[c.path+"|"+c.configuration].nativeBodies.map((b:any)=>({n:b.name,m:mk(b,worldMatrix(c.transformSI).elements.slice())}));};
const bridge=bodies("右前髋桥");
for(const other of ["右前偏航舵机（HTD-45H）","底盘"]){
  for(const bb of bodies(other)){
    for(const ba of bridge){
      const i=ba.m.intersect(bb.m);
      if(i.status()==="NoError"&&i.volume()>0.01)console.log(ba.n,"×",bb.n,"vol",i.volume().toFixed(2),"bbox",JSON.stringify(i.boundingBox()));
      i.delete();
    }
  }
}
