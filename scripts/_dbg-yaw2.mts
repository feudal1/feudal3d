import fs from "node:fs/promises";
const j = JSON.parse(await fs.readFile("E:/code/feudal3d/examples/quadruped/quadruped.f3d.json","utf8"));
for (const c of j.components) if (/舵盘|髋桥/.test(c.id)) console.log(c.id, "| path:", c.path, "| cfg:", c.configuration);
