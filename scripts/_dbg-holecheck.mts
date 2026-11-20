import Module from "manifold-3d";
import { readFileSync } from "node:fs";
import { checkHoleBlockage } from "../src/feudal3dSolidKernel";

const kernel = await Module();
kernel.setup();

const doc = JSON.parse(readFileSync("examples/quadruped/quadruped.f3d.json", "utf8"));
const part = doc.parts["feudal3d:quadruped-detail/髋桥|默认"];
console.log("bodies:", part.nativeBodies.map((b: { name: string }) => b.name).join(", "));

// 1) 现状（托轨已开让位孔）→ 应该零告警
const hits = checkHoleBlockage(kernel, part.nativeBodies);
console.log("\n现状 hits:", hits.length, JSON.stringify(hits, null, 1));

// 2) 模拟旧版：把托轨的 r7.5 让位孔删掉 → 必须报警
const broken = JSON.parse(JSON.stringify(part.nativeBodies));
const rail = broken.find((b: { name: string }) => b.name.includes("托轨"));
console.log("\n托轨 loops:", rail.loops.length);
rail.loops = [rail.loops[0]]; // 只留外轮廓 = 没开孔的实心墙
delete rail.evaluated; // 去掉缓存网格，强制按新轮廓求值
const hits2 = checkHoleBlockage(kernel, broken);
console.log("堵孔版 hits:", hits2.length);
for (const h of hits2) console.log(`  ${h.bodyName} 孔#${h.loopIndex} × ${h.blockerName}：${h.volumeMm3.toFixed(1)}mm³ ${h.fillPct.toFixed(0)}%`);
