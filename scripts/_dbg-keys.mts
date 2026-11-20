import { readFileSync } from "node:fs";
const snap = JSON.parse(readFileSync("examples/quadruped/quadruped.f3d.json", "utf8"));
for (const key of Object.keys(snap.parts)) console.log(JSON.stringify(key));
