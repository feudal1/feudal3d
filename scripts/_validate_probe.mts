import { readFileSync } from "node:fs";
// validate 不导出——直接复刻校验逻辑的关键部分太重，改试 isAssemblySnapshot + JSON 结构
const mod = await import("../src/Feudal3dAssembly").catch(e => ({ err: e.message }));
console.log(Object.keys(mod).slice(0, 50));
